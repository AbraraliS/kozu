// The IPO tracker against a real (in-memory, encrypted) vault: pages are made, entries stay in step, undo works.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { memoryStore } from "../src/lib/store";
import { getStore, setStore, useVault } from "../src/lib/vault";
import { IPO_PAGE_ID, idsProblem, ipoCsv, newApp, peopleFor, walletPan, setResult, type Demat, type Ipo } from "../src/lib/ipo";
import { removeIpo, saveDemat, saveIpo } from "../src/lib/ipoStore";
import { balances, type Account, type Txn } from "../src/lib/money";
import { SETTINGS_ID } from "../src/lib/vault";

const v = () => useVault.getState();
const accounts = () => Object.values(v().data.account) as unknown as Account[];
const txns = () => Object.values(v().data.txn) as unknown as Txn[];
const bal = () => balances(accounts(), txns());
const bank = () => accounts().find((a) => a.name === "Bank")!.id;

beforeAll(async () => {
  setStore(memoryStore());
  await v().init();
  await v().createVault("a long test password");
});
beforeEach(async () => {
  for (const i of Object.keys(v().data.ipo)) await removeIpo(i);
});

const start = async (p: Partial<Demat> = {}) => {
  const d = await saveDemat({ id: "", name: "Asha", mine: false, route: "send", bank: bank(), ...p });
  return saveIpo({ name: "Example Ltd", price: 100, lot: 150, apps: [{ ...newApp(d, 1, "2026-12-01"), id: "a1" }] } as Omit<Ipo, "id">);
};

describe("ID numbers of a demat's owner", () => {
  it("are all optional: a name and a PAN are enough", async () => {
    const d = await saveDemat({ id: "", name: "Asha", mine: false, route: "send", bank: bank(), ids: { pan: " abcde1234f ", demat: "", upi: " " } });
    expect(d.ids).toEqual({ pan: "ABCDE1234F" });
    expect((await saveDemat({ id: "", name: "Ravi", mine: false, route: "send", bank: bank(), ids: {} })).ids).toBeUndefined();
    expect(idsProblem(undefined)).toBeUndefined();
    expect(idsProblem({ pan: "ABCDE1234F", demat: "IN12345678901234", upi: "asha@bank" })).toBeUndefined();
    expect(idsProblem({ pan: "ABCD1234F" })).toMatch(/PAN/);
    expect(idsProblem({ demat: "123" })).toMatch(/demat/);
    expect(idsProblem({ upi: "asha" })).toMatch(/UPI/);
  });
  it("stay with the person: not in an application, its entries or the export", async () => {
    const ipo = await start({ ids: { pan: "ABCDE1234F", account: "000111222333" } });
    const out = JSON.stringify([v().data.ipo, v().data.txn, v().data.account]) + ipoCsv([ipo]);
    expect(out).not.toMatch(/ABCDE1234F|000111222333/);
  });
});

describe("someone already in the khata", () => {
  it("is offered until saved, and keeps the one page they have", async () => {
    const zoya = await v().put("account", { name: "Zoya Khan", kind: "person", opening: 0 });
    const list = () => peopleFor(accounts(), (v().data.settings[SETTINGS_ID] as any)?.demats || [], "zoy").map((a) => a.name);
    expect(list()).toEqual(["Zoya Khan"]);
    const before = accounts().length;
    const d = await saveDemat({ id: "", name: "Zoya Khan", page: zoya.id, mine: false, route: "send", bank: bank(), ids: { pan: "ABCDE1234F" } });
    expect(d.page).toBe(zoya.id);
    expect(accounts()).toHaveLength(before);
    expect(list()).toEqual([]);
    await saveIpo({ name: "Example Two", price: 100, lot: 150, apps: [{ ...newApp(d, 1, "2026-12-01"), id: "z1" }] } as Omit<Ipo, "id">);
    expect(bal()[zoya.id]).toBe(15000); // the money sent shows on the page that was there before
  });
  it("PAN from Wallet: only for the same name, and never a guess between two", () => {
    const card = (holder: string, number: string) => ({ cardType: "pan", holder, number });
    expect(walletPan([card("ZOYA  KHAN", "abcde1234f")], "Zoya Khan")).toBe("ABCDE1234F");
    expect(walletPan([card("Zoya", "ABCDE1234F")], "Zoya Khan")).toBeUndefined();
    expect(walletPan([card("Zoya Khan", "ABCDE1234F"), card("Zoya Khan", "FGHIJ5678K")], "Zoya Khan")).toBeUndefined();
    expect(walletPan([card("", "ABCDE1234F")], "")).toBeUndefined();
  });
});

