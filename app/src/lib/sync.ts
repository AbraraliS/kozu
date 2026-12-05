// End-to-end encrypted sync with your own Kozu server (Cloudflare Worker + D1, see ../../worker).
// Only ciphertext leaves the phone. Same protocol as the first version of Kozu.
import * as C from "./crypto";
import { getStore, keyInfo, onChange, phoneOnlyIds, syncTokenB64, useVault, KeyInfo } from "./vault";

export const DEFAULT_SERVER = "https://kosh.crizatech.workers.dev";
const MAX_BATCH_BYTES = 3_000_000;
let running: Promise<any> | null = null;

export type SyncCfg = { url: string; cursor: number; enabled: boolean; lastSync: number; error?: string };

async function call(url: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(url.replace(/\/$/, "") + path, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Server said ${res.status}`);
  return data;
}

export const syncConfig = () => getStore().getMeta<SyncCfg>("sync");

export async function enableSync(url: string, invite?: string) {
  const info = (await keyInfo())!;
  const token = await syncTokenB64();
  await call(url, "/api/v1/register", { vaultId: info.vaultId, tokenHash: C.sha256B64(C.fromB64(token)), keyinfo: info, invite: invite || undefined });
  await getStore().setMeta("sync", { url, cursor: 0, enabled: true, lastSync: 0 });
  return syncNow();
}

/** New phone: fetch the wrapped key info; the user then unlocks with the password. */
export async function joinVault(url: string, vaultId: string) {
  const { keyinfo } = await call(url, `/api/v1/keyinfo/${encodeURIComponent(vaultId)}`);
  if (!keyinfo?.password?.wrapped) throw new Error("No vault with that id on this server.");
  await getStore().setMeta("keyinfo", keyinfo);
  await getStore().setMeta("sync", { url, cursor: 0, enabled: true, lastSync: 0 });
}

export async function disableSync() {
  const cfg = await syncConfig();
  if (cfg) await getStore().setMeta("sync", { ...cfg, enabled: false });
}

export function syncNow() {
  running ||= doSync().finally(() => (running = null));
  return running;
}

async function doSync() {
  const store = getStore();
  const cfg = await syncConfig();
  if (!cfg?.enabled || !cfg.url || useVault.getState().status !== "open") return null;
  const token = await syncTokenB64();
  let info = (await keyInfo())!;
  let cursor = cfg.cursor || 0;
  let pulled = 0;
  try {
    // Wallet and password rows never go up (they are written clean); an old row that slipped through is not sent.
    const local = new Set(phoneOnlyIds());
    const dirty = (await store.dirty()).filter((r) => !local.has(r.id));
    const batches: typeof dirty[] = [];
    let cur: typeof dirty = [];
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
      // `forget`: the server deletes its copy of these rows, if an earlier version of Kozu sent them.
      const res = await call(cfg.url, "/api/v1/sync", { vaultId: info.vaultId, since: cursor, push, keyinfo: info, forget: i === 0 ? [...local] : undefined }, token);
      for (const p of push) await store.markClean(p.id, p.updatedAt);
      const incoming = [];
      for (const r of res.records || []) {
        if (local.has(r.id)) continue;
        const mine = await store.get(r.id);
        if (mine && mine.updatedAt >= r.updatedAt) continue;
        incoming.push({ id: r.id, updatedAt: r.updatedAt, deleted: r.deleted ? 1 : 0, dirty: 0, blob: r.blob || "" } as const);
      }
      if (incoming.length) await store.putMany(incoming as any);
      pulled += incoming.length;
      cursor = res.cursor ?? cursor;
      if (res.keyinfo && (res.keyinfo.changedAt || 0) > (info.changedAt || 0)) {
        info = res.keyinfo as KeyInfo;
        await store.setMeta("keyinfo", info);
      }
      if (i + 1 >= batches.length && !res.more) break;
    }
    await store.setMeta("sync", { ...cfg, cursor, lastSync: Date.now(), error: undefined });
    if (pulled) await useVault.getState().reload();
    return { pushed: dirty.length, pulled };
  } catch (e: any) {
    await store.setMeta("sync", { ...cfg, error: String(e?.message || e) });
    throw e;
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
export function startAutoSync() {
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(() => syncNow().catch(() => {}), 4000);
  };
  const off = onChange(soon);
  const iv = setInterval(() => syncNow().catch(() => {}), 5 * 60_000);
  syncNow().catch(() => {});
  return () => {
    off();
    clearInterval(iv);
    clearTimeout(timer);
  };
}

export async function linkCode() {
  const cfg = await syncConfig();
  const info = await keyInfo();
  if (!cfg?.url || !info) return null;
  return `kosh:${cfg.url}#${info.vaultId}`;
}
export function parseLinkCode(text: string) {
  const m = String(text || "").trim().match(/^kosh:(https?:\/\/[^#\s]+)#([0-9a-f-]{36})$/i);
  return m ? { url: m[1], vaultId: m[2] } : null;
}
