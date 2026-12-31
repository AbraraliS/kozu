// The open vault: the key, decrypted records in memory and every change that is saved.
// The vault key lives only in this module while unlocked; locking drops it. Fingerprint unlock
// keeps a copy in the Android Keystore through expo-secure-store (see biometric.ts), never here.
import { lru } from "./lru";
import { withRevision } from "./audit";
import { create } from "zustand";
import * as C from "./crypto";
import type { Store, Row } from "./store";
import { memoryStore } from "./store";
import { deviceCurrency } from "./currency";

let store: Store = memoryStore();
export const setStore = (s: Store) => (store = s);
export const getStore = () => store;

let vaultKey: C.VaultKey | null = null;
// Photos shown lately, up to about 24 MB of text; older ones are read and opened again when needed.
const photoCache = lru(24_000_000);

import { filesIn } from "./notes";
import { BINNABLE, binExpired, type BinItem } from "./bin";
export const TYPES = ["account", "txn", "card", "note", "diary", "count", "pending", "settings", "recurring", "chat", "holding", "ipo", "notever", "bill", "mail", "bin"] as const;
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
  /** The password-only wrapping (for the sync server and a new phone), encrypted with the vault key while
   *  `password` is the phone-bound one. Absent until the phone binds it. */
  portable?: string;
  /** 2FA: the authenticator key, encrypted with the vault key. */
  totp?: string;
  /** Seal over the key info (crypto.keyinfoMac); remote key info without a valid one is not taken. */
  mac?: string;
};

