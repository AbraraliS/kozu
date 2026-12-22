import { describe, expect, it } from "vitest";
import { afterPayment, dueReminders, dues, dueText, personTotals, statementText } from "../src/lib/khata";
import { checkGoal, goalState } from "../src/lib/goals";
import { guessCsvMap, matchStatement, parseCsv, reconcile, statementRows } from "../src/lib/actual";
import { ledger } from "../src/lib/ledger";
import type { Account, Txn } from "../src/lib/money";

const A = (id: string, kind: any, more = {}): Account => ({ id, name: id, kind, ...more });
const move = (id: string, date: string, from: string, to: string, amount: number, note = ""): Txn => ({ id, date, kind: "transfer", from, to, amount, note } as Txn);
const people = [A("Asha", "person", { due: "2026-12-25" }), A("Vikram", "person", { due: "2026-12-20" }), A("Zoya", "person", { due: "2026-12-21" }), A("SBI", "bank", { due: "2026-12-20" })];

describe("khata due dates", () => {
  const list = dues(people, { Asha: 500, Vikram: -200, Zoya: 0, SBI: 9 }, "2026-12-22");
  it("lists people with something open, soonest first; a settled page drops out", () => {
    expect(list.map((d) => [d.name, d.days])).toEqual([["Vikram", -2], ["Asha", 3]]);
    expect([0, 1, 3, -1, -2].map(dueText)).toEqual(["Due today", "Due tomorrow", "Due in 3 days", "Due yesterday", "2 days late"]);
  });
  it("reminds the day before, on the day and three days later, never in the past", () => {
    expect(dueReminders(list, "2026-12-22").map((r) => [r.page, r.date])).toEqual([["Vikram", "2026-12-23"], ["Asha", "2026-12-24"], ["Asha", "2026-12-25"], ["Asha", "2026-12-28"]]);
  });
});
describe("settling", () => {
  it("full, part and more than is open, both directions, exact to the paisa", () => {
    expect(afterPayment(500, 500)).toEqual({ left: 0, state: "settled" });
    expect(afterPayment(500.1, 200.05)).toEqual({ left: 300.05, state: "part" });
    expect(afterPayment(-500, 600)).toEqual({ left: 100, state: "over" });
    expect(afterPayment(500, 600)).toEqual({ left: -100, state: "over" });
  });
  it("sums a person's page and writes a statement to send", () => {
    const txns = [move("1", "2026-11-01", "SBI", "Asha", 1000, "loan"), move("2", "2026-12-05", "Asha", "SBI", 400, "upi")];
    expect(personTotals("Asha", txns)).toEqual({ given: 1000, got: 400, count: 2, last: "2026-12-05" });
    const text = statementText(people[0], ledger(people[0], txns, people, "2026-12-01", "2026-12-31"), "Dec");
    expect(text).toMatch(/Before: .*1,000.* to come/);
    expect(text).toMatch(/5 Dec 2026 {2}got .*400.* upi/);
    expect(text).toMatch(/Asha owes me .*600/);
  });
});
describe("goals", () => {
  it("follows a page or an amount put aside, and says what each month needs", () => {
    expect(goalState({ id: "g", name: "Fund", target: 1000, page: "SBI", at: 1 }, { SBI: 250 }, "2026-12-22")).toMatchObject({ saved: 250, left: 750, share: 0.25, perMonth: null });
    expect(goalState({ id: "g", name: "Trip", target: 12000, saved: 0, by: "2027-12-22", at: 1 }, {}, "2026-12-22").perMonth).toBe(1001);
    expect(goalState({ id: "g", name: "Trip", target: 100, saved: 40, by: "2026-12-30", at: 1 }, {}, "2026-12-22").perMonth).toBe(60);
    expect(goalState({ id: "g", name: "Old", target: 100, saved: 40, by: "2026-12-01", at: 1 }, {}, "2026-12-22")).toMatchObject({ late: true, perMonth: null });
    expect(goalState({ id: "g", name: "Neg", target: 100, page: "x", at: 1 }, { x: -50 }, "2026-12-22").saved).toBe(0);
    expect(goalState({ id: "g", name: "Done", target: 100, saved: 140, at: 1 }, {}, "2026-12-22")).toMatchObject({ share: 1, left: 0 });
  });
  it("checks what is typed", () => { expect(checkGoal({ name: " " })).toBeTruthy(); expect(checkGoal({ name: "a", target: 0 })).toBeTruthy(); expect(checkGoal({ name: "a", target: 5 })).toBeNull(); });
});
describe("matching a bank statement", () => {
  const csv = "Date,Narration,Withdrawal Amt.,Deposit Amt.,Closing Balance\n01/12/2026,UPI tea stall,50.00,,950.00\n02/12/2026,UPI tea stall,50.00,,900.00\n04/12/2026,Salary,,1000.00,1900.00";
  const all = parseCsv(csv);
  const { rows } = statementRows(all.slice(1), guessCsvMap(all[0])!);
  const e = (id: string, date: string, amount: number, kind = "expense", note = ""): Txn => ({ id, date, kind, amount, note, ...(kind === "expense" ? { from: "SBI" } : { to: "SBI" }) } as Txn);
  it("pairs each row once, and shows what only one side has", () => {
    expect(rows.map((r) => r.balance)).toEqual([950, 900, 1900]);
    const txns = [e("a", "2026-12-01", 50), e("b", "2026-12-03", 75), e("c", "2026-12-04", 1000, "income"), e("later", "2026-12-20", 5)];
    const r = reconcile(rows, txns, "SBI", 1000);
    expect(r).toMatchObject({ from: "2026-12-01", to: "2026-12-04", matched: 2, bank: 1900, mine: 1875, diff: 25 });
    expect(r.missing.map((x) => x.date)).toEqual(["2026-12-02"]);
    expect(r.extra.map((x) => x.id)).toEqual(["b"]);
  });
  it("reads the closing balance of a newest-first file too", () => { expect(reconcile([...rows].reverse(), [], "SBI").bank).toBe(1900); });
  it("two equal payments a day apart are two entries, the nearer day first", () => {
    const m = matchStatement(rows, [e("d2", "2026-12-02", 50), e("d1", "2026-12-01", 50)], "SBI");
    expect([...m.values()]).toEqual(["d1", "d2"]);
  });
});
