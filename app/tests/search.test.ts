import { describe, expect, it } from "vitest";
import { searchAll } from "../src/lib/search";

const d: any = {
  accounts: [
    { id: "sbi", name: "SBI", kind: "bank", aliases: "state bank" },
    { id: "rahul", name: "Rahul Shah", kind: "person" },
  ],
  txns: [
    { id: "1", kind: "expense", amount: 450, from: "sbi", category: "Food", note: "Pizza night" },
    { id: "2", kind: "transfer", amount: 2000, from: "sbi", to: "rahul" },
    { id: "3", kind: "expense", amount: 900, from: "sbi", category: "Food", splits: [{ acct: "rahul", amount: 450 }] },
  ],
  cards: [{ id: "c1", cardType: "credit", bank: "HDFC", number: "4111111111111111" }],
  notes: [{ id: "n1", title: "Trip", blocks: [{ text: "book train to Goa" }] }],
  holdings: [{ id: "h1", name: "Nifty 50 index", where: "Zerodha" }],
  cardLabel: () => "Credit card",
};

describe("search", () => {
  it("finds pages by name, alias and kind", () => {
    expect(searchAll(d, "state").pages.map((a) => a.id)).toEqual(["sbi"]);
    expect(searchAll(d, "shah").pages.map((a) => a.id)).toEqual(["rahul"]);
  });
  it("every word must match, any order", () => {
    expect(searchAll(d, "food pizza").entries.map((t) => t.id)).toEqual(["1"]);
    expect(searchAll(d, "pizza goa").total).toBe(0);
  });
  it("entries by person (moves and splits) and by amount", () => {
    expect(searchAll(d, "rahul").entries.map((t) => t.id)).toEqual(["2", "3"]);
    expect(searchAll(d, "₹2,000").entries.map((t) => t.id)).toEqual(["2"]);
  });
  it("never matches card numbers; finds notes and investments", () => {
    expect(searchAll(d, "4111").cards).toEqual([]);
    expect(searchAll(d, "hdfc").cards.length).toBe(1);
    expect(searchAll(d, "goa").notes.length).toBe(1);
    expect(searchAll(d, "zerodha").holdings.length).toBe(1);
  });
});

it("finds IPOs by company, holder or broker", () => {
  const ipos = [{ id: "i", name: "Example Ltd", apps: [{ name: "Asha", broker: "Groww" }] }];
  const d = { accounts: [], txns: [], cards: [], notes: [], holdings: [], ipos, cardLabel: () => "" };
  for (const q of ["example", "asha groww", "ipo"]) expect(searchAll(d, q).ipos).toHaveLength(1);
  expect(searchAll(d, "other").total).toBe(0);
});
