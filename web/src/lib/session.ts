// The open session: vault key, sync token and decrypted records, in this tab's memory. "Stay signed in" (on a
// Kozu server that serves this web app) keeps a sealed copy in localStorage: it opens only with a secret the
// server hands back to this browser's sign-in cookie, so the stored copy alone opens nothing, and removing the
// browser on the phone (or Sign out) ends it. Auto-lock after inactivity, and when the tab sits hidden a while.
import { useSyncExternalStore } from "react";
import * as api from "./api";
import { HERE } from "./api";
import * as C from "@app/crypto";
import { makeShare2, shareLink, shareLink2, type ShareMode } from "./share";
import { kekInWorker } from "./unlock";
import { applyRows, binRecord, emptyData, forgetKept, hiddenOnWeb, isWebBin, ofType, photoUrl, pictureInk, pictureRow, recordOf, rowOf, SETTINGS_ID, shareContent, tombstone, type Data, type NoteFields, type Rec, type Row } from "./records";
import type { Linked } from "./unlock";
import type { Account } from "@app/money";
import type { DiaryRec } from "@app/diary";
import { diaryFields, entryFields, newEntries, pageFields, settingsOf, type EntryFields, type PageFields, type SettingsFields } from "./workspace";

export type View = {
  open: boolean;
  url: string;
  vaultId: string;
  data: Data;
  version: number;
  syncing: boolean;
  lastSync: number;
  error?: string;
  lockedReason?: string;
};

let key: Uint8Array | null = null;
let token = "";
let cursor = 0;
type Pending = { row: Row; base?: number; guard?: string; previous?: Rec };
let queue = new Map<string, Pending>();
let photoCache = new Map<string, string | null>();
let view: View = { open: false, url: "", vaultId: "", data: emptyData(), version: 0, syncing: false, lastSync: 0 };
const subs = new Set<() => void>();
const emit = (patch: Partial<View>) => {
  view = { ...view, ...patch };
  subs.forEach((f) => f());
};

export const getView = () => view;
export function useSession() {
  return useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), getView);
}

// ---------- Auto-lock ----------
export const IDLE_OPTIONS = [5, 10, 30, 60, 0] as const; // 0 = never
const IDLE_KEY = "kozu-web-idle"; // minutes; not a secret
const HIDDEN_MS = 5 * 60_000;
export const idleMinutes = () => {
  const n = Number(globalThis.localStorage?.getItem(IDLE_KEY));
  const raw = globalThis.localStorage?.getItem(IDLE_KEY);
  return raw !== null && raw !== undefined && (IDLE_OPTIONS as readonly number[]).includes(n) ? n : 30;
};
export const setIdleMinutes = (n: number) => globalThis.localStorage?.setItem(IDLE_KEY, String(n));

let lastActive = Date.now();
let hiddenAt = 0;
let timers: ReturnType<typeof setInterval>[] = [];
let soon: ReturnType<typeof setTimeout> | undefined;
const active = () => (lastActive = Date.now());
function onVisibility() {
  if (document.hidden) hiddenAt = Date.now();
  else {
    if (hiddenAt && idleMinutes() && Date.now() - hiddenAt > Math.max(HIDDEN_MS, idleMinutes() * 60_000)) return lock("Locked while away.");
    hiddenAt = 0;
    syncNow();
  }
}
const ACTIVITY = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

