import { describe, expect, it } from "vitest";
import { allSpends, findSpends, repeating, totalOf, trend } from "../src/lib/cardspends";
import { leftOn, provedVpa, type Bill } from "../src/lib/bills";
import { engravingOf, ENGRAVED } from "../src/lib/cards";
import { searchAll } from "../src/lib/search";
import { productOf } from "../src/lib/mail";

// Made-up bills only.
const bill = (day: string, lines: [string, string, number][], x: Partial<Bill> = {}): Bill => ({ id: `b${day}`, bank: "hdfc", last4: "2222", day, total: 1000, from: "pdf", lines, ...x });
const three = [bill("2026-10-16", [["2026-10-05", "NETFLIX", 64900], ["2026-10-07", "ZOMATO", 30000]]), bill("2026-11-16", [["2026-11-05", "NETFLIX", 64900], ["2026-11-01", "BBPS Payment", -100000]]), bill("2026-12-16", [["2026-12-05", "NETFLIX", 69900], ["2026-12-06", "ZOMATO", 5000], ["2026-12-08", "ZOMATO", 45000], ["2026-12-09", "ZOMATO", -5000]], { id: "x", bank: "icici", last4: "4444" })];
describe("every spend on every card", () => {
  const all = allSpends(three);
  it("newest first, without bill payments", () => { expect(all.map((s) => s.day)).toEqual(["2026-12-09", "2026-12-08", "2026-12-06", "2026-12-05", "2026-11-05", "2026-10-07", "2026-10-05"]); expect(totalOf(all.slice(0, 3))).toBe(45000); });
  it("is found by shop, category, card or amount", () => {
    expect(findSpends(all, "zomato 450")).toHaveLength(1); expect(findSpends(all, "FOOD 4444")).toHaveLength(3); expect(findSpends(all, "₹649")).toHaveLength(2); expect(findSpends(all, "nothing")).toEqual([]); expect(findSpends(all, " ")).toHaveLength(7);
  });
  it("the owner's rule decides the category", () => expect(findSpends(allSpends(three, [{ id: "r", contains: "zomato", field: "any", category: "Family" }]), "family")).toHaveLength(4));
  it("points out what comes back every month, and only that", () => { expect(repeating(all)).toEqual([{ name: "Netflix", a: 69900, day: "2026-12-05", cat: "Subscriptions" }]); expect(repeating(allSpends(three.slice(0, 2)))).toEqual([]); });
  it("bills over time, oldest first", () => expect(trend([...three].reverse(), 2).map((x) => x.day)).toEqual(["2026-11-16", "2026-12-16"]));
});
it("the main search finds card spends too", () => {
  const find = (q: string) => searchAll({ accounts: [], txns: [], cards: [], notes: [], holdings: [], spends: allSpends(three), cardLabel: () => "" }, q, 60, "2026-12-20").spends.map((s) => s.day);
  expect(find("zomato over 100")).toEqual(["2026-12-08", "2026-10-07"]); expect(find("649")).toEqual(["2026-11-05", "2026-10-05"]); expect(find("last month")).toEqual(["2026-11-05"]);
});
describe("one payment, many messages", () => {
  const b = (heard: [string, number, string][]) => bill("2026-12-16", [], { total: 100000, heard: heard.map(([id, a, d]) => ({ id, a, d })) });
  it("SMS, mail and CRED's receipt about one payment count once", () => expect(leftOn(b([["1", 20000, "2026-12-20"], ["m:1", 20000, "2026-12-21"], ["c:1", 20000, "2026-12-18"]]))).toBe(80000));
  it("two real payments of one amount stay two", () => {
    expect(leftOn(b([["1", 20000, "2026-12-20"], ["2", 20000, "2026-12-21"], ["m:1", 20000, "2026-12-20"], ["m:2", 20000, "2026-12-21"]]))).toBe(60000);
    expect(leftOn(b([["c:1", 20000, "2026-12-18"], ["c:2", 20000, "2026-12-24"]]))).toBe(60000);
    expect(leftOn(b([["1", 20000, "2026-12-18"], ["c:2", 20000, "2026-12-24"]]))).toBe(60000);
  });
  it("a UPI ID is proved when the bank saw that payment", () => {
    const pays = [{ id: "p", a: 100, at: "2026-12-20T10:00:00", how: "upi" as const, s: "paid" as const, to: "x@bank" }];
    expect(provedVpa([{ ...b([["1", 100, "2026-12-20"]]), pays }], "x@bank")).toBe(true);
    expect(provedVpa([{ ...b([["1", 200, "2026-12-20"]]), pays }], "x@bank")).toBe(false);
    expect(provedVpa([{ ...b([["1", 100, "2026-12-20"]]), pays }], "y@bank")).toBe(false);
  });
});
it("card names from the statement's subject", () => {
  expect(productOf("axis", "Your Flipkart Axis Bank Credit Card Statement ending XX11")).toBe("Flipkart"); expect(productOf("hdfc", "Your HDFC Bank - Regalia Gold Credit Card Statement")).toBe("Regalia Gold"); expect(productOf("idfc", "FIRST Wealth Credit Card Statement")).toBe("Wealth"); expect(productOf("icici", "ICICI Bank Credit Card Statement")).toBeUndefined();
});
it("each card keeps its engraving, and all are used", () => { const of = (n: number) => engravingOf({ number: String(n) }); expect(of(1234)).toBe(of(1234)); expect(new Set(Array.from({ length: 200 }, (_, i) => of(1000 + i))).size).toBe(ENGRAVED.length); });
