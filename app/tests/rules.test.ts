import { describe, expect, it } from "vitest";
import type { Account, Txn } from "../src/lib/money";
import { applyRules, applyRulesAll, categoriseByRules, cleanRule, describeRule, matches, type Rule } from "../src/lib/rules";

const accounts: Account[] = [
  { id: "cash", name: "Cash", kind: "cash" },
  { id: "hdfc", name: "HDFC", kind: "bank" },
  { id: "ravi", name: "Ravi", kind: "person" },
  { id: "old", name: "Old bank", kind: "bank", archived: true },
];
const ctx = { accounts };
const spend = (note: string, amount = 250, extra: object = {}) => ({ kind: "expense" as const, amount, from: "cash", category: "Other", note, date: "2026-12-01", confidence: "high" as const, text: "", ...extra });

describe("rules", () => {
  const swiggy: Rule = { id: "r1", contains: "swiggy, zomato", field: "any", category: "Food" };

  it("matches words in any case, any of several", () => {
    expect(matches(swiggy, spend("SWIGGY order"), ctx)).toBe(true);
    expect(matches(swiggy, spend("Zomato"), ctx)).toBe(true);
    expect(matches(swiggy, spend("petrol"), ctx)).toBe(false);
  });

  it("respects amount range, kind and off", () => {
    const big: Rule = { ...swiggy, min: 500, max: 1000 };
    expect(matches(big, spend("swiggy", 499), ctx)).toBe(false);
    expect(matches(big, spend("swiggy", 700), ctx)).toBe(true);
    expect(matches(big, spend("swiggy", 1001), ctx)).toBe(false);
    expect(matches({ ...swiggy, kind: "income" }, spend("swiggy"), ctx)).toBe(false);
    expect(matches({ ...swiggy, off: true }, spend("swiggy"), ctx)).toBe(false);
  });

  it("looks only at the field asked for", () => {
    const bySender: Rule = { id: "s", contains: "HDFCBK", field: "sender", page: "hdfc" };
    expect(matches(bySender, spend("hdfcbk"), ctx)).toBe(false);
    expect(matches(bySender, spend("x"), { accounts, sender: "VM-HDFCBK" })).toBe(true);
    const byNote: Rule = { id: "n", contains: "hdfcbk", field: "note", category: "Bills" };
    expect(matches(byNote, spend("x"), { accounts, sender: "VM-HDFCBK" })).toBe(false);
  });

  it("sets category, place and note", () => {
    const r: Rule = { id: "r", contains: "jio", field: "any", category: "bills", page: "hdfc", note: "Jio recharge" };
    const { entry, used } = applyRules([r], spend("jio 299"), ctx);
    expect(entry).toMatchObject({ kind: "expense", from: "hdfc", category: "Bills", note: "Jio recharge" });
    expect(used).toEqual(["r"]);
  });

  it("a person page turns spending into money given to them", () => {
    const r: Rule = { id: "r", contains: "ravi", field: "party", page: "ravi" };
    const { entry } = applyRules([r], spend("Ravi Kumar"), ctx);
    expect(entry).toMatchObject({ kind: "transfer", from: "cash", to: "ravi", category: undefined });
    const got = applyRules([r], { ...spend("ravi"), kind: "income" as const, from: undefined, to: "hdfc" }, ctx).entry;
    expect(got).toMatchObject({ kind: "transfer", from: "ravi", to: "hdfc" });
  });

  it("ignores archived pages and leaves fixes alone", () => {
    const r: Rule = { id: "r", contains: "x", field: "any", page: "old" };
    expect(applyRules([r], spend("x"), ctx).entry.from).toBe("cash");
    const fix = { ...spend("swiggy"), action: "fix" as const };
    expect(applyRulesAll([swiggy], [fix, spend("swiggy")], ctx).map((p) => p.category)).toEqual(["Other", "Food"]);
  });

  it("sorts old entries with no category, only the category", () => {
    const t = (id: string, note: string, category?: string) => ({ id, kind: "expense", amount: 100, date: "2026-12-01", from: "cash", note, category }) as Txn;
    const out = categoriseByRules([swiggy, { id: "p", contains: "swiggy", field: "any", page: "hdfc" }], [t("a", "swiggy"), t("b", "swiggy", "Travel"), t("c", "bus")], accounts);
    expect(out).toEqual([{ id: "a", category: "Food" }]);
  });

  it("cleans the form and refuses a rule that does nothing", () => {
    expect(cleanRule({ id: "x", contains: "  ", category: "Food" })).toBeUndefined();
    expect(cleanRule({ id: "x", contains: "uber" })).toBeUndefined();
    expect(cleanRule({ id: "x", contains: "uber", category: "Travel", min: "900" as any, max: "100" as any })).toEqual({ id: "x", contains: "uber", field: "any", category: "Travel", min: 100, max: 900 });
    expect(describeRule({ id: "x", contains: "uber", field: "any", category: "Travel", max: 500 }, accounts)).toBe("uber ≤500 → Travel");
  });
});
