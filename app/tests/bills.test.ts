import { describe, expect, it } from "vitest";
import { billReminders, bookedTo, cardVpa, checkPay, dueWords, keyOfCard, leftOn, maskVpa, nextBill, paidOn, placeBill, settle, spentBy, standings, twice, typedPaise, upiLink, type Bill } from "../src/lib/bills";
import { planCardSms, readCardSms, senderBank } from "../src/lib/billsms";
import { planSms } from "../src/lib/sms";
import { shopCategory, isFee } from "../src/lib/shops";
import { OTP_RE } from "../src/lib/redact";

// Made-up cards, numbers and messages only.
const bill = (p: Partial<Bill> = {}): Bill => ({ id: "b1", bank: "icici", last4: "1111", day: "2026-12-16", due: "2027-01-05", total: 60000, from: "pdf", lines: [["2026-12-01", "EXAMPLE", 60000]], ...p });
const heard = (a: number, d: string, id = `${a}${d}`) => ({ id, a, d });

describe("what is left to pay", () => {
  it("a payment told by three sources counts once: the largest, not the sum", () => {
    const b = bill({ pays: [{ id: "p", a: 20000, at: "2026-12-20T10:00:00", how: "upi", s: "paid" }], heard: [heard(20000, "2026-12-20")] });
    expect(leftOn(b, [heard(20000, "2026-12-20")])).toBe(40000);
    expect(leftOn({ ...b, heard: [heard(20000, "2026-12-20"), heard(5000, "2026-12-21")] })).toBe(35000);
  });
  it("two messages about one payment count once; a payment that failed or is open does not count", () => {
    expect(paidOn(bill({ heard: [heard(500, "2026-12-20", "a"), heard(500, "2026-12-20", "b"), heard(500, "2026-12-22", "c")] }))).toBe(1000);
    expect(paidOn(bill({ pays: [{ id: "p", a: 500, at: "x", how: "upi", s: "started" }, { id: "q", a: 700, at: "x", how: "upi", s: "failed" }] }))).toBe(0);
  });
  it("around closing day, a payment printed on the bill cleared the one before", () => {
    const b = bill({ lines: [["2026-12-15", "BBPS Payment", -30000]], heard: [heard(30000, "2026-12-15")] });
    expect(leftOn(b)).toBe(60000);
    expect(leftOn({ ...b, heard: [heard(30000, "2026-12-15", "a"), heard(100, "2026-12-15", "b")] })).toBe(59900);
    expect(leftOn(bill({ lines: undefined, from: "sms", heard: [heard(30000, "2026-12-14")] }))).toBe(60000);
  });
  it("never below zero, and a bill in credit has nothing to pay", () => { expect(leftOn(bill({ heard: [heard(99900, "2026-12-20")] }))).toBe(0); expect(leftOn(bill({ total: -500 }))).toBe(0); });
  it("money moved to the card's page in Khata counts; a refund there does not", () => {
    const t = [{ id: "1", kind: "transfer", from: "sbi", to: "cc", amount: 100.5, date: "2026-12-20" }, { id: "2", kind: "income", to: "cc", amount: 50, date: "2026-12-20", category: "Refund" }] as any[];
    expect(leftOn(bill(), bookedTo("cc", t))).toBe(60000 - 10050);
    expect(bookedTo(undefined, t)).toEqual([]);
  });
  it("the bank's message settles an open payment of the same amount", () => {
    const b = bill({ pays: [{ id: "p", a: 100, at: "2026-12-20T10:00:00", how: "upi", s: "started" }] });
    expect(settle({ ...b, heard: [heard(100, "2026-12-21")] })!.pays![0].s).toBe("paid");
    expect(settle({ ...b, heard: [heard(100, "2026-12-19")] })).toBeNull();
    expect(settle({ ...b, heard: [heard(101, "2026-12-21")] })).toBeNull();
  });
});

