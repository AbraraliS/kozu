import { describe, expect, it } from "vitest";
import * as C from "@app/crypto";
import { parseLinkCode } from "../src/lib/link";
import { applyRows, binRecord, emptyData, noteRecord, ofType, photoUrl, rowOf, tombstone } from "../src/lib/records";

const key = C.generateVaultKey();
const row = (rec: any, updatedAt = rec.updatedAt) => ({ id: rec.id, updatedAt, deleted: 0, blob: C.encryptJson(key, rec.id, rec) });
const rec = (type: string, extra: any = {}, at = 1000) => ({ id: C.newId(), type, createdAt: at, updatedAt: at, ...extra });

describe("records from the sync server", () => {
  it("keeps the money side and notes", () => {
    const d = emptyData();
    const note = rec("note", { title: "Shopping", blocks: [{ k: "c", text: "milk" }] });
    const acc = rec("account", { name: "Cash", kind: "cash", opening: 500 });
    const txn = rec("txn", { kind: "expense", amount: 40, from: acc.id, date: "2026-12-01", category: "Food" });
    expect(applyRows(d, key, [row(note), row(acc), row(txn)])).toBe(3);
    expect(ofType(d, "note")).toHaveLength(1);
    expect(ofType(d, "txn")[0]).toMatchObject({ amount: 40 });
  });

  it("never keeps cards, passwords, SMS reviews, chats or the bin", () => {
    const d = emptyData();
    const rows = [
      rec("card", { cardType: "password", fields: { password: "synthetic" } }),
      rec("pending", { source: "sms" }),
      rec("chat", { msgs: [] }),
      rec("bin", { of: "card", rec: {} }),
      rec("recurring", {}),
    ].map((r) => row(r));
    applyRows(d, key, rows);
    expect(d.recs.size).toBe(0);
  });

  it("refuses a blob moved to another id, or made with another key", () => {
    const d = emptyData();
    const note = rec("note", { title: "a", blocks: [] });
    const other = C.newId();
    const r1 = { ...row(note), id: other };
    const r2 = { id: note.id, updatedAt: 1000, deleted: 0, blob: C.encryptJson(C.generateVaultKey(), note.id, note) };
    expect(applyRows(d, key, [r1, r2])).toBe(0);
  });

  it("takes newer copies, ignores older ones and applies deletes", () => {
    const d = emptyData();
    const note = rec("note", { title: "v1", blocks: [] }, 1000);
    applyRows(d, key, [row(note)]);
    applyRows(d, key, [row({ ...note, title: "old", updatedAt: 500 })]);
    expect(d.recs.get(note.id)!.title).toBe("v1");
    applyRows(d, key, [row({ ...note, title: "v2", updatedAt: 2000 })]);
    expect(d.recs.get(note.id)!.title).toBe("v2");
    applyRows(d, key, [tombstone(note.id, 3000)]);
    expect(d.recs.has(note.id)).toBe(false);
  });

  it("refuses an old copy passed off as newer (sealed date must match)", () => {
    const d = emptyData();
    const note = rec("note", { title: "v2", blocks: [] }, 2000);
    applyRows(d, key, [row(note)]);
    const old = { ...note, title: "v1", updatedAt: 1000 };
    applyRows(d, key, [row(old, 5000)]);
    expect(d.recs.get(note.id)!.title).toBe("v2");
  });

  it("keeps photos encrypted until shown", () => {
    const d = emptyData();
    const id = "p_" + C.newId();
    const dataUrl = "data:image/jpeg;base64,AAAA";
    applyRows(d, key, [{ id, updatedAt: 1, deleted: 0, blob: C.encryptJson(key, id, { type: "photo", id, dataUrl }) }]);
    expect(d.photos.get(id)).toMatch(/^k1\./);
    expect(photoUrl(d, key, id)).toBeNull();
    applyRows(d, key, [row(rec("note", { title: "Photo", blocks: [{ k: "p", text: id }] }))]);
    expect(photoUrl(d, key, id)).toBe(dataUrl);
  });
});

describe("notes written by the web", () => {
  it("uses the app's record format and opens under its id", () => {
    const n = noteRecord(undefined, { title: "Plan", blocks: [{ k: "t", text: "hi" }], labels: ["work"] }, 1234);
    expect(n).toMatchObject({ type: "note", createdAt: 1234, updatedAt: 1234, title: "Plan" });
    expect(n.id).toMatch(/^[0-9a-f-]{36}$/);
    const r = rowOf(key, n);
    expect(r).toMatchObject({ id: n.id, updatedAt: 1234, deleted: 0 });
    expect(C.decryptJson(key, n.id, r.blob!)).toEqual(n);
  });

  it("an edit keeps id and createdAt and moves updatedAt", () => {
    const n = noteRecord(undefined, { title: "a", blocks: [] }, 1000);
    const e = noteRecord(n, { title: "b", blocks: [] }, 2000);
    expect(e).toMatchObject({ id: n.id, createdAt: 1000, updatedAt: 2000, title: "b" });
  });

  it("a delete makes a bin record like the phone", () => {
    const n = noteRecord(undefined, { title: "a", blocks: [] }, 1000);
    const b = binRecord(n, 2000);
    expect(b).toMatchObject({ type: "bin", of: "note", rec: n, deletedAt: 2000 });
    expect(tombstone(n.id, 2000)).toEqual({ id: n.id, updatedAt: 2000, deleted: 1, blob: "" });
  });
});

describe("link codes", () => {
  it("reads the phone's link code", () => {
    const id = C.newId();
    const join = C.toB64url(C.randomBytes(32));
    expect(parseLinkCode(`kosh:https://sync.example.workers.dev#${id}.${join}`)).toEqual({ url: "https://sync.example.workers.dev", vaultId: id, join });
    expect(parseLinkCode("hello")).toBeNull();
  });
});

describe("web saves keep phone fields the web hides", () => {
  it("a page edited on the web keeps its last4 and other hidden fields", async () => {
    const { applyRows: apply, emptyData: empty, recordOf: rec, rowOf: row, ofType: of } = await import("../src/lib/records");
    const C = await import("@app/crypto");
    const key = C.generateVaultKey();
    const id = C.newId();
    const raw = { id, type: "account", name: "SBI", kind: "bank", last4: "1234", createdAt: 1, updatedAt: 5 };
    const d = empty();
    apply(d, key, [{ id, updatedAt: 5, blob: C.encryptJson(key, id, raw) }]);
    const shown = of<any>(d, "account")[0];
    expect(shown.last4).toBeUndefined();
    const saved = rec("account", shown, { name: "SBI Savings" }, 10);
    const out = C.decryptJson<any>(key, id, row(key, saved).blob!);
    expect(out).toMatchObject({ name: "SBI Savings", last4: "1234", kind: "bank" });
  });
});
