import { describe, expect, it } from "vitest";
import { fromBalance, linkKind, linkPlan } from "../src/lib/link";

describe("card counts in money", () => {
  it("picks the page kind", () => {
    expect(linkKind({ cardType: "account" })).toBe("bank");
    expect(linkKind({ cardType: "payment", variant: "Credit" })).toBe("card");
    expect(linkKind({ cardType: "payment", variant: "Debit" })).toBe("bank");
    expect(linkKind({ cardType: "payment", variant: "Forex" })).toBe("wallet");
    expect(linkKind({ cardType: "pan" })).toBeNull();
  });
  it("makes a new page with the amount as opening", () => {
    const p = linkPlan({ cardType: "payment", variant: "Credit", bank: "HDFC", number: "4111 1111 1111 1234", limit: "100000" }, { amount: 12000, day: "2026-12-04" });
    expect(p.account).toEqual({ name: "HDFC", kind: "card", opening: -12000, openingDate: "2026-12-04", last4: "1234", limit: 100000 });
    expect(p.fix).toBeNull();
  });
  it("books a balance fix when the amount changes", () => {
    const acc = { id: "a1", name: "SBI", kind: "bank" as const };
    const p = linkPlan({ cardType: "account", bank: "SBI" }, { account: acc, current: 5000, amount: 4200, day: "2026-12-04" });
    expect(p.fix).toEqual({ kind: "expense", amount: 800, from: "a1", category: "Balance fix", date: "2026-12-04", note: "Balance fix", source: "manual" });
    expect(linkPlan({ cardType: "account" }, { account: acc, current: 4200, amount: 4200, day: "x" }).fix).toBeNull();
    expect(fromBalance("card", -12000)).toBe(12000);
  });
});

import { cardForKind } from "../src/lib/link";
describe("changing a card's kind (bug: card stayed a card after saving as savings)", () => {
  const page = { id: "a1", name: "HDFC", kind: "card" as const, opening: -5000 };
  it("turns the linked credit card page into a bank page when the card becomes a debit card", () => {
    const p = linkPlan({ cardType: "payment", variant: "Debit", bank: "HDFC" }, { account: page, current: -5000, amount: 3000, day: "2026-12-11" });
    expect(p.account.kind).toBe("bank");
    expect(p.fix).toMatchObject({ kind: "income", amount: 8000, to: "a1" });
  });
  it("turns it into a bank page when the item becomes a savings account", () => {
    const p = linkPlan({ cardType: "account", bank: "HDFC" }, { account: page, current: -5000, amount: 0, day: "2026-12-11" });
    expect(p.account.kind).toBe("bank");
  });
  it("updates the wallet card when its page changes kind", () => {
    expect(cardForKind({ cardType: "payment", variant: "Credit" }, "bank")).toMatchObject({ variant: "Debit" });
    expect(cardForKind({ cardType: "payment", variant: "Debit" }, "card")).toMatchObject({ variant: "Credit" });
    expect(cardForKind({ cardType: "account" }, "card")).toMatchObject({ cardType: "payment", variant: "Credit" });
    const same = { cardType: "account" };
    expect(cardForKind(same, "bank")).toBe(same);
  });
});
