import { describe, expect, it } from "vitest";
import { agingBuckets, csvAmount, csvDate, distributeRemainder, duplicateLines, guessCsvMap, moveBudget, openItems, parseCsv, renameTag, simpleInterest, statementRows, tagTotals, transactionTags } from "../src/lib/actual";
import type { Txn } from "../src/lib/money";

const tx = (p: Partial<Txn>): Txn => ({ id: Math.random().toString(36).slice(2), kind: "expense", amount: 0, date: "2026-12-01", ...p }) as Txn;

describe("move budget between categories", () => {
  it("keeps the total exact and refuses to move more than is left", () => {
    const p = moveBudget({ Food: 5000, Fuel: 2000 }, "Food", "Fuel", 1234.56, 3000);
    expect(p).toEqual({ Food: 3765.44, Fuel: 3234.56 });
    expect(p.Food + p.Fuel).toBe(7000);
    expect(() => moveBudget({ Food: 5000 }, "Food", "Fuel", 4000, 3000)).toThrow(/only 3000/);
    expect(() => moveBudget({ Food: 5000 }, "Food", "Food", 1)).toThrow();
    expect(() => moveBudget({ Food: 5000 }, "Food", "Fuel", 0)).toThrow();
    expect(moveBudget({ Food: 100 }, "Food", "Gifts", 40)).toEqual({ Food: 60, Gifts: 40 });
  });
});

describe("tags", () => {
  it("reads #tags once, lower-cased, Unicode too, not inside words or e-mails", () => {
    expect(transactionTags("petrol #Trip #goa #trip (#घर)")).toEqual(["trip", "goa", "घर"]);
    expect(transactionTags("pay a#b or x@y.com#z")).toEqual([]);
  });
  it("totals spending per tag for a month", () => {
    const t = [tx({ amount: 500, note: "#trip fuel" }), tx({ amount: 300, note: "hotel #trip #goa" }), tx({ amount: 99, note: "#trip", date: "2026-11-30" }), tx({ kind: "income", amount: 9, note: "#trip" })];
    expect(tagTotals(t, "2026-12")).toEqual([{ tag: "trip", spent: 800, count: 2 }, { tag: "goa", spent: 300, count: 1 }]);
  });
  it("renames only that tag", () => {
    expect(renameTag("food #Trip #trip2 #trip", "trip", "#goa")).toBe("food #goa #trip2 #goa");
  });
});

describe("distribute remainder", () => {
  it("splits to the paisa with the leftover on the biggest shares", () => {
    expect(distributeRemainder(100, [1, 1, 1])).toEqual([33.34, 33.33, 33.33]);
    expect(distributeRemainder(0.05, [0, 0])).toEqual([0.03, 0.02]);
    const parts = distributeRemainder(999.99, [3, 2, 2, 0]);
    expect(Math.round(parts.reduce((s, x) => s + x, 0) * 100)).toBe(99999);
    expect(parts[3]).toBe(0);
  });
});

describe("bank statement CSV", () => {
  const csv = `﻿Txn Date,Narration,Withdrawal Amt.,Deposit Amt.,Closing Balance
05/12/26,"UPI/ZOMATO, ORDER",450.00,,"10,550.00"
06/12/2026,SALARY DEC,,"1,20,000.00","1,30,550.00"
bad row,,,,
07-Dec-2026,ATM CASH,"2,000.00",,"1,28,550.00"`;
  it("parses quoted fields and Indian number grouping", () => {
    const rows = parseCsv(csv);
    expect(rows[1][1]).toBe("UPI/ZOMATO, ORDER");
    expect(csvAmount("1,20,000.00")).toBe(120000);
    expect(csvAmount("(500.00)")).toBe(-500);
    expect(csvAmount("500 Dr")).toBe(-500);
    expect(csvAmount("-")).toBeNull();
  });
  it("reads dates in the usual forms, refuses impossible ones", () => {
    expect(csvDate("05/12/26")).toBe("2026-12-05");
    expect(csvDate("12/25/2026", false)).toBe("2026-12-25");
    expect(csvDate("7-Dec-2026")).toBe("2026-12-07");
    expect(csvDate("2026-02-30")).toBeNull();
    expect(csvDate("31/02/2026")).toBeNull();
  });
  it("maps columns, turns rows into spending and income, skips bad rows", () => {
    const [head, ...rest] = parseCsv(csv);
    const map = guessCsvMap(head, rest)!;
    expect(map).toMatchObject({ date: 0, note: 1, debit: 2, credit: 3, dayFirst: true });
    const r = statementRows(rest, map);
    expect(r.skipped).toBe(1);
    expect(r.rows.map((x) => [x.date, x.kind, x.amount])).toEqual([["2026-12-05", "expense", 450], ["2026-12-06", "income", 120000], ["2026-12-07", "expense", 2000]]);
  });
  it("signed single amount column", () => {
    const [head, ...rest] = parseCsv("Date;Description;Amount\n2026-12-01;Coffee;-120,5\n2026-12-02;Refund;80");
    const map = guessCsvMap(head, rest)!;
    expect(statementRows(rest, map).rows.map((x) => [x.kind, x.amount])).toEqual([["expense", 120.5], ["income", 80]]);
  });
  it("marks rows already in the book (e.g. from SMS) as duplicates, one match each", () => {
    const rows = [
      { date: "2026-12-05", amount: 450, kind: "expense" as const, note: "UPI ZOMATO", line: 2 },
      { date: "2026-12-05", amount: 450, kind: "expense" as const, note: "UPI SWIGGY", line: 3 },
      { date: "2026-12-09", amount: 99, kind: "expense" as const, note: "x", line: 4 },
    ];
    const book = [tx({ amount: 450, from: "sbi", date: "2026-12-04", note: "zomato" }), tx({ amount: 99, from: "sbi", date: "2026-12-01" })];
    expect([...duplicateLines(rows, book, "sbi")]).toEqual([2]);
  });
});

describe("khata: open debt, age and interest", () => {
  // Ravi (a person page): I gave 1000 on 1 Sep and 500 on 1 Nov; he paid back 1200 on 15 Nov.
  const t = [
    tx({ kind: "transfer", amount: 1000, from: "cash", to: "ravi", date: "2026-09-01" }),
    tx({ kind: "transfer", amount: 500, from: "cash", to: "ravi", date: "2026-11-01" }),
    tx({ kind: "transfer", amount: 1200, from: "ravi", to: "cash", date: "2026-11-15" }),
  ];
  it("payments settle the oldest advance first", () => {
    expect(openItems("ravi", t)).toEqual([{ date: "2026-11-01", amount: 300 }]);
  });
  it("buckets by age", () => {
    const open = openItems("ravi", t.slice(0, 2));
    expect(agingBuckets(open, "2026-12-12")).toEqual({ "0-30": 0, "31-60": 500, "61-90": 0, "90+": 1000, oldestDays: 102 });
  });
  it("simple interest on what is open (actual/365)", () => {
    expect(simpleInterest([{ date: "2026-01-01", amount: 10000 }], 12, "2027-01-01")).toBe(1200);
    expect(simpleInterest(openItems("ravi", t), 24, "2026-12-01")).toBe(5.92);
  });
  it("overpaying flips to the other side", () => {
    const over = [...t, tx({ kind: "transfer", amount: 500, from: "ravi", to: "cash", date: "2026-12-01" })];
    expect(openItems("ravi", over)).toEqual([{ date: "2026-12-01", amount: -200 }]);
  });
});
