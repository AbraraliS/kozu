import { describe, expect, it } from "vitest";
import { averageSpend, budgetAlerts, budgetLeft, emiFor, leftToPlan, loanSchedule, netWorthTrend, planFor, savingsRate, type Account, type Txn } from "../src/lib/money";

const spend = (date: string, category: string, amount: number) =>
  ({ id: date + category + amount, kind: "expense", date, category, amount, from: "cash" }) as unknown as Txn;

describe("monthly budget", () => {
  const plans = { "2026-10": { Food: 5000 }, "2026-12": { Food: 6000, Fuel: 2000 } };

  it("uses the latest earlier month's targets for a month without its own", () => {
    expect(planFor(plans, "2026-11")).toEqual({ Food: 5000 });
    expect(planFor(plans, "2026-09")).toEqual({});
    expect(planFor(plans, "2026-12")).toEqual({ Food: 6000, Fuel: 2000 });
  });

  it("works out what is left, without rollover", () => {
    const rows = budgetLeft([spend("2026-11-02", "Food", 4200), spend("2026-10-05", "Food", 100)], plans, "2026-11");
    expect(rows).toEqual([{ name: "Food", target: 5000, carried: 0, spent: 4200, left: 800 }]);
  });

  it("carries unspent money forward month by month, never an overspend", () => {
    const txns = [spend("2026-10-02", "Food", 4000), spend("2026-11-02", "Food", 5500), spend("2026-12-02", "Fuel", 2500)];
    // Oct: 1000 left -> Nov: 5000 + 1000 - 5500 = 500 left -> Dec: 6000 + 500.
    const dec = budgetLeft(txns, plans, "2026-12", true);
    expect(dec.find((r) => r.name === "Food")).toMatchObject({ carried: 500, left: 6500 });
    expect(dec.find((r) => r.name === "Fuel")).toMatchObject({ carried: 0, left: -500 });
    const over = budgetLeft([spend("2026-10-02", "Food", 9000)], plans, "2026-11", true);
    expect(over[0]).toMatchObject({ carried: 0, left: 5000 });
  });
});

const got = (date: string, amount: number) => ({ id: "i" + date + amount, kind: "income", date, category: "Salary", amount, to: "cash" }) as unknown as Txn;

describe("budget helpers", () => {
  it("fills targets from the average of the months before, rounded up", () => {
    const txns = [spend("2026-09-03", "Food", 3000), spend("2026-10-03", "Food", 4100), spend("2026-11-03", "Food", 5000), spend("2026-11-04", "Fuel", 900), spend("2026-11-05", "Other", 50), spend("2026-12-01", "Food", 99999)];
    expect(averageSpend(txns, "2026-12")).toEqual({ Food: 4100, Fuel: 300 });
    // Only months with entries count: one month of data is not split three ways.
    expect(averageSpend([spend("2026-11-03", "Food", 3000)], "2026-12")).toEqual({ Food: 3000 });
    expect(averageSpend([], "2026-12")).toEqual({});
  });

  it("shows income left to plan, using past income before this month's arrives", () => {
    expect(leftToPlan([got("2026-12-01", 50000)], { Food: 6000, Rent: 15000 }, "2026-12")).toEqual({ income: 50000, planned: 21000, left: 29000, expected: false });
    expect(leftToPlan([got("2026-10-01", 40000), got("2026-11-01", 50000)], { Food: 5000 }, "2026-12")).toEqual({ income: 45000, planned: 5000, left: 40000, expected: true });
  });

  it("warns when over, or spending too fast early in the month", () => {
    const p = { "2026-12": { Food: 1000, Fuel: 1000, Rent: 1000 } };
    const txns = [spend("2026-12-02", "Food", 1200), spend("2026-12-03", "Fuel", 950), spend("2026-12-03", "Rent", 500)];
    expect(budgetAlerts(txns, p, "2026-12", "2026-12-05")).toEqual([
      { name: "Food", kind: "over", amount: 200, pct: 120 },
      { name: "Fuel", kind: "pace", amount: 50, pct: 95 },
    ]);
    // Late in the month 95% used is fine.
    expect(budgetAlerts(txns, p, "2026-12", "2026-12-28").map((a) => a.name)).toEqual(["Food"]);
  });

  it("works out savings rate and net worth by month", () => {
    expect(savingsRate(50000, 40000)).toBe(20);
    expect(savingsRate(0, 100)).toBeUndefined();
    const acc: Account[] = [{ id: "cash", name: "Cash", kind: "cash", opening: 1000, openingDate: "2026-01-01" }];
    const trend = netWorthTrend(acc, [got("2026-11-10", 500), spend("2026-12-02", "Food", 200)], "2026-12", 3);
    expect(trend).toEqual([{ month: "2026-10", mine: 1000 }, { month: "2026-11", mine: 1500 }, { month: "2026-12", mine: 1300 }]);
  });
});

describe("loan EMI", () => {
  it("matches the usual EMI formula", () => {
    // 10 lakh at 10% for 20 years: about 9,650 a month.
    expect(Math.round(emiFor(1000000, 10, 240))).toBe(9650);
    expect(emiFor(12000, 0, 12)).toBe(1000);
    expect(emiFor(0, 10, 12)).toBe(0);
  });
  it("pays the loan to zero and adds up the interest", () => {
    const s = loanSchedule(100000, 12, 12);
    expect(s.rows).toHaveLength(12);
    expect(s.rows[0]).toMatchObject({ n: 1, interest: 1000 });
    expect(s.rows[11].balance).toBe(0);
    expect(s.totalInterest).toBeGreaterThan(6600);
    expect(s.totalInterest).toBeLessThan(6650);
    expect(s.owed).toBe(100000);
    expect(loanSchedule(100000, 12, 12, 6).owed).toBeCloseTo(s.rows[5].balance);
  });
});

import { budgetPace, coverOverspending } from "../src/lib/money";
describe("cover overspending (Actual Budget style)", () => {
  it("moves leftover money to categories that went over, biggest leftover first", () => {
    const rows = [
      { name: "Food", target: 5000, left: -800 },
      { name: "Fuel", target: 3000, left: 500 },
      { name: "Fun", target: 2000, left: 1000 },
    ];
    const r = coverOverspending(rows, { Food: 5000, Fuel: 3000, Fun: 2000 });
    expect(r.plan).toEqual({ Food: 5800, Fuel: 3000, Fun: 1200 });
    expect(r.moves).toEqual([{ from: "Fun", to: "Food", amount: 800 }]);
  });
  it("covers as much as there is", () => {
    const r = coverOverspending([{ name: "A", target: 100, left: -300 }, { name: "B", target: 100, left: 50 }], { A: 100, B: 100 });
    expect(r.plan).toEqual({ A: 150, B: 50 });
  });
  it("shows the pace against the calendar", () => {
    expect(budgetPace(600, 1000, "2026-12-10")).toEqual({ share: 0.6, ahead: true });
    expect(budgetPace(200, 1000, "2026-12-20")).toEqual({ share: 0.2, ahead: false });
  });
});
