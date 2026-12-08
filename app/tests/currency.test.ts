import { afterEach, describe, expect, it } from "vitest";
import { balancesInHome, currencyForLocale, currencyOf, fetchRates, foreignCodes, formatMoney, groupPlain, rateFrom, searchCurrencies, setHomeCurrency, toHome } from "../src/lib/currency";
import { balances, inHome, totals, type Account, type Txn } from "../src/lib/money";
import { parseAmount, parseClause } from "../src/lib/parse";

afterEach(() => setHomeCurrency("INR"));

describe("formatMoney", () => {
  it("keeps the old rupee look", () => {
    expect(formatMoney(125000)).toBe("₹1,25,000");
    expect(formatMoney(-12.5)).toBe("−₹12.5");
    expect(formatMoney(40, "INR", { sign: true })).toBe("+₹40");
    expect(formatMoney(150000, "INR", { short: true })).toBe("₹1.5L");
    expect(formatMoney(30000000, "INR", { short: true })).toBe("₹3.0Cr");
    expect(formatMoney(45000, "INR", { short: true })).toBe("₹45k");
  });
  it("formats other currencies", () => {
    expect(formatMoney(125000, "USD")).toBe("$125,000");
    expect(formatMoney(1234.567, "EUR")).toBe("€1,234.57");
    expect(formatMoney(1500, "JPY")).toBe("¥1,500");
    expect(formatMoney(10, "CHF")).toBe("CHF 10");
    expect(formatMoney(1200000, "USD", { short: true })).toBe("$1.2M");
    expect(formatMoney(45000, "GBP", { short: true })).toBe("£45K");
    expect(formatMoney(5e9, "USD", { short: true })).toBe("$5.0B");
    expect(formatMoney(1234, "USD", { bare: true })).toBe("1,234");
  });
  it("uses the home currency by default", () => {
    setHomeCurrency("AED");
    expect(formatMoney(50)).toBe("AED 50");
  });
  it("groups without Intl", () => {
    expect(groupPlain(1250000.5, 2, true)).toBe("12,50,000.5");
    expect(groupPlain(1250000, 2, false)).toBe("1,250,000");
  });
  it("finds currencies", () => {
    expect(currencyOf("usd").symbol).toBe("$");
    expect(currencyOf("XYZ").symbol).toBe("XYZ");
    expect(searchCurrencies("dollar").map((c) => c.code)).toContain("CAD");
    expect(currencyForLocale("en-US")).toBe("USD");
    expect(currencyForLocale("de_DE")).toBe("EUR");
    expect(currencyForLocale("en-IN")).toBe("INR");
    expect(currencyForLocale("en")).toBe("INR");
  });
});

describe("conversion", () => {
  const accounts: Account[] = [
    { id: "c", name: "Cash", kind: "cash", opening: 1000 },
    { id: "u", name: "US bank", kind: "bank", opening: 100, currency: "USD" },
    { id: "e", name: "Euro cash", kind: "cash", opening: 50, currency: "EUR" },
  ];
  it("converts with rates and leaves out a page with no rate", () => {
    expect(toHome(10, "USD", { USD: 83 }, "INR")).toBe(830);
    expect(toHome(10, "EUR", {}, "INR")).toBeNull();
    const r = balancesInHome(accounts, { c: 1000, u: 100, e: 50 }, { USD: 83 }, "INR");
    expect(r.bal).toEqual({ c: 1000, u: 8300 });
    expect(r.missing.map((a) => a.id)).toEqual(["e"]);
    expect(foreignCodes(accounts, "INR")).toEqual(["EUR", "USD"]);
  });
  it("totals in home currency", () => {
    setHomeCurrency("INR", { USD: 83 });
    const t = totals(accounts, balances(accounts, []));
    expect(t.inHand).toBe(1000 + 8300);
    expect(t.missing.map((a) => a.name)).toEqual(["Euro cash"]);
  });
  it("a cross-currency move adds what arrived", () => {
    const txns: Txn[] = [{ id: "1", kind: "transfer", amount: 830, toAmount: 10, from: "c", to: "u", date: "2026-12-01" }];
    const b = balances(accounts, txns);
    expect(b.c).toBe(170);
    expect(b.u).toBe(110);
  });
  it("entries on a foreign page convert for totals", () => {
    setHomeCurrency("INR", { USD: 80 });
    const list = inHome([{ id: "1", kind: "expense", amount: 5, from: "u", date: "2026-12-01" }, { id: "2", kind: "expense", amount: 5, from: "e", date: "2026-12-01" }], accounts);
    expect(list).toHaveLength(1);
    expect(list[0].amount).toBe(400);
  });
  it("reads frankfurter answers", async () => {
    expect(rateFrom({ base: "USD", rates: { INR: 83.2 } }, "INR")).toBe(83.2);
    const get = (async () => ({ ok: true, json: async () => ({ rates: { INR: 90 } }) })) as any;
    expect(await fetchRates(["EUR"], "INR", get)).toEqual({ EUR: 90 });
    const off = (async () => { throw new Error("offline"); }) as any;
    await expect(fetchRates(["EUR"], "INR", off)).rejects.toThrow();
  });
});

describe("reading amounts in other currencies", () => {
  it("reads symbols and codes before or after", () => {
    setHomeCurrency("USD");
    expect(parseAmount("$45 lunch")?.value).toBe(45);
    expect(parseAmount("coffee 4.50 USD")?.value).toBe(4.5);
    expect(parseAmount("€12 taxi")?.value).toBe(12);
    expect(parseAmount("rent 1,200 dollars")?.value).toBe(1200);
    setHomeCurrency("AED");
    expect(parseAmount("AED 250 groceries")?.value).toBe(250);
    expect(parseAmount("Rs 500")?.value).toBe(500);
  });
  it("keeps the currency out of the note", () => {
    setHomeCurrency("USD");
    const p = parseClause("$45 lunch cash", [{ id: "c", name: "Cash", kind: "cash" } as any]);
    expect(p?.amount).toBe(45);
    expect(p?.note || "").not.toContain("$");
    const q = parseClause("taxi 20 usd cash", [{ id: "c", name: "Cash", kind: "cash" } as any]);
    expect(q?.amount).toBe(20);
    expect((q?.note || "").toLowerCase()).not.toContain("usd");
  });
});
