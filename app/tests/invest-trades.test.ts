import { afterEach, describe, expect, it, vi } from "vitest";
import { setHomeCurrency } from "../src/lib/currency";
import { addTrade, earned, holdingValue, maturityReminders, summary, tradeProblem, xirr, yearly, yearlyAll, type Holding } from "../src/lib/invest";
import { appProblem, byStage, dematIds, dropApp, fyOf, idsProblem, ipoStage, type Ipo, type IpoApp } from "../src/lib/ipo";
import { fetchPrices } from "../src/lib/prices";

afterEach(() => { setHomeCurrency("INR"); vi.unstubAllGlobals(); });
const share: Holding = { id: "h", asset: "stock", name: "Sample", units: 10, invested: 1000, price: 100, since: "2025-12-23" };

describe("buying more, selling part, dividends", () => {
  it("keeps units, cost and profit right through a buy, a part sale and a dividend", () => {
    let h = addTrade(share, { id: "1", kind: "buy", date: "2026-03-01", units: 10, amount: 1400 });
    expect(h).toMatchObject({ units: 20, invested: 2400, price: 140 });
    h = addTrade(h, { id: "2", kind: "sell", date: "2026-06-01", units: 5, amount: 800 });
    expect(h).toMatchObject({ units: 15, invested: 1800, price: 160 });
    h = addTrade(h, { id: "3", kind: "income", date: "2026-07-01", amount: 50 });
    expect(earned(h)).toEqual({ sales: 200, income: 50, total: 250 });
    expect(holdingValue(h, "2026-12-23")).toBe(2400);
    expect(h.closed).toBeFalsy();
  });
  it("closes when all is sold and stays out of the total", () => {
    const h = addTrade(share, { id: "1", kind: "sell", date: "2026-12-23", units: 10, amount: 1200 });
    expect(h).toMatchObject({ units: 0, invested: 0, closed: true });
    expect(earned(h).total).toBe(200);
    expect(summary([h], "2026-12-23").current).toBe(0);
    expect(yearly(h, "2026-12-23")).toBeCloseTo(20, 0);
  });
  it("keeps a live price that has a code", () => {
    expect(addTrade({ ...share, asset: "mf", code: "1" }, { id: "1", kind: "buy", date: "2026-03-01", units: 1, amount: 500 }).price).toBe(100);
  });
  it("follows the last trade for a share, whose symbol is only a label", () => {
    expect(addTrade({ ...share, code: "SMPL" }, { id: "1", kind: "buy", date: "2026-03-01", units: 1, amount: 130 }).price).toBe(130);
  });
  it("says what is wrong", () => {
    expect(tradeProblem(share, { kind: "sell", date: "2026-01-01", units: 11, amount: 5 })).toBe("You hold 10.");
    expect(tradeProblem(share, { kind: "buy", date: "2026-01-01", amount: 5 })).toBe("Add how many.");
    expect(tradeProblem(share, { kind: "income", date: "2026-01-01", amount: 5 })).toBeNull();
  });
});

it("reminds a week before a deposit matures and on the day, never in the past", () => {
  const fd: Holding = { id: "f", asset: "fd", name: "FD", invested: 1, maturity: "2027-01-05" };
  expect(maturityReminders([fd, { ...fd, closed: true }], "2026-12-23").map((r) => r.date)).toEqual(["2026-12-29", "2027-01-05"]);
  expect(maturityReminders([fd], "2027-01-02").map((r) => r.date)).toEqual(["2027-01-05"]);
  expect(maturityReminders([fd], "2027-01-06")).toEqual([]);
});

describe("yearly return", () => {
  it("is the plain rate for one year, and says nothing for a few days", () => {
    expect(xirr([{ date: "2025-01-01", amount: -1000 }, { date: "2026-01-01", amount: 1100 }])).toBeCloseTo(10, 1);
    expect(xirr([{ date: "2026-01-01", amount: -1000 }, { date: "2026-01-10", amount: 1100 }])).toBeUndefined();
    expect(xirr([{ date: "2025-01-01", amount: -1000 }, { date: "2026-01-01", amount: 500 }])).toBeCloseTo(-50, 1);
  });
  it("matches a deposit's own rate", () => {
    const fd: Holding = { id: "f", asset: "fd", name: "FD", invested: 1000, rate: 7, start: "2025-12-23", compound: "yearly" };
    expect(yearly(fd, "2026-12-23")).toBeCloseTo(7, 1);
    const rd: Holding = { id: "r", asset: "rd", name: "RD", invested: 1000, rate: 7, start: "2024-12-23" };
    expect(yearly(rd, "2026-12-23")).toBeCloseTo(7.2, 0);
  });
  it("needs a first day on every open holding for the total", () => {
    expect(yearlyAll([share, { ...share, id: "x", since: undefined }], "2026-12-23")).toBeUndefined();
    expect(yearlyAll([{ ...share, price: 110 }], "2026-12-23")).toBeCloseTo(10, 0);
  });
});

describe("outside India", () => {
  it("asks for coin prices in the home currency", async () => {
    setHomeCurrency("USD");
    const get = vi.fn(async (_url: string) => ({ ok: true, json: async () => ({ bitcoin: { usd: 90000 } }) }));
    vi.stubGlobal("fetch", get);
    const r = await fetchPrices([{ id: "b", asset: "crypto", name: "Bitcoin", code: "bitcoin", invested: 1 }]);
    expect(get.mock.calls[0][0]).toContain("vs_currencies=usd");
    expect(r).toEqual({ prices: { b: 90000 }, failed: [] });
  });
  it("uses the calendar year and neutral words", () => {
    expect(fyOf("2026-02-10")).toBe("2025-26");
    setHomeCurrency("USD");
    expect(fyOf("2026-02-10")).toBe("2026");
    expect(dematIds().map((x) => x.label)).toEqual(["Tax ID", "Broker account number", "Bank account"]);
    expect(idsProblem({ pan: "123-45" })).toBeUndefined();
  });
});

describe("IPO sections and edits", () => {
  const app = (id: string, p: Partial<IpoApp> = {}): IpoApp => ({ id, demat: id, name: id, mine: true, route: "block", bank: "b", lots: 1, on: "2026-12-01", ...p });
  const ipo: Ipo = { id: "i", name: "Sample", price: 100, lot: 10, apps: [app("a"), app("b", { result: "yes", shares: 10, resultOn: "2026-12-05" }), app("c", { result: "no", resultOn: "2026-12-05" })] };
  it("groups by what needs doing", () => {
    expect(ipoStage(ipo)).toBe("applied");
    expect(byStage(ipo.apps, (a) => (a.result ? "done" : "applied")).map((g) => [g.stage, g.items.length])).toEqual([["applied", 1], ["done", 2]]);
  });
  it("checks an edited application", () => {
    expect(appProblem(ipo, app("a", { lots: 2 }))).toBeNull();
    expect(appProblem(ipo, app("a", { lots: 0 }))).toBeTruthy();
    expect(appProblem(ipo, app("b", { result: "yes", shares: 20 }))).toContain("20 shares");
    expect(appProblem(ipo, app("b", { on: "2026-12-06", resultOn: "2026-12-05" }))).toContain("Check the day");
    expect(appProblem(ipo, app("a", { bank: undefined }))).toContain("bank");
    expect(dropApp(ipo, "a").apps.map((a) => a.id)).toEqual(["b", "c"]);
  });
});
