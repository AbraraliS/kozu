// Kosh sync server: a Cloudflare Worker with D1. It stores encrypted records and never sees a key.
import { Hono } from "hono";

const app = new Hono();
const MAX_BODY = 8_000_000;
const PAGE = 400;
const ID_RE = /^[0-9a-f-]{36}$/i;
const REC_RE = /^(p_)?[0-9a-f-]{36}$/i;

const json = (c, status, body) => c.json(body, status, { "cache-control": "no-store", "x-content-type-options": "nosniff" });

// Per-address limits (Cloudflare rate limiting bindings, see wrangler.jsonc): slows anyone hammering the API.
async function limited(c, binding) {
  const lim = c.env[binding];
  if (!lim) return false;
  const ip = c.req.header("cf-connecting-ip") || "unknown";
  const { success } = await lim.limit({ key: ip });
  return !success;
}

async function sha256B64(text) {
  const bin = Uint8Array.from(atob(text), (ch) => ch.charCodeAt(0));
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bin));
  return btoa(String.fromCharCode(...d));
}

function sameText(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Size is checked on the bytes actually read too: a chunked body has no content-length to trust.
async function readBody(c) {
  const len = Number(c.req.header("content-length") || 0);
  if (len > MAX_BODY) throw Object.assign(new Error("Too large"), { status: 413 });
  const text = await c.req.text();
  if (text.length > MAX_BODY) throw Object.assign(new Error("Too large"), { status: 413 });
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw Object.assign(new Error("Bad request"), { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw Object.assign(new Error("Bad request"), { status: 400 });
  return body;
}

// Compares two secrets without leaking their length or where they differ (both are hashed first).
async function sameSecret(a, b) {
  return sameText(await textHash(String(a)), await textHash(String(b)));
}

function checkKeyinfo(k) {
  return k && typeof k === "object" && k.password?.wrapped && k.password?.salt && k.recovery?.wrapped && typeof k.syncToken === "string" && JSON.stringify(k).length < 8000;
}

async function auth(c, vaultId) {
  const header = c.req.header("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token || !ID_RE.test(vaultId || "")) return null;
  const row = await c.env.DB.prepare("SELECT * FROM vaults WHERE id = ?").bind(vaultId).first();
  if (!row) return null;
  let hash;
  try {
    hash = await sha256B64(token);
  } catch {
    return null;
  }
  return sameText(hash, row.token_hash) ? row : null;
}

// CORS for the Kozu web app (web/): off unless ALLOWED_ORIGINS lists the web app's address(es), comma-separated,
// e.g. "https://kozu.example.com". The phone app does not need it. Only listed origins get CORS headers.
function allowedOrigin(c) {
  const origin = c.req.header("origin") || "";
  const list = String(c.env?.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
  return origin && list.includes(origin) ? origin : null;
}
app.use("/api/*", async (c, next) => {
  const origin = allowedOrigin(c);
  if (c.req.method === "OPTIONS") {
    if (!origin) return c.body(null, 204);
    return c.body(null, 204, {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "GET, POST, DELETE",
      "access-control-allow-headers": "content-type, authorization, x-join, x-otp",
      "access-control-max-age": "600",
      vary: "Origin",
    });
  }
  await next();
  if (origin) {
    c.res.headers.set("access-control-allow-origin", origin);
    c.res.headers.append("vary", "Origin");
  }
});

app.use("/api/*", async (c, next) => {
  if (await limited(c, "API_LIMIT")) return json(c, 429, { error: "Too many requests. Try again in a minute." });
  await next();
});

app.onError((err, c) => json(c, err.status || 500, { error: err.status ? err.message : "Server error" }));

app.get("/api/v1/health", (c) => json(c, 200, { ok: true, app: "kosh", version: 1 }));

// Create a vault on this server. If INVITE_CODE is set, only people who know it can.
app.post("/api/v1/register", async (c) => {
  if (await limited(c, "REGISTER_LIMIT")) return json(c, 429, { error: "Too many requests. Try again later." });
  const { vaultId, tokenHash, keyinfo, invite } = await readBody(c);
  if (c.env.INVITE_CODE && !(await sameSecret(invite || "", c.env.INVITE_CODE))) return json(c, 403, { error: "This server needs an invite code." });
  if (!ID_RE.test(vaultId || "") || typeof tokenHash !== "string" || tokenHash.length !== 44 || !checkKeyinfo(keyinfo) || keyinfo.vaultId !== vaultId) {
    return json(c, 400, { error: "Bad request" });
  }
  const existing = await c.env.DB.prepare("SELECT token_hash FROM vaults WHERE id = ?").bind(vaultId).first();
  if (existing) {
    // Re-enabling sync from the same vault is fine; anything else is refused.
    if (!sameText(existing.token_hash, tokenHash)) return json(c, 409, { error: "That vault id is taken." });
    return json(c, 200, { ok: true });
  }
  await c.env.DB.prepare("INSERT INTO vaults (id, token_hash, keyinfo, keyinfo_changed, seq, created_at) VALUES (?, ?, ?, ?, 0, ?)")
    .bind(vaultId, tokenHash, JSON.stringify(keyinfo), keyinfo.changedAt || 0, Date.now())
    .run();
  return json(c, 200, { ok: true });
});

// ---------- 2FA (TOTP, RFC 6238: SHA-1, 30 s, 6 digits) ----------
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function fromBase32(text) {
  let bits = 0, value = 0;
  const out = [];
  for (const ch of String(text).toUpperCase().replace(/[\s=]/g, "")) {
    const i = B32.indexOf(ch);
    if (i < 0) return null;
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}
async function totpAt(secret, step) {
  const key = await crypto.subtle.importKey("raw", fromBase32(secret), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const msg = new Uint8Array(8);
  let c = step;
  for (let i = 7; i >= 0; i--) { msg[i] = c & 255; c = Math.floor(c / 256); }
  const h = new Uint8Array(await crypto.subtle.sign("HMAC", key, msg));
  const o = h[h.length - 1] & 15;
  const bin = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(bin % 1e6).padStart(6, "0");
}
/** The step a code matches (one step of drift either way), or -1. A step already used is refused. */
async function codeStep(secret, code, lastStep) {
  if (!/^\d{6}$/.test(String(code || ""))) return -1;
  const now = Math.floor(Date.now() / 30000);
  for (const s of [now - 1, now, now + 1]) if (s > (lastStep || 0) && sameText(await totpAt(secret, s), code)) return s;
  return -1;
}

const textHash = async (t) => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))));

// What guards a vault, set by a phone that holds the vault key: the join secret's hash (link codes), a reset proof
// only a vault-key holder can make (first one sticks; later changes must match it), and the 2FA key.
app.post("/api/v1/secure", async (c) => {
  const body = await readBody(c);
  const vault = await auth(c, body.vaultId);
  if (!vault) return json(c, 401, { error: "Not signed in to this vault." });
  if (typeof body.joinHash !== "string" || body.joinHash.length !== 44 || typeof body.resetProof !== "string" || body.resetProof.length < 40) return json(c, 400, { error: "Bad request" });
  const proof = await textHash(body.resetProof);
  if (vault.reset_hash && !sameText(proof, vault.reset_hash)) return json(c, 403, { error: "Not allowed." });
  const secret = body.totp == null ? null : String(body.totp);
  if (secret !== null && (!/^[A-Z2-7]{16,64}$/.test(secret))) return json(c, 400, { error: "Bad 2FA key" });
  const old = vault.totp ? JSON.parse(vault.totp) : null;
  const totp = secret ? JSON.stringify(old?.s === secret ? old : { s: secret, last: 0, fails: 0, until: 0 }) : null;
  await c.env.DB.prepare("UPDATE vaults SET join_hash = ?, reset_hash = ?, totp = ? WHERE id = ?").bind(body.joinHash, proof, totp, vault.id).run();
  return json(c, 200, { ok: true });
});

// The wrapped key info, for a new phone to unlock with the password. Only with the join secret from a link code
// (or the sync token), and with 2FA on, only with the current authenticator code: 5 wrong codes lock it 15 min.
app.get("/api/v1/keyinfo/:id", async (c) => {
  const id = c.req.param("id");
  if (!ID_RE.test(id)) return json(c, 404, { error: "Not found" });
  let vault = await auth(c, id);
  if (!vault) {
    const join = c.req.header("x-join") || "";
    const row = join ? await c.env.DB.prepare("SELECT * FROM vaults WHERE id = ?").bind(id).first() : null;
    if (row?.join_hash && sameText(await textHash(join), row.join_hash)) vault = row;
  }
  if (!vault) return json(c, 404, { error: "Not found" });
  if (vault.totp) {
    const t = JSON.parse(vault.totp);
    if (t.until > Date.now()) return json(c, 429, { error: "Too many wrong codes. Try again in 15 minutes." });
    const code = c.req.header("x-otp");
    if (!code) return json(c, 401, { error: "Two-step login is on. Enter the code from your authenticator.", need: "code" });
    const step = await codeStep(t.s, code, t.last);
    // Both updates are single atomic statements on the stored value, not a write-back of what this request
    // read: many requests at once can neither skip the count of wrong codes nor use one code twice.
    if (step < 0) {
      const row = await c.env.DB.prepare(
        "UPDATE vaults SET totp = json_set(totp, '$.fails', COALESCE(json_extract(totp, '$.fails'), 0) + 1) WHERE id = ? AND totp IS NOT NULL RETURNING totp",
      ).bind(vault.id).first();
      const now = row?.totp ? JSON.parse(row.totp) : null;
      if (now && now.fails >= 5) {
        await c.env.DB.prepare("UPDATE vaults SET totp = json_set(totp, '$.fails', 0, '$.until', ?) WHERE id = ? AND totp IS NOT NULL")
          .bind(Date.now() + 15 * 60_000, vault.id).run();
      }
      return json(c, 401, { error: "That code is not right.", need: "code" });
    }
    const used = await c.env.DB.prepare(
      "UPDATE vaults SET totp = json_set(totp, '$.last', ?, '$.fails', 0) WHERE id = ? AND totp IS NOT NULL AND COALESCE(json_extract(totp, '$.last'), 0) < ? AND COALESCE(json_extract(totp, '$.until'), 0) <= ? RETURNING id",
    ).bind(step, vault.id, step, Date.now()).first();
    if (!used) return json(c, 401, { error: "That code is not right.", need: "code" });
  }
  return json(c, 200, { keyinfo: JSON.parse(vault.keyinfo) });
});

app.post("/api/v1/sync", async (c) => {
  const body = await readBody(c);
  const vault = await auth(c, body.vaultId);
  if (!vault) return json(c, 401, { error: "Not signed in to this vault." });
  const since = Math.max(0, Number(body.since) || 0);
  const push = Array.isArray(body.push) ? body.push : [];
  const DB = c.env.DB;

  const stmts = [];
  if (body.keyinfo && checkKeyinfo(body.keyinfo) && (body.keyinfo.changedAt || 0) > vault.keyinfo_changed) {
    stmts.push(DB.prepare("UPDATE vaults SET keyinfo = ?, keyinfo_changed = ? WHERE id = ?").bind(JSON.stringify(body.keyinfo), body.keyinfo.changedAt, vault.id));
  }
  const valid = push.filter((r) => REC_RE.test(r?.id || "") && Number.isFinite(r.updatedAt) && typeof (r.blob ?? "") === "string");
  if (valid.length) {
    const top = await DB.prepare("UPDATE vaults SET seq = seq + ? WHERE id = ? RETURNING seq").bind(valid.length, vault.id).first();
    const base = top.seq - valid.length;
    valid.forEach((r, i) => {
      stmts.push(
        DB.prepare(
          `INSERT INTO records (vault_id, id, seq, updated_at, deleted, blob) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (vault_id, id) DO UPDATE SET seq = excluded.seq, updated_at = excluded.updated_at, deleted = excluded.deleted, blob = excluded.blob
           WHERE excluded.updated_at > records.updated_at`,
        ).bind(vault.id, r.id, base + i + 1, Math.floor(r.updatedAt), r.deleted ? 1 : 0, r.deleted ? "" : (r.blob ?? "")),
      );
    });
  }
  // Rows the app keeps on the phone only (wallet, passwords, their photos): delete any copy an older app sent.
  // No tombstone is made, so no other device is told to delete them.
  const forget = Array.isArray(body.forget) ? body.forget.filter((id) => typeof id === "string" && REC_RE.test(id)).slice(0, 20000) : [];
  for (let i = 0; i < forget.length; i += 90) {
    const part = forget.slice(i, i + 90);
    stmts.push(DB.prepare(`DELETE FROM records WHERE vault_id = ? AND id IN (${part.map(() => "?").join(",")})`).bind(vault.id, ...part));
  }
  if (stmts.length) await DB.batch(stmts);

  const { results } = await DB.prepare("SELECT id, seq, updated_at AS updatedAt, deleted, blob FROM records WHERE vault_id = ? AND seq > ? ORDER BY seq LIMIT ?")
    .bind(vault.id, since, PAGE)
    .all();
  const cursor = results.length ? results[results.length - 1].seq : since;
  const fresh = await DB.prepare("SELECT keyinfo, keyinfo_changed FROM vaults WHERE id = ?").bind(vault.id).first();
  return json(c, 200, {
    cursor,
    more: results.length === PAGE,
    records: results.map(({ seq, ...r }) => r),
    keyinfo: JSON.parse(fresh.keyinfo),
  });
});

// Delete the vault and everything in it from this server (the device keeps its copy).
app.post("/api/v1/delete", async (c) => {
  const body = await readBody(c);
  const vault = await auth(c, body.vaultId);
  if (!vault) return json(c, 401, { error: "Not signed in to this vault." });
  await c.env.DB.batch([c.env.DB.prepare("DELETE FROM records WHERE vault_id = ?").bind(vault.id), c.env.DB.prepare("DELETE FROM vaults WHERE id = ?").bind(vault.id)]);
  return json(c, 200, { ok: true });
});

// ---------- Shared notes (read-only links from the web app) ----------
// The web app encrypts a note with a fresh random key that lives only in the link's #fragment (never sent to any
// server), so this table holds ciphertext only. Only a signed-in vault can make or delete a share; anyone with the
// link can fetch the ciphertext until it expires. Needs the `shares` table (worker/schema.sql).
const SHARE_ID_RE = /^[A-Za-z0-9_-]{22}$/;
const SHARE_MAX = 200_000; // bytes of ciphertext (text notes; photos are not shared)
const SHARE_PER_VAULT = 100;
const SHARE_MAX_TTL = 30 * 24 * 3600_000;
const noShares = (c) => json(c, 501, { error: "Sharing is not set up on this server yet." });
const missingTable = (e) => /no such table/i.test(String(e?.message || e));

app.post("/api/v1/share", async (c) => {
  const body = await readBody(c);
  const vault = await auth(c, body.vaultId);
  if (!vault) return json(c, 401, { error: "Not signed in to this vault." });
  const ttl = Math.floor(Number(body.ttl) || 7 * 24 * 3600_000);
  if (!SHARE_ID_RE.test(body.id || "") || typeof body.blob !== "string" || !body.blob.startsWith("k1.") || body.blob.length > SHARE_MAX || ttl < 60_000 || ttl > SHARE_MAX_TTL) {
    return json(c, 400, { error: "Bad request" });
  }
  const now = Date.now();
  try {
    await c.env.DB.prepare("DELETE FROM shares WHERE expires_at < ?").bind(now).run();
    const count = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM shares WHERE vault_id = ?").bind(vault.id).first();
    if ((count?.n || 0) >= SHARE_PER_VAULT) return json(c, 429, { error: "Too many shared notes. Stop sharing some first." });
    const taken = await c.env.DB.prepare("SELECT id FROM shares WHERE id = ?").bind(body.id).first();
    if (taken) return json(c, 409, { error: "Try again." });
    await c.env.DB.prepare("INSERT INTO shares (id, vault_id, blob, created_at, expires_at) VALUES (?, ?, ?, ?, ?)").bind(body.id, vault.id, body.blob, now, now + ttl).run();
  } catch (e) {
    if (missingTable(e)) return noShares(c);
    throw e;
  }
  return json(c, 200, { ok: true, id: body.id, expiresAt: now + ttl });
});

// The owner's shares (ids and dates only), to see and stop them.
app.post("/api/v1/shares", async (c) => {
  const body = await readBody(c);
  const vault = await auth(c, body.vaultId);
  if (!vault) return json(c, 401, { error: "Not signed in to this vault." });
  try {
    const { results } = await c.env.DB.prepare("SELECT id, created_at AS createdAt, expires_at AS expiresAt FROM shares WHERE vault_id = ? AND expires_at >= ? ORDER BY created_at DESC")
      .bind(vault.id, Date.now())
      .all();
    return json(c, 200, { shares: results || [] });
  } catch (e) {
    if (missingTable(e)) return json(c, 200, { shares: [], off: true });
    throw e;
  }
});

app.get("/api/v1/share/:id", async (c) => {
  const id = c.req.param("id");
  if (!SHARE_ID_RE.test(id)) return json(c, 404, { error: "Not found" });
  let row;
  try {
    row = await c.env.DB.prepare("SELECT blob, expires_at AS expiresAt FROM shares WHERE id = ?").bind(id).first();
  } catch (e) {
    if (missingTable(e)) return json(c, 404, { error: "Not found" });
    throw e;
  }
  if (!row || row.expiresAt < Date.now()) return json(c, 404, { error: "This link has expired or was stopped." });
  return json(c, 200, { blob: row.blob, expiresAt: row.expiresAt });
});

app.delete("/api/v1/share/:id", async (c) => {
  const id = c.req.param("id");
  const vault = await auth(c, c.req.query("vault") || "");
  if (!vault) return json(c, 401, { error: "Not signed in to this vault." });
  if (!SHARE_ID_RE.test(id)) return json(c, 404, { error: "Not found" });
  try {
    await c.env.DB.prepare("DELETE FROM shares WHERE id = ? AND vault_id = ?").bind(id, vault.id).run();
  } catch (e) {
    if (missingTable(e)) return noShares(c);
    throw e;
  }
  return json(c, 200, { ok: true });
});

app.all("/api/*", (c) => json(c, 404, { error: "Not found" }));

// AGPL-3.0 section 13: people using this server over the network can get its source.
app.get("/", (c) => c.text("Kozu sync server. It stores only encrypted records; the Kozu app holds the keys.\nSource (AGPL-3.0): https://github.com/AbraraliS/kozu"));
app.all("*", (c) => json(c, 404, { error: "Not found" }));

export default app;
