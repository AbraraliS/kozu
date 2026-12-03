// Encrypted sync with your own Kosh server (a Cloudflare Worker + D1, see worker/).
// Only ciphertext leaves the device. The server sees record ids, change times, sizes and the
// wrapped key info (which needs your password or recovery key to open).
import { db, getMeta, setMeta } from "./db.js";
import { useVault, syncToken, onChange } from "./vault.js";
import * as C from "./crypto.js";

const MAX_BATCH_BYTES = 3_000_000;
let running = null;
let timer = null;

export const defaultServer = () => (typeof location !== "undefined" && location.protocol === "https:" ? location.origin : "");

async function call(url, path, body, token) {
  const res = await fetch(url.replace(/\/$/, "") + path, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Server said ${res.status}`);
  return data;
}

// Turn on sync for this vault on a server (creates the vault there).
export async function enableSync(url, inviteCode) {
  const info = await getMeta("keyinfo");
  const token = await syncToken();
  const tokenHash = await C.sha256B64(C.fromB64(token));
  await call(url, "/api/v1/register", { vaultId: info.vaultId, tokenHash, keyinfo: info, invite: inviteCode || undefined });
  await setMeta("sync", { url, cursor: 0, enabled: true, lastSync: 0 });
  await syncNow();
}

// New device: fetch the wrapped key info, then the user unlocks with their password.
export async function joinVault(url, vaultId) {
  const { keyinfo } = await call(url, `/api/v1/keyinfo/${encodeURIComponent(vaultId)}`);
  if (!keyinfo?.password?.wrapped) throw new Error("No vault with that id on this server.");
  await setMeta("keyinfo", keyinfo);
  await setMeta("sync", { url, cursor: 0, enabled: true, lastSync: 0 });
}

export async function disableSync() {
  const cfg = await getMeta("sync");
  if (cfg) await setMeta("sync", { ...cfg, enabled: false });
}

export function syncNow() {
  running ||= doSync().finally(() => (running = null));
  return running;
}

async function doSync() {
  const cfg = await getMeta("sync");
  if (!cfg?.enabled || !cfg.url || useVault.getState().status !== "open") return null;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return null;
  const token = await syncToken();
  let info = await getMeta("keyinfo");
  let cursor = cfg.cursor || 0;
  let pulledAny = false;

  // Push in batches, pulling as we go.
  const dirty = await db.records.where("dirty").equals(1).toArray();
  const batches = [];
  let cur = [];
  let size = 0;
  for (const r of dirty) {
    const n = r.blob.length + 200;
    if (cur.length && size + n > MAX_BATCH_BYTES) {
      batches.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(r);
    size += n;
  }
  batches.push(cur);

  for (let i = 0; ; i++) {
    const push = (batches[i] || []).map(({ id, updatedAt, deleted, blob }) => ({ id, updatedAt, deleted, blob }));
    const res = await call(cfg.url, "/api/v1/sync", { vaultId: info.vaultId, since: cursor, push, keyinfo: info }, token);
    // Mark pushed rows clean unless they changed again meanwhile.
    for (const p of push) {
      const local = await db.records.get(p.id);
      if (local && local.updatedAt === p.updatedAt) await db.records.update(p.id, { dirty: 0 });
    }
    for (const r of res.records || []) {
      const local = await db.records.get(r.id);
      if (local && local.updatedAt >= r.updatedAt) continue;
      await db.records.put({ id: r.id, updatedAt: r.updatedAt, deleted: r.deleted ? 1 : 0, dirty: 0, blob: r.blob || "" });
      pulledAny = true;
    }
    cursor = res.cursor ?? cursor;
    if (res.keyinfo && (res.keyinfo.changedAt || 0) > (info.changedAt || 0)) {
      // Password or recovery key changed on another device.
      info = res.keyinfo;
      await setMeta("keyinfo", info);
    }
    if (i + 1 >= batches.length && !res.more) break;
  }
  await setMeta("sync", { ...cfg, cursor, lastSync: Date.now() });
  if (pulledAny) await useVault.getState().reload();
  return { pushed: dirty.length, pulled: pulledAny };
}

// Sync a few seconds after each change, when the app comes back, and every 5 minutes.
export function startAutoSync() {
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(() => syncNow().catch(() => {}), 4000);
  };
  const off = onChange(soon);
  const vis = () => document.visibilityState === "visible" && syncNow().catch(() => {});
  document.addEventListener("visibilitychange", vis);
  window.addEventListener("online", soon);
  const iv = setInterval(() => syncNow().catch(() => {}), 5 * 60_000);
  syncNow().catch(() => {});
  return () => {
    off();
    document.removeEventListener("visibilitychange", vis);
    window.removeEventListener("online", soon);
    clearInterval(iv);
    clearTimeout(timer);
  };
}

// Link for another device: server + vault id (not secret on its own; the password is still needed).
export async function linkCode() {
  const cfg = await getMeta("sync");
  const info = await getMeta("keyinfo");
  if (!cfg?.url) return null;
  return `kosh:${cfg.url}#${info.vaultId}`;
}
export function parseLinkCode(text) {
  const m = String(text || "").trim().match(/^kosh:(https?:\/\/[^#\s]+)#([0-9a-f-]{36})$/i);
  return m ? { url: m[1], vaultId: m[2] } : null;
}
