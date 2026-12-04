import { describe, expect, it } from "vitest";
import { dateIn } from "../src/lib/when";
import { parseDiary } from "../src/lib/parse";
import type { Account } from "../src/lib/money";

const DAY = "2026-12-04"; // a Friday

describe("date words", () => {
  it.each([
    ["kal petrol 500", "2026-12-03"],
    ["yesterday chai 50", "2026-12-03"],
    ["parso 2000 Rahul ko diye", "2026-12-02"],
    ["3 din pehle bijli bill 1200", "2026-12-01"],
    ["2 tarikh ko rent 8000", "2026-12-02"],
    ["on 28th salary 50000", "2026-11-28"],
    ["monday ko 300 doodh", "2026-11-30"],
    ["somvare 300 doodh", "2026-11-30"],
    ["friday 400 movie", "2026-11-27"],
    ["12/11 ko 999 amazon", "2026-11-12"],
    ["25/12 gift 500", "2025-12-25"],
  ])("%s", (s, d) => expect(dateIn(s, DAY).date).toBe(d));
  it("leaves the amount alone", () => {
    expect(dateIn("2 tarikh ko rent 8000", DAY).text).toBe("rent 8000");
    expect(dateIn("petrol 500", DAY).date).toBeUndefined();
  });
  it("puts a whole sentence on that day", () => {
    const A: Account[] = [{ id: "cash", name: "Cash", kind: "cash" }];
    const r = parseDiary("Kal petrol 500 aur chai 50. Aaj doodh 60", A, DAY);
    expect(r.entries.map((e) => [e.date, e.amount])).toEqual([["2026-12-03", 500], ["2026-12-03", 50], [DAY, 60]]);
  });
});
