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

describe.skipIf(!url)("AI story reader (live)", () => {
  it("books a many-day story: held money, a new bank, an on-behalf order and a monthly duty", async () => {
    const { parseDiaryAi } = await import("../src/lib/ai");
    const accounts = [
      { id: "cash", name: "Cash", kind: "cash" as const },
      { id: "upi", name: "UPI", kind: "wallet" as const, aliases: "gpay" },
      { id: "kotak", name: "Kotak", kind: "bank" as const },
    ];
    const text = "3/11 ko uncle ne 2 lakh cash diye, bole dadi ke ilaj ke liye sambhal ke rakhna aur har mahine 7 tarikh ko chemist ka 3000 dena. " +
      "5/11 usme se 60k naye HDFC account me daale. 6/11 aur 45k HDFC me jama kiye. " +
      "20/11 Imran ke liye Amazon pe cooler order kiya 7499 GPay se, usne 21/11 ko 7600 Kotak me bhej diye.";
    const t0 = Date.now();
    const out = await parseDiaryAi({ url: url!, token, model: process.env.KOSH_AI_MODEL || "gemma4:e4b" }, text, accounts, "2026-12-04", []);
    console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s`, JSON.stringify(out.map((p) => [p.action || "add", p.kind, p.amount, p.from, p.to, p.date, p.newKind, p.every, p.repeatDay])));
    expect(out.find((p) => !p.action && p.amount === 200000 && p.kind === "transfer" && p.to === "cash" && p.date === "2026-11-03")).toBeTruthy();
    expect(out.find((p) => p.action === "repeat" && p.amount === 3000 && p.repeatDay === 7)).toBeTruthy();
    expect(out.find((p) => p.amount === 60000 && p.from === "cash" && /hdfc/i.test(p.to || "") && p.date === "2026-11-05")).toBeTruthy();
    expect(out.find((p) => p.amount === 7499 && p.kind === "transfer" && p.from === "upi" && /imran/i.test(p.to || ""))).toBeTruthy();
    expect(out.find((p) => p.amount === 7600 && /imran/i.test(p.from || "") && p.to === "kotak")).toBeTruthy();
  }, 900_000);
});

describe.skipIf(!url)("AI share reader (live)", () => {
  it("books my half of money a partner received as owed to me", async () => {
    const { parseDiaryAi } = await import("../src/lib/ai");
    const accounts = [{ id: "cash", name: "Cash", kind: "cash" as const }, { id: "farhan", name: "Farhan", kind: "person" as const }];
    const text = "Farhan ko Joseph se 5500 mile, maine kaha baad me mera aadha bhej dena.";
    const out = await parseDiaryAi({ url: url!, token, model: process.env.KOSH_AI_MODEL || "gemma4:e4b" }, text, accounts, "2026-12-04", []);
    console.log("share", JSON.stringify(out.map((p) => [p.action || "add", p.kind, p.amount, p.from, p.to])));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ kind: "income", amount: 2750, to: "farhan" });
  }, 600_000);
});

describe.skipIf(!url)("AI note tools (live)", () => {
  it("turns a messy note into a table", async () => {
    const { chat } = await import("../src/lib/ai");
    const { NOTE_SYSTEM, NOTE_TOOLS, toolPrompt, mdToBlocks, parseTable } = await import("../src/lib/noteai");
    const ask = NOTE_TOOLS.find((x) => x.id === "table")!.ask;
    const note = "trip costs - petrol 1200 by Ravi, hotel 3400 paid by me, food 950 Imran paid, tolls 310 by me";
    const out = await chat({ url: url!, token, model: process.env.KOSH_AI_MODEL || "gemma4:e4b" }, [{ role: "system", content: NOTE_SYSTEM }, { role: "user", content: toolPrompt(ask, note) }]);
    const tb = mdToBlocks(out).find((b) => b.k === "tb");
    expect(tb, out).toBeTruthy();
    const rows = parseTable(tb!.text);
    expect(rows.length).toBeGreaterThanOrEqual(5);
    expect(JSON.stringify(rows)).toMatch(/3400/);
  }, 240000);
});
