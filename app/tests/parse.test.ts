import { describe, expect, it } from "vitest";
import { parseAmount, parseClause, parseDiary, splitClauses } from "../src/lib/parse";
import type { Account } from "../src/lib/money";

const A: Account[] = [
  { id: "cash", name: "Cash", kind: "cash" },
  { id: "sbi", name: "SBI", kind: "bank", last4: "4521", aliases: "state bank" },
  { id: "hdfc", name: "HDFC Credit Card", kind: "card", aliases: "hdfc card" },
  { id: "gpay", name: "GPay", kind: "wallet", aliases: "upi, google pay" },
  { id: "rahul", name: "Rahul", kind: "person" },
  { id: "shop", name: "Shop", kind: "business", aliases: "dukan, alfa" },
];
const p = (s: string) => parseClause(s, A)!;

describe("amounts", () => {
  it.each([
    ["₹450", 450],
    ["Rs. 1,250", 1250],
    ["25,000", 25000],
    ["1,50,000", 150000],
    ["2.5k", 2500],
    ["1.5 lakh", 150000],
    ["25 hazar", 25000],
    ["3 cr", 30000000],
  ])("%s", (s, v) => expect(parseAmount(s)?.value).toBe(v));
  it("ignores card endings and dates", () => {
    expect(parseAmount("a/c xx4521 debited 500")?.value).toBe(500);
    expect(parseAmount("on 12/05 paid 300")?.value).toBe(300);
  });
});

describe("clauses", () => {
  it("splits sentences, Hinglish joins, keeps Indian numbers", () => {
    expect(splitClauses("Aaj shop pe 25,000 cash sale. 5000 SBI me jama kiya aur petrol 450")).toEqual([
      "Aaj shop pe 25000 cash sale",
      "5000 SBI me jama kiya",
      "petrol 450",
    ]);
  });
});

describe("entries", () => {
  it("expense with default cash", () => {
    expect(p("petrol 450")).toMatchObject({ kind: "expense", amount: 450, from: "cash", category: "Fuel", confidence: "high" });
  });
  it("expense from UPI", () => {
    expect(p("Petrol 450 GPay se")).toMatchObject({ kind: "expense", from: "gpay", category: "Fuel" });
    expect(p("paid 300 for lunch via google pay")).toMatchObject({ kind: "expense", from: "gpay", category: "Food" });
  });
  it("card spend", () => {
    expect(p("amazon 2499 on hdfc card")).toMatchObject({ kind: "expense", from: "hdfc", category: "Shopping" });
  });
  it("shop sale into cash is the shop's money", () => {
    expect(p("Aaj shop pe 25000 cash sale")).toMatchObject({ kind: "transfer", from: "shop", to: "cash", amount: 25000 });
  });
  it("salary income", () => {
    expect(p("got 52000 salary in SBI")).toMatchObject({ kind: "income", to: "sbi", category: "Salary" });
    expect(p("pagar 30000 aavyo bank ma")).toMatchObject({ kind: "income", to: "sbi", category: "Salary" });
  });
  it("deposit and withdraw", () => {
    expect(p("5000 SBI me jama kiya")).toMatchObject({ kind: "transfer", from: "cash", to: "sbi" });
    expect(p("ATM se 2000 nikale")).toMatchObject({ kind: "transfer", from: "sbi", to: "cash" });
  });
  it("move between two places", () => {
    expect(p("1500 from SBI to GPay")).toMatchObject({ kind: "transfer", from: "sbi", to: "gpay" });
  });
  it("Hindi: person gave back (ne + diye)", () => {
    expect(p("Rahul ne 2000 wapas diye cash me")).toMatchObject({ kind: "transfer", from: "rahul", to: "cash", amount: 2000 });
  });
  it("Gujarati: gave to person (ne + aapya)", () => {
    expect(p("Rahul ne 700 aapya")).toMatchObject({ kind: "transfer", from: "cash", to: "rahul" });
  });
  it("lend to a new person", () => {
    expect(p("Akbar ko 1500 udhar diye")).toMatchObject({ kind: "transfer", from: "cash", to: "new:Akbar", newParty: "Akbar" });
    expect(p("lent 800 to Imran")).toMatchObject({ kind: "transfer", to: "new:Imran" });
  });
  it("received from a person", () => {
    expect(p("received 1200 from Rahul on GPay")).toMatchObject({ kind: "transfer", from: "rahul", to: "gpay" });
  });
  it("borrowed", () => {
    expect(p("Rahul se 5000 udhar liye")).toMatchObject({ kind: "transfer", from: "rahul", to: "cash" });
  });
  it("matches a bank by card ending", () => {
    expect(p("4521 se 999 recharge")).toMatchObject({ kind: "expense", from: "sbi", category: "Bills" });
  });
  it("vague text is low confidence", () => {
    expect(p("something 300")).toMatchObject({ confidence: "low" });
  });
});

describe("whole diary", () => {
  it("five entries from one paragraph, words kept", () => {
    const r = parseDiary(
      "Aaj shop pe 25,000 cash sale hua. 5000 SBI me jama kiya. Rahul ne 2000 wapas diye cash me. Petrol 450 GPay se. Akbar ko 1500 udhar diye. Weather was nice.",
      A,
      "2026-12-03",
    );
    expect(r.entries.map((e) => [e.kind, e.amount, e.from, e.to])).toEqual([
      ["transfer", 25000, "shop", "cash"],
      ["transfer", 5000, "cash", "sbi"],
      ["transfer", 2000, "rahul", "cash"],
      ["expense", 450, "gpay", undefined],
      ["transfer", 1500, "cash", "new:Akbar"],
    ]);
    expect(r.words).toEqual(["Weather was nice"]);
    expect(r.entries.every((e) => e.date === "2026-12-03")).toBe(true);
  });
});
