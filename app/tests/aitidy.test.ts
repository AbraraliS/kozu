import { describe, expect, it } from "vitest";
import { readTidy, tidyPrompt, untidy } from "../src/lib/aitidy";
import type { Txn } from "../src/lib/money";

const t = (id: string, kind: Txn["kind"], note: string, category?: string): Txn => ({ id, kind, amount: 100, date: "2026-12-04", note, category });

describe("tidy by itself", () => {
  const txns = [t("a", "expense", "chai with Rahul"), t("b", "income", "december pagar"), t("c", "transfer", "to SBI"), t("d", "expense", "petrol", "Fuel"), t("e", "expense", "")];
  it("picks only uncategorised spending and income with words", () => {
    expect(untidy(txns).map((x) => x.id)).toEqual(["a", "b"]);
  });
  it("prompt has no ids, only short refs", () => {
    const p = tidyPrompt(untidy(txns), []);
    expect(p.user).toContain('r1: expense ₹100 "chai with Rahul"');
    expect(p.user).not.toContain('"a"');
  });
  it("keeps categories of the right kind; a clear new name becomes a new category", () => {
    const list = untidy(txns);
    expect(readTidy({ r1: "Food", r2: "Salary" }, list)).toEqual([{ id: "a", category: "Food" }, { id: "b", category: "Salary" }]);
    expect(readTidy({ r1: "Salary", r2: "Made up" }, list)).toEqual([{ id: "b", category: "Made Up" }]);
    expect(readTidy(null, list)).toEqual([]);
  });
});
