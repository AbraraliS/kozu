import { describe, expect, it } from "vitest";
import { ledger, meaning, periods, side, statementHtml } from "../src/lib/ledger";
import type { Account, Txn } from "../src/lib/money";

const cash: Account = { id: "cash", name: "Cash", kind: "cash", opening: 1000, openingDate: "2026-11-01" };
const rahul: Account = { id: "rahul", name: "Rahul", kind: "person" };
const accounts = [cash, rahul];
const tx = (id: string, p: Partial<Txn>): Txn => ({ id, kind: "transfer", amount: 0, date: "2026-12-01", ...p });
const txns = [
  tx("t1", { kind: "transfer", from: "cash", to: "rahul", amount: 2000, date: "2026-11-20", note: "Udhar" }),
  tx("t2", { kind: "transfer", from: "rahul", to: "cash", amount: 500, date: "2026-12-02" }),
  tx("t3", { kind: "expense", from: "cash", amount: 120, date: "2026-12-03", category: "Food", note: "Chai" }),
];

describe("ledger", () => {
  it("runs a person's khata with Dr/Cr and b/f", () => {
    const l = ledger(rahul, txns, accounts, "2026-12-01", "2026-12-31");
    expect(l.opening).toBe(2000); // gave 2000 in November: brought forward as Dr
    expect(l.rows).toHaveLength(1);
    expect(l.rows[0]).toMatchObject({ particulars: "To Cash", dr: 0, cr: 500, balance: 1500 });
    expect(l.closing).toBe(1500);
    expect(side(l.closing)).toBe("Dr");
    expect(meaning(rahul, l.closing)).toBe("They owe you");
  });
  it("shows the opening balance as a row when it falls in the period", () => {
    const l = ledger(cash, txns, accounts);
    expect(l.rows.map((r) => r.particulars)).toEqual(["Opening balance", "To Rahul · Udhar", "By Rahul", "To Food · Chai"]);
    expect(l.rows.map((r) => r.balance)).toEqual([1000, -1000, -500, -620]);
    expect(l.dr).toBe(1500);
    expect(l.cr).toBe(2120);
  });
  it("has Indian financial-year periods and a statement", () => {
    const p = periods("2026-02-10");
    expect(p[1]).toMatchObject({ from: "2026-01-01", to: "2026-01-31" });
    expect(p[2]).toMatchObject({ label: "FY 25-26", from: "2025-04-01", to: "2026-03-31" });
    const html = statementHtml(rahul, ledger(rahul, txns, accounts), "All", (n) => `₹${n}`, "4 Dec 2026");
    expect(html).toContain("Balance b/f");
    expect(html).toContain("₹1500 Dr");
  });
});
