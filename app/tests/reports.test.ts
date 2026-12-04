import { describe, expect, it } from "vitest";
import { balanceSheet, profitLoss } from "../src/lib/reports";

const accounts: any[] = [
  { id: "cash", name: "Cash", kind: "cash", opening: 1000 },
  { id: "card", name: "HDFC card", kind: "card", opening: 0 },
  { id: "rahul", name: "Rahul", kind: "person", opening: 0 },
  { id: "gold", name: "Gold", kind: "gold", opening: 5000 },
];
const txns: any[] = [
  { id: "1", date: "2026-12-01", kind: "income", amount: 3000, to: "cash", category: "Salary" },
  { id: "2", date: "2026-12-02", kind: "expense", amount: 900, from: "card", category: "Food", splits: [{ acct: "rahul", amount: 450 }] },
  { id: "3", date: "2026-12-03", kind: "expense", amount: 100, from: "cash", category: "Balance fix" },
  { id: "4", date: "2026-11-30", kind: "expense", amount: 200, from: "cash", category: "Fuel" },
];

describe("reports", () => {
  it("profit and loss counts my share only and skips balance fixes", () => {
    const pl = profitLoss(txns, "2026-12-01", "2026-12-31");
    expect(pl.totalIncome).toBe(3000);
    expect(pl.expense).toEqual([{ name: "Food", amount: 450 }]);
    expect(pl.net).toBe(2550);
  });
  it("balance sheet: money, gold, dues to me, card owed, net worth", () => {
    const bs = balanceSheet(accounts, txns);
    expect(bs.money).toEqual([{ id: "cash", name: "Cash", amount: 3700 }]);
    expect(bs.invest[0].amount).toBe(5000);
    expect(bs.owedToMe[0]).toMatchObject({ name: "Rahul", amount: 450 });
    expect(bs.cards[0]).toMatchObject({ name: "HDFC card", amount: 900 });
    expect(bs.netWorth).toBe(3700 + 5000 + 450 - 900);
  });
});

describe("balance sheet with investments", () => {
  it("FDs and other investments count in savings and net worth", () => {
    const a: any[] = [{ id: "cash", name: "Cash", kind: "cash", opening: 1000 }];
    const bs = balanceSheet(a, [], undefined, [{ id: "h:1", name: "SBI FD", amount: 50000 }]);
    expect(bs.invest).toEqual([{ id: "h:1", name: "SBI FD", amount: 50000 }]);
    expect(bs.netWorth).toBe(51000);
  });
});
