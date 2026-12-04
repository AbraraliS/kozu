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
