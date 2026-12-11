import { describe, expect, it } from "vitest";
import type { Account } from "../src/lib/money";
import { planSms } from "../src/lib/sms";

// Synthetic pages and messages only.
const A = [
  { id: "sbi", name: "SBI", kind: "bank", last4: "4521" },
  { id: "hdfc", name: "HDFC", kind: "bank", last4: "7788" },
  { id: "cash", name: "Cash", kind: "cash" },
] as Account[];
const empty = { pending: {}, txn: {} };
const msg = (id: string, body: string, date: number) => ({ _id: id, address: "AX-BANK", body, date });
const out = "A/c X4521 debited by Rs 2,000 on 03Dec26 trf to SELF Ref no 434500001111";
const into = "A/c X7788 credited by Rs 2,000 on 03Dec26 from SELF Ref no 434500001111";

describe("planSms", () => {
  it("joins the two messages of a move between your own banks into one transfer", () => {
    const r = planSms([msg("1", out, 1000), msg("2", into, 2000)], 0, empty, [], A);
    expect(r.add).toHaveLength(1);
    expect(r.add[0].proposal).toMatchObject({ kind: "transfer", from: "sbi", to: "hdfc", amount: 2000 });
    expect(r.add[0].proposal.category).toBeUndefined();
    expect(r.newest).toBe(2001);
  });

  it("turns an already pending debit into a transfer without editing the stored record", () => {
    const first = planSms([msg("1", out, 1000)], 0, empty, [], A).add[0];
    const stored = { ...first, id: "p1" };
    const data = { pending: { p1: stored }, txn: {} };
    const r = planSms([msg("2", into, 2000)], 1001, data, [], A);
    expect(r.add).toHaveLength(0);
    expect(r.joined).toHaveLength(1);
    expect(r.joined[0]).toMatchObject({ id: "p1", proposal: { kind: "transfer", from: "sbi", to: "hdfc" } });
    expect(stored.proposal.kind).toBe("expense");
  });

  it("keeps a repeated reference out when it is not a move between two own pages", () => {
    const again = "A/c X4521 debited by Rs 2,000 on 03Dec26 trf to SELF Ref no 434500001111";
    const r = planSms([msg("1", out, 1000), msg("2", again, 2000)], 0, empty, [], A);
    expect(r.add).toHaveLength(1);
    expect(r.add[0].proposal.kind).toBe("expense");
    expect(r.joined).toHaveLength(0);
  });

  it("skips messages already seen and never stores the message text", () => {
    const r = planSms([msg("1", out, 1000)], 0, empty, ["1"], A);
    expect(r.add).toHaveLength(0);
    const s = planSms([msg("3", out, 1000)], 0, empty, [], A).add[0];
    expect(s.raw).not.toContain("X4521");
    expect(s.proposal.text).not.toContain("Ref");
  });

  it("never turns a login or payment code message into an item, and keeps no message text", () => {
    const codes = [
      "Rs 1,500 debited. 482913 is your one-time PIN, valid 5 min",
      "Use login code 739201 to sign in. Rs 0 paid",
      "482913 is your Shop verification code for payment of Rs 999 paid via card",
      "Your authentication code for txn of Rs 2,500 is 551203",
      "Passcode 118822 for transfer of Rs 4,000 sent to SELF",
    ];
    const r = planSms(codes.map((b, i) => msg(String(10 + i), b, 1000 + i)), 0, empty, [], A);
    expect(r.add).toHaveLength(0);
    const ok = planSms([msg("20", out, 2000)], 0, empty, [], A).add[0];
    expect(JSON.stringify(ok)).not.toContain(out);
    expect(Object.keys(ok)).not.toContain("body");
  });
});

describe("rules on bank messages", () => {
  it("sorts a message by the sender id and its words", () => {
    const rules = [{ id: "r1", contains: "zomato", field: "any" as const, category: "Food" }];
    const r = planSms([{ _id: "z1", address: "AX-AXISBK", body: "INR 600.00 debited A/c no. XX4521 UPI/P2M/434644445555/ZOMATO LTD Not you? Axis Bank", date: 5000 }], 0, { pending: {}, txn: {} }, [], A, rules);
    expect(r.add[0].proposal).toMatchObject({ kind: "expense", category: "Food", from: "sbi" });
  });
});
