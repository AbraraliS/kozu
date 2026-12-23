import { afterEach, describe, expect, it } from "vitest";
import * as C from "@app/crypto";
import { withRevision } from "@app/audit";
import { addMoment } from "@app/diary";
import { setHomeCurrency } from "@app/currency";
import { parseDiary } from "@app/parse";
import { duplicateLines } from "@app/actual";
import { applyRows, binRecord, emptyData, hiddenOnWeb, isWebBin, ofType, recordOf, rowOf, SETTINGS_ID, shareContent, WEB_TYPES, type Rec } from "../src/lib/records";
import { diaryFields, entriesCsv, entryFields, newEntries, pageFields, searchRecords, settingsOf, validDay } from "../src/lib/workspace";
import { readStatement } from "../src/lib/statement";

const key = C.generateVaultKey();
const raw = (type: string, fields: object = {}): Rec => ({ id: C.newId(), type, updatedAt: 100, createdAt: 100, ...fields });
const wire = (rec: Rec) => ({ id: rec.id, updatedAt: rec.updatedAt, blob: C.encryptJson(key, rec.id, rec) });
const cash = { id: C.newId(), name: "Cash", kind: "cash" as const };
const friend = { id: C.newId(), name: "Sample Person", kind: "person" as const };
const spending = { kind: "expense" as const, amount: 500, from: cash.id, date: "2026-12-10", time: "09:15", note: "Petrol #trip" };

afterEach(() => setHomeCurrency("INR"));

