import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OTP_RE } from "../src/lib/redact";
import { planSms, readNotice, SKIP_RE } from "../src/lib/sms";

// Made-up names and messages only.
const A = [{ id: "sbi", name: "SBI", kind: "bank", last4: "4521" }, { id: "hdfc", name: "HDFC", kind: "bank", last4: "7788" }, { id: "cash", name: "Cash", kind: "cash" }, { id: "ravi", name: "Ravi", kind: "person", aliases: "Ravi Kumar" }] as any[];
const T0 = new Date(2026, 11, 20, 10, 0).getTime();
const app = (title: string, body: string, min = 0, pkg = "com.google.android.apps.nbu.paisa.user") => ({ _id: `n:${pkg}:${T0 + min * 60000}`, address: "", title, body, date: T0 + min * 60000 });
const sms = (id: string, body: string, min = 0) => ({ _id: id, address: "AX-SBIBNK", body, date: T0 + min * 60000 });
const none = { pending: {}, txn: {} };

describe("payment app notifications", () => {
  it.each([
    ["Asha Patel paid you ₹500.00", "Paid via UPI", "in", 500, "Asha Patel"],
    ["₹1,250 paid to Chai Point", "Tap to see details", "out", 1250, "Chai Point"],
    ["Payment successful", "You paid ₹99 to Metro Store using SBI", "out", 99, "Metro Store"],
    ["BHIM", "Rs. 300 received from Asha Patel", "in", 300, "Asha Patel"],
    ["BHIM", "You have received Rs 750.50 from Asha Patel via UPI", "in", 750.5, "Asha Patel"],
    ["Payment of ₹2,000 to Asha Patel successful", "", "out", 2000, "Asha Patel"],
    ["SBI", "Your A/c X4521 is debited by Rs 2,400 on 20Dec26 trf to CITY FUEL Ref no 434500009999", "out", 2400, "CITY FUEL"],
  ] as const)("%s | %s", (title, body, direction, amount, party) => expect(readNotice(title, body)).toMatchObject({ direction, amount, party }));
  it.each([["Asha requested ₹500", "Pay now"], ["You won ₹50 cashback offer", "Scratch card inside"], ["Payment of ₹200 to Shop failed", ""], ["123456 is your OTP", "to pay ₹500"], ["Payment of ₹20 to Shop pending", ""], ["Hello", "How are you"]])("not a payment: %s", (a, b) => expect(readNotice(a, b)).toBeNull());

  it("the SMS and the notification of one payment become one entry with the best of both", () => {
    const text = "A/c X4521 debited by Rs 1,250 on 20Dec26 Ref no 434500001111";
    for (const list of [[sms("1", text), app("₹1,250 paid to Chai Point", "", 1)], [app("₹1,250 paid to Chai Point", ""), sms("1", text, 1)]]) {
      const r = planSms(list, 0, none, [], A);
      expect(r.add).toHaveLength(1);
      expect(r.add[0].proposal).toMatchObject({ amount: 1250, from: "sbi", note: "Chai Point", ref: "434500001111" });
      expect(r.add[0].also).toHaveLength(1);
    }
  });
  it("two equal payments stay two", () => {
    const r = planSms([app("₹20 paid to Tea Stall", ""), sms("1", "A/c X4521 debited by Rs 20 Ref no 434500000001"), app("₹20 paid to Tea Stall", "", 5), sms("2", "A/c X4521 debited by Rs 20 Ref no 434500000002", 5)], 0, none, [], A);
    expect(r.add).toHaveLength(2);
    expect(r.add.map((x) => x.also?.length)).toEqual([1, 1]);
  });
  it("a payment already saved from its SMS takes the late notification, once", () => {
    const txn = { t1: { id: "t1", kind: "expense", amount: 20, from: "sbi", date: "2026-12-20", time: "10:00", smsId: "1" } };
    const r = planSms([app("₹20 paid to Tea Stall", "", 2)], 0, { pending: {}, txn }, [], A);
    expect(r.add).toHaveLength(0);
    expect(r.touched[0].also).toHaveLength(1);
    expect(planSms([app("₹20 paid to Tea Stall", "", 6)], 0, { pending: {}, txn: { t1: r.touched[0] } }, [], A).add).toHaveLength(1);
  });
  it("a pending one is updated on a copy", () => {
    const first = { ...planSms([sms("1", "A/c X4521 debited by Rs 60 Ref no 434500000003")], 0, none, [], A).add[0], id: "p1" };
    const r = planSms([app("₹60 paid to Fruit Cart", "", 3)], 0, { pending: { p1: first }, txn: {} }, [], A);
    expect(r.joined[0]).toMatchObject({ id: "p1", proposal: { note: "Fruit Cart" } });
    expect(first.proposal.note).toBe("");
  });

  it("learns the name, category and person from what was kept last time", () => {
    const txn = { a: { id: "a", kind: "expense", amount: 80, from: "sbi", date: "2026-12-01", category: "Health", note: "Medicine", payee: "city traders", smsId: "9" }, b: { id: "b", kind: "transfer", amount: 80, from: "sbi", to: "ravi", date: "2026-12-02", note: "For Ravi", payee: "r k enterprise", smsId: "8" } };
    const r = planSms([app("₹300 paid to City Traders", ""), app("₹400 paid to R K Enterprise", "", 1), app("City Traders paid you ₹70", "", 2)], 0, { pending: {}, txn }, [], A);
    expect(r.add[0].proposal).toMatchObject({ category: "Health", note: "Medicine" });
    expect(r.add[1].proposal).toMatchObject({ kind: "transfer", to: "ravi", note: "For Ravi" });
    expect(r.add[2].proposal).toMatchObject({ kind: "income", note: "City Traders" }); // money coming in is another matter
  });
  it("money the IPO tracker booked is not suggested again; one written by hand is marked", () => {
    const txn = { i: { id: "i", ipo: "x", kind: "transfer", amount: 14500, from: "ravi", to: "sbi", date: "2026-12-19" }, h: { id: "h", kind: "expense", amount: 640, from: "sbi", date: "2026-12-20", note: "Shoes" } };
    const r = planSms([sms("1", "A/c X4521 credited by Rs 14,500 Ref no 434500000004"), sms("2", "A/c X4521 debited by Rs 640 Ref no 434500000005", 1)], 0, { pending: {}, txn }, [], A);
    expect(r.touched.map((x) => x.id)).toEqual(["i"]);
    expect(r.add).toMatchObject([{ maybe: "h" }]);
  });
  it("a person's other names count", () => expect(planSms([app("Ravi Kumar paid you ₹900", "")], 0, none, [], A).add[0].proposal).toMatchObject({ kind: "transfer", from: "ravi" }));

  it("the phone's own filter uses the same words as this one", () => {
    const kt = readFileSync(new URL("../modules/kosh-sms/android/src/main/java/dev/criza/kosh/sms/SmsAlertReceiver.kt", import.meta.url), "utf8");
    const of = (name: string) => new RegExp(`val ${name} = Regex\\("""\\(\\?i\\)(.*?)"""\\)`).exec(kt)![1];
    expect(of("OTP")).toBe(OTP_RE.source);
    expect(of("PROMO")).toBe(SKIP_RE.source);
  });
});
