import { describe, expect, it } from "vitest";
import { aiRows, linesOf, readStatement, statementText } from "../src/lib/statement";

const PAGE = [
  "A N EXAMPLE   12 Test Road",
  "Account No: 123456789012",
  "Date  Particulars  Debit  Credit  Balance",
  "01/12/2026  Opening Balance  10,000.00",
  "02/12/2026  UPI/BIG MART/99  450.00  9,550.00",
  "03/12/2026  NEFT ACME PAYROLL  25,000.00  34,550.00",
  "05/12/2026  ATM CASH  2,000.00  32,550.00",
];

describe("statement pages", () => {
  it("puts table pieces back into lines", () => {
    const p = (text: string, x: number, y: number) => ({ text, x, y, h: 20 });
    expect(linesOf([p("02/12/2026", 0, 100), p("03/12/2026", 0, 140), p("450.00", 300, 104), p("SHOP", 100, 98), p("99.00", 300, 141)])).toEqual(["02/12/2026  SHOP  450.00", "03/12/2026  99.00"]);
  });
  it("knows money in from money out by the running balance", () => {
    const r = readStatement(PAGE);
    expect(r).toMatchObject({ dated: 3, unsure: 0 });
    expect(r.rows.map((x) => [x.date, x.amount, x.kind, x.balance])).toEqual([["2026-12-02", 450, "expense", 9550], ["2026-12-03", 25000, "income", 34550], ["2026-12-05", 2000, "expense", 32550]]);
    expect(r.rows[0].note).toContain("BIG MART");
  });
  it("reads newest first, and Dr/Cr marks without a balance", () => {
    const up = readStatement([PAGE[6], PAGE[5], PAGE[4], PAGE[3]]);
    expect(up.rows.map((x) => x.kind)).toEqual(["expense", "income", "expense"]);
    expect(readStatement(["05 Dec 2026 Fuel 700.00 Dr", "06 Dec 2026 Back 50.00 Cr"]).rows.map((x) => x.kind)).toEqual(["expense", "income"]);
  });
  it("leaves out what it cannot be sure of", () => {
    expect(readStatement(["05/12/2026  Something  700.00"])).toMatchObject({ rows: [], dated: 1, unsure: 1 });
  });
  it("the AI sees no name, address or account number, and cannot invent amounts", () => {
    const t = statementText([...PAGE, "06/12/2026 UPI 9876543210 someone@okaxis 5.00"]);
    expect(t).not.toMatch(/EXAMPLE|Test Road|123456789012|9876543210|okaxis/);
    expect(t).toContain("450.00");
    const rows = aiRows({ rows: [{ date: "2026-12-02", amount: 450, way: "out", note: "Big Mart" }, { date: "2026-12-02", amount: 999, way: "out" }, { date: "soon", amount: 450, way: "out" }] }, PAGE);
    expect(rows.map((r) => r.amount)).toEqual([450]);
    expect(aiRows(null, PAGE)).toEqual([]);
  });
});
