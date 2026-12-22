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
      "access-control-allow-headers": "content-type, authorization, x-join, x-otp, x-claim",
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
  // Shared notes and signed-in browsers go with the vault (older servers may not have these tables yet).
  for (const t of ["shares", "web_devices"]) {
    try { await c.env.DB.prepare(`DELETE FROM ${t} WHERE vault_id = ?`).bind(vault.id).run(); } catch (e) { if (!missingTable(e)) throw e; }
  }
  return json(c, 200, { ok: true, cleared: true });
});

// ---------- Shared notes (read-only links) ----------
// A note is encrypted on the device before it is shared; this table holds ciphertext only. Three kinds:
//  - public:  the key is in the link's #fragment (never sent to a server); anyone with the link reads it.
//  - private: the key comes from a password (Argon2id on the reader's device). The server hands out the ciphertext
//             only to someone who proves the password (a claim token derived from it, stored here as a hash), so the
//             password cannot be guessed offline; 10 wrong tries delete the share.
//  - burn:    either kind, opened once: the ciphertext is handed out once, then deleted.
// Needs the `shares` table (worker/schema.sql; older servers: worker/migrations/0002_shares_v2.sql).
const SHARE_ID_RE = /^[A-Za-z0-9_-]{22}$/;
const SHARE_MAX = 200_000; // bytes of ciphertext (text notes; photos are not shared)
const SHARE_PER_VAULT = 100;
const SHARE_MAX_TTL = 30 * 24 * 3600_000;
const SHARE_MAX_FAILS = 10;
// The password key settings a private share may ask for (both clients cap to these).
const SHARE_KDFS = ['{"alg":"argon2id","m":32768,"t":3,"p":1}', '{"alg":"argon2id","m":65536,"t":3,"p":4}'];
const GONE = "This link has expired, was stopped, or was already opened.";
const noShares = (c) => json(c, 501, { error: "Sharing is not set up on this server yet." });
const missingTable = (e) => /no such (table|column)/i.test(String(e?.message || e));
const B64_44 = /^[A-Za-z0-9+/]{43}=$/;

app.post("/api/v1/share", async (c) => {
  const body = await readBody(c);
  const vault = await auth(c, body.vaultId);
  if (!vault) return json(c, 401, { error: "Not signed in to this vault." });
  const ttl = Math.floor(Number(body.ttl) || 7 * 24 * 3600_000);
  const mode = body.mode === "private" ? "private" : "public";
  const burn = body.burn ? 1 : 0;
  const kdf = mode === "private" ? JSON.stringify(body.kdf || null) : null;
  if (!SHARE_ID_RE.test(body.id || "") || typeof body.blob !== "string" || !body.blob.startsWith("k1.") || body.blob.length > SHARE_MAX || ttl < 60_000 || ttl > SHARE_MAX_TTL) {
    return json(c, 400, { error: "Bad request" });
  }
  if (mode === "private" && (!/^[A-Za-z0-9_-]{22}$/.test(body.salt || "") || !SHARE_KDFS.includes(kdf))) return json(c, 400, { error: "Bad request" });
  if ((mode === "private" || burn) && !B64_44.test(body.claimHash || "")) return json(c, 400, { error: "Bad request" });
  const now = Date.now();
  try {
    await c.env.DB.prepare("DELETE FROM shares WHERE expires_at < ?").bind(now).run();
    // Count and insert in one statement, so two requests at once cannot pass the limit.
    const r = await c.env.DB.prepare(
      `INSERT OR IGNORE INTO shares (id, vault_id, blob, created_at, expires_at, mode, salt, kdf, burn, claim_hash, fails)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0 WHERE (SELECT COUNT(*) FROM shares WHERE vault_id = ?) < ?`,
    ).bind(body.id, vault.id, body.blob, now, now + ttl, mode, mode === "private" ? body.salt : null, kdf, burn, body.claimHash || null, vault.id, SHARE_PER_VAULT).run();
    if (!r.meta?.changes) {
      const taken = await c.env.DB.prepare("SELECT 1 FROM shares WHERE id = ?").bind(body.id).first();
      return taken ? json(c, 409, { error: "Try again." }) : json(c, 429, { error: "Too many shared notes. Stop sharing some first." });
    }
  } catch (e) {
    if (missingTable(e)) return noShares(c);
    throw e;
  }
  return json(c, 200, { ok: true, id: body.id, expiresAt: now + ttl });
});

