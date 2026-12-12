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
import { applyRows, binRecord, emptyData, noteRecord, photoUrl, rowOf, tombstone, type Data, type NoteFields, type Rec, type Row } from "./records";
import type { Linked } from "./unlock";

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
let queue = new Map<string, Row>();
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
  key = l.key;
  token = l.token;
  cursor = 0;
  queue = new Map();
  photoCache = new Map();
  emit({ open: true, url: l.url, vaultId: l.vaultId, data: emptyData(), version: 0, error: undefined, lockedReason: undefined, lastSync: 0 });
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
  if (opts.keepDays && api.HERE && key && !view.error) await keep(l, opts.keepDays).catch(() => {});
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
  emit({ open: false, data: emptyData(), version: view.version + 1, syncing: false, lockedReason: reason, error: undefined });
}

// ---------- Sync ----------
let running: Promise<void> | null = null;
export function syncNow() {
  if (!key) return Promise.resolve();
  running ||= doSync().finally(() => (running = null));
  return running;
}

async function doSync() {
  emit({ syncing: true });
  try {
    for (let guard = 0; guard < 500 && key; guard++) {
      const push = [...queue.values()];
      const res = await api.sync(view.url, token, { vaultId: view.vaultId, since: cursor, push });
      if (!key) return;
      for (const p of push) if (queue.get(p.id) === p) queue.delete(p.id);
      const changed = applyRows(view.data, key, res.records || []);
      cursor = res.cursor ?? cursor;
      if (changed) {
        photoCache.clear();
        emit({ version: view.version + 1 });
      }
      if (!res.more && !queue.size) break;
    }
    emit({ syncing: false, lastSync: Date.now(), error: undefined });
  } catch (e: any) {
    if (e?.status === 401) {
      localStorage.removeItem(KEEP_KEY);
      return lock("The phone turned sync off or changed the vault. Link again.");
    }
    emit({ syncing: false, error: String(e?.message || e) });
  }
}

function queueRows(rows: Row[]) {
  for (const r of rows) {
    queue.set(r.id, r);
    view.data.stamps.set(r.id, r.updatedAt);
  }
  clearTimeout(soon);
  soon = setTimeout(() => syncNow(), 600);
}

// ---------- Notes ----------
export function saveNote(id: string | undefined, fields: NoteFields) {
  if (!key) throw new Error("Locked");
  const prev = id ? view.data.recs.get(id) : undefined;
  const rec = noteRecord(prev, fields);
  view.data.recs.set(rec.id, rec);
  queueRows([rowOf(key, rec)]);
  emit({ version: view.version + 1 });
  return rec;
}

export function deleteNote(id: string) {
  if (!key) throw new Error("Locked");
  const note = view.data.recs.get(id);
  if (!note || note.type !== "note") return;
  const now = Date.now();
  const bin = binRecord(note, now);
  view.data.recs.delete(id);
  queueRows([rowOf(key, bin), tombstone(id, now)]);
  emit({ version: view.version + 1 });
}

export function photo(id: string) {
  if (!key) return null;
  if (!photoCache.has(id)) photoCache.set(id, photoUrl(view.data, key, id));
  return photoCache.get(id) || null;
}

// ---------- Sharing ----------
export const SHARE_TTLS = [
  { label: "1 day", ms: 24 * 3600_000 },
  { label: "7 days", ms: 7 * 24 * 3600_000 },
  { label: "30 days", ms: 30 * 24 * 3600_000 },
];
/** Share a note. Public: key in the link. Private: a password (made for you, or yours). Burn: opens once. */
export async function shareNote(note: Rec, ttl: number, o: { mode: ShareMode; burn: boolean; password?: string } = { mode: "public", burn: false }) {
  if (!key) throw new Error("Locked");
  const s = await makeShare2({ title: note.title, blocks: note.blocks }, { ...o, kek: kekInWorker });
  const res = await api.createShare(view.url, token, view.vaultId, s.id, s.blob, ttl, { mode: s.mode, burn: s.burn, salt: s.salt, kdf: s.kdf, claimHash: s.claimHash });
  // Same-origin link when this page is the Kozu server; else the older #/s link form for public shares.
  const here = HERE && view.url.replace(/\/$/, "") === HERE;
  const link = here || o.mode === "private" || o.burn ? shareLink2(view.url, s.id, s.key) : shareLink(location.href, view.url, s.id, s.key!);
  return { link, password: s.password, expiresAt: res.expiresAt };
}
export const myShares = () => api.listShares(view.url, token, view.vaultId);
export const stopShare = (id: string) => api.deleteShare(view.url, token, view.vaultId, id);
