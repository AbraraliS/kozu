import { describe, expect, it } from "vitest";
import { budgetLeft, planFor, type Txn } from "../src/lib/money";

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
