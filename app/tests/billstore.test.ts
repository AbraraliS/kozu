import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { memoryStore } from "../src/lib/store";
import { getStore, setStore, useVault } from "../src/lib/vault";
import { enableSync } from "../src/lib/sync";
import { finishOf, typeExpiry, typeNumber } from "../src/lib/cards";

// Made-up messages, names and cards only.
let inbox: { _id: string; address: string; body: string; date: number }[] = [];
vi.mock("../modules/kosh-sms", () => ({ listSms: async (from: number, max: number) => inbox.filter((m) => m.date >= from).slice(0, max) }));
vi.mock("../src/lib/hooks", () => ({}));
const { billFrom, checkBills, finishPay, openStatement, paidElsewhere, readOpen, saveBill, startPay, tryPasswords } = await import("../src/lib/billstore");
const { leftOn } = await import("../src/lib/bills");

const v = () => useVault.getState(), bills = () => Object.values(v().data.bill) as any[], cards = () => Object.values(v().data.card) as any[];
const pdf = (n: string) => new Uint8Array(readFileSync(new URL(`./fixtures/pdf/${n}.pdf`, import.meta.url)));
beforeEach(async () => { inbox = []; setStore(memoryStore()); await v().init(); await v().createVault("a long test password"); });

describe("a statement becomes a bill", () => {
  it("opens with what the Wallet knows, files the bill, adds the card and keeps the password with it; undo takes it all back", async () => {
    await v().put("card", { cardType: "pan", holder: "TEST PERSON", dob: "1990-01-01" } as any);
    const file = openStatement(pdf("icici")), pw = await tryPasswords(file);
    expect(pw).toBe("test0101");
    const got = await readOpen(file);
    const r = await saveBill(billFrom(got.read!), pw!);
    expect(r).toMatchObject({ newCard: true });
    expect(bills()).toHaveLength(1);
    expect(cards().find((c) => c.cardType === "payment")).toMatchObject({ bank: "ICICI Bank", variant: "Credit", billPassword: "test0101" });
    const again = await saveBill(billFrom(got.read!), pw!); // the same file twice is one bill and one card
    expect(bills()).toHaveLength(1); expect(cards()).toHaveLength(2); expect(again.newCard).toBe(false);
    await r.undo();
    expect(bills()).toHaveLength(0); expect(cards()).toHaveLength(1);
  });
  it("without a name that fits it stays locked", async () => expect(await tryPasswords(openStatement(pdf("hdfc")))).toBeNull());
});

describe("paying, kept through a lock", () => {
  it("an attempt is written before the UPI app opens and blocks a second one until answered", async () => {
    const { bill } = await saveBill({ bank: "icici", last4: "1111", day: "2026-12-16", due: "2027-01-05", total: 60000, from: "typed" });
    const p = await startPay(bill, 50000, 60000, "x@bank");
    v().lock(); await v().unlockPassword("a long test password");
    const now = bills()[0];
    expect(now.pays).toMatchObject([{ s: "started", a: 50000 }]);
    await expect(startPay(now, 100, 60000, "x@bank")).rejects.toThrow(/last payment/);
    await finishPay(now.id, p.id, "paid");
    expect(leftOn(bills()[0])).toBe(10000);
    await finishPay(now.id, p.id, "failed"); // answered already
    expect(leftOn(bills()[0])).toBe(10000);
    const undo = await paidElsewhere(bills()[0], 10000, 10000);
    expect(leftOn(bills()[0])).toBe(0);
    await undo();
    expect(leftOn(bills()[0])).toBe(10000);
  });
});

describe("bank messages", () => {
  const day = (n: number) => Date.now() + n * 86400_000, d = (ms: number) => { const x = new Date(ms); return `${String(x.getDate()).padStart(2, "0")}-${String(x.getMonth() + 1).padStart(2, "0")}-${x.getFullYear()}`; };
  const BILL = () => ({ _id: "1", address: "AX-ICICIT-S", date: day(-3), body: `ICICI Bank Credit Card XX1111 Statement is sent to ab***@example.com. Total of Rs 600.00 or minimum of Rs 100.00 is due by ${d(day(15))}.` });
  const PAID = () => ({ _id: "2", address: "AX-ICICIT-S", date: day(-1), body: `Payment of Rs 200.00 has been received on your ICICI Bank Credit Card XX1111 on ${d(day(-1))}.` });
  it("are read once, in any number of passes, and settle an open payment", async () => {
    inbox = [BILL()];
    expect(await checkBills()).toBe(1);
    expect(await checkBills()).toBe(0);
    await startPay(bills()[0], 20000, 60000, "x@bank");
    await v().put("bill", { ...bills()[0], pays: bills()[0].pays.map((p: any) => ({ ...p, at: new Date(day(-1)).toISOString().slice(0, 19) })) });
    inbox.push(PAID());
    expect(await checkBills()).toBe(1);
    expect(bills()).toHaveLength(1);
    expect(bills()[0].pays[0].s).toBe("paid");
    expect(leftOn(bills()[0])).toBe(40000);
  });
  it("a deleted bill does not come back from the same message", async () => {
    inbox = [BILL()];
    await checkBills();
    await v().remove("bill", bills()[0].id);
    await checkBills();
    expect(bills()).toHaveLength(0);
  });
});

