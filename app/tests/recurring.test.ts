import { describe as group, expect, it } from "vitest";
import { describe, dueRecurring, occurrences, reminderText, type Recurring } from "../src/lib/recurring";

const rent: Recurring = { id: "r1", kind: "expense", amount: 12000, from: "bank", category: "Home", note: "Rent", every: "month", day: 5, start: "2026-09-01" };

group("recurring", () => {
  it("lists monthly dates after the last booked one", () => {
    expect(occurrences(rent, undefined, "2026-12-04")).toEqual(["2026-09-05", "2026-10-05", "2026-11-05"]);
    expect(occurrences(rent, "2026-10-05", "2026-12-05")).toEqual(["2026-11-05", "2026-12-05"]);
  });
  it("uses the last day in short months", () => {
    expect(occurrences({ every: "month", day: 31, start: "2027-01-01" }, undefined, "2027-04-30")).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
    expect(occurrences({ every: "month", day: 30, start: "2028-02-01" }, undefined, "2028-02-29")).toEqual(["2028-02-29"]);
  });
  it("handles weekly repeats", () => {
    // 2026-12-07 is a Monday
    expect(occurrences({ every: "week", day: 1, start: "2026-12-01" }, undefined, "2026-12-21")).toEqual(["2026-12-07", "2026-12-14", "2026-12-21"]);
  });
  it("shows at most three due per repeat, oldest first, and skips paused ones", () => {
    const due = dueRecurring([{ ...rent, start: "2026-01-01" }, { ...rent, id: "r2", paused: true }], "2026-12-04");
    expect(due.map((d) => d.date)).toEqual(["2026-09-05", "2026-10-05", "2026-11-05"]);
  });
  it("nothing is due once booked up to today", () => {
    expect(dueRecurring([{ ...rent, last: "2026-11-05" }], "2026-12-04")).toEqual([]);
  });
  it("describes itself in plain words", () => {
    expect(describe(rent)).toBe("Every month on the 5th");
    expect(describe({ every: "month", day: 22 })).toBe("Every month on the 22nd");
    expect(describe({ every: "week", day: 1 })).toBe("Every Monday");
  });
  it("writes a polite reminder", () => {
    expect(reminderText("Rahul", 2000)).toContain("₹2,000");
  });
});
