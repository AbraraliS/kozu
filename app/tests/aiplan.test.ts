import { describe, expect, it } from "vitest";
import { isStory, toProposals, validDate } from "../src/lib/aiplan";

const accounts = [
  { id: "cash", name: "Cash", kind: "cash" as const },
  { id: "upi", name: "UPI", kind: "wallet" as const, aliases: "gpay,phonepe" },
  { id: "kotak", name: "Kotak", kind: "bank" as const },
];

describe("story planner", () => {
  it("keeps real past dates only", () => {
    expect(validDate("2026-11-30", "2026-12-04")).toBe("2026-11-30");
    expect(validDate("2026-12-05", "2026-12-04")).toBeUndefined(); // future
    expect(validDate("2026-02-30", "2026-12-04")).toBeUndefined(); // not a day
    expect(validDate("30/11", "2026-12-04")).toBeUndefined();
  });

  it("spots stories, not single lines", () => {
    expect(isStory("chai 20")).toBe(false);
    expect(isStory("petrol 500 cash, chai 40")).toBe(false);
    expect(isStory("3/11 uncle ne 2 lakh diye rakhne ko. 5/11 usme se 60k Kotak me daale. 7/11 aunty ko 3k diye dawai ke. har mahine 3k dena hai")).toBe(true);
  });

  it("turns a held-money story into transfers, a new bank, an on-behalf order and a monthly duty", () => {
    // Our own test story (dates in Nov 2026): an uncle leaves 2 lakh with me for grandma's care, I move part of it
    // into a new HDFC account, pay her chemist monthly, and buy a cooler for a cousin who pays me back more.
    const items = [
      { action: "add", kind: "transfer", amount: 200000, from: "Uncle", to: "Cash", note: "To keep for grandma's care", date: "2026-11-03", newParty: true },
      { action: "repeat", kind: "transfer", amount: 3000, from: "Cash", to: "Uncle", note: "Grandma's medicines", every: "month", day: 7, start: "2026-11-07" },
      { action: "add", kind: "transfer", amount: 60000, from: "Cash", to: "HDFC", note: "Deposit", date: "2026-11-05", newPlace: "bank" },
      { action: "add", kind: "transfer", amount: 45000, from: "Cash", to: "hdfc", note: "Deposit", newPlace: "bank" }, // no date: keeps the last
      { action: "add", kind: "transfer", amount: 7499, from: "GPay", to: "Imran", note: "Cooler on Amazon", date: "2026-11-20", newParty: true },
      { action: "add", kind: "transfer", amount: 7600, from: "Imran", to: "Kotak", note: "Paid back", date: "2026-11-21" },
      { action: "add", kind: "expense", amount: 180, from: "Somewhere", category: "Food", note: "Chai", date: "2026-12-09" }, // future date
    ];
    const out = toProposals(items, accounts, [], "2026-12-04", "story");
    expect(out).toHaveLength(7);
    expect(out[0]).toMatchObject({ kind: "transfer", amount: 200000, from: "new:Uncle", to: "cash", date: "2026-11-03", newParty: "Uncle" });
    expect(out[1]).toMatchObject({ action: "repeat", every: "month", repeatDay: 7, date: "2026-11-07", from: "cash", to: "new:Uncle" });
    expect(out[2]).toMatchObject({ to: "new:HDFC", newKind: "bank", date: "2026-11-05" });
    expect(out[3]).toMatchObject({ to: "new:hdfc", newKind: "bank", date: "2026-11-05" });
    expect(out[4]).toMatchObject({ from: "upi", to: "new:Imran", newParty: "Imran", date: "2026-11-20" });
    expect(out[5]).toMatchObject({ from: "new:Imran", to: "kotak", amount: 7600 });
    // a spend from an unknown place falls back to Cash; a future date falls back to the last real one
    expect(out[6]).toMatchObject({ kind: "expense", from: "cash", date: "2026-11-21" });
    expect(out[6].newParty).toBeUndefined();
  });

  it("fills a weekly repeat day from the start date when the model leaves it out", () => {
    const [p] = toProposals([{ action: "repeat", kind: "expense", amount: 400, from: "Cash", category: "Home", note: "Maid", every: "week", start: "2026-12-01" }], accounts, [], "2026-12-04", "x");
    expect(p).toMatchObject({ action: "repeat", every: "week", repeatDay: 2, date: "2026-12-01" }); // 1 Dec 2026 is a Tuesday
  });

  it("books my share that a partner received as income he holds for me", () => {
    const [p] = toProposals([{ action: "add", kind: "income", amount: 2750, to: "Farhan", note: "My half of Joseph's payment", newParty: true }], accounts, [], "2026-12-04", "x");
    expect(p).toMatchObject({ kind: "income", amount: 2750, to: "new:Farhan", newParty: "Farhan" });
  });

  it("turns a spend that the named person pays back into money they owe", () => {
    const text = "bought a cooler for Imran 7499, he sent 7600";
    const out = toProposals([
      { action: "add", kind: "expense", amount: 7499, from: "UPI", category: "Shopping", note: "Cooler" },
      { action: "add", kind: "transfer", amount: 7600, from: "Imran", to: "Kotak", newParty: true },
      { action: "add", kind: "expense", amount: 120, from: "Cash", note: "Chai" },
    ], accounts, [], "2026-12-04", text);
    expect(out[0]).toMatchObject({ kind: "transfer", from: "upi", to: "new:Imran", newParty: "Imran" });
    expect(out[0].category).toBeUndefined();
    expect(out[2].kind).toBe("expense");
  });

  it("keeps only my share when money moved between two other people", () => {
    const text = "Farhan ko Joseph se 5500 mile, mera aadha baad me dega";
    const [p] = toProposals([{ action: "add", kind: "transfer", amount: 5500, from: "Joseph", to: "Farhan", newParty: true }], accounts, [], "2026-12-04", text);
    expect(p).toMatchObject({ kind: "income", amount: 2750, to: "new:Farhan", newParty: "Farhan" });
    expect(p.from).toBeUndefined();
    const [q] = toProposals([{ action: "add", kind: "transfer", amount: 900, from: "Joseph", to: "Farhan" }], accounts, [], "2026-12-04", "Joseph ne Farhan ko 900 diye");
    expect(q.confidence).toBe("low");
  });
});
