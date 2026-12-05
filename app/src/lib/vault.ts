// The open vault: the key, decrypted records in memory and every change that is saved.
// The vault key lives only in this module while unlocked; locking drops it. Fingerprint unlock
// keeps a copy in the Android Keystore through expo-secure-store (see biometric.ts), never here.
import { withRevision } from "./audit";
import { create } from "zustand";
import * as C from "./crypto";
import type { Store, Row } from "./store";
import { memoryStore } from "./store";

let store: Store = memoryStore();
export const setStore = (s: Store) => (store = s);
export const getStore = () => store;

let vaultKey: C.VaultKey | null = null;
const photoCache = new Map<string, string>();

import { BINNABLE, binExpired, type BinItem } from "./bin";
export const TYPES = ["account", "txn", "card", "note", "diary", "count", "pending", "settings", "recurring", "chat", "holding", "bin"] as const;
export type RecType = (typeof TYPES)[number];
export type Rec = { id: string; type: RecType; createdAt: number; updatedAt: number; [k: string]: any };
type Data = Record<RecType, Record<string, Rec>>;

const emptyData = (): Data => Object.fromEntries(TYPES.map((t) => [t, {}])) as Data;
/** Fixed id for the one settings record (ids must be UUIDs for the sync server). */
export const SETTINGS_ID = "00000000-0000-4000-8000-000000000001";
export const isPhotoId = (id: string) => id.startsWith("p_");

export type KeyInfo = {
  v: 1;
  vaultId: string;
  password: C.PasswordRecord;
  recovery: C.SaltedRecord;
  syncToken: string;
  createdAt: number;
  changedAt?: number;
  /** Seal over the key info (crypto.keyinfoMac); remote key info without a valid one is not taken. */
  mac?: string;
};

type State = {
  status: "loading" | "new" | "locked" | "open";
  data: Data;
  version: number;
  recoveryToShow: string | null;
  init(): Promise<void>;
  createVault(password: string, onProgress?: (p: number) => void): Promise<string>;
  unlockPassword(password: string, onProgress?: (p: number) => void): Promise<void>;
  unlockRecovery(code: string, newPassword: string): Promise<void>;
  unlockKey(key: C.VaultKey): Promise<void>;
  changePassword(oldPassword: string, newPassword: string): Promise<void>;
  newRecoveryKey(password: string): Promise<string>;
  lock(): void;
  put<T extends Partial<Rec>>(type: RecType, value: T): Promise<Rec & T>;
  putMany(type: RecType, values: Partial<Rec>[]): Promise<Rec[]>;
  /** Deletes go to the recycle bin (30 days) unless forever is set (undo of something just made, emptying the bin). */
  remove(type: RecType, id: string, opts?: { forever?: boolean }): Promise<void>;
  restore(binId: string): Promise<void>;
  /** A photo taken out of a note or card waits in the bin too; restoring puts it back where it was. */
  binPhoto(photoId: string, parentType: "note" | "card", parentId: string | undefined, at: number): Promise<void>;
  emptyBin(onlyExpired?: boolean): Promise<number>;
  /** Erase everything on this phone: records, photos and keys. Back to first setup. */
  eraseEverything(): Promise<void>;
  reload(): Promise<void>;
  clearRecovery(): void;
};

// Wrong passwords: after 5 in a row each next try waits longer (30 s, 1 min, 2 min ... up to 15 min), and the
// count survives closing the app. Someone holding an unlocked phone cannot sit and guess. (A copy of the
// database is protected by Argon2 itself, not by this.)
const FREE_TRIES = 5;
type Tries = { n: number; until: number };
export const waitFor = (n: number) => (n < FREE_TRIES ? 0 : Math.min(15 * 60_000, 30_000 * 2 ** (n - FREE_TRIES)));
async function notLockedOut() {
  const t = await store.getMeta<Tries>("tries");
  const left = t ? t.until - Date.now() : 0;
  if (left > 0) {
    const s = Math.ceil(left / 1000);
    throw new C.VaultError("wait", `Too many wrong tries. Wait ${s >= 90 ? `${Math.ceil(s / 60)} min` : `${s} s`}.`);
  }
}
async function failedTry() {
  const t = (await store.getMeta<Tries>("tries")) || { n: 0, until: 0 };
  const n = t.n + 1;
  await store.setMeta("tries", { n, until: Date.now() + waitFor(n) });
}

