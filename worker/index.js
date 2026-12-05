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

async function readBody(c) {
  const len = Number(c.req.header("content-length") || 0);
  if (len > MAX_BODY) throw Object.assign(new Error("Too large"), { status: 413 });
  return c.req.json();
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
  if (c.env.INVITE_CODE && !sameText(String(invite || ""), c.env.INVITE_CODE)) return json(c, 403, { error: "This server needs an invite code." });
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

// The wrapped key info, so a new phone can unlock with the password. Only for a holder of the sync token (it is
// in the link code): a vault id alone gives nothing to guess passwords against.
app.get("/api/v1/keyinfo/:id", async (c) => {
  const id = c.req.param("id");
  const vault = await auth(c, id);
  if (!vault) return json(c, 404, { error: "Not found" });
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
        ).bind(vault.id, r.id, base + i + 1, Math.floor(r.updatedAt), r.deleted ? 1 : 0, r.deleted ? "" : r.blob),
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

app.all("/api/*", (c) => json(c, 404, { error: "Not found" }));

app.get("/", (c) => c.text("Kosh sync server. It stores only encrypted records; the Kosh app holds the keys."));
app.all("*", (c) => json(c, 404, { error: "Not found" }));

export default app;
