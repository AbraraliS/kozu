import { describe as group, expect, it } from "vitest";
import { autoPostable, describe, dueRecurring, occurrences, reminderText, upcomingRecurring, upcomingTotals, type Recurring } from "../src/lib/recurring";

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

group("auto repeats and upcoming bills", () => {
  const accounts = [{ id: "bank", name: "Bank", kind: "bank" as const }, { id: "gone", name: "Old", kind: "bank" as const, archived: true }];
  it("lists what comes in the next week, soonest first", () => {
    const wifi: Recurring = { ...rent, id: "w", amount: 700, day: 9, note: "WiFi" };
    const up = upcomingRecurring([rent, wifi, { ...rent, id: "p", paused: true }], "2026-12-04");
    expect(up.map((u) => [u.r.id, u.date])).toEqual([["r1", "2026-12-05"], ["w", "2026-12-09"]]);
    expect(upcomingRecurring([{ ...rent, last: "2026-12-05" }], "2026-12-04")).toEqual([]);
    expect(upcomingTotals(up)).toEqual({ out: 12700, in: 0 });
  });
  it("books by itself only when sure", () => {
    const due = (r: Recurring, date = "2026-12-05") => ({ r, date });
    const auto = { ...rent, auto: true };
    expect(autoPostable([due(auto)], accounts, "2026-12-05")).toHaveLength(1);
    expect(autoPostable([due(rent)], accounts, "2026-12-05")).toHaveLength(0); // not marked auto
    expect(autoPostable([due({ ...auto, from: "gone" })], accounts, "2026-12-05")).toHaveLength(0); // page archived
    expect(autoPostable([due({ ...auto, from: undefined })], accounts, "2026-12-05")).toHaveLength(0);
    expect(autoPostable([due(auto, "2026-11-05")], accounts, "2026-12-05")).toHaveLength(0); // a month late: ask
  });
});