// The owner's shares (ids, kind and dates only), to see and stop them.
app.post("/api/v1/shares", async (c) => {
  const body = await readBody(c);
  const vault = await auth(c, body.vaultId);
  if (!vault) return json(c, 401, { error: "Not signed in to this vault." });
  try {
    const { results } = await c.env.DB.prepare("SELECT id, created_at AS createdAt, expires_at AS expiresAt, mode, burn FROM shares WHERE vault_id = ? AND expires_at >= ? ORDER BY created_at DESC")
      .bind(vault.id, Date.now())
      .all();
    return json(c, 200, { shares: (results || []).map((r) => ({ ...r, burn: !!r.burn })) });
  } catch (e) {
    if (missingTable(e)) return json(c, 200, { shares: [], off: true });
    throw e;
  }
});

// Public, not one-time: the ciphertext. Otherwise only what the reader needs to make the claim (never the blob):
// link previews and crawlers fetch this and cannot open or use up a share.
app.get("/api/v1/share/:id", async (c) => {
  const id = c.req.param("id");
  if (!SHARE_ID_RE.test(id)) return json(c, 404, { error: GONE });
  let row;
  try {
    row = await c.env.DB.prepare("SELECT blob, expires_at AS expiresAt, mode, salt, kdf, burn FROM shares WHERE id = ? AND expires_at >= ?").bind(id, Date.now()).first();
  } catch (e) {
    if (missingTable(e)) return json(c, 404, { error: GONE });
    throw e;
  }
  if (!row) return json(c, 404, { error: GONE });
  const mode = row.mode || "public";
  if (mode === "public" && !row.burn) return json(c, 200, { blob: row.blob, expiresAt: row.expiresAt, mode, burn: false });
  return json(c, 200, { expiresAt: row.expiresAt, mode, burn: !!row.burn, salt: row.salt || undefined, kdf: row.kdf ? JSON.parse(row.kdf) : undefined });
});

