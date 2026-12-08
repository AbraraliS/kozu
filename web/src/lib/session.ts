// The open session: vault key, sync token and decrypted records, in this tab's memory only. Nothing secret is
// written to localStorage, sessionStorage or IndexedDB; reloading or closing the tab locks. Auto-lock after
// inactivity, and when the tab sits hidden for a while.
import { useSyncExternalStore } from "react";
import * as api from "./api";
import { makeShare } from "./share";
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
export const IDLE_OPTIONS = [5, 10, 30] as const;
const IDLE_KEY = "kozu-web-idle"; // minutes; not a secret
const HIDDEN_MS = 5 * 60_000;
export const idleMinutes = () => {
  const n = Number(globalThis.localStorage?.getItem(IDLE_KEY));
  return (IDLE_OPTIONS as readonly number[]).includes(n) ? n : 10;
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
    if (hiddenAt && Date.now() - hiddenAt > HIDDEN_MS) return lock("Locked while away.");
    hiddenAt = 0;
    syncNow();
  }
}
const ACTIVITY = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

export async function open(l: Linked) {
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
      if (Date.now() - lastActive > idleMinutes() * 60_000) lock("Locked after a quiet while.");
    }, 10_000),
    // Pull often while the tab is in view, so changes from the phone show up within seconds.
    setInterval(() => !document.hidden && syncNow(), 12_000),
  ];
  await syncNow();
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
    if (e?.status === 401) return lock("The phone turned sync off or changed the vault. Link again.");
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
export async function shareNote(note: Rec, ttl: number) {
  if (!key) throw new Error("Locked");
  const s = makeShare({ title: note.title, blocks: note.blocks });
  const res = await api.createShare(view.url, token, view.vaultId, s.id, s.blob, ttl);
  return { ...s, expiresAt: res.expiresAt };
}
export const myShares = () => api.listShares(view.url, token, view.vaultId);
export const stopShare = (id: string) => api.deleteShare(view.url, token, view.vaultId, id);