describe("IPO tracker in the vault", () => {
  it("makes the holder's page and the shares page once, and moves the money", async () => {
    const i = await start();
    const asha = accounts().filter((a) => a.name === "Asha");
    expect(asha).toHaveLength(1);
    expect(bal()[asha[0].id]).toBe(15000);
    expect(v().data.account[IPO_PAGE_ID]).toBeUndefined(); // not until shares are allotted
    await saveIpo(setResult(i, "a1", 150, "2026-12-04"));
    expect(bal()).toMatchObject({ [asha[0].id]: 0, [IPO_PAGE_ID]: 15000, [bank()]: -15000 });
    expect(v().data.account[IPO_PAGE_ID]).toMatchObject({ kind: "investment", name: "IPO shares" });
  });
  it("two quick saves do not book twice", async () => {
    const i = await start();
    await Promise.all([saveIpo(i), saveIpo({ ...i, price: 110 }), saveIpo({ ...i, price: 120 })]);
    expect(txns().filter((t) => t.ipo === i.id).map((t) => t.amount)).toEqual([18000]);
  });
  it("a bank message that came first is joined, not counted twice", async () => {
    const d = await saveDemat({ id: "", name: "Me", mine: true, route: "block", bank: bank() });
    const i = await saveIpo({ name: "Example Ltd", price: 100, lot: 150, apps: [{ ...newApp(d, 1, "2026-12-01"), id: "a1" }] } as Omit<Ipo, "id">);
    const p = (amount: number, smsId: string) => ({ source: "sms", smsId, at: 1, raw: "", proposal: { kind: "expense", amount, from: bank(), date: "2026-12-04" } });
    await v().putMany("pending", [p(15000, "s1"), p(700, "s2")] as any);
    await saveIpo(setResult(i, "a1", 150, "2026-12-04"));
    expect(Object.values(v().data.pending).map((x: any) => x.smsId)).toEqual(["s2"]);
    expect((txns().find((t) => t.ipo === i.id) as any).also).toEqual(["s1"]);
  });
  it("deleting takes its entries along; undo brings everything back", async () => {
    const before = bal()[bank()];
    const i = await start();
    const undo = await removeIpo(i.id);
    expect(bal()[bank()]).toBe(before);
    expect(txns().some((t) => t.ipo === i.id)).toBe(false);
    await undo();
    expect(v().data.ipo[i.id]).toMatchObject({ name: "Example Ltd" });
    expect(bal()[bank()]).toBe(before - 15000);
  });
  it("restoring from the recycle bin writes the entries again", async () => {
    const i = await start();
    await removeIpo(i.id);
    const b = Object.values(v().data.bin).find((x: any) => x.of === "ipo" && x.rec.id === i.id)!;
    await v().restore(b.id);
    await saveIpo(v().data.ipo[i.id] as any);
    expect(txns().filter((t) => t.ipo === i.id)).toHaveLength(1);
  });
  it("a deleted holder's page is made again on the next save", async () => {
    const i = await start();
    await v().remove("account", i.apps[0].page!, { forever: true });
    const again = await saveIpo(i);
    expect(accounts().find((a) => a.id === again.apps[0].page)?.name).toBe("Asha");
  });
  it("keeps demats in settings and survives a lock", async () => {
    const i = await start();
    expect((v().data.settings[SETTINGS_ID] as any).demats.filter((d: Demat) => d.name === "Asha").length).toBeGreaterThan(0);
    v().lock();
    await v().unlockPassword("a long test password");
    expect(v().data.ipo[i.id]).toMatchObject({ name: "Example Ltd" });
    expect(JSON.stringify(await getStore().all())).not.toContain("Example Ltd");
  });
  it("syncs between phones, encrypted", async () => {
    const i = await start();
    expect((await getStore().get(i.id))!.dirty).toBe(1);
    expect((await getStore().get(i.id))!.blob).toMatch(/^k1\./);
  });
});
