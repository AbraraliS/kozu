// End-to-end against a real Kozu server (skipped unless KOZU_LIVE_URL is set). Makes a throwaway vault, checks
// shares (public, password, open-once), browser linking and stay-signed-in, then deletes the vault.
//   KOZU_LIVE_URL=https://k.kozuapp.workers.dev KOZU_INVITE=<invite> npx vitest run tests/live.e2e.test.ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as C from "@app/crypto";
import { claimOf, makeShare2, openShare2, shareRoot } from "../src/lib/share";

const URL0 = (process.env.KOZU_LIVE_URL || "").replace(/\/$/, "");
const live = URL0 ? describe : describe.skip;

const vaultId = crypto.randomUUID();
const token = C.toB64(C.randomBytes(32));
const auth = { authorization: `Bearer ${token}` };
async function call(path: string, o: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const res = await fetch(URL0 + path, {
    method: o.method || (o.body ? "POST" : "GET"),
    headers: { "content-type": "application/json", ...(o.headers || {}) },
    body: o.body ? JSON.stringify(o.body) : undefined,
  });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as any, res };
}
const note = { title: "e2e", blocks: [{ k: "t", text: "SECRET=1" }] };
const fast = async (pw: string, salt: Uint8Array) => C.fromB64(C.sha256B64(new TextEncoder().encode(pw + C.toB64(salt))));

live("live server", () => {
  beforeAll(async () => {
    const keyinfo = { vaultId, password: { wrapped: "x", salt: "x" }, recovery: { wrapped: "x" }, syncToken: "x", changedAt: 1 };
    const r = await call("/api/v1/register", { body: { vaultId, tokenHash: C.sha256B64(C.fromB64(token)), keyinfo, invite: process.env.KOZU_INVITE } });
    expect(r.status).toBe(200);
  });
  afterAll(async () => {
    const r = await call("/api/v1/delete", { body: { vaultId }, headers: auth });
    expect(r.data.cleared).toBe(true);
  });

  it("serves the web app and share pages from the same address", async () => {
    const home = await fetch(URL0 + "/");
    expect(home.status).toBe(200);
    expect(home.headers.get("content-security-policy") || "").toContain("frame-ancestors 'none'");
    expect((await fetch(URL0 + "/s/AAAAAAAAAAAAAAAAAAAAAA")).status).toBe(200);
  });

  it("public share: anyone with the link reads it", async () => {
    const s = await makeShare2(note, { mode: "public", burn: false });
    expect((await call("/api/v1/share", { body: { vaultId, id: s.id, blob: s.blob, ttl: 3600_000 }, headers: auth })).status).toBe(200);
    const g = await call(`/api/v1/share/${s.id}`);
    const meta = { mode: "public" as const, burn: false };
    expect(openShare2(s.id, meta, await shareRoot(meta, s.key!), g.data.blob).blocks[0].text).toBe("SECRET=1");
  });

  it("password share: no ciphertext without the password; wrong tries count; right one opens", async () => {
    const s = await makeShare2(note, { mode: "private", burn: false, kek: fast });
    const made = await call("/api/v1/share", { body: { vaultId, id: s.id, blob: s.blob, ttl: 3600_000, mode: "private", salt: s.salt, kdf: s.kdf, claimHash: s.claimHash }, headers: auth });
    expect(made.status).toBe(200);
    const g = await call(`/api/v1/share/${s.id}`);
    expect(g.data.blob).toBeUndefined();
    expect(g.data.mode).toBe("private");
    const bad = await call(`/api/v1/share/${s.id}/open`, { method: "POST", body: {}, headers: { "x-claim": claimOf(await fast("wrong", C.fromB64url(s.salt!))) } });
    expect(bad.status).toBe(403);
    expect(bad.data.left).toBe(9);
    const meta = { mode: "private" as const, burn: false, salt: g.data.salt, kdf: g.data.kdf };
    const root = await shareRoot(meta, s.password!, fast);
    const ok = await call(`/api/v1/share/${s.id}/open`, { method: "POST", body: {}, headers: { "x-claim": claimOf(root) } });
    expect(ok.status).toBe(200);
    expect(openShare2(s.id, meta, root, ok.data.blob).title).toBe("e2e");
  });

  it("open-once share: the first open gets it, the second gets nothing", async () => {
    const s = await makeShare2(note, { mode: "public", burn: true });
    await call("/api/v1/share", { body: { vaultId, id: s.id, blob: s.blob, ttl: 3600_000, burn: true, claimHash: s.claimHash }, headers: auth });
    expect((await call(`/api/v1/share/${s.id}`)).data.blob).toBeUndefined(); // a link preview cannot use it up
    const claim = claimOf(C.fromB64url(s.key!));
    const [a, b] = await Promise.all([1, 2].map(() => call(`/api/v1/share/${s.id}/open`, { method: "POST", body: {}, headers: { "x-claim": claim } })));
    expect([a.status, b.status].sort()).toEqual([200, 404]);
  });

  it("lists shares with their kind", async () => {
    const r = await call("/api/v1/shares", { body: { vaultId }, headers: auth });
    expect(r.data.shares.some((x: any) => x.mode === "private")).toBe(true);
  });

  it("browser linking: only the tab with the claim secret collects the phone's bundle, once", async () => {
    const id = C.toB64url(C.randomBytes(16));
    const claim = C.toB64url(C.randomBytes(32));
    expect((await call("/api/v1/pair", { body: { id, claimHash: C.sha256B64(new TextEncoder().encode(claim)) } })).status).toBe(200);
    expect((await call(`/api/v1/pair/${id}`, { body: { vaultId, blob: "k1.test" }, headers: auth })).status).toBe(200);
    expect((await call(`/api/v1/pair/${id}`, { headers: { "x-claim": C.toB64url(C.randomBytes(32)) } })).data.blob).toBeUndefined();
    expect((await call(`/api/v1/pair/${id}`, { headers: { "x-claim": claim } })).data.blob).toBe("k1.test");
    expect((await call(`/api/v1/pair/${id}`, { headers: { "x-claim": claim } })).data.blob).toBeUndefined();
  });

  it("stay signed in: the cookie rotates, and an old cookie used again signs the browser out", async () => {
    const origin = { origin: URL0 };
    const r = await call("/api/v1/web/remember", { body: { vaultId, days: 1, label: "e2e" }, headers: { ...auth, ...origin } });
    expect(r.status).toBe(200);
    const first = (r.res.headers.get("set-cookie") || "").split(";")[0];
    expect(first).toMatch(/^kz_web=/);
    const r2 = await call("/api/v1/web/resume", { body: {}, headers: { ...origin, cookie: first } });
    expect(r2.status).toBe(200);
    const second = (r2.res.headers.get("set-cookie") || "").split(";")[0];
    expect(second).not.toBe(first);
    expect((await call("/api/v1/web/resume", { body: {}, headers: { ...origin, cookie: first } })).status).toBe(401); // reuse
    expect((await call("/api/v1/web/resume", { body: {}, headers: { ...origin, cookie: second } })).status).toBe(401); // device gone
    expect((await call("/api/v1/web/resume", { body: {}, headers: { origin: "https://evil.example", cookie: second } })).status).toBe(403);
  });
});
