import { describe, expect, it } from "vitest";
import { insights, suggestions, week } from "../src/lib/insights";
import type { Txn } from "../src/lib/money";

const tx = (date: string, amount: number, category = "Food", kind: Txn["kind"] = "expense"): Txn => ({ id: date + amount, kind, amount, date, category });
const fmt = (n: number) => `₹${n}`;

describe("insights", () => {
  const list = [tx("2026-12-04", 300), tx("2026-12-02", 200, "Fuel"), tx("2026-11-26", 1000), tx("2026-12-03", 999, "Balance fix"), tx("2026-12-04", 5000, "Salary", "income")];
  it("sums each day of the week", () => {
    const w = week(list, "2026-12-04");
    expect(w).toHaveLength(7);
    expect(w[6]).toEqual({ day: "2026-12-04", out: 300 });
    expect(w[4].out).toBe(200);
    expect(w[5].out).toBe(0); // balance fix is not spending
  });
  it("compares weeks and finds the top category", () => {
    const i = insights(list, "2026-12-04", fmt);
    expect(i[0].text).toBe("₹500 spent in 7 days, 50% less than the week before");
    expect(i[1].text).toBe("Food is 60% of this month's spending (₹300)");
  });
  it("suggests questions", () => {
    expect(suggestions(list, "2026-12-04")[0]).toBe("Where did my money go this week?");
  });
});

describe("budget warning in For You", () => {
  it("puts the worst budget first, only when there is a plan", () => {
    const list = [tx("2026-12-02", 1200), tx("2026-12-03", 100, "Fuel")];
    const out = insights(list, "2026-12-05", fmt, { plans: { "2026-12": { Food: 1000 } } });
    expect(out[0]).toEqual({ icon: "warn", text: "Food is ₹200 over budget this month" });
    expect(insights(list, "2026-12-05", fmt).some((i) => i.icon === "warn")).toBe(false);
    expect(insights(list, "2026-12-05", fmt, { plans: { "2026-12": { Food: 5000 } } }).some((i) => i.icon === "warn")).toBe(false);
  });
});