// ---------- What never goes online ----------
// The sync server holds only the money side (pages, entries, notes, settings). Wallet cards, IDs, passwords,
// net banking, keys, their old values in the bin and their photos stay on this phone; the encrypted backup file
// is the one place that holds everything. Such rows are written "clean", so sync never sends them.
export const staysOnPhone = (type: string, rec?: any) => type === "card" || (type === "bin" && rec?.of === "card");
/** Ids of every row that must not be on the server (sent so the server deletes any copy an older version made). */
export function phoneOnlyIds(data: Data = useVault.getState().data) {
  const ids: string[] = [];
  for (const c of Object.values(data.card) as any[]) ids.push(c.id, ...((c.photos as string[]) || []));
  for (const b of Object.values(data.bin) as any[]) if (b.of === "card") ids.push(b.id, ...((b.rec?.photos as string[]) || []));
  return ids.filter(Boolean);
}

/** Seal and store key info. */
async function saveKeyinfo(key: Uint8Array, info: KeyInfo) {
  info.mac = C.keyinfoMac(key, info);
  await store.setMeta("keyinfo", info);
}

export const useVault = create<State>((set, get) => ({
  status: "loading",
  data: emptyData(),
  version: 0,
  recoveryToShow: null,

  async init() {
    const info = await store.getMeta("keyinfo");
    set({ status: info ? "locked" : "new" });
  },

  async createVault(password, onProgress) {
    const key = C.generateVaultKey();
    const pw = await C.wrapForPassword(key, password, C.defaultKdf(), onProgress);
    const { code, record: recovery } = C.createRecovery(key);
    const info: KeyInfo = {
      v: 1,
      vaultId: C.newId(),
      password: pw,
      recovery,
      syncToken: C.encryptJson(key, "sync-token", C.toB64(C.randomBytes(32))),
      createdAt: Date.now(),
    };
    await saveKeyinfo(key, info);
    await openWith(key, set);
    await seedDefaults();
    set({ recoveryToShow: code });
    return code;
  },

  async unlockPassword(password, onProgress) {
    const info = await store.getMeta<KeyInfo>("keyinfo");
    if (!info) throw new C.VaultError("no_vault", "No vault on this phone.");
    await notLockedOut();
    const t0 = Date.now();
    let key: Uint8Array;
    try {
      key = await C.unwrapWithPassword(info.password, password, onProgress);
    } catch (e) {
      await failedTry();
      throw e;
    }
    await store.delMeta("tries");
    const t1 = Date.now();
    // An older, lighter key setting moves up to today's (Bitwarden's default) with the password just typed.
    if (C.weakerKdf(info.password.kdf)) {
      info.password = await C.wrapForPassword(key, password);
      info.changedAt = Date.now();
      await saveKeyinfo(key, info);
    } else if (!C.keyinfoOk(key, info)) {
      // Key info from before seals: seal it now (a new date, so the sync server takes the sealed copy).
      info.changedAt = Date.now();
      await saveKeyinfo(key, info);
    }
    await openWith(key, set);
    if (__DEV__) console.log(`[kosh] unlock: key ${t1 - t0} ms, open ${Date.now() - t1} ms`);
  },

  async unlockRecovery(code, newPassword) {
    const info = (await store.getMeta<KeyInfo>("keyinfo"))!;
    await notLockedOut();
    let key: Uint8Array;
    try {
      key = C.unwrapWithRecovery(info.recovery, code);
    } catch (e) {
      await failedTry();
      throw e;
    }
    await store.delMeta("tries");
    info.password = await C.wrapForPassword(key, newPassword);
    // The used code was typed out and may have been seen: replace it and show the new one to save.
    const fresh = C.createRecovery(key);
    info.recovery = fresh.record;
    info.changedAt = Date.now();
    await saveKeyinfo(key, info);
    await openWith(key, set);
    set({ recoveryToShow: fresh.code });
  },

  async unlockKey(key) {
    // A key from the Keystore must still open this vault's records (checked with the sync token).
    const info = (await store.getMeta<KeyInfo>("keyinfo"))!;
    C.decryptJson(key, "sync-token", info.syncToken);
    await openWith(key, set);
  },

  async changePassword(oldPassword, newPassword) {
    const info = (await store.getMeta<KeyInfo>("keyinfo"))!;
    const key = await C.unwrapWithPassword(info.password, oldPassword);
    info.password = await C.wrapForPassword(key, newPassword);
    info.changedAt = Date.now();
    await saveKeyinfo(key, info);
    key.fill(0);
    changed();
  },

  async newRecoveryKey(password) {
    const info = (await store.getMeta<KeyInfo>("keyinfo"))!;
    const key = await C.unwrapWithPassword(info.password, password);
    const { code, record } = C.createRecovery(key);
    info.recovery = record;
    info.changedAt = Date.now();
    await saveKeyinfo(key, info);
    key.fill(0);
    changed();
    set({ recoveryToShow: code }); // the save sheet opens over the app
    return code;
  },

  lock() {
    flushWriting(); // unsent writing is encrypted with the key before it is wiped
    vaultKey?.fill(0);
    vaultKey = null;
    photoCache.clear();
    set({ status: "locked", data: emptyData(), recoveryToShow: null });
  },

  async put(type, value) {
    if (!vaultKey) throw new Error("Vault is locked");
    const now = Date.now();
    let rec = { ...value, type, id: value.id || C.newId(), createdAt: value.createdAt || now, updatedAt: now } as Rec;
    // Audit trail: an edited entry keeps what it was before (last 20 versions), so every balance can be traced.
    if (type === "txn" && value.id) {
      const prev = get().data.txn[value.id] as any;
      if (prev) rec = { ...rec, rev: withRevision(prev, rec as any, now) } as any;
    }
    await store.put({ id: rec.id, updatedAt: now, deleted: 0, dirty: staysOnPhone(type, rec) ? 0 : 1, blob: C.encryptJson(vaultKey, rec.id, rec) });
    set((s) => ({ data: { ...s.data, [type]: { ...s.data[type], [rec.id]: rec } }, version: s.version + 1 }));
    changed();
    if (type !== "bin") {
      const stale = (Object.values(get().data.bin) as unknown as BinItem[]).find((b) => b.rec?.id === rec.id);
      if (stale) await get().remove("bin", stale.id, { forever: true });
    }
    return rec as any;
  },

  async putMany(type, values) {
    if (!vaultKey) throw new Error("Vault is locked");
    const now = Date.now();
    const recs = values.map((v, i) => ({ ...v, type, id: v.id || C.newId(), createdAt: v.createdAt || now + i, updatedAt: now }) as Rec);
    await store.putMany(recs.map((r) => ({ id: r.id, updatedAt: now, deleted: 0, dirty: staysOnPhone(type, r) ? 0 : 1, blob: C.encryptJson(vaultKey!, r.id, r) })));
    set((s) => ({ data: { ...s.data, [type]: { ...s.data[type], ...Object.fromEntries(recs.map((r) => [r.id, r])) } }, version: s.version + 1 }));
    changed();
    return recs;
  },

  async remove(type, id, opts) {
    const rec = get().data[type]?.[id];
    if (rec && !opts?.forever && (BINNABLE as readonly string[]).includes(type) && vaultKey) {
      await get().put("bin", { of: type, rec, deletedAt: Date.now() } as any);
    }
    await store.put({ id, updatedAt: Date.now(), deleted: 1, dirty: staysOnPhone(type, rec) ? 0 : 1, blob: "" });
    set((s) => {
      const next = { ...s.data[type] };
      delete next[id];
      return { data: { ...s.data, [type]: next }, version: s.version + 1 };
    });
    changed();
  },

  async binPhoto(photoId, parentType, parentId, at) {
    await get().put("bin", { of: "photo", rec: { id: photoId, parentType, parentId, at, photos: [photoId] }, deletedAt: Date.now() } as any);
  },

  async restore(binId) {
    const b = get().data.bin[binId] as unknown as BinItem | undefined;
    if (!b) return;
    if (b.of === "photo") {
      const { id: pid, parentType, parentId, at } = b.rec || {};
      const parent = parentId ? (get().data[parentType as RecType]?.[parentId] as any) : null;
      if (parent && parentType === "note") {
        const blocks = [...(parent.blocks || [])];
        blocks.splice(Math.min(at ?? blocks.length, blocks.length), 0, { k: "p", text: pid });
        await get().put("note", { ...parent, blocks });
      } else if (parent && parentType === "card") {
        await get().put("card", { ...parent, photos: Array.from(new Set([...(parent.photos || []), pid])) });
      } else {
        // The note or card is gone too: the photo comes back as its own note.
        await get().put("note", { title: "Restored photo", blocks: [{ k: "p", text: pid }] } as any);
      }
      await get().remove("bin", binId, { forever: true });
      return;
    }
    await get().put(b.of as RecType, b.rec);
    await get().remove("bin", binId, { forever: true });
  },

  async emptyBin(onlyExpired) {
    const items = Object.values(get().data.bin) as unknown as BinItem[];
    let n = 0;
    for (const b of items) {
      if (onlyExpired && !binExpired(b)) continue;
      // Photos of a card or note go with it for good.
      const photos: string[] = [...(b.rec?.photos || []), ...((b.rec?.blocks || []).filter((x: any) => x.k === "p").map((x: any) => x.text))];
      for (const p of photos) await deletePhoto(p).catch(() => {});
      await get().remove("bin", b.id, { forever: true });
      n++;
    }
    return n;
  },

  async eraseEverything() {
    await store.wipe(); // the caller also turns off fingerprint unlock (lib/biometric)
    vaultKey?.fill(0);
    vaultKey = null;
    photoCache.clear();
    set({ status: "new", data: emptyData(), recoveryToShow: null, version: get().version + 1 });
  },

  async reload() {
    if (!vaultKey) return;
    set({ data: await decryptAll(vaultKey), version: get().version + 1 });
  },

  clearRecovery() {
    set({ recoveryToShow: null });
  },
}));