type State = {
  /** "code": the password was right, the authenticator code is still asked (2FA). */
  status: "loading" | "new" | "locked" | "code" | "open";
  data: Data;
  version: number;
  recoveryToShow: string | null;
  init(): Promise<void>;
  createVault(password: string, onProgress?: (p: number) => void): Promise<string>;
  unlockPassword(password: string, onProgress?: (p: number) => void): Promise<void>;
  unlockRecovery(code: string, newPassword: string): Promise<void>;
  unlockKey(key: C.VaultKey): Promise<void>;
  changePassword(oldPassword: string, newPassword: string, code?: string): Promise<void>;
  newRecoveryKey(password: string, code?: string): Promise<string>;
  unlockCode(code: string): Promise<void>;
  cancelCode(): void;
  /** Turn 2FA on with a key the person added to their authenticator, proven by its current code. */
  enable2fa(secret: string, code: string, own?: boolean): Promise<void>;
  disable2fa(code?: string): Promise<void>;
  lock(): void;
  put<T extends Partial<Rec>>(type: RecType, value: T): Promise<Rec & T>;
  putMany(type: RecType, values: Partial<Rec>[]): Promise<Rec[]>;
  /** Deletes go to the recycle bin (30 days) unless forever is set (undo of something just made, emptying the bin). */
  remove(type: RecType, id: string, opts?: { forever?: boolean }): Promise<void>;
  restore(binId: string): Promise<void>;
  /** A photo taken out of a note or card waits in the bin too; restoring puts it back where it was. */
  binPhoto(photoId: string, parentType: "note" | "card" | "diary", parentId: string | undefined, at: number, block?: object): Promise<void>;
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
// The sync server holds only the money side (pages, entries, notes, settings). Wallet cards and their bills, IDs, passwords,
// net banking, keys, their old values in the bin and their photos stay on this phone; the encrypted backup file
// is the one place that holds everything. Such rows are written "clean", so sync never sends them.
export const staysOnPhone = (type: string, rec?: any) => type === "card" || type === "bill" || type === "mail" || type === "notever" || (type === "pending" && rec?.source === "sms") ||
  (type === "bin" && (rec?.of === "card" || rec?.of === "bill" || (rec?.of === "pending" && rec.rec?.source === "sms")));
/** Ids of every row that must not be on the server (sent so the server deletes any copy an older version made). */
export function phoneOnlyIds(data: Data = useVault.getState().data) {
  const ids: string[] = [];
  for (const c of Object.values(data.card) as any[]) ids.push(c.id, ...((c.photos as string[]) || []));
  ids.push(...Object.keys(data.notever), ...Object.keys(data.bill), ...Object.keys(data.mail));
  for (const p of Object.values(data.pending)) if (staysOnPhone("pending", p)) ids.push(p.id);
  for (const b of Object.values(data.bin) as any[]) if (staysOnPhone("bin", b)) ids.push(b.id, ...((b.rec?.photos as string[]) || []));
  return ids.filter(Boolean);
}

/** What goes into a backup file: everything but the keys to the owner's mail accounts, which are made again in a minute. */
export const forBackup = <R extends { id: string }>(rows: R[], data: Data = useVault.getState().data) => rows.filter((r) => !data.mail[r.id]);

// ---------- Phone-bound key and 2FA ----------
// The phone's chip secret (Android Keystore through expo-secure-store; set by lib/native). With it, the password
// wrapping kept on the phone needs this phone too: a copied database cannot be tried against passwords.
type DeviceFn = (create: boolean) => Promise<Uint8Array | null>;
let deviceSecret: DeviceFn = async () => null;
export const setDeviceSecret = (fn: DeviceFn) => (deviceSecret = fn);

/** 2FA is asked on a password unlock when the last code on this phone is older than this. */
export const CODE_EVERY_MS = 14 * 24 * 3600_000;
let pendingKey: Uint8Array | null = null;

/** The key info as the sync server and other phones see it: the password-only wrapping, no phone binding. */
export function serverForm(key: Uint8Array, info: KeyInfo): KeyInfo {
  const out: KeyInfo = { ...info };
  if (info.password.bound && info.portable) out.password = C.decryptJson<C.PasswordRecord>(key, "portable", info.portable);
  delete out.portable;
  return out;
}
export async function keyInfoForServer() {
  const info = await store.getMeta<KeyInfo>("keyinfo");
  return info && vaultKey ? serverForm(vaultKey, info) : info;
}

/** Seal and store key info. The seal covers the server form, so every phone checks the same thing. */
async function saveKeyinfo(key: Uint8Array, info: KeyInfo) {
  info.mac = C.keyinfoMac(key, serverForm(key, info));
  await store.setMeta("keyinfo", info);
}

/** New password: the portable wrapping for the server, and the phone-bound one kept here. */
async function setPassword(key: Uint8Array, info: KeyInfo, password: string, onProgress?: (p: number) => void) {
  const device = await deviceSecret(true).catch(() => null);
  const { portable, bound } = await C.wrapPasswordPair(key, password, device, C.defaultKdf(), onProgress);
  device?.fill(0);
  info.password = bound || portable;
  if (bound) info.portable = C.encryptJson(key, "portable", portable);
  else delete info.portable;
}

/** `own`: Kozu itself shows the codes (no authenticator app), so a phone that already holds the vault is not asked
 *  for one: it would have to open Kozu to read it. Everything that signs in from outside still needs the code. */
const totpOf = (key: Uint8Array, info: KeyInfo) => (info.totp ? C.decryptJson<{ secret: string; own?: boolean }>(key, "totp", info.totp) : null);
const totpSecret = (key: Uint8Array, info: KeyInfo) => totpOf(key, info)?.secret ?? null;
/** Checks a 2FA code (wrong codes count toward the wrong-try wait). No 2FA: always fine. */
async function checkCode(key: Uint8Array, info: KeyInfo, code?: string) {
  const secret = totpSecret(key, info);
  if (!secret || totpOf(key, info)?.own) return;
  await notLockedOut();
  if (!C.totpOk(secret, code || "")) {
    await failedTry();
    throw new C.VaultError("bad_code", code ? "That code is not right. Use the one your authenticator shows now." : "Enter the code from your authenticator.");
  }
  await store.delMeta("tries");
  await store.setMeta("code-at", Date.now());
}
/** Two-step login: off, with codes from an authenticator app, or with Kozu's own codes. */
export async function twofaKind(): Promise<"off" | "app" | "own"> {
  const info = await store.getMeta<KeyInfo>("keyinfo");
  return !info?.totp ? "off" : vaultKey && totpOf(vaultKey, info)?.own ? "own" : "app";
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
    const { code, record: recovery } = C.createRecovery(key);
    const info = {
      v: 1,
      vaultId: C.newId(),
      recovery,
      syncToken: C.encryptJson(key, "sync-token", C.toB64(C.randomBytes(32))),
      createdAt: Date.now(),
    } as KeyInfo;
    await setPassword(key, info, password, onProgress);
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
    const device = info.password.bound ? await deviceSecret(false).catch(() => null) : null;
    try {
      key = await C.unwrapWithPassword(info.password, password, onProgress, device);
    } catch (e: any) {
      if (e?.code !== "device") await failedTry();
      throw e;
    } finally {
      device?.fill(0);
    }
    await store.delMeta("tries");
    const t1 = Date.now();
    // Move up to today's setting (Argon2id 64 MiB) and bind to this phone's chip, with the password just typed.
    const portable = info.password.bound && info.portable ? C.decryptJson<C.PasswordRecord>(key, "portable", info.portable) : info.password;
    const weaker = C.weakerKdf(portable.kdf);
    if (weaker || !info.password.bound) {
      if (weaker) info.changedAt = Date.now(); // the server's copy changes too
      await setPassword(key, info, password);
      if (!weaker && info.password.bound) {
        // Bound now; the portable copy keeps the old salt so the server's sealed copy stays the same.
        info.portable = C.encryptJson(key, "portable", portable);
      }
      await saveKeyinfo(key, info);
    } else if (!C.keyinfoOk(key, serverForm(key, info))) {
      // Key info from before seals: seal it now (a new date, so the sync server takes the sealed copy).
      info.changedAt = Date.now();
      await saveKeyinfo(key, info);
    }
    // 2FA: a code now and then (every 14 days on this phone), not on every unlock. Fingerprint unlock skips it.
    if (info.totp && !totpOf(key, info)?.own && Date.now() - ((await store.getMeta<number>("code-at")) || 0) > CODE_EVERY_MS) {
      pendingKey = key;
      set({ status: "code" });
      return;
    }
    await openWith(key, set);
    if (__DEV__) console.log(`[kosh] unlock: key ${t1 - t0} ms, open ${Date.now() - t1} ms`);
  },

  async unlockCode(code) {
    const info = (await store.getMeta<KeyInfo>("keyinfo"))!;
    if (!pendingKey) throw new C.VaultError("no_key", "Unlock with your password first.");
    await checkCode(pendingKey, info, code);
    const key = pendingKey;
    pendingKey = null;
    await openWith(key, set);
  },

  cancelCode() {
    pendingKey?.fill(0);
    pendingKey = null;
    set({ status: "locked" });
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
    await setPassword(key, info, newPassword);
    // The used code was typed out and may have been seen: replace it and show the new one to save.
    const fresh = C.createRecovery(key);
    info.recovery = fresh.record;
    // The recovery key also resets 2FA (a lost authenticator). Turn it on again in Settings.
    if (info.totp) {
      delete info.totp;
      await store.setMeta("twofa-reset", true);
    }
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

  async changePassword(oldPassword, newPassword, code) {
    const info = (await store.getMeta<KeyInfo>("keyinfo"))!;
    const device = info.password.bound ? await deviceSecret(false).catch(() => null) : null;
    const key = await C.unwrapWithPassword(info.password, oldPassword, undefined, device);
    await checkCode(key, info, code);
    await setPassword(key, info, newPassword);
    info.changedAt = Date.now();
    await saveKeyinfo(key, info);
    key.fill(0);
    changed();
  },

  async newRecoveryKey(password, code2fa) {
    const info = (await store.getMeta<KeyInfo>("keyinfo"))!;
    const device = info.password.bound ? await deviceSecret(false).catch(() => null) : null;
    const key = await C.unwrapWithPassword(info.password, password, undefined, device);
    await checkCode(key, info, code2fa);
    const { code, record } = C.createRecovery(key);
    info.recovery = record;
    info.changedAt = Date.now();
    await saveKeyinfo(key, info);
    key.fill(0);
    changed();
    set({ recoveryToShow: code }); // the save sheet opens over the app
    return code;
  },

  async enable2fa(secret, code, own) {
    if (!vaultKey) throw new Error("Vault is locked");
    if (!C.totpOk(secret, code)) throw new C.VaultError("bad_code", "That code does not match. Check the time on this phone and try the newest code.");
    const info = (await store.getMeta<KeyInfo>("keyinfo"))!;
    info.totp = C.encryptJson(vaultKey, "totp", { secret, ...(own ? { own } : {}) });
    info.changedAt = Date.now();
    await saveKeyinfo(vaultKey, info);
    await store.setMeta("code-at", Date.now());
    await store.delMeta("twofa-reset");
    changed();
  },

  async disable2fa(code) {
    if (!vaultKey) throw new Error("Vault is locked");
    const info = (await store.getMeta<KeyInfo>("keyinfo"))!;
    await checkCode(vaultKey, info, code);
    delete info.totp;
    info.changedAt = Date.now();
    await saveKeyinfo(vaultKey, info);
    changed();
  },

  lock() {
    pendingKey?.fill(0);
    pendingKey = null;
    flushWriting(); // unsent writing is encrypted with the key before it is wiped
    for (const save of lockSavers) { try { save(); } catch {} } // open editors store their last typing too
    vaultKey?.fill(0);
    vaultKey = null;
    photoCache.clear();
    set({ status: "locked", data: emptyData(), recoveryToShow: null });
  },

  async put(type, value) {
    if (!vaultKey) throw new Error("Vault is locked");
    const now = Date.now();
    // An edit keeps the record's first date even when the caller did not pass it (notes used to reset it on every save).
    const before = value.id ? (get().data[type]?.[value.id] as Rec | undefined) : undefined;
    let rec = { ...value, type, id: value.id || C.newId(), createdAt: value.createdAt || before?.createdAt || now, updatedAt: now } as Rec;
    // Audit trail: an edited entry keeps what it was before (last 20 versions), so every balance can be traced.
    if (type === "txn" && value.id) {
      const prev = get().data.txn[value.id] as any;
      if (prev) rec = { ...rec, rev: withRevision(prev, rec as any, now) } as any;
    }
    await store.put({ id: rec.id, updatedAt: now, deleted: 0, dirty: staysOnPhone(type, rec) ? 0 : 1, blob: C.encryptJson(vaultKey, rec.id, rec) });
    if (!vaultKey) return rec as any; // locked while writing: stored encrypted, nothing readable kept in memory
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
    const recs = values.map((v, i) => ({ ...v, type, id: v.id || C.newId(), createdAt: v.createdAt || (v.id && get().data[type]?.[v.id]?.createdAt) || now + i, updatedAt: now }) as Rec);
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

  async binPhoto(photoId, parentType, parentId, at, block) {
    await get().put("bin", { of: "photo", rec: { id: photoId, parentType, parentId, at, block, photos: [photoId] }, deletedAt: Date.now() } as any);
  },

  async restore(binId) {
    const b = get().data.bin[binId] as unknown as BinItem | undefined;
    if (!b) return;
    if (b.of === "photo") {
      const { id: pid, parentType, parentId, at, block } = b.rec || {};
      const line = block || { k: "p", text: pid };
      const parent = parentId ? (get().data[parentType as RecType]?.[parentId] as any) : null;
      if (parent && (parentType === "note" || parentType === "diary")) {
        const blocks = [...(parent.blocks || [])];
        blocks.splice(Math.min(at ?? blocks.length, blocks.length), 0, line);
        await get().put(parentType, { ...parent, blocks });
      } else if (parent && parentType === "card") {
        await get().put("card", { ...parent, photos: Array.from(new Set([...(parent.photos || []), pid])) });
      } else {
        // The note or card is gone too: the photo comes back as its own note.
        await get().put("note", { title: line.au ? "Restored voice note" : "Restored photo", blocks: [line] } as any);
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
    // A picture put back with Undo, or used by another note too, is kept even when it once went to the bin.
    const used = filesInUse(get().data);
    for (const b of items) {
      if (onlyExpired && !binExpired(b)) continue;
      // Photos of a card or note go with it for good.
      const photos: string[] = [...(b.rec?.photos || []), ...filesIn(b.rec?.blocks), ...(b.rec?.cover ? [b.rec.cover] : [])];
      for (const p of photos) if (!used.has(p)) await deletePhoto(p).catch(() => {});
      await get().remove("bin", b.id, { forever: true });
      n++;
    }
    // Earlier versions of a note go when the note itself is gone for good.
    const left = new Set([...Object.keys(get().data.note), ...Object.values(get().data.bin).map((b) => b.rec?.id)]);
    for (const v of Object.values(get().data.notever)) if (!left.has(v.note)) await get().remove("notever", v.id, { forever: true });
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
  const rows = await store.records();
  for (const row of rows) {
    try {
      const rec = C.decryptJson<Rec>(key, row.id, row.blob);
      if (data[rec.type]) data[rec.type][rec.id] = rec;
    } catch {
      // A record that does not decrypt is skipped (and reported by the integrity check in Settings).
    }
  }
  return data;
}

/** Every encrypted file something still shows: notes, diary, cards, entries, covers and backgrounds. */
export function filesInUse(data: Data) {
  const ids = new Set<string>();
  const add = (x: unknown) => { if (typeof x === "string") ids.add(x); };
  for (const r of [...Object.values(data.note), ...Object.values(data.diary)]) { filesIn(r.blocks || []).forEach(add); add(r.cover); add(r.style?.photo); }
  for (const c of Object.values(data.card)) (c.photos || []).forEach?.(add);
  for (const x of Object.values(data.txn)) add(x.photoId);
  for (const s of Object.values(data.settings)) { add(s.noteStyle?.photo); (s.noteBgs || []).forEach?.(add); }
  return ids;
}
/** An id for a file that is about to be saved, known before the write (a voice note cut short by the lock). */
/** An id for a record made before its first save, so two saves can never make two records. */
export const newRecId = () => C.newId();
export const newFileId = () => "p_" + C.newId();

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
/** Store a whole data: address (a drawing with its pen strokes, a voice note) as an encrypted file that syncs like a
 *  photo. With an id it replaces that file. Encrypted before the first await, so locking right after is safe. */
export async function saveFile(dataUrl: string, opts: { id?: string; ink?: unknown } = {}) {
  if (!vaultKey) throw new Error("Vault is locked");
  if (!/^data:(image|audio)\//.test(dataUrl)) throw new Error("Not a picture or sound");
  const id = opts.id || "p_" + C.newId();
  const blob = C.encryptJson(vaultKey, id, { type: "photo", id, dataUrl, ...(opts.ink ? { ink: opts.ink } : {}) });
  photoCache.set(id, dataUrl);
  await store.put({ id, updatedAt: Date.now(), deleted: 0, dirty: 1, blob });
  changed();
  return id;
}
/** The pen strokes of a drawing, or null for a plain photo. */
export async function loadInk(id: string): Promise<unknown> {
  if (!vaultKey) return null;
  const row = await store.get(id);
  if (!row || row.deleted || !vaultKey) return null;
  return C.decryptJson<{ ink?: unknown }>(vaultKey, id, row.blob).ink ?? null;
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
// Editors with unsaved typing (the note editor) register a saver; lock() runs it while the key is still there.
// A saver must call put() synchronously: put encrypts before its first await.
const lockSavers = new Set<() => void>();
export function onBeforeLock(save: () => void) { lockSavers.add(save); return () => { lockSavers.delete(save); }; }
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
  // First run: home currency guessed from the phone's locale (INR when it says nothing). Existing vaults keep theirs.
  await put("settings", { id: SETTINGS_ID, currency: deviceCurrency(), voiceLang: "en-IN", aiMode: "server" });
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
