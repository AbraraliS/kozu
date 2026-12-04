import { describe, expect, it } from "vitest";
import { deltaFor, oldestOpen, postingsOf, spentIn, touches, trialBalance } from "../src/lib/postings";

const sum = (ps: { amount: number }[]) => Math.round(ps.reduce((s, p) => s + p.amount, 0) * 100) / 100;

describe("postings", () => {
  it("plain entries make two postings that balance", () => {
    expect(postingsOf({ kind: "expense", amount: 450, from: "cash", category: "Fuel" })).toEqual([{ key: "acc:cash", amount: -450 }, { key: "exp:Fuel", amount: 450 }]);
    expect(postingsOf({ kind: "income", amount: 900, to: "bank", category: "Salary" })).toEqual([{ key: "acc:bank", amount: 900 }, { key: "inc:Salary", amount: -900 }]);
    expect(postingsOf({ kind: "transfer", amount: 2000, from: "cash", to: "rahul" })).toEqual([{ key: "acc:cash", amount: -2000 }, { key: "acc:rahul", amount: 2000 }]);
  });
  it("a split dinner: my share is spending, the rest is owed by each friend", () => {
    const t: any = { id: "x", date: "2026-12-04", kind: "expense", amount: 1200, from: "cash", category: "Food", splits: [{ acct: "rahul", amount: 400 }, { acct: "amit", amount: 400 }] };
    const ps = postingsOf(t);
    expect(sum(ps)).toBe(0);
    expect(deltaFor(t, "cash")).toBe(-1200);
    expect(deltaFor(t, "rahul")).toBe(400);
    expect(deltaFor(t, "amit")).toBe(400);
    expect(spentIn(t)).toBe(400);
    expect(touches(t, "amit")).toBe(true);
  });
  it("a split across categories keeps every part", () => {
    const t: any = { kind: "expense", amount: 1000, from: "upi", category: "Groceries", splits: [{ category: "Groceries", amount: 700 }, { category: "Health", amount: 300 }] };
    expect(postingsOf(t).filter((p) => p.key.startsWith("exp:"))).toEqual([{ key: "exp:Groceries", amount: 700 }, { key: "exp:Health", amount: 300 }]);
  });
  it("income from several people into one bank", () => {
    const t: any = { kind: "income", amount: 3000, to: "bank", category: "Other", splits: [{ acct: "rahul", amount: 1000 }, { acct: "amit", amount: 2000 }] };
    expect(sum(postingsOf(t))).toBe(0);
    expect(deltaFor(t, "rahul")).toBe(-1000);
  });
  it("trial balance always balances, opening balances included", () => {
    const accounts: any[] = [{ id: "cash", name: "Cash", kind: "cash", opening: 5000 }, { id: "rahul", name: "Rahul", kind: "person", opening: 0 }];
    const txns: any[] = [
      { id: "1", date: "2026-12-01", kind: "expense", amount: 1200, from: "cash", category: "Food", splits: [{ acct: "rahul", amount: 600 }] },
      { id: "2", date: "2026-12-02", kind: "transfer", amount: 300, from: "rahul", to: "cash" },
    ];
    const tb = trialBalance(accounts, txns);
    expect(tb.balanced).toBe(true);
    expect(tb.rows.find((r) => r.name === "Rahul")?.dr).toBe(300);
    expect(tb.rows.find((r) => r.name === "Cash")?.dr).toBe(4100);
  });
  it("finds since when the open balance is due, clearing old dues first", () => {
    const txns: any[] = [
      { id: "1", date: "2026-10-01", kind: "transfer", amount: 500, from: "cash", to: "r" },
      { id: "2", date: "2026-11-01", kind: "transfer", amount: 500, from: "cash", to: "r" },
      { id: "3", date: "2026-11-15", kind: "transfer", amount: 600, from: "r", to: "cash" },
    ];
    // 1000 given, 600 back: the October 500 is cleared, 100 of it too; what is open dates from November.
    expect(oldestOpen("r", 0, undefined, txns)).toBe("2026-11-01");
    expect(oldestOpen("r", 0, undefined, [...txns, { id: "4", date: "2026-12-01", kind: "transfer", amount: 400, from: "r", to: "cash" }])).toBe(null);
  });
});