it("bills never leave the phone, and are only stored locked", async () => {
  const { bill } = await saveBill({ bank: "icici", last4: "1111", day: "2026-12-16", total: 60000, from: "typed", lines: [["2026-12-01", "SECRET SHOP", 60000]] });
  const sent: any[] = [];
  vi.stubGlobal("fetch", async (url: string, init: any) => { const body = init?.body ? JSON.parse(init.body) : {}; sent.push(body); return { ok: true, json: async () => (url.endsWith("/sync") ? { cursor: 0, records: [], keyinfo: body.keyinfo } : { ok: true }) } as any; });
  await enableSync("https://sync.example");
  vi.unstubAllGlobals();
  expect(sent.flatMap((b) => b.push || []).filter((r: any) => !r.deleted).map((r: any) => r.id)).not.toContain(bill.id);
  expect(JSON.stringify(await getStore().all())).not.toContain("SECRET SHOP");
});

it("the phone lets the bills' messages through and says so without an amount", () => {
  const kt = (n: string) => readFileSync(new URL(`../modules/kosh-sms/android/src/main/java/dev/criza/kosh/sms/${n}.kt`, import.meta.url), "utf8");
  const re = (src: string, name: string) => new RegExp(new RegExp(`val ${name} = Regex\\("""\\(\\?i\\)(.*?)"""\\)`).exec(src)![1], "i");
  const money = re(kt("KoshSmsModule"), "MONEY"), a = kt("SmsAlertReceiver"), bill = re(a, "BILL"), not = re(a, "NOT_BILL");
  const says = (b: string) => bill.test(b) && !not.test(b);
  for (const b of ["ICICI Bank Credit Card XX1111 Statement is sent to you. Total of Rs 600.00 or minimum of Rs 100.00 is due by 05-JAN-27.", "HDFC Bank Credit Card XX2222 Statement: Total due: Rs.12,345.00 Min.due: Rs.620.00 Due date: 05-01-2027.", "E-statement of SBI Credit Card ending XX44 has been mailed. Total Amt Due Rs 4720; Min Amt Due Rs 236; Payable by 06/01/2027."]) { expect(money.test(b), b).toBe(true); expect(says(b), b).toBe(true); }
  for (const b of ["Convert your Credit Card total due of Rs 500 to EMI", "Rs 500 spent on Credit Card XX1111 at SHOP", "Reminder: Credit Card total due Rs 500"]) expect(says(b), b).toBe(false);
});

it("a bank card gets its bank's finish until one is picked", () => {
  const of = (bank: string, x = {}) => finishOf({ cardType: "payment", bank, ...x }, "graphite");
  expect(of("HDFC Bank")).toBe(of("hdfc"));
  expect(new Set(["HDFC", "ICICI", "SBI", "Axis", "IDFC FIRST", "Kotak"].map((b) => of(b))).size).toBe(6);
  expect(of("HDFC", { style: "ivory" })).toBe("ivory");
  expect(of("")).toBe("graphite");
  expect(finishOf({ cardType: "aadhaar", bank: "HDFC" }, "ivory")).toBe("ivory");
});

describe("typing a card", () => {
  const type = (f: (n: string, w: string) => string, s: string) => [...s].reduce((was, ch) => f(was + ch, was), "");
  it("groups the number as it grows, and leaves a fix in the middle alone", () => {
    expect(type(typeNumber, "4111111111111111")).toBe("4111 1111 1111 1111");
    expect(typeNumber("4111 111 1111 1111", "4111 1111 1111 1111")).toBe("4111 111 1111 1111");
    expect(typeNumber("4111111111111111", "")).toBe("4111 1111 1111 1111"); // pasted
  });
  it("puts the slash in valid thru, and lets it be taken out", () => {
    expect(type(typeExpiry, "1229")).toBe("12/29"); expect(type(typeExpiry, "529")).toBe("05/29"); expect(type(typeExpiry, "12/29")).toBe("12/29");
    expect(typeExpiry("12", "12/")).toBe("12");
    expect(typeExpiry("1229", "")).toBe("12/29");
  });
});