async function openWith(key: C.VaultKey, set: (s: Partial<State>) => void) {
  vaultKey = key;
  const data = await decryptAll(key);
  set({ status: "open", data });
}

async function decryptAll(key: C.VaultKey) {
  const data = emptyData();
  const rows = await store.all();
  for (const row of rows) {
    if (row.deleted || isPhotoId(row.id)) continue;
    try {
      const rec = C.decryptJson<Rec>(key, row.id, row.blob);
      if (data[rec.type]) data[rec.type][rec.id] = rec;
    } catch {
      // A record that does not decrypt is skipped (and reported by the integrity check in Settings).
    }
  }
  return data;
}

// ---------- Photos (card fronts/backs, bills) ----------
/** `onPhone`: a photo of a card or ID, which never syncs (see staysOnPhone). */
export async function savePhoto(base64Jpeg: string, onPhone = false) {
  if (!vaultKey) throw new Error("Vault is locked");
  const id = "p_" + C.newId();
  const dataUrl = `data:image/jpeg;base64,${base64Jpeg}`;
  const now = Date.now();
  await store.put({ id, updatedAt: now, deleted: 0, dirty: onPhone ? 0 : 1, blob: C.encryptJson(vaultKey, id, { type: "photo", id, dataUrl }) });
  photoCache.set(id, dataUrl);
  changed();
  return id;
}
export async function loadPhoto(id?: string | null) {
  if (!id || !vaultKey) return null;
  if (photoCache.has(id)) return photoCache.get(id)!;
  const row = await store.get(id);
  if (!row || row.deleted) return null;
  const { dataUrl } = C.decryptJson<{ dataUrl: string }>(vaultKey, id, row.blob);
  photoCache.set(id, dataUrl);
  return dataUrl;
}
export async function deletePhoto(id?: string | null) {
  if (!id) return;
  photoCache.delete(id);
  await store.put({ id, updatedAt: Date.now(), deleted: 1, dirty: 1, blob: "" });
  changed();
}

