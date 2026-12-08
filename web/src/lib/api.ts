// Calls to the person's own Kozu sync server (worker/). Only ciphertext, hashes and the sync token go over it.
export class ApiError extends Error {
  status: number;
  needCode: boolean;
  constructor(message: string, status = 0, needCode = false) {
    super(message);
    this.status = status;
    this.needCode = needCode;
  }
}

type Opts = { method?: string; body?: unknown; token?: string; headers?: Record<string, string> };

async function call<T = any>(url: string, path: string, o: Opts = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url.replace(/\/$/, "") + path, {
      method: o.method || (o.body ? "POST" : "GET"),
      headers: { ...(o.body ? { "content-type": "application/json" } : {}), ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...(o.headers || {}) },
      body: o.body ? JSON.stringify(o.body) : undefined,
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  } catch {
    throw new ApiError("Can't reach your sync server. Check the connection, and that the server allows this site (ALLOWED_ORIGINS).");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || `Server said ${res.status}`, res.status, data.need === "code");
  return data as T;
}

export type KeyInfo = {
  v: 1;
  vaultId: string;
  password: { salt: string; kdf: any; wrapped: string; bound?: boolean };
  recovery: unknown;
  syncToken: string;
  createdAt: number;
  changedAt?: number;
  totp?: string;
  mac?: string;
};

/** The wrapped key info, like a new phone asks for it: with the join secret from the link code, and the
 *  authenticator code when 2FA is on. */
export const getKeyinfo = (url: string, vaultId: string, join: string, code?: string) =>
  call<{ keyinfo: KeyInfo }>(url, `/api/v1/keyinfo/${encodeURIComponent(vaultId)}`, { headers: { "x-join": join, ...(code ? { "x-otp": code.replace(/\s/g, "") } : {}) } });

export type SyncRes = { cursor: number; more: boolean; records: { id: string; updatedAt: number; deleted: number; blob: string }[]; keyinfo?: KeyInfo };
export const sync = (url: string, token: string, body: { vaultId: string; since: number; push: unknown[] }) => call<SyncRes>(url, "/api/v1/sync", { body, token });

export const createShare = (url: string, token: string, vaultId: string, id: string, blob: string, ttl: number) =>
  call<{ id: string; expiresAt: number }>(url, "/api/v1/share", { body: { vaultId, id, blob, ttl }, token });
export const listShares = (url: string, token: string, vaultId: string) =>
  call<{ shares: { id: string; createdAt: number; expiresAt: number }[]; off?: boolean }>(url, "/api/v1/shares", { body: { vaultId }, token });
export const deleteShare = (url: string, token: string, vaultId: string, id: string) =>
  call(url, `/api/v1/share/${encodeURIComponent(id)}?vault=${encodeURIComponent(vaultId)}`, { method: "DELETE", token });
export const getShare = (url: string, id: string) => call<{ blob: string; expiresAt: number }>(url, `/api/v1/share/${encodeURIComponent(id)}`);