describe("phone-format writes", () => {
  it("seals each allowed type and the phone opens the same fields", () => {
    const cases = [
      recordOf("account", undefined, pageFields({ name: " Sample Bank ", kind: "bank", opening: -400, openingDate: "2026-12-10", currency: "USD", color: "#123456", archived: true }), 100),
      recordOf("txn", undefined, entryFields({ ...spending, splits: [{ acct: friend.id, amount: 200 }] }, [cash, friend]), 100),
      recordOf("note", undefined, { title: "Ideas", blocks: [{ k: "t", text: "Example" }] }, 100),
      recordOf("diary", undefined, diaryFields(addMoment({ date: "2026-12-10", mood: 5 }, "2026-12-10", "Paid cash", new Date(2026, 11, 10, 9, 30)), [cash]), 100),
      recordOf("holding", undefined, { asset: "fd", name: "Sample deposit", invested: 300 }, 100),
      recordOf("settings", undefined, { spendingPlans: { "2026-12": { Food: 120, Postcards: 15 } }, categories: [{ name: "Books", kind: "expense" }], hiddenCats: ["expense:Other"], rules: [] }, 100),
      recordOf("ipo", undefined, { name: "Sample", price: 100, lot: 10, apps: [{ id: "a", demat: "d1", name: "Me", mine: true, route: "block", lots: 1, on: "2026-12-10" }] }, 100),
    ];
    expect(cases.map((rec) => rec.type)).toEqual(WEB_TYPES);
    const data = emptyData();
    for (const rec of cases) {
      expect(rec.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(rec.createdAt).toBe(100);
      const row = rowOf(key, rec);
      expect(C.decryptJson(key, row.id, row.blob!)).toEqual(rec);
      applyRows(data, key, [row]);
      expect(data.recs.get(rec.id)).toEqual(rec);
    }
    expect(settingsOf(data)).toMatchObject({ id: SETTINGS_ID, spendingPlans: { "2026-12": { Food: 120, Postcards: 15 } } });
    expect(data.recs.get(cases[3].id)).toMatchObject({ date: "2026-12-10", mood: 5, tags: [cash.id], text: "09:30 · Paid cash" });
  });

  it("keeps the same id and createdAt and uses the phone revision builder on edit", () => {
    const before = recordOf("txn", undefined, spending, 100);
    const after = recordOf("txn", before, { amount: 550 }, 100);
    expect(after).toMatchObject({ id: before.id, createdAt: 100, updatedAt: 101, amount: 550 });
    expect(after.rev).toEqual(withRevision(before, after, 101));
    expect(after.rev).toEqual([{ ...spending, time: undefined, at: 101 }].map(({ time, ...revision }) => revision));
    expect(recordOf("txn", after, { time: "10:45" }, 200).rev).toEqual(after.rev);
  });

  it("validates dates, entries, splits, currencies and required page fields", () => {
    expect(validDay("2024-02-29")).toBe(true);
    expect(validDay("2026-02-29")).toBe(false);
    expect(() => entryFields({ ...spending, amount: 0 }, [cash])).toThrow();
    expect(() => entryFields({ ...spending, time: "25:30" }, [cash])).toThrow();
    expect(() => entryFields({ ...spending, from: "missing" }, [cash])).toThrow();
    expect(() => entryFields({ ...spending, splits: [{ acct: friend.id, amount: 501 }] }, [cash, friend])).toThrow();
    expect(() => entryFields({ ...spending, splits: [{ acct: cash.id, amount: 150 }] }, [cash])).toThrow();
    setHomeCurrency("INR");
    const usd = { ...friend, currency: "USD" };
    const transfer = { ...spending, kind: "transfer" as const, to: usd.id };
    expect(() => entryFields(transfer, [cash, usd])).toThrow("amount received");
    expect(entryFields({ ...transfer, toAmount: 5 }, [cash, usd])).toMatchObject({ toAmount: 5, to: usd.id });
    expect(() => pageFields({ name: " ", kind: "bank" })).toThrow();
    expect(() => pageFields({ name: "Test", kind: "bank", currency: "XYZ" })).toThrow();
    expect(() => diaryFields({ date: "2026-02-31" }, [])).toThrow();
  });

  it("reuses parser and rules and creates each new party once in a review", () => {
    const data = emptyData();
    applyRows(data, key, [wire(raw("account", cash)), wire(raw("settings", { id: SETTINGS_ID,
      rules: [{ id: C.newId(), field: "note", contains: "petrol", category: "Trip" }],
    }))]);
    const parsed = parseDiary("kal petrol 500 cash", [cash], "2026-12-11");
    expect(parsed.entries[0]).toMatchObject({ amount: 500, date: "2026-12-10", from: cash.id });
    const a = { kind: "transfer" as const, date: "2026-12-11", amount: 100, from: cash.id, to: "new:Sample Party" };
    const output = newEntries(data, [...parsed.entries, a, a], true, 200);
    expect(output.map((rec) => rec.type)).toEqual(["account", "txn", "txn", "txn"]);
    expect(output[1]).toMatchObject({ category: "Trip", from: cash.id });
    expect(output[2].to).toBe(output[0].id);
    expect(output[3].to).toBe(output[0].id);
    expect(data.recs.size).toBe(2);
  });
});

describe("web data boundary", () => {
  const secret = "synth-secret-X";
  const card = raw("card", { title: secret, note: secret, cardType: "login", password: secret });
  const pending = raw("pending", { source: "sms", text: secret });
  const cardBin = raw("bin", { of: "card", rec: card });
  const pendingBin = raw("bin", { of: "pending", rec: pending });

  it("drops card, SMS pending and disallowed bin envelopes and keeps a transaction bin", () => {
    const txn = raw("txn", spending);
    const txnBin = binRecord(txn, 200);
    const data = emptyData();
    const mismatched = raw("bin", { of: "txn", rec: card });
    expect(applyRows(data, key, [card, pending, cardBin, pendingBin, mismatched, txnBin].map(wire))).toBe(1);
    expect([...data.recs.values()]).toEqual([txnBin]);
    expect(isWebBin(txnBin)).toBe(true);
    expect(isWebBin(mismatched)).toBe(false);
    for (const rec of [card, pending, cardBin, pendingBin, mismatched]) {
      expect(hiddenOnWeb(rec)).toBe(true);
      expect(() => rowOf(key, rec)).toThrow();
      expect(() => recordOf(rec.type as never, undefined, rec)).toThrow();
      expect(() => binRecord(rec)).toThrow();
    }
    expect(() => binRecord(raw("settings"))).toThrow();
  });

  it("removes structured secrets from old settings on read and write, including nested content", () => {
    const data = emptyData();
    const settings = raw("settings", { id: SETTINGS_ID, currency: "INR", rates: { USD: 82 }, loginPassword: secret,
      nested: { visaCardNumber: secret, passportId: secret, id_number: secret, safe: "keep", legacy: [card, pending] },
    });
    applyRows(data, key, [wire(settings)]);
    const cleaned = settingsOf(data)!;
    expect(cleaned).toMatchObject({ currency: "INR", rates: { USD: 82 }, nested: { safe: "keep", legacy: [] } });
    expect(JSON.stringify(cleaned)).not.toContain(secret);
    const updated = recordOf("settings", cleaned, { password: secret, spendingPlans: { "2026-12": { Food: 100 } } }, 200);
    expect(C.decryptJson(key, updated.id, rowOf(key, updated).blob!)).toMatchObject({ spendingPlans: { "2026-12": { Food: 100 } } });
    expect(JSON.stringify(updated)).not.toContain(secret);
  });

  it("never holds the ID numbers of IPO people, and gives them back to the phone untouched", () => {
    const data = emptyData();
    const demats = [{ id: "d1", name: "Sample", ids: { pan: secret, upi: secret, account: secret, demat: secret } }];
    applyRows(data, key, [wire(raw("settings", { id: SETTINGS_ID, currency: "INR", demats }))]);
    expect(JSON.stringify([...data.recs.values()])).not.toContain(secret);
    const saved = recordOf("settings", settingsOf(data), { budgetRollover: true }, 300);
    expect(C.decryptJson(key, saved.id, rowOf(key, saved).blob!)).toMatchObject({ budgetRollover: true, demats });
  });

  it("searches only public record text, exports only entries, and shares only notes", () => {
    const data = emptyData();
    const account = raw("account", cash);
    const txn = raw("txn", spending);
    const note = raw("note", { title: "Trip list", blocks: [{ k: "t", text: "Sample Person" }, { k: "t", text: "Example", password: secret }, card] });
    const diary = raw("diary", { date: spending.date, text: "Evening trip" });
    applyRows(data, key, [account, txn, note, diary, card, pending, cardBin, pendingBin].map(wire));
    // Even direct callers who supply a mixed collection do not get forbidden records.
    data.recs.set(card.id, card);
    expect(searchRecords(data, "  ")).toEqual([]);
    expect(searchRecords(data, "cash").map((hit) => hit.type)).toEqual(["txn", "account"]);
    expect(searchRecords(data, "trip").map((hit) => hit.type)).toEqual(["txn", "note", "diary"]);
    expect(searchRecords(data, secret)).toEqual([]);
    expect(entriesCsv(data)).toContain("Petrol #trip");
    expect(entriesCsv(data)).not.toContain(secret);
    expect(() => shareContent(card)).toThrow("Only notes");
    expect(shareContent(ofType(data, "note")[0])).toEqual({ title: "Trip list", blocks: [{ k: "t", text: "Sample Person" }, { k: "t", text: "Example" }] });
    expect(JSON.stringify(shareContent(note))).not.toContain(secret);
  });
});

describe("statement review input", () => {
  it("recognizes the header, date order and duplicates using the phone's CSV functions", () => {
    const csv = "Statement export\nDate,Description,Amount\n12/11/2026,Petrol #trip,-500\ninvalid,Skip me,20\n12/13/2026,Refund,40";
    const out = readStatement(csv);
    expect(out.dayFirst).toBe(false);
    expect(out.skipped).toBe(1);
    expect(out.rows.map((row) => row.date)).toEqual(["2026-12-11", "2026-12-13"]);
    expect([...duplicateLines(out.rows, [{ ...spending, id: C.newId() }], cash.id)]).toEqual([2]);
    expect(readStatement(csv, true).rows[0].date).toBe("2026-11-12");
  });

  it("rejects secret columns and removes identifiers from statement descriptions", () => {
    expect(() => readStatement("Date,Description,Amount,password\n2026-12-12,Pay,-10,synth")).toThrow("Choose a bank statement");
    expect(() => readStatement("Description\nUnknown")).toThrow("date and amount");
    const out = readStatement("Date,Description,Amount\n2026-12-12,Payment 1111-2222-3333-4444,-50");
    expect(out.rows[0].note).toBe("Payment [card number]");
  });
});
