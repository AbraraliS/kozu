// End-to-end encrypted sync with your own Kozu server (Cloudflare Worker + D1, see ../../worker).
// Only ciphertext leaves the phone. Same protocol as the first version of Kozu.
import * as C from "./crypto";
import { makeShare2, shareLink2, type ShareMode } from "./share";
import { getStore, getVaultKey, keyInfo, keyInfoForServer, phoneOnlyIds, serverForm, syncTokenB64, useVault, KeyInfo } from "./vault";

export const DEFAULT_SERVER = "https://k.kozuapp.workers.dev";
/** Earlier addresses of the default server; a phone on one moves to DEFAULT_SERVER by itself (same data). */
export const MOVED_SERVERS = ["https://kosh.crizatech.workers.dev"];
const MAX_BATCH_BYTES = 3_000_000;
let running: Promise<any> | null = null;

export type SyncCfg = { url: string; cursor: number; enabled: boolean; lastSync: number; error?: string };

async function call(url: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) {
  const res = await fetch(url.replace(/\/$/, "") + path, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new C.VaultError(data.need === "code" ? "need_code" : "server", data.error || `Server said ${res.status}`);
  return data;
}

/** What the server needs to guard this vault: the join secret's hash (link codes), a reset proof only a vault-key
 *  holder can make, and the 2FA key so it can check codes before giving key info to a new phone. */
async function pushSecurity(url: string, token: string) {
  const key = getVaultKey();
  const info = await keyInfo();
  if (!key || !info) return;
  const totp = info.totp ? C.decryptJson<{ secret: string }>(key, "totp", info.totp).secret : null;
  const body = { vaultId: info.vaultId, joinHash: C.sha256B64(new TextEncoder().encode(C.vaultDerived(key, "join"))), resetProof: C.vaultDerived(key, "2fa-reset"), totp };
  const sent = C.sha256B64(new TextEncoder().encode(JSON.stringify([url, body])));
  if ((await getStore().getMeta<string>("security-sent")) === sent) return;
  await call(url, "/api/v1/secure", body, token);
  await getStore().setMeta("security-sent", sent);
}

export async function syncConfig() {
  const cfg = await getStore().getMeta<SyncCfg>("sync");
  // The default server moved (2026-12): its data was copied, so the phone just switches address.
  if (cfg?.url && MOVED_SERVERS.includes(cfg.url.replace(/\/$/, ""))) {
    const moved = { ...cfg, url: DEFAULT_SERVER, error: undefined };
    await getStore().setMeta("sync", moved);
    return moved;
  }
  return cfg;
}

export async function enableSync(url: string, invite?: string) {
  const info = (await keyInfo())!;
  const token = await syncTokenB64();
  await call(url, "/api/v1/register", { vaultId: info.vaultId, tokenHash: C.sha256B64(C.fromB64(token)), keyinfo: await keyInfoForServer(), invite: invite || undefined });
  await getStore().setMeta("sync", { url, cursor: 0, enabled: true, lastSync: 0 });
  return syncNow();
}

/** New phone: fetch the wrapped key info; the user then unlocks with the password. With 2FA on, the server asks
 *  for the authenticator code first (error code "need_code"). */
export async function joinVault(url: string, vaultId: string, join?: string, code?: string) {
  if (!join) throw new Error("This link code is from an older Kozu. Make a new one on the other phone (Settings › Sync).");
  const { keyinfo } = await call(url, `/api/v1/keyinfo/${encodeURIComponent(vaultId)}`, undefined, undefined, { "x-join": join, ...(code ? { "x-otp": code.replace(/\s/g, "") } : {}) });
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
    await pushSecurity(cfg.url, token);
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
      const res = await call(cfg.url, "/api/v1/sync", { vaultId: info.vaultId, since: cursor, push, keyinfo: await keyInfoForServer(), forget: i === 0 ? [...local] : undefined }, token);
      for (const p of push) await store.markClean(p.id, p.updatedAt);
      const incoming = [];
      for (const r of res.records || []) {
        if (local.has(r.id)) continue;
        const mine = await store.get(r.id);
        if (mine && mine.updatedAt >= r.updatedAt) continue;
        // The server is not trusted: a record must open with our key under its own id, and its sealed date must
        // be the date the server claims, so an old copy cannot be passed off as newer.
        if (!r.deleted && !sealedAt(r.id, r.blob, mine ? r.updatedAt : undefined)) continue;
        incoming.push({ id: r.id, updatedAt: r.updatedAt, deleted: r.deleted ? 1 : 0, dirty: 0, blob: r.blob || "" } as const);
      }
      if (incoming.length) await store.putMany(incoming as any);
      pulled += incoming.length;
      cursor = res.cursor ?? cursor;
      // Newer key info (a password changed on another phone) is taken only with a valid seal: the server cannot
      // make one, so it cannot swap the wrapped keys to lock this vault.
      const key = getVaultKey();
      if (res.keyinfo && (res.keyinfo.changedAt || 0) > (info.changedAt || 0) && key && C.keyinfoOk(key, res.keyinfo) && res.keyinfo.vaultId === info.vaultId) {
        const remote = res.keyinfo as KeyInfo;
        // Same password as ours (only 2FA or the recovery key changed elsewhere): keep this phone's bound copy.
        const ours = serverForm(key, info);
        info = JSON.stringify(remote.password) === JSON.stringify(ours.password) ? { ...remote, password: info.password, portable: info.portable } : remote;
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

/** `at`: the date the server claims, checked when this phone has a copy that an old one could replace. */
function sealedAt(id: string, blob: string, at?: number) {
  const key = getVaultKey();
  if (!key) return false;
  try {
    const rec = C.decryptJson<any>(key, id, blob);
    return rec?.id === id && (at == null || rec.updatedAt == null || Math.abs(Number(rec.updatedAt) - at) < 1000 || id.startsWith("p_"));
  } catch {
    return false;
  }
}

/** Link code for a new phone: server, vault id and a join secret made from the vault key. It lets the holder
 *  ask for the wrapped key info, nothing else (it cannot read, change or delete synced data), and with 2FA on
 *  the server also wants the authenticator code. Show it only to yourself. */
export async function linkCode() {
  const cfg = await syncConfig();
  const info = await keyInfo();
  const key = getVaultKey();
  if (!cfg?.url || !info || !key) return null;
  return `kosh:${cfg.url}#${info.vaultId}.${C.vaultDerived(key, "join")}`;
}
export function parseLinkCode(text: string) {
  const m = String(text || "").trim().match(/^kosh:(https?:\/\/[^#\s]+)#([0-9a-f-]{36})(?:\.([A-Za-z0-9_-]{43}))?$/i);
  return m ? { url: m[1], vaultId: m[2], join: m[3] || undefined } : null;
}

// ---------- Browsers (the Kozu web app on your server) ----------

/** A QR from the web app: kozu-pair:<server>#<slot id>.<key>. */
export function parsePairCode(text: string) {
  const m = String(text || "").trim().match(/^kozu-pair:(https:\/\/[^#\s/]+)#([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/);
  return m ? { origin: m[1], id: m[2], key: m[3] } : null;
}
const originOf = (url: string) => { try { return new URL(url).origin; } catch { return ""; } };

/** Link a browser that shows a Kozu QR. Only a QR from this phone's own sync server is accepted, so a look-alike
 *  site cannot receive the vault. The bundle is sealed with the QR's key, which the server never sees. */
export async function linkBrowser(qr: string) {
  const p = parsePairCode(qr);
  if (!p) throw new C.VaultError("server", "That is not a Kozu web code.");
  const cfg = await syncConfig();
  if (!cfg?.enabled || !cfg.url) throw new C.VaultError("server", "Turn on sync first.");
  if (originOf(cfg.url) !== p.origin) throw new C.VaultError("server", `This code is from ${p.origin.replace(/^https:\/\//, "")}, not your server. Not linked.`);
  const key = getVaultKey();
  const info = await keyInfo();
  if (!key || !info) throw new C.VaultError("server", "Unlock Kozu first.");
  const token = await syncTokenB64();
  const k = C.fromB64url(p.key);
  const blob = C.encryptJson(k, `pair/${p.id}`, { vaultId: info.vaultId, token, key: C.toB64(key) });
  k.fill(0);
  await call(cfg.url, `/api/v1/pair/${p.id}`, { vaultId: info.vaultId, blob }, token);
}

/** The 6-digit login code (two-step login), so an authenticator app is optional. Null when two-step is off. */
export async function loginCode() {
  const key = getVaultKey();
  const info = await keyInfo();
  if (!key || !info?.totp) return null;
  return C.totp(C.decryptJson<{ secret: string }>(key, "totp", info.totp).secret);
}

/** The note links you made that still work. `off`: this server cannot share. */
export type SharedLink = { id: string; createdAt: number; expiresAt: number; mode?: string; burn?: boolean };
export async function sharedLinks(): Promise<{ shares: SharedLink[]; off?: boolean }> {
  const cfg = await syncConfig();
  const info = await keyInfo();
  if (!cfg?.enabled || !cfg.url || !info) return { shares: [], off: true };
  const r = await call(cfg.url, "/api/v1/shares", { vaultId: info.vaultId }, await syncTokenB64());
  return { shares: r.shares || [], off: r.off };
}
/** The link stops opening at once; its encrypted copy is deleted from the server. */
export async function stopSharedLink(id: string) {
  const cfg = await syncConfig();
  const info = await keyInfo();
  if (!cfg?.enabled || !cfg.url || !info) return;
  const res = await fetch(`${cfg.url.replace(/\/$/, "")}/api/v1/share/${encodeURIComponent(id)}?vault=${encodeURIComponent(info.vaultId)}`, { method: "DELETE", headers: { authorization: `Bearer ${await syncTokenB64()}` } });
  if (!res.ok) throw new C.VaultError("server", "Could not stop it. Try again.");
}

export type Browser = { id: string; label: string; createdAt: number; lastSeen: number; expiresAt: number };
export async function browsers(): Promise<Browser[]> {
  const cfg = await syncConfig();
  const info = await keyInfo();
  if (!cfg?.enabled || !info) return [];
  const r = await call(cfg.url, "/api/v1/web/devices", { vaultId: info.vaultId }, await syncTokenB64());
  return r.devices || [];
}
export async function removeBrowser(id: string | "all") {
  const cfg = await syncConfig();
  const info = await keyInfo();
  if (!cfg?.enabled || !info) return;
  const res = await fetch(`${cfg.url.replace(/\/$/, "")}/api/v1/web/devices/${encodeURIComponent(id)}?vault=${encodeURIComponent(info.vaultId)}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${await syncTokenB64()}` },
  });
  if (!res.ok) throw new C.VaultError("server", "Could not remove it. Try again.");
}

// ---------- Share a note as a link (same links as the web app; lib/share.ts) ----------
export type ShareOpts = { mode: ShareMode; burn: boolean; password?: string; ttl: number };
/** Encrypts on the phone; the server gets ciphertext only (and, for password/once links, a claim token's hash). */
export async function shareNoteLink(note: { title?: string; blocks?: any[] }, o: ShareOpts) {
  const cfg = await syncConfig();
  const info = await keyInfo();
  if (!cfg?.enabled || !cfg.url || !info) throw new C.VaultError("server", "Turn on sync to share links.");
  const s = await makeShare2(note, { mode: o.mode, burn: o.burn, password: o.password });
  const r = await call(cfg.url, "/api/v1/share", { vaultId: info.vaultId, id: s.id, blob: s.blob, ttl: o.ttl, mode: s.mode, burn: s.burn, salt: s.salt, kdf: s.kdf, claimHash: s.claimHash }, await syncTokenB64());
  return { link: shareLink2(cfg.url, s.id, s.key), password: s.password, expiresAt: r.expiresAt as number };
}