describe("one record per bill", () => {
  it("the statement replaces the message and keeps what was paid; a message never replaces the statement", () => {
    const sms = bill({ from: "sms", day: "2026-12-17", lines: undefined, heard: [heard(100, "2026-12-20")] });
    const { id, ...pdf } = bill();
    expect(placeBill(pdf, [sms])).toMatchObject({ id: "b1", from: "pdf", day: "2026-12-16", heard: sms.heard });
    const { id: _, ...late } = sms;
    expect(placeBill(late, [bill()])).toBeNull();
    expect(placeBill({ ...late, day: "2026-12-30" }, [sms])).toBeNull(); // a reminder for the same due date
    expect(placeBill({ ...late, day: "2027-01-17", due: "2027-02-05" }, [sms])).toMatchObject({ day: "2027-01-17" });
  });
  it("two cards of one bank never mix", () => expect(placeBill({ ...bill(), last4: "2222" }, [bill()])).not.toHaveProperty("pays"));
  it("due first, paid last, hidden ones out", () => {
    const list = standings([bill({ id: "a", due: "2027-01-09" }), bill({ id: "b", last4: "2222", due: "2027-01-05" }), bill({ id: "c", last4: "3333", total: 0 }), bill({ id: "d", last4: "4444" })], [{ id: "w", cardType: "payment", variant: "Credit", bank: "ICICI Bank", number: "4000 0000 0000 2222" }], [], "2027-01-03", ["icici-4444"]);
    expect(list.map((s) => [s.last4, dueWords(s), s.card?.id])).toEqual([["2222", "Due in 2 days", "w"], ["1111", "Due in 6 days", undefined], ["3333", "Paid", undefined]]);
    expect(billReminders(list, "2027-01-03").map((r) => [r.date, r.title])).toEqual([["2027-01-04", "ICICI Bank: card bill due tomorrow"], ["2027-01-05", "ICICI Bank: card bill due today"], ["2027-01-06", "ICICI Bank: card bill due in 3 days"], ["2027-01-08", "ICICI Bank: card bill due tomorrow"], ["2027-01-09", "ICICI Bank: card bill due today"]]);
    expect(JSON.stringify(billReminders(list, "2027-01-03").map(({ key: _k, ...r }) => r))).not.toMatch(/₹|600|1111/);
  });
  it("a debit card or an unknown bank has no bills", () => { expect(keyOfCard({ cardType: "payment", variant: "Debit", bank: "ICICI Bank", number: "1111" })).toBeUndefined(); expect(keyOfCard({ cardType: "payment", variant: "Credit", bank: "Example", number: "1111" })).toBeUndefined(); });
  it("the next bill, also at the end of a month", () => {
    expect(nextBill(["2026-12-16", "2026-11-16"], "2026-12-20")).toEqual({ day: "2027-01-16", sure: true });
    expect(nextBill(["2026-11-30", "2026-10-31"], "2026-12-05")).toEqual({ day: "2026-12-31", sure: true });
    expect(nextBill(["2026-08-16"], "2026-12-20")).toEqual({ day: "2027-01-16", sure: false });
    expect(nextBill([], "2026-12-20")).toBeNull();
  });
  it("points out a line printed twice, and adds up by category", () => {
    const l: any = [["2026-12-01", "ZOMATO", 300], ["2026-12-01", "ZOMATO", 300], ["2026-12-01", "GST", 40], ["2026-12-01", "GST", 40], ["2026-12-03", "SOMEONE", 100], ["2026-12-03", "Refund", -100]];
    expect([...twice(l, isFee)]).toEqual([1]);
    expect(spentBy(bill({ lines: l }), shopCategory)).toEqual([{ name: "Food", a: 600 }, { name: "Other", a: 100 }, { name: "Fees & tax", a: 80 }]);
  });
});

describe("paying", () => {
  it("builds each bank's UPI ID from the owner's own number, and only that", () => {
    expect(cardVpa("icici", "1111", { mobile: "+91 98123 45678" })).toBe("ccpay.98123456781111@icici");
    expect(cardVpa("axis", "1111", { mobile: "9812345678" })).toBe("cc.9198123456781111@axisbank");
    expect(cardVpa("idfc", "1111", { number: "4111 1111 1111 1111" })).toBe("4111111111111111.cc@idfcbank");
    expect(cardVpa("sbi", "1111", { typed: "some.card@examplebank" })).toBe("some.card@examplebank");
    for (const f of [() => cardVpa("hdfc", "1111", { mobile: "9812345678" }), () => cardVpa("icici", "1111", { mobile: "12345" }), () => cardVpa("idfc", "1112", { number: "4111111111111111" }), () => cardVpa("idfc", "1111", { number: "4111111111111112" }), () => cardVpa("icici", "1111", { typed: "x@y z" })]) expect(f).toThrow();
    expect(maskVpa("ccpay.98123456781111@icici")).toBe("ccpay.••••••••••1111@icici");
  });
  it("the link holds the exact amount and cannot be broken out of", () => {
    expect(upiLink("a@b", "Card & co", 123405, "Card 1111")).toBe("upi://pay?pa=a@b&pn=Card%20%26%20co&am=1234.05&cu=INR&tn=Card%201111");
  });
  it("only what is left can be paid, one payment at a time", () => {
    expect(() => checkPay(bill(), 60001, 60000)).toThrow();
    expect(() => checkPay(bill(), 99, 60000)).toThrow();
    expect(() => checkPay(bill(), 100.5, 60000)).toThrow();
    expect(() => checkPay(bill({ pays: [{ id: "p", a: 100, at: "x", how: "upi", s: "started" }] }), 100, 60000)).toThrow(/last payment/);
    expect(() => checkPay(bill(), 60000, 60000)).not.toThrow();
  });
  it("typed amounts", () => { expect(typedPaise("₹1,234.5")).toBe(123450); for (const x of ["", "abc", "1.234", "-5", "1e5"]) expect(typedPaise(x)).toBeNull(); });
});