// Open a private or one-time share with its claim token (x-claim). One-time shares are deleted in the same statement
// that hands them out, so two readers can never both get one.
app.post("/api/v1/share/:id/open", async (c) => {
  const id = c.req.param("id");
  const claim = c.req.header("x-claim") || "";
  if (!SHARE_ID_RE.test(id) || !/^[A-Za-z0-9_-]{43}$/.test(claim)) return json(c, 404, { error: GONE });
  if (c.env.REGISTER_LIMIT) {
    const { success } = await c.env.REGISTER_LIMIT.limit({ key: `open:${c.req.header("cf-connecting-ip") || "?"}` });
    if (!success) return json(c, 429, { error: "Too many tries. Wait a minute." });
  }
  const hash = await textHash(claim);
  const now = Date.now();
  try {
    const row =
      (await c.env.DB.prepare("DELETE FROM shares WHERE id = ? AND burn = 1 AND claim_hash = ? AND expires_at >= ? RETURNING blob, expires_at AS expiresAt").bind(id, hash, now).first()) ||
      (await c.env.DB.prepare("SELECT blob, expires_at AS expiresAt FROM shares WHERE id = ? AND burn = 0 AND claim_hash = ? AND expires_at >= ?").bind(id, hash, now).first());
    if (row) return json(c, 200, { blob: row.blob, expiresAt: row.expiresAt });
    // Wrong password (or token): count it; too many and the share is gone for good.
    const bad = await c.env.DB.prepare("UPDATE shares SET fails = fails + 1 WHERE id = ? AND expires_at >= ? RETURNING fails").bind(id, now).first();
    if (!bad) return json(c, 404, { error: GONE });
    if (bad.fails >= SHARE_MAX_FAILS) {
      await c.env.DB.prepare("DELETE FROM shares WHERE id = ?").bind(id).run();
      return json(c, 404, { error: "Too many wrong passwords. This link was deleted." });
    }
    return json(c, 403, { error: "Wrong password.", left: SHARE_MAX_FAILS - bad.fails });
  } catch (e) {
    if (missingTable(e)) return json(c, 404, { error: GONE });
    throw e;
  }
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


// ---------- Link a browser from the phone (QR) ----------
// The browser makes a slot and shows a QR with the slot id and a fresh 32-byte key. The phone scans it, asks the
// person, and puts the vault bundle in the slot, encrypted with that key (the key travels only through the camera,
// never to this server). The browser takes the bundle once, and only with a claim secret it never shows (someone
// who photographs the QR cannot collect it). Slots last 3 minutes.
const PAIR_TTL = 3 * 60_000;
const PAIR_MAX = 20_000;
app.post("/api/v1/pair", async (c) => {
  if (await limited(c, "REGISTER_LIMIT")) return json(c, 429, { error: "Too many requests. Try again in a minute." });
  const { id, claimHash } = await readBody(c);
  if (!SHARE_ID_RE.test(id || "") || typeof claimHash !== "string" || claimHash.length !== 44) return json(c, 400, { error: "Bad request" });
  const now = Date.now();
  await c.env.DB.prepare("DELETE FROM pairs WHERE expires_at < ?").bind(now).run();
  const r = await c.env.DB.prepare("INSERT OR IGNORE INTO pairs (id, claim_hash, blob, expires_at) VALUES (?, ?, NULL, ?)").bind(id, claimHash, now + PAIR_TTL).run();
  if (!r.meta?.changes) return json(c, 409, { error: "Try again." });
  return json(c, 200, { ok: true, expiresAt: now + PAIR_TTL });
});
// The phone fills the slot: only a signed-in vault can, and only an empty, live slot.
app.post("/api/v1/pair/:id", async (c) => {
  const id = c.req.param("id");
  const body = await readBody(c);
  const vault = await auth(c, body.vaultId);
  if (!vault) return json(c, 401, { error: "Not signed in to this vault." });
  if (!SHARE_ID_RE.test(id) || typeof body.blob !== "string" || !body.blob.startsWith("k1.") || body.blob.length > PAIR_MAX) return json(c, 400, { error: "Bad request" });
  const r = await c.env.DB.prepare("UPDATE pairs SET blob = ? WHERE id = ? AND blob IS NULL AND expires_at >= ?").bind(body.blob, id, Date.now()).run();
  if (!r.meta?.changes) return json(c, 410, { error: "That code has expired. Show a new one on the computer." });
  return json(c, 200, { ok: true });
});
// The browser waits for the bundle; it is handed out once and the slot is gone.
app.get("/api/v1/pair/:id", async (c) => {
  const id = c.req.param("id");
  const claim = c.req.header("x-claim") || "";
  if (!SHARE_ID_RE.test(id) || !/^[A-Za-z0-9_-]{43}$/.test(claim)) return json(c, 404, { error: "Not found" });
  const claimHash = await textHash(claim);
  const row = await c.env.DB.prepare("DELETE FROM pairs WHERE id = ? AND claim_hash = ? AND blob IS NOT NULL AND expires_at >= ? RETURNING blob").bind(id, claimHash, Date.now()).first();
  if (row) return json(c, 200, { blob: row.blob });
  const waiting = await c.env.DB.prepare("SELECT expires_at AS e FROM pairs WHERE id = ? AND claim_hash = ? AND expires_at >= ?").bind(id, claimHash, Date.now()).first();
  return waiting ? json(c, 202, { waiting: true }) : json(c, 410, { error: "This code has expired." });
});

// ---------- Stay signed in on this browser ----------
// A browser that opened the vault may ask to be remembered. The server keeps a random secret for that browser and
// gives it back only to a request carrying the browser's sign-in cookie (HttpOnly, Secure, SameSite=Strict, this
// path only; scripts cannot read it). The browser keeps its session sealed with that secret, so the stored copy
// alone opens nothing. The cookie changes on every use; an old one used again signs that browser out. The phone
// can list and remove browsers.
const COOKIE = "kz_web";
const WEB_PATH = "/api/v1/web";
const DEVICE_RE = /^[A-Za-z0-9_-]{22}$/;
const rand = (n) => { const b = crypto.getRandomValues(new Uint8Array(n)); return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const sameOrigin = (c) => {
  const origin = c.req.header("origin") || "";
  return origin === new URL(c.req.url).origin;
};
const cookieOf = (c) => {
  const m = (c.req.header("cookie") || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{22})\\.([A-Za-z0-9_-]{43})`));
  return m ? { id: m[1], refresh: m[2] } : null;
};
const setCookie = (c, value, maxAge) =>
  c.header("set-cookie", `${COOKIE}=${value}; Path=${WEB_PATH}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`);

app.post("/api/v1/web/remember", async (c) => {
  if (!sameOrigin(c)) return json(c, 403, { error: "Only the Kozu web app on this server can do this." });
  const body = await readBody(c);
  const vault = await auth(c, body.vaultId);
  if (!vault) return json(c, 401, { error: "Not signed in to this vault." });
  const days = [1, 7, 30].includes(Number(body.days)) ? Number(body.days) : 30;
  const id = rand(16), refresh = rand(32), secret = rand(32), now = Date.now();
  const label = String(body.label || "Browser").slice(0, 60);
  await c.env.DB.prepare("DELETE FROM web_devices WHERE expires_at < ?").bind(now).run();
  const n = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM web_devices WHERE vault_id = ?").bind(vault.id).first();
  if ((n?.n || 0) >= 20) return json(c, 429, { error: "Too many signed-in browsers. Remove some on the phone first." });
  await c.env.DB.prepare("INSERT INTO web_devices (id, vault_id, label, secret, refresh_hash, created_at, last_seen, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, vault.id, label, secret, await textHash(refresh), now, now, now + days * 86400_000).run();
  setCookie(c, `${id}.${refresh}`, days * 86400);
  return json(c, 200, { id, secret, expiresAt: now + days * 86400_000 });
});

app.post("/api/v1/web/resume", async (c) => {
  if (!sameOrigin(c)) return json(c, 403, { error: "Not allowed." });
  const ck = cookieOf(c);
  if (!ck) return json(c, 401, { error: "Not signed in on this browser." });
  const row = await c.env.DB.prepare("SELECT * FROM web_devices WHERE id = ?").bind(ck.id).first();
  if (!row || row.expires_at < Date.now()) { setCookie(c, "", 0); return json(c, 401, { error: "Signed out on this browser." }); }
  // The next cookie follows from this one and the browser's stored secret. When a reload is cut off before the new
  // cookie arrives, the old one can ask again for a minute and gets the same next cookie. Later it signs out below.
  const next = (await textHash(`${row.secret}.${ck.refresh}`)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  if (row.refresh_hash === await textHash(next) && Date.now() - row.last_seen < 60_000) {
    setCookie(c, `${ck.id}.${next}`, Math.max(1, Math.floor((row.expires_at - Date.now()) / 1000)));
    return json(c, 200, { id: ck.id, secret: row.secret, vaultId: row.vault_id, expiresAt: row.expires_at });
  }
  // Swap the cookie only if it is still the current one: an old cookie used again signs this browser out.
  const swapped = await c.env.DB.prepare("UPDATE web_devices SET refresh_hash = ?, last_seen = ? WHERE id = ? AND refresh_hash = ? RETURNING secret, vault_id, expires_at")
    .bind(await textHash(next), Date.now(), ck.id, await textHash(ck.refresh)).first();
  if (!swapped) {
    await c.env.DB.prepare("DELETE FROM web_devices WHERE id = ?").bind(ck.id).run();
    setCookie(c, "", 0);
    return json(c, 401, { error: "This browser was signed out for safety. Link it again." });
  }
  setCookie(c, `${ck.id}.${next}`, Math.max(1, Math.floor((swapped.expires_at - Date.now()) / 1000)));
  return json(c, 200, { id: ck.id, secret: swapped.secret, vaultId: swapped.vault_id, expiresAt: swapped.expires_at });
});

app.post("/api/v1/web/forget", async (c) => {
  if (!sameOrigin(c)) return json(c, 403, { error: "Not allowed." });
  const ck = cookieOf(c);
  if (ck) await c.env.DB.prepare("DELETE FROM web_devices WHERE id = ?").bind(ck.id).run();
  setCookie(c, "", 0);
  return json(c, 200, { ok: true });
});

// The phone (or the web app) sees the signed-in browsers and can remove any.
app.post("/api/v1/web/devices", async (c) => {
  const body = await readBody(c);
  const vault = await auth(c, body.vaultId);
  if (!vault) return json(c, 401, { error: "Not signed in to this vault." });
  try {
    const { results } = await c.env.DB.prepare("SELECT id, label, created_at AS createdAt, last_seen AS lastSeen, expires_at AS expiresAt FROM web_devices WHERE vault_id = ? AND expires_at >= ? ORDER BY last_seen DESC")
      .bind(vault.id, Date.now()).all();
    return json(c, 200, { devices: results || [] });
  } catch (e) {
    if (missingTable(e)) return json(c, 200, { devices: [], off: true });
    throw e;
  }
});
app.delete("/api/v1/web/devices/:id", async (c) => {
  const vault = await auth(c, c.req.query("vault") || "");
  if (!vault) return json(c, 401, { error: "Not signed in to this vault." });
  const id = c.req.param("id");
  if (id === "all") await c.env.DB.prepare("DELETE FROM web_devices WHERE vault_id = ?").bind(vault.id).run();
  else if (DEVICE_RE.test(id)) await c.env.DB.prepare("DELETE FROM web_devices WHERE id = ? AND vault_id = ?").bind(id, vault.id).run();
  return json(c, 200, { ok: true });
});

app.all("/api/*", (c) => json(c, 404, { error: "Not found" }));

// The Kozu web app, served from this same Worker (wrangler.jsonc "assets"), so it never asks for a server address.
// Set WEB_UI to "off" to run the sync server alone. AGPL-3.0 section 13: the source link is in the app and below.
const webOn = (c) => c.env.ASSETS && String(c.env.WEB_UI || "on") !== "off";
const SECURITY = {
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cross-origin-opener-policy": "same-origin",
  "strict-transport-security": "max-age=31536000",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "x-robots-tag": "noindex, nofollow",
  "content-security-policy": "frame-ancestors 'none'",
};
app.get("*", async (c) => {
  if (!webOn(c)) {
    if (new URL(c.req.url).pathname === "/") return c.text("Kozu sync server. It stores only encrypted records; the Kozu app holds the keys.\nSource (AGPL-3.0): https://github.com/AbraraliS/kozu");
    return json(c, 404, { error: "Not found" });
  }
  const url = new URL(c.req.url);
  // Known files as they are; the app's own page for "/" (its views live in the #fragment).
  // Never follow the assets layer's own redirects (e.g. /index.html -> /): only real files are served.
  // /s/<id> is a share link: the web app's page reads it.
  const path = /^\/s\/[A-Za-z0-9_-]{22}\/?$/.test(url.pathname) ? "/" : url.pathname;
  const res = await c.env.ASSETS.fetch(new Request(new URL(path, url), { method: c.req.method, headers: c.req.raw.headers, redirect: "manual" }));
  if ([301, 302, 303, 307, 308].includes(res.status)) return json(c, 404, { error: "Not found" }); // 304 (cached copy is fine) passes
  if (res.status === 404) return json(c, 404, { error: "Not found" });
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY)) out.headers.set(k, v);
  if (path === "/" || url.pathname.endsWith(".html")) out.headers.set("cache-control", "no-cache");
  else if (url.pathname.startsWith("/assets/")) out.headers.set("cache-control", "public, max-age=31536000, immutable");
  return out;
});
app.all("*", (c) => json(c, 404, { error: "Not found" }));

export default app;