// ---------- Stay signed in ----------
const KEEP_KEY = "kozu-web-keep"; // { v, id, vaultId, blob }: sealed with the server-held secret
type Kept = { v: 1; id: string; vaultId: string; blob: string };
const kept = (): Kept | null => {
  try { const k = JSON.parse(globalThis.localStorage?.getItem(KEEP_KEY) || "null"); return k?.v === 1 ? k : null; } catch { return null; }
};
export const isRemembered = () => !!kept();
const browserLabel = () => {
  const ua = navigator.userAgent;
  const b = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${b} on ${os}` : b;
};
async function keep(l: Linked, days: number) {
  const r = await api.remember(l.token, l.vaultId, days, browserLabel());
  const secret = C.fromB64(r.secret.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (r.secret.length % 4)) % 4));
  const blob = C.encryptJson(secret, `web-keep/${r.id}`, { key: C.toB64(l.key), token: l.token });
  secret.fill(0);
  localStorage.setItem(KEEP_KEY, JSON.stringify({ v: 1, id: r.id, vaultId: l.vaultId, blob } satisfies Kept));
}
/** Opens the remembered session, if this browser has one. False when there is none or it was signed out. */
export async function resume(): Promise<boolean> {
  // One tab at a time: the sign-in cookie changes on every use, and an old one used again signs the browser out.
  const locks = (navigator as any).locks;
  return locks?.request ? locks.request("kozu-web-resume", () => resumeNow()) : resumeNow();
}
async function resumeNow(): Promise<boolean> {
  if (view.open) return true;
  const k = kept();
  if (!k || !api.HERE) return false;
  try {
    const r = await api.resume();
    if (r.id !== k.id || r.vaultId !== k.vaultId) throw new Error("mismatch");
    const secret = C.fromB64(r.secret.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (r.secret.length % 4)) % 4));
    const b = C.decryptJson<{ key: string; token: string }>(secret, `web-keep/${k.id}`, k.blob);
    secret.fill(0);
    await open({ url: api.HERE, vaultId: k.vaultId, key: C.fromB64(b.key), token: b.token, info: undefined as any });
    return true;
  } catch (e: any) {
    // Signed out (cookie gone, removed on the phone, expired): forget the sealed copy. A network error keeps it.
    if (e?.status === 401 || e?.status === 403 || e?.message === "mismatch" || e?.name === "VaultError") localStorage.removeItem(KEEP_KEY);
    return false;
  }
}
/** Sign this browser out: the server forgets it and the sealed copy is removed. */
export async function signOut() {
  localStorage.removeItem(KEEP_KEY);
  await api.forget().catch(() => {});
  lock("Signed out on this browser.");
}

export async function open(l: Linked, opts: { keepDays?: number } = {}) {
  running = null;
  key = l.key;
  token = l.token;
  cursor = 0;
  queue = new Map();
  photoCache = new Map();
  forgetKept();
  emit({ open: true, url: l.url, vaultId: l.vaultId, data: emptyData(), version: 0, error: undefined, lockedReason: undefined, lastSync: 0, syncing: false });
  lastActive = Date.now();
  ACTIVITY.forEach((e) => window.addEventListener(e, active, { passive: true }));
  document.addEventListener("visibilitychange", onVisibility);
  timers = [
    setInterval(() => {
      const m = idleMinutes();
      if (m && Date.now() - lastActive > m * 60_000) lock("Locked after a quiet while.");
    }, 10_000),
    // Pull often while the tab is in view, so changes from the phone show up within seconds.
    setInterval(() => !document.hidden && syncNow(), 12_000),
  ];
  await syncNow();
  // Remember only after the first sync worked (the token is good), and only on a Kozu server's own web app.
  if (opts.keepDays && api.HERE && key === l.key && !view.error) await keep(l, opts.keepDays).catch(() => {});
}

export function lock(reason?: string) {
  timers.forEach(clearInterval);
  timers = [];
  clearTimeout(soon);
  ACTIVITY.forEach((e) => window.removeEventListener(e, active));
  document.removeEventListener("visibilitychange", onVisibility);
  key?.fill(0);
  key = null;
  token = "";
  queue = new Map();
  photoCache = new Map();
  forgetKept();
  emit({ open: false, data: emptyData(), version: view.version + 1, syncing: false, lockedReason: reason, error: undefined });
}

export async function lockAfterSync() {
  const activeKey = key;
  if (queue.size) await syncNow();
  if (key === activeKey && key) lock();
}

// ---------- Sync ----------
let running: Promise<void> | null = null;
const WRITE_CONFLICT = "This changed on another device. Reopen it and try again.";

export function syncNow() {
  if (!key) return Promise.resolve();
  if (running) return running;
  const activeKey = key;
  const task = doSync(activeKey).finally(() => { if (running === task) running = null; });
  return running = task;
}

async function doSync(activeKey: Uint8Array) {
  emit({ syncing: true });
  let conflict = false;
  try {
    let more = true;
    for (let guard = 0; guard < 500 && key === activeKey; guard++) {
      // Catch up before pushing, so a form saved offline cannot replace a change already on the server.
      // Drawings are large: a push stays well under the server's 8 MB limit.
      let bytes = 0;
      const push = more ? [] : [...queue.values()].filter((p) => !p.guard || !queue.has(p.guard)).slice(0, 100)
        .filter((p, i) => (bytes += p.row.blob?.length || 0) < 4_000_000 || i === 0);
      const res = await api.sync(view.url, token, { vaultId: view.vaultId, since: cursor, push: push.map((p) => p.row) });
      if (key !== activeKey) return;
      let changed = 0;
      for (const row of res.records || []) {
        const local = queue.get(row.id);
        if (!local || row.updatedAt <= (local.base ?? -1)) {
          if (!local) changed += applyRows(view.data, activeKey, [row]);
          continue;
        }
        const sent = push.find((p) => p.row.id === row.id);
        const matches = (pending?: Pending) => pending && pending.row.updatedAt === row.updatedAt
          && (!!pending.row.deleted === !!row.deleted) && (row.deleted || pending.row.blob === row.blob);
        if (matches(local)) {
          queue.delete(row.id);
          view.data.stamps.set(row.id, row.updatedAt);
        } else if (matches(sent)) {
          local.base = row.updatedAt;
          view.data.stamps.set(row.id, row.updatedAt);
        } else {
          const remote = emptyData();
          applyRows(remote, activeKey, [row]);
          if (!remote.stamps.has(row.id)) continue;
          conflict = true;
          queue.delete(row.id);
          for (const [id, p] of queue) {
            if (p.guard !== row.id) continue;
            queue.delete(id);
            if (p.previous && p.previous.updatedAt === view.data.stamps.get(id)) view.data.recs.set(id, p.previous);
            else view.data.recs.delete(id);
            changed++;
          }
          changed += applyRows(view.data, activeKey, [row]);
          changed++;
        }
      }
      cursor = res.cursor ?? cursor;
      more = res.more;
      if (changed) {
        photoCache.clear();
        emit({ version: view.version + 1 });
      }
      if (!more && !queue.size) break;
      // A successful write may have been replaced in the server response by a concurrent edit.
      if (!more && push.length && push.every((p) => queue.get(p.row.id) === p)) throw new Error("Could not confirm sync. Try again.");
    }
    emit({ syncing: false, lastSync: Date.now(), error: conflict ? WRITE_CONFLICT : undefined });
  } catch (e: any) {
    if (key !== activeKey) return;
    if (e?.status === 401) {
      localStorage.removeItem(KEEP_KEY);
      return lock("The phone turned sync off or changed the vault. Link again.");
    }
    emit({ syncing: false, error: String(e?.message || e) });
  }
}

function write(recs: Rec[], deletes: Row[] = [], guard?: string) {
  if (!key) throw new Error("Locked");
  const rows = [...recs.map((rec) => rowOf(key!, rec)), ...deletes];
  for (const row of rows) {
    const previous = queue.get(row.id)?.previous ?? view.data.recs.get(row.id);
    queue.set(row.id, { row, base: view.data.stamps.get(row.id), previous, guard: row.id === guard ? undefined : guard });
  }
  for (const r of recs) view.data.recs.set(r.id, r);
  for (const row of deletes) view.data.recs.delete(row.id);
  photoCache.clear();
  clearTimeout(soon);
  soon = setTimeout(() => syncNow(), 600);
  emit({ version: view.version + 1 });
}

function current(type: string, id: string, stamp?: number) {
  const rec = view.data.recs.get(id);
  if (!rec || rec.type !== type || hiddenOnWeb(rec) || rec.updatedAt !== stamp) throw new Error(WRITE_CONFLICT);
  return rec;
}

function accountList() { return ofType<Account>(view.data, "account"); }

export function saveEntries(entries: Parameters<typeof newEntries>[1], useRules = false) {
  const recs = newEntries(view.data, entries, useRules);
  if (recs.length) write(recs);
  return recs.filter((rec) => rec.type === "txn");
}

export function saveEntry(fields: EntryFields, original: Rec) {
  const prev = current("txn", original.id, original.updatedAt);
  const rec = recordOf("txn", prev, { ...entryFields(fields, accountList()), source: prev.source });
  write([rec]);
  return rec;
}

export function savePage(fields: PageFields, original?: Rec) {
  const prev = original && current("account", original.id, original.updatedAt);
  const rec = recordOf("account", prev, pageFields(fields));
  write([rec]);
  return rec;
}

export function saveDiary(fields: DiaryRec, original?: Rec) {
  const existing = ofType<Rec>(view.data, "diary").find((rec) => rec.date === fields.date);
  if (existing?.id !== original?.id) throw new Error(WRITE_CONFLICT);
  const prev = original && current("diary", original.id, original.updatedAt);
  const rec = recordOf("diary", prev, diaryFields(fields, accountList()));
  write([rec]);
  return rec;
}

export function saveSettings(fields: SettingsFields, stamp?: number) {
  const prev = settingsOf(view.data);
  if (prev?.updatedAt !== stamp) throw new Error(WRITE_CONFLICT);
  const { categories, hiddenCats, rules, spendingPlans, budgetRollover } = fields;
  const patch = Object.fromEntries(Object.entries({ categories, hiddenCats, rules, spendingPlans, budgetRollover }).filter(([, value]) => value !== undefined));
  const rec = recordOf("settings", prev, patch, Math.max(Date.now(), (view.data.stamps.get(SETTINGS_ID) ?? 0) + 1));
  write([rec]);
  return rec;
}

export function saveNote(id: string | undefined, fields: NoteFields, stamp?: number) {
  const prev = id ? current("note", id, stamp) : undefined;
  const { title, blocks, folder, labels, color, pinned, archived } = fields;
  const rec = recordOf("note", prev, { title, blocks, folder, labels, color, pinned, archived });
  write([rec]);
  return rec;
}

export function deleteRecord(original: Rec) {
  const rec = current(original.type, original.id, original.updatedAt);
  const now = Math.max(Date.now(), rec.updatedAt + 1);
  const bin = binRecord(rec, now);
  write([bin], [tombstone(rec.id, now)], rec.id);
  return () => {
    const stored = view.data.recs.get(bin.id);
    const pending = queue.get(rec.id)?.row;
    if (!isWebBin(stored) || stored?.updatedAt !== now || view.data.recs.has(rec.id)
      || (pending?.updatedAt ?? view.data.stamps.get(rec.id)) !== now) throw new Error(WRITE_CONFLICT);
    const at = Math.max(Date.now(), now + 1);
    write([{ ...rec, updatedAt: at }], [tombstone(bin.id, at)], rec.id);
  };
}

export function deleteNote(id: string, stamp?: number) {
  return deleteRecord(current("note", id, stamp));
}
export function photo(id: string) {
  if (!key) return null;
  if (!photoCache.has(id)) photoCache.set(id, photoUrl(view.data, key, id));
  return photoCache.get(id) || null;
}

/** Save a drawing (new when id is missing); returns its id. */
export function savePicture(id: string | undefined, dataUrl: string, ink: unknown) {
  if (!key) throw new Error("Locked");
  const row = pictureRow(view.data, key, id, dataUrl, ink);
  queue.set(row.id, { row, base: view.data.stamps.get(row.id) });
  view.data.photos.set(row.id, row.blob);
  photoCache.delete(row.id);
  clearTimeout(soon);
  soon = setTimeout(() => syncNow(), 600);
  return row.id;
}
export const inkOf = (id: string) => (key ? pictureInk(view.data, key, id) : null);
/** Something is written here but not on the server yet. */
export const unsent = () => queue.size > 0;

// ---------- Sharing ----------
export const SHARE_TTLS = [
  { label: "1 day", ms: 24 * 3600_000 },
  { label: "7 days", ms: 7 * 24 * 3600_000 },
  { label: "30 days", ms: 30 * 24 * 3600_000 },
];
/** Share a note. Public: key in the link. Private: a password (made for you, or yours). Burn: opens once. */
export async function shareNote(note: Rec, ttl: number, o: { mode: ShareMode; burn: boolean; password?: string } = { mode: "public", burn: false }) {
  if (!key) throw new Error("Locked");
  const payload = shareContent(current("note", note.id, note.updatedAt));
  const activeKey = key;
  const s = await makeShare2(payload, { ...o, kek: kekInWorker });
  if (key !== activeKey) throw new Error("Locked");
  const res = await api.createShare(view.url, token, view.vaultId, s.id, s.blob, ttl, { mode: s.mode, burn: s.burn, salt: s.salt, kdf: s.kdf, claimHash: s.claimHash });
  // Same-origin link when this page is the Kozu server; else the older #/s link form for public shares.
  const here = HERE && view.url.replace(/\/$/, "") === HERE;
  const link = here || o.mode === "private" || o.burn ? shareLink2(view.url, s.id, s.key) : shareLink(location.href, view.url, s.id, s.key!);
  return { link, password: s.password, expiresAt: res.expiresAt };
}
export const myShares = () => api.listShares(view.url, token, view.vaultId);
export const stopShare = (id: string) => api.deleteShare(view.url, token, view.vaultId, id);

export const linkedBrowsers = () => api.linkedBrowsers(view.url, token, view.vaultId);