const BILLS: [string, string, string, object][] = [
  ["ICICI", "AX-ICICIT-S", "ICICI Bank Credit Card XX1111 Statement is sent to ab***@example.com. Total of Rs 12,345.67 or minimum of Rs 620.00 is due by 05-JAN-27.", { bank: "icici", last: "1111", total: 1234567, min: 62000, due: "2027-01-05" }],
  ["HDFC", "VM-HDFCBK-S", "HDFC Bank Credit Card XX2222 Statement: Total due: Rs.12,345.00 Min.due: Rs.620.00 Due date: 05-01-2027. Pay at hdfcbk.io/x", { bank: "hdfc", last: "2222", total: 1234500, min: 62000, due: "2027-01-05" }],
  ["Axis", "JD-AXISBK-S", "Your Axis Bank Credit Card ending XX3333 statement is generated. Total due: INR 4,000.10 Dr. Min due: INR 200 Due date: 05-01-27", { bank: "axis", last: "3333", total: 400010, min: 20000, due: "2027-01-05" }],
  ["SBI Card, two digits", "VK-SBICRD-S", "E-statement of SBI Credit Card ending XX44 dated 16/12/2026 has been mailed. Total Amt Due Rs 4720; Min Amt Due Rs 236; Payable by 06/01/2027.", { bank: "sbi", last: "44", total: 472000, min: 23600, due: "2027-01-06" }],
  ["in credit", "AX-ICICIT-S", "ICICI Bank Credit Card XX1111 statement: Total amount due Rs 50.00 CR, due date 05-Jan-27", { total: -5000 }],
];
const PAID: [string, string, object][] = [
  ["VM-HDFCBK-S", "DEAR HDFCBANK CARDMEMBER, PAYMENT OF Rs. 5000.00 RECEIVED TOWARDS YOUR CREDIT CARD ENDING WITH 2222 ON 03-01-2027. YOUR AVAILABLE LIMIT IS RS. 95000.00", { bank: "hdfc", last: "2222", a: 500000, day: "2027-01-03" }],
  ["AX-ICICIT-S", "Payment of Rs 1,234.50 has been received on your ICICI Bank Credit Card XX1111 through Bharat Bill Payment System on 03-JAN-27.", { bank: "icici", last: "1111", a: 123450 }],
  ["VK-SBICRD-S", "We have received payment of Rs.900.00 via UPI & the same has been credited to your SBI Credit Card ending 4444. Total due is Rs. 100.00", { bank: "sbi", last: "4444", a: 90000 }],
];
describe("the bank's messages", () => {
  it.each(BILLS)("a bill: %s", (_n, from, body, want) => { expect(OTP_RE.test(body)).toBe(false); expect(readCardSms(body, from)).toMatchObject({ kind: "bill", ...want }); });
  it.each(PAID)("a payment: %s %s", (from, body, want) => expect(readCardSms(body, from)).toMatchObject({ kind: "paid", ...want }));
  it("trusts the bank's sender name only", () => {
    const [, , body] = BILLS[0];
    for (const from of ["+919812345678", "9812345678", "AX-ICICIT-P", "AX-HDFCBK-S", "AX-SHOPPY-S", ""]) expect(readCardSms(body, from), from).toBeNull();
    expect(senderBank("VM-HDFCBK")).toBe("hdfc");
  });
  it.each([
    "ICICI Bank Credit Card XX1111: Total due Rs 500 or total due Rs 900, due by 05-Jan-27", // two totals
    "ICICI Bank Credit Card XX1111 bill of Rs 500 is due by 05-Jan-27", // which amount is not said
    "ICICI Bank Credit Card XX1111: Total due Rs 500", // no date
    "ICICI Bank Credit Card statement: Total due Rs 500, due by 05-Jan-27", // no card
    "Convert total due Rs 500 on ICICI Bank Credit Card XX1111 to EMI, offer till 05-Jan-27", "Payment of Rs 500 on ICICI Bank Credit Card XX1111 was reversed on 03-Jan-27",
    "482913 is your OTP for payment of Rs 500 on ICICI Bank Credit Card XX1111", "INR 3,450.00 spent using ICICI Bank Card XX1111 on 09-Dec-26 on FLIPKART. Avl Limit: INR 96,550.00",
  ])("left alone: %s", (b) => expect(readCardSms(b, "AX-ICICIT-S")).toBeNull());
  const at = (d: string) => new Date(`${d}T10:00:00`).getTime();
  const m = (id: string, address: string, body: string, d: string) => ({ _id: id, address, body, date: at(d) });
  it("files bills and payments, and reading the same messages again changes nothing", () => {
    const list = [m("1", BILLS[0][1], BILLS[0][2], "2026-12-18"), m("2", PAID[1][0], PAID[1][1], "2027-01-03"), m("3", BILLS[3][1], BILLS[3][2], "2026-12-17")];
    const r = planCardSms(list, [], [{ cardType: "payment", variant: "Credit", bank: "SBI Card", number: "4000000000009944" }], placeBill);
    expect(r).toHaveLength(2);
    const icici = r.find((b) => b.bank === "icici")!;
    expect(icici).toMatchObject({ from: "sms", total: 1234567, heard: [{ id: "2", a: 123450, d: "2027-01-03" }] });
    expect(r.find((b) => b.bank === "sbi")!.last4).toBe("9944");
    expect(JSON.stringify(r)).not.toContain("example.com");
    expect(planCardSms(list, r.map((b, i) => ({ ...b, id: `s${i}` })), [], placeBill)).toEqual([]);
  });
  it("two digits without a matching card, and a far due date, are left alone", () => {
    expect(planCardSms([m("3", BILLS[3][1], BILLS[3][2], "2026-12-17")], [], [], placeBill)).toEqual([]);
    expect(planCardSms([m("1", BILLS[0][1], BILLS[0][2], "2026-10-01")], [], [], placeBill)).toEqual([]);
  });
  it("a payment told before the statement was opened is filed under it", () => {
    const r = planCardSms([m("2", PAID[1][0], PAID[1][1], "2027-01-03")], [bill()], [], placeBill);
    expect(r[0]).toMatchObject({ id: "b1", heard: [{ a: 123450 }] });
  });
});

