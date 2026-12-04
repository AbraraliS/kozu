import { describe, expect, it } from "vitest";
import { daysBetween, spentByDay, weekPageDays, weekPageOf } from "../src/lib/insights";

describe("week pages", () => {
  it("counts days across months and years", () => {
    expect(daysBetween("2026-12-01", "2026-12-04")).toBe(3);
    expect(daysBetween("2025-12-31", "2026-01-01")).toBe(1);
    expect(daysBetween("2024-02-28", "2024-03-01")).toBe(2);
  });
  it("finds the page of a day and its seven days", () => {
    expect(weekPageOf("2026-12-04", "2026-12-04")).toBe(0);
    expect(weekPageOf("2026-11-28", "2026-12-04")).toBe(0);
    expect(weekPageOf("2026-11-27", "2026-12-04")).toBe(1);
    expect(weekPageDays(1, "2026-12-04")).toEqual(["2026-11-21", "2026-11-22", "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27"]);
  });
  it("sums only spending per day", () => {
    const m = spentByDay([
      { date: "2026-12-01", kind: "expense", amount: 100, category: "Food" },
      { date: "2026-12-01", kind: "expense", amount: 50, category: "Fuel" },
      { date: "2026-12-01", kind: "income", amount: 900, category: "Salary" },
    ] as any);
    expect(m.get("2026-12-01")).toBe(150);
  });
});
