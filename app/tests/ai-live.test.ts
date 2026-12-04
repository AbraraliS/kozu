// Live check of the AI diary reader against the real server. Skipped unless KOSH_AI_URL and
// KOSH_AI_TOKEN are set: KOSH_AI_URL=https://... KOSH_AI_TOKEN=... npx vitest run tests/ai-live.test.ts
import { describe, expect, it, vi } from "vitest";

vi.mock("expo/fetch", () => ({ fetch: globalThis.fetch }));
const url = process.env.KOSH_AI_URL;
const token = process.env.KOSH_AI_TOKEN || "";

describe.skipIf(!url)("AI diary reader (live)", () => {
  it("adds, balances, fixes and removes", async () => {
    const { parseDiaryAi } = await import("../src/lib/ai");
    const accounts = [
      { id: "cash", name: "Cash", kind: "cash" as const },
      { id: "sbi", name: "SBI", kind: "bank" as const },
      { id: "upi", name: "UPI", kind: "wallet" as const, aliases: "gpay" },
      { id: "rahul", name: "Rahul", kind: "person" as const },
    ];
    const recent = [
      { id: "t1", kind: "expense" as const, amount: 500, from: "cash", category: "Fuel", note: "Petrol", date: "2026-12-04" },
      { id: "t2", kind: "expense" as const, amount: 120, from: "upi", category: "Food", note: "Chai nasta", date: "2026-12-04" },
    ];
    const text = "Aaj client se 15 hazaar SBI me aaye. Petrol asal me 650 ka tha. Chai wali entry hata do. Ab SBI me total 42000 bache hai aur ICICI me 9000.";
    const t0 = Date.now();
    const out = await parseDiaryAi({ url: url!, token, model: process.env.KOSH_AI_MODEL || "gemma4:e4b" }, text, accounts, "2026-12-04", recent);
    console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s`, JSON.stringify(out.map((p) => [p.action || "add", p.kind, p.amount, p.from, p.to, p.target, p.newKind])));
    expect(out.find((p) => !p.action && p.kind === "income" && p.amount === 15000 && p.to === "sbi")).toBeTruthy();
    expect(out.find((p) => p.action === "fix" && p.target === "t1" && p.amount === 650)).toBeTruthy();
    expect(out.find((p) => p.action === "delete" && p.target === "t2")).toBeTruthy();
    expect(out.find((p) => p.action === "balance" && p.to === "sbi" && p.amount === 42000)).toBeTruthy();
    expect(out.find((p) => p.action === "balance" && p.to === "new:ICICI" && p.amount === 9000)).toBeTruthy();
  }, 600_000);
});
