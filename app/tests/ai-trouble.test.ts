// The AI when things go wrong: no internet, over the limit, a bad key, an answer cut in the middle, silence.
import { beforeEach, expect, it, vi } from "vitest";
const net = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("expo/fetch", () => ({ fetch: net.fetch }));
import { chat } from "../src/lib/ai";
import { friendlyError } from "../src/lib/errors";

const cfg = { provider: "groq" as const, url: "", token: "k", model: "m" };
const ask = (o = {}) => chat(cfg, [{ role: "user", content: "kitna kharcha hua?" }], o);
const why = (p: Promise<unknown>) => p.then(() => { throw new Error("should fail"); }, (e) => e);
beforeEach(() => { net.fetch.mockReset(); });

it("no internet", async () => {
  net.fetch.mockRejectedValue(new TypeError("Network request failed"));
  const e = await why(ask());
  expect(e.kind).toBe("offline");
  expect(friendlyError(e)).toMatch(/internet|reach/i);
});
it("over the free limit, and a refused key", async () => {
  net.fetch.mockResolvedValue(new Response("{}", { status: 429 }));
  const e = await why(ask());
  expect(e.transient).toBe(true);
  expect(e.message).toMatch(/limit/);
  net.fetch.mockResolvedValue(new Response("{}", { status: 401 }));
  expect((await why(ask())).kind).toBe("auth");
});
it("an answer cut off in the middle still showed what came", async () => {
  let n = 0;
  net.fetch.mockResolvedValue(new Response(new ReadableStream({ pull(c) { if (n++) c.error(new TypeError("Network request failed")); else c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"₹4"}}]}\n')); } })));
  let seen = "";
  const e = await why(ask({ onToken: (t: string) => { seen += t; } }));
  expect(seen).toBe("₹4");
  expect(e.kind).toBe("offline");
});
it("a server that never answers is given up on", async () => {
  net.fetch.mockImplementation((_u: string, o: any) => new Promise((_, no) => o.signal.addEventListener("abort", () => no(Object.assign(new Error("Aborted"), { name: "AbortError" })))));
  expect((await why(ask({ firstMs: 20 }))).kind).toBe("timeout");
});
