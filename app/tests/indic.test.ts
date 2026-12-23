import { describe, expect, it } from "vitest";
import { tagsFor } from "../src/lib/diary";
import { toLatin } from "../src/lib/indic";
import type { Account } from "../src/lib/money";
import { parseDiary } from "../src/lib/parse";

const A: Account[] = [
  { id: "cash", name: "Cash", kind: "cash" }, { id: "sbi", name: "SBI", kind: "bank" }, { id: "hdfc", name: "HDFC Bank", kind: "bank", aliases: "HDFC" },
  { id: "bob", name: "Bank of Baroda", kind: "bank" }, { id: "gpay", name: "GPay", kind: "wallet" }, { id: "rahul", name: "Rahul", kind: "person" },
];
const DAY = "2026-12-23";
const read = (s: string, accounts = A) => parseDiary(s, accounts, DAY);
const one = (s: string, accounts = A) => { const r = read(s, accounts); expect(r.entries).toHaveLength(1); return r.entries[0]; };

describe("Hindi and Gujarati script", () => {
  it("writes banks, amounts and names in Latin letters", () => {
    expect(toLatin("एसबीआई में ५००० जमा किए")).toBe("SBI me 5000 jama kiye");
    expect(toLatin("બેંક ઓફ બરોડા")).toBe("Bank of Baroda");
    expect(toLatin("राहुल अकबर सौरभ", ["Rahul", "Saurabh"])).toBe("Rahul akbar Saurabh");
    expect(toLatin("Petrol 500 cash")).toBe("Petrol 500 cash");
  });
  it("puts money on the English bank page", () => {
    expect(one("एसबीआई में 5000 जमा किए")).toMatchObject({ kind: "transfer", amount: 5000, from: "cash", to: "sbi" });
    expect(one("एच डी एफ सी से 300 का पेट्रोल")).toMatchObject({ kind: "expense", amount: 300, from: "hdfc", category: "Fuel" });
    expect(one("बैंक ऑफ बड़ौदा से 2,000 निकाले")).toMatchObject({ kind: "transfer", from: "bob", to: "cash", amount: 2000 });
    expect(one("ગૂગલ પે થી ૧૫૦ ચા")).toMatchObject({ kind: "expense", from: "gpay", amount: 150, category: "Food" });
  });
  it("works the other way round: an English bank name finds a page named in Hindi", () => {
    const hindi: Account[] = [A[0], { id: "h", name: "एसबीआई", kind: "bank" }];
    expect(one("SBI me 5000 jama kiya", hindi)).toMatchObject({ to: "h" });
    expect(one("एसबीआई में 20,000 है", hindi)).toMatchObject({ action: "balance", to: "h", amount: 20000 });
  });
  it("states a balance for a bank with no page yet", () => {
    expect(one("कोटक में 8000 है")).toMatchObject({ action: "balance", to: "new:Kotak", newKind: "bank" });
  });
  it("knows who gave whom, known and new people", () => {
    expect(one("राहुल ने 2000 वापस दिए")).toMatchObject({ kind: "transfer", from: "rahul", to: "cash" });
    expect(one("अकबर को 1500 उधार दिए")).toMatchObject({ from: "cash", to: "new:Akbar" });
  });
  it("splits sentences at the danda, moves the day, and keeps diary words as written", () => {
    const r = read("कल चाय 50 और पेट्रोल 500। मौसम अच्छा था।");
    expect(r.entries.map((e) => [e.amount, e.date, e.category])).toEqual([[50, "2026-12-22", "Food"], [500, "2026-12-22", "Fuel"]]);
    expect(r.words).toEqual(["मौसम अच्छा था"]);
  });
  it("tags a diary day with the pages it names", () => {
    expect(tagsFor("आज राहुल के साथ एसबीआई गया", A)).toEqual(expect.arrayContaining(["sbi", "rahul"]));
  });
});
