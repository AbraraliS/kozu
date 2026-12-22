// The Kozu server itself (worker/index.js) against a real SQLite database standing in for D1: browser sign-in.
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
// @ts-ignore plain script
import app from "../../worker/index.js";

const ORIGIN = "https://kozu.test";
let db: DatabaseSync, env: any;
const d1 = () => ({ prepare(sql: string) {
  const make = (args: any[]) => ({
    bind: (...a: any[]) => make(a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  return make([]);
} });
const resume = async (cookie: string, origin = ORIGIN) => {
  const r = await app.fetch(new Request(`${ORIGIN}/api/v1/web/resume`, { method: "POST", headers: { origin, cookie: `kz_web=${cookie}`, "content-type": "application/json" }, body: "{}" }), env, { waitUntil() {}, passThroughOnException() {} } as any);
  return { status: r.status, body: await r.json() as any, cookie: /kz_web=([^;]*)/.exec(r.headers.get("set-cookie") || "")?.[1] };
};
const hash = async (s: string) => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))));
const ID = "A".repeat(22), FIRST = "b".repeat(43);

describe("stay signed in on a browser", () => {
  beforeEach(async () => {
    vi.useRealTimers();
    db = new DatabaseSync(":memory:");
    db.exec(readFileSync(new URL("../../worker/schema.sql", import.meta.url), "utf8"));
    env = { DB: d1() };
    const now = Date.now();
    db.prepare("INSERT INTO web_devices (id, vault_id, label, secret, refresh_hash, created_at, last_seen, expires_at) VALUES (?,?,?,?,?,?,?,?)").run(ID, "v1", "Test", "s3cret", await hash(FIRST), now - 1000, now - 1000, now + 86400_000);
  });
  it("a reload cut off before the new cookie arrives can ask again and gets the same next cookie", async () => {
    const a = await resume(`${ID}.${FIRST}`);
    expect(a.status).toBe(200);
    expect(a.cookie).toMatch(/^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/);
    const b = await resume(`${ID}.${FIRST}`);
    expect(b).toMatchObject({ status: 200, cookie: a.cookie, body: { secret: "s3cret" } });
    const c = await resume(a.cookie!);
    expect(c.status).toBe(200);
    expect(c.cookie).not.toBe(a.cookie);
  });
  it("an old cookie used later signs the browser out", async () => {
    const a = await resume(`${ID}.${FIRST}`);
    db.prepare("UPDATE web_devices SET last_seen = last_seen - 61000").run();
    expect((await resume(`${ID}.${FIRST}`)).status).toBe(401);
    expect(db.prepare("SELECT COUNT(*) AS n FROM web_devices").get()).toMatchObject({ n: 0 });
    expect((await resume(a.cookie!)).status).toBe(401);
  });
  it("another site, a made-up cookie and an expired sign-in get nothing", async () => {
    expect((await resume(`${ID}.${FIRST}`, "https://evil.test")).status).toBe(403);
    expect((await resume("nope")).status).toBe(401);
    db.prepare("UPDATE web_devices SET expires_at = 1").run();
    expect((await resume(`${ID}.${FIRST}`)).status).toBe(401);
  });
});
