import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as C from "@app/crypto";
import { addMoment } from "@app/diary";
import { WEB_TYPES, isWebBin, type Rec, type Row } from "../src/lib/records";
import * as session from "../src/lib/session";

let key: Uint8Array;
let records: Map<string, Row & { seq: number }>;
let pushes: Row[][];
let seq: number;
let failed: boolean;
let afterRequest: ((rows: Row[]) => void) | undefined;
let shareCalls: number;
const date = "2026-12-10";

function store(row: Row) {
  if (row.updatedAt > (records.get(row.id)?.updatedAt ?? -1)) records.set(row.id, { ...row, seq: ++seq });
}
function phone(type: string, fields: object = {}, at = 100) {
  const rec = { id: C.newId(), type, updatedAt: at, createdAt: at, ...fields };
  store({ id: rec.id, updatedAt: at, blob: C.encryptJson(key, rec.id, rec) });
  return rec;
}
const open = () => session.open({ url: "https://sync.example", token: "test", vaultId: C.newId(), key: key.slice(), info: undefined! });
const decode = (row: Row) => C.decryptJson<Rec>(key, row.id, row.blob!);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1000);
  key = C.generateVaultKey();
  records = new Map();
  pushes = [];
  seq = 0;
  failed = false;
  afterRequest = undefined;
  shareCalls = 0;
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal("location", { href: "https://browser.example/" });
  vi.stubGlobal("fetch", vi.fn(async (url: string, options: RequestInit) => {
    if (failed) throw new Error("Network offline");
    const body = JSON.parse(options.body as string);
    if (url.endsWith("/api/v1/share")) {
      shareCalls++;
      return Response.json({ id: body.id, expiresAt: 5000 });
    }
    const { since, push } = body as { since: number; push: Row[] };
    pushes.push(push);
    afterRequest?.(push);
    push.forEach(store);
    const found = [...records.values()].filter((row) => row.seq > since).sort((a, b) => a.seq - b.seq);
    return Response.json({
      cursor: found.at(-1)?.seq ?? since, more: false, records: found.map(({ seq, ...row }) => row),
    });
  }));
});

afterEach(() => {
  session.lock();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("encrypted web session", () => {
  it("syncs all save paths as allowed phone records and supports synced recycle-bin Undo", async () => {
    const secret = "fake-vault-secret";
    const card = phone("card", { cardType: "login", password: secret });
    const pending = phone("pending", { source: "sms", text: secret });
    phone("bin", { of: "card", rec: card });
    phone("bin", { of: "pending", rec: pending });
    await open();
    expect(session.getView().data.recs.size).toBe(0);
    const cash = session.savePage({ name: "Cash", kind: "cash" });
    const note = session.saveNote(undefined, { title: "Ideas", blocks: [{ k: "t", text: "Plan" }] });
    session.saveNote(note.id, { title: "New ideas", blocks: [] }, note.updatedAt);
    session.saveSettings({ categories: [{ name: "Books", kind: "expense" }], password: secret } as never);
    const diary = session.saveDiary(addMoment({ date, mood: 3 }, date, "A walk", new Date(2026, 11, 10, 10)));
    session.saveDiary({ ...diary, date, mood: 4 }, diary);
    const [entry] = session.saveEntries([{ kind: "expense", date, from: cash.id, amount: 80, note: "Books" }]);
    const edited = session.saveEntry({ kind: "expense", date, from: cash.id, amount: 85, note: "Books" }, entry);
    expect(edited.rev).toMatchObject([{ amount: 80 }]);
    await session.syncNow();
    expect(decode(records.get(entry.id)!)).toEqual(edited);
    const undo = session.deleteRecord(edited);
    await session.syncNow();
    expect(records.get(entry.id)?.deleted).toBe(1);
    const bin = [...records.values()].filter((r) => !r.deleted).map(decode).find((r) => r.type === "bin" && r.of === "txn")!;
    expect(bin).toMatchObject({ of: "txn", rec: edited });
    undo();
    await session.syncNow();
    expect(records.get(bin.id)?.deleted).toBe(1);
    expect(decode(records.get(entry.id)!)).toMatchObject({ id: entry.id, amount: 85, createdAt: entry.createdAt, rev: edited.rev });
    for (const row of pushes.flat()) {
      if (row.deleted) continue;
      const rec = decode(row);
      expect(WEB_TYPES.includes(rec.type as never) || isWebBin(rec)).toBe(true);
      expect(JSON.stringify(rec)).not.toContain(secret);
    }
    expect(() => session.deleteRecord(card)).toThrow();
    expect(() => session.savePage({ name: "Wrong", kind: "bank" }, card)).toThrow();
    await expect(session.shareNote(card, 1000)).rejects.toThrow();
    expect(shareCalls).toBe(0);
    const safeNote = session.getView().data.recs.get(note.id)!;
    await expect(session.shareNote(safeNote, 1000)).resolves.toHaveProperty("link");
    expect(shareCalls).toBe(1);
  });

  it("pulls first and cancels edits when a phone change arrived during offline work", async () => {
    const cash = phone("account", { name: "Cash", kind: "cash" });
    const entry = phone("txn", { kind: "expense", date, from: cash.id, amount: 100 });
    await open();
    const original = session.getView().data.recs.get(entry.id)!;
    session.saveEntry({ kind: "expense", date, from: cash.id, amount: 500 }, original);
    failed = true;
    await session.syncNow();
    phone("txn", { ...entry, updatedAt: 200, amount: 300 }, 200);
    failed = false;
    await session.syncNow();
    expect(pushes.flat()).toEqual([]);
    expect(session.getView().data.recs.get(entry.id)?.amount).toBe(300);
    expect(session.getView().error).toMatch(/changed on another device/);
    expect(() => session.saveEntry({ kind: "expense", date, from: cash.id, amount: 800 }, original)).toThrow(/changed on another device/);
  });

  it("does not sync a bin if the worker rejects the stale delete", async () => {
    const cash = phone("account", { name: "Cash", kind: "cash" });
    const entry = phone("txn", { kind: "expense", date, from: cash.id, amount: 100 });
    await open();
    const original = session.getView().data.recs.get(entry.id)!;
    const undo = session.deleteRecord(original);
    afterRequest = (rows) => {
      if (rows.some((row) => row.deleted)) phone("txn", { ...entry, updatedAt: 2000, amount: 300 }, 2000);
    };
    await session.syncNow();
    expect(session.getView().data.recs.get(entry.id)?.amount).toBe(300);
    expect(pushes.flat()).toEqual([expect.objectContaining({ id: entry.id, deleted: 1 })]);
    expect(() => undo()).toThrow(/changed on another device/);
  });

  it("rejects a competing diary editor and keeps the newer day", async () => {
    await open();
    const old = session.saveDiary({ date, mood: 3 });
    const next = session.saveDiary({ date, mood: 4 }, old);
    expect(next.id).toBe(old.id);
    expect(next.updatedAt).toBeGreaterThan(old.updatedAt);
    expect(() => session.saveDiary({ date, mood: 1 }, old)).toThrow();
    expect(() => session.saveDiary({ date, mood: 2 })).toThrow();
    await session.syncNow();
    expect(decode(records.get(next.id)!)).toEqual(next);
  });
});
