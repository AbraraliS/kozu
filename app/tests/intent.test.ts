import { describe, expect, it } from "vitest";
import { parseDiary } from "../src/lib/parse";
import { newAndOld } from "../src/lib/intent";
import type { Account, Txn } from "../src/lib/money";

const A: Account[] = [
  { id: "cash", name: "Cash", kind: "cash" },
  { id: "sbi", name: "SBI", kind: "bank", aliases: "state bank" },
  { id: "gpay", name: "GPay", kind: "wallet", aliases: "upi" },
  { id: "rahul", name: "Rahul", kind: "person" },
  { id: "shop", name: "Shop", kind: "business" },
];
const recent: Txn[] = [
  { id: "t1", kind: "expense", amount: 500, from: "cash", category: "Fuel", note: "Petrol", date: "2026-12-04", time: "09:00" },
  { id: "t2", kind: "expense", amount: 120, from: "gpay", category: "Food", note: "Chai nasta", date: "2026-12-04", time: "11:00" },
  { id: "t3", kind: "income", amount: 50000, to: "sbi", category: "Salary", note: "Salary", date: "2026-12-01" },
];
const one = (s: string) => {
  const r = parseDiary(s, A, "2026-12-04", recent);
  expect(r.entries).toHaveLength(1);
  return r.entries[0];
};

describe("balances", () => {
  it("SBI me 20,000 hai", () => expect(one("SBI me 20,000 hai")).toMatchObject({ action: "balance", to: "sbi", amount: 20000 }));
  it("cash 3500 bache", () => expect(one("Cash 3500 bache")).toMatchObject({ action: "balance", to: "cash", amount: 3500 }));
  it("bank balance in English", () => expect(one("bank balance is 45k")).toMatchObject({ action: "balance", to: "sbi", amount: 45000 }));
  it("Gujarati che", () => expect(one("GPay ma 800 che")).toMatchObject({ action: "balance", to: "gpay", amount: 800 }));
  it("a bank with no page yet creates one", () => expect(one("ICICI me 30000 hai")).toMatchObject({ action: "balance", to: "new:ICICI", newKind: "bank", amount: 30000 }));
  it("several places in one sentence", () => {
    const r = parseDiary("SBI me 20000 aur cash 3500 hai", A, "2026-12-04", recent);
    expect(r.entries.map((e) => [e.action, e.to, e.amount])).toEqual([["balance", "sbi", 20000], ["balance", "cash", 3500]]);
  });
  it("what a person owes me, and what I owe", () => {
    expect(one("Rahul pe 2000 baki hai")).toMatchObject({ action: "balance", to: "rahul", amount: 2000 });
    expect(one("Rahul ko 1500 dene hai")).toMatchObject({ action: "balance", to: "rahul", amount: -1500 });
  });
  it("movements are still movements", () => {
    expect(one("Salary 50000 SBI me aayi").action).toBeUndefined();
    expect(one("Rahul ne 2000 diye hai").action).toBeUndefined();
    expect(one("Petrol 450 GPay se").action).toBeUndefined();
    expect(one("5000 SBI me jama kiya").action).toBeUndefined();
  });
});

describe("fixes", () => {
  it("petrol 600 tha, 500 nahi", () => expect(one("Petrol 600 tha, 500 nahi")).toMatchObject({ action: "fix", target: "t1", amount: 600, was: 500 }));
  it("English correction", () => expect(one("correction: chai was 150")).toMatchObject({ action: "fix", target: "t2", amount: 150, was: 120 }));
  it("change X to Y", () => expect(one("petrol 500 se 550 karo, galti hui")).toMatchObject({ action: "fix", target: "t1", amount: 550 }));
  it("old and new amounts", () => {
    expect(newAndOld("600 tha 500 nahi")).toEqual({ value: 600, old: 500 });
    expect(newAndOld("not 500, 600")).toEqual({ value: 600, old: 500 });
    expect(newAndOld("salary was 52,000")).toEqual({ value: 52000 });
  });
});

describe("removals", () => {
  it("petrol wali entry hatao", () => expect(one("petrol wali entry hatao")).toMatchObject({ action: "delete", target: "t1" }));
  it("delete the chai entry", () => expect(one("delete chai entry")).toMatchObject({ action: "delete", target: "t2" }));
  it("nothing to match: kept as diary words", () => {
    const r = parseDiary("movie wali entry hatao", A, "2026-12-04", recent);
    expect(r.entries).toHaveLength(0);
  });
});