describe("a bill payment in Khata is one move, not spending and income", () => {
  const A = [{ id: "sbi", name: "SBI", kind: "bank", last4: "4521" }, { id: "cc", name: "ICICI card", kind: "card", last4: "1111" }] as any[], none = { pending: {}, txn: {} };
  const out = { _id: "1", address: "AX-SBIBNK", body: "Dear UPI user A/C X4521 debited by 5000.0 on date 03Jan27 trf to ccpay.98123456781111@icici Refno 700000000001", date: 1000 };
  const got = { _id: "2", address: "AX-ICICIT", body: "Payment of Rs 5,000.00 has been received on your ICICI Bank Credit Card XX1111 on 03-JAN-27.", date: 90_000_000 };
  it.each([["bank first", [out, got]], ["card first", [{ ...got, date: 1000 }, { ...out, date: 90_000_000 }]]])("%s", (_n, list) => {
    const r = planSms(list, 0, none, [], A);
    expect(r.add).toHaveLength(1);
    expect(r.add[0].proposal).toMatchObject({ kind: "transfer", from: "sbi", to: "cc", amount: 5000, note: "Card bill" });
    expect(r.add[0].proposal.category).toBeUndefined();
  });
  it("alone, it asks where the money came from; an unrelated spend of the same amount stays a spend", () => {
    const shop = { ...out, body: "Dear UPI user A/C X4521 debited by 5000.0 on date 03Jan27 trf to RAVI STORE Refno 700000000001" };
    const r = planSms([shop, got], 0, none, [], A);
    expect(r.add.map((x) => x.proposal.kind)).toEqual(["expense", "transfer"]);
    expect(r.add[1].proposal.from).toBeUndefined();
  });
  it("a refund to the card is still a refund", () => expect(planSms([{ ...got, body: "Refund of Rs 349.00 has been credited to your ICICI Bank Credit Card XX1111 on 03-JAN-27 for payment to SHOP" }], 0, none, [], A).add[0].proposal.kind).toBe("income"));
});