// ---------- Unsent writing (Write your day) ----------
// Kept encrypted like everything else, on this phone only (not synced), so a sudden close or a crash keeps it.
const DRAFT_ID = "draft_composer";
let writing: string | null = null; // typed but not yet stored
/** Remember the text now; it is stored a moment later, or at once when Kozu locks. */
export function noteWriting(text: string) { writing = text; }
export function flushWriting() {
  if (writing === null || !vaultKey) return;
  const text = writing;
  writing = null;
  // Encrypted here, synchronously, so it is safe to wipe the key right after.
  const blob = text.trim() ? C.encryptJson(vaultKey, DRAFT_ID, { type: "draft", id: DRAFT_ID, text }) : "";
  store.put({ id: DRAFT_ID, updatedAt: Date.now(), deleted: blob ? 0 : 1, dirty: 0, blob }).catch(() => {});
}
export function saveWriting(text: string) { writing = text; flushWriting(); }
export async function loadWriting() {
  if (!vaultKey) return "";
  const row = await store.get(DRAFT_ID).catch(() => null);
  if (!row || row.deleted || !row.blob) return "";
  try { return C.decryptJson<{ text: string }>(vaultKey, DRAFT_ID, row.blob).text || ""; } catch { return ""; }
}

// ---------- For sync, backup and fingerprint ----------
export const getVaultKey = () => vaultKey;
export async function keyInfo() {
  return store.getMeta<KeyInfo>("keyinfo");
}
export async function syncTokenB64() {
  const info = (await keyInfo())!;
  return C.decryptJson<string>(vaultKey!, "sync-token", info.syncToken);
}
export async function integrity() {
  const rows = (await store.all()).filter((r) => !r.deleted);
  let bad = 0;
  for (const r of rows) {
    try {
      C.decryptJson(vaultKey!, r.id, r.blob);
    } catch {
      bad++;
    }
  }
  return { total: rows.length, bad };
}

const listeners = new Set<() => void>();
export const onChange = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
function changed() {
  for (const fn of listeners) fn();
}

async function seedDefaults() {
  const put = useVault.getState().put;
  await put("account", { name: "Cash", kind: "cash", opening: 0, aliases: "rokda, nakad, cash in hand" });
  await put("account", { name: "Bank", kind: "bank", opening: 0 });
  await put("account", { name: "UPI", kind: "wallet", opening: 0, aliases: "gpay, phonepe, paytm" });
  await put("settings", { id: SETTINGS_ID, currency: "INR", voiceLang: "en-IN", aiMode: "server" });
}

export type { Row };

// Leaving the app locks the vault at once (key wiped from memory), like Bitwarden's "Immediately" and KeePassDX.
// Screens Kozu itself opens (file picker, document scanner, share sheet, permission prompts) are not "leaving":
// wrap them in away() so the vault is still open when they return.
let awayUntil = 0;
export const awayAllowed = () => Date.now() < awayUntil;
export async function away<T>(run: () => Promise<T>): Promise<T> {
  awayUntil = Date.now() + 10 * 60_000;
  try {
    return await run();
  } finally {
    awayUntil = Date.now() + 1500; // the app turns active a moment after the picker closes
  }
}
