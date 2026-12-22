import { describe, expect, it } from "vitest";
import { IPO_PAGE_ID, byDemat, calc, collectFrom, fyOf, ipoCsv, ipoTotals, newApp, nextSteps, planTxns, reconcile, setResult, stageOf, type Demat, type Ipo, type IpoApp } from "../src/lib/ipo";
import { balances, periodSummary, totals, type Account, type Txn } from "../src/lib/money";
import { trialBalance } from "../src/lib/postings";

// Synthetic names and numbers only.
const pages: Account[] = [
  { id: "bank", name: "Bank", kind: "bank", opening: 100000 },
  { id: "asha", name: "Asha", kind: "person" },
  { id: IPO_PAGE_ID, name: "IPO shares", kind: "investment" },
];
const mine: Demat = { id: "d1", name: "Me", mine: true, route: "block", bank: "bank" };
const asha: Demat = { id: "d2", name: "Asha", mine: false, page: "asha", route: "send", bank: "bank" };
const ipo = (apps: IpoApp[], p: Partial<Ipo> = {}): Ipo => ({ id: "i1", name: "Example Ltd", price: 100, lot: 150, apps, closeOn: "2026-12-03", allotOn: "2026-12-04", listOn: "2026-12-08", ...p });
const app = (d: Demat, p: Partial<IpoApp> = {}): IpoApp => ({ ...newApp(d, 1, "2026-12-01"), id: "a-" + d.id, ...p });
let n = 0;
const book = (i: Ipo) => planTxns(i).map((t) => ({ ...t, id: `t${++n}` })) as Txn[];
const bal = (i: Ipo) => balances(pages, book(i));

describe("IPO: money sent to someone's bank", () => {
  it("they owe it back until it returns", () => {
    const i = ipo([app(asha)]);
    expect(bal(i)).toMatchObject({ bank: 85000, asha: 15000 });
    expect(stageOf(i, i.apps[0])).toBe("applied");
    expect(calc(i, i.apps[0])).toMatchObject({ amount: 15000, withThem: 15000, blocked: 0, due: 0 });
  });
  it("not allotted: due back, then settled when the money returns", () => {
    const no = setResult(ipo([app(asha)]), "a-d2", 0, "2026-12-04");
    expect(stageOf(no, no.apps[0])).toBe("collect");
    expect(calc(no, no.apps[0]).due).toBe(15000);
    const back = { ...no, apps: [{ ...no.apps[0], got: [{ id: "g1", date: "2026-12-05", amount: 15000 }] }] };
    expect(stageOf(back, back.apps[0])).toBe("done");
    expect(bal(back)).toMatchObject({ bank: 100000, asha: 0 });
  });
  it("part of the lots allotted: only the rest is due back", () => {
    const i = setResult(ipo([app(asha, { lots: 3 })]), "a-d2", 150, "2026-12-04");
    expect(calc(i, i.apps[0])).toMatchObject({ amount: 45000, cost: 15000, due: 30000, left: 150 });
    expect(bal(i)).toMatchObject({ bank: 55000, asha: 30000, [IPO_PAGE_ID]: 15000 });
  });
  it("sold at a profit, the holder keeps a share, the rest is collected", () => {
    const i = ipo([app(asha, { cut: 10, result: "yes", shares: 150, resultOn: "2026-12-04", sells: [{ id: "s1", date: "2026-12-08", shares: 150, price: 140, charges: 100 }] })]);
    const c = calc(i, i.apps[0]);
    expect(c).toMatchObject({ gross: 5900, holderCut: 590, profit: 5310, due: 20310, left: 0 });
    expect(bal(i)).toMatchObject({ bank: 85000, asha: 20310, [IPO_PAGE_ID]: 0 });
    const paid = { ...i, apps: [{ ...i.apps[0], got: [{ id: "g", date: "2026-12-10", amount: 20310 }] }] };
    expect(bal(paid)).toMatchObject({ bank: 105310, asha: 0, [IPO_PAGE_ID]: 0 });
    expect(periodSummary(book(paid), "2026-12")).toMatchObject({ income: 5310, expense: 0 });
  });
});

describe("IPO: money blocked in my bank", () => {
  it("nothing moves until shares are allotted", () => {
    const i = ipo([app(mine)]);
    expect(planTxns(i)).toEqual([]);
    expect(calc(i, i.apps[0]).blocked).toBe(15000);
    const no = setResult(i, "a-d1", 0, "2026-12-04");
    expect(planTxns(no)).toEqual([]);
    expect(stageOf(no, no.apps[0])).toBe("done");
  });
  it("sold at a loss books only the loss, and mine stays exact", () => {
    const i = ipo([app(mine, { result: "yes", shares: 150, resultOn: "2026-12-04", sells: [{ id: "s", date: "2026-12-08", shares: 150, price: 90, charges: 50 }] })]);
    expect(bal(i)).toMatchObject({ bank: 98450, [IPO_PAGE_ID]: 0 });
    expect(calc(i, i.apps[0])).toMatchObject({ profit: -1550, holderCut: 0, due: 0 });
    expect(totals(pages, bal(i)).mine).toBe(98450);
  });
  it("sold in parts, one part gaining and one losing", () => {
    const i = ipo([app(mine, { result: "yes", shares: 150, resultOn: "2026-12-04", sells: [
      { id: "s1", date: "2026-12-08", shares: 100, price: 120 }, { id: "s2", date: "2026-12-09", shares: 20, price: 95 }] })]);
    expect(calc(i, i.apps[0])).toMatchObject({ sold: 120, left: 30, profit: 1900 });
    expect(stageOf(i, i.apps[0])).toBe("holding");
    expect(bal(i)).toMatchObject({ bank: 98900, [IPO_PAGE_ID]: 3000 });
  });
  it("another person's demat, my bank: the sale money is theirs to send", () => {
    const i = ipo([app({ ...asha, route: "block" }, { result: "yes", shares: 150, resultOn: "2026-12-04", sells: [{ id: "s", date: "2026-12-08", shares: 150, price: 110 }] })]);
    expect(calc(i, i.apps[0]).due).toBe(16500);
    expect(bal(i)).toMatchObject({ bank: 85000, asha: 16500, [IPO_PAGE_ID]: 0 });
  });
  it("a holder's share of parts is on the net gain, never on more than was made", () => {
    const i = ipo([app({ ...asha, cut: 50 }, { result: "yes", shares: 150, resultOn: "2026-12-04", sells: [
      { id: "s1", date: "2026-12-08", shares: 75, price: 120 }, { id: "s2", date: "2026-12-09", shares: 75, price: 90 }] })]);
    const c = calc(i, i.apps[0]);
    expect(c).toMatchObject({ gross: 750, holderCut: 375, profit: 375 });
    const b = bal(i);
    expect(b.asha).toBe(c.due);
    expect(b[IPO_PAGE_ID]).toBe(0);
  });
});

describe("IPO: sharing the profit", () => {
  const sold = (p: Partial<IpoApp>, price = 140) => {
    const i = ipo([app(asha, { result: "yes", shares: 150, resultOn: "2026-12-04", sells: [{ id: "s", date: "2026-12-08", shares: 150, price }], ...p })]);
    return { c: calc(i, i.apps[0]), b: bal(i) };
  };
  it("by percent or by a fixed amount", () => {
    expect(sold({ cut: 25 }).c).toMatchObject({ holderCut: 1500, profit: 4500 });
    const { c, b } = sold({ cut: 500, cutIn: "amount" });
    expect(c).toMatchObject({ holderCut: 500, profit: 5500, due: 20500 });
    expect(b.asha).toBe(20500);
  });
  it("a fixed amount never takes more than the profit, and nothing on a loss", () => {
    expect(sold({ cut: 9000, cutIn: "amount" }).c).toMatchObject({ holderCut: 6000, profit: 0 });
    expect(sold({ cut: 500, cutIn: "amount" }, 90).c).toMatchObject({ holderCut: 0, profit: -1500 });
  });
});

describe("IPO: khata entries follow the record", () => {
  it("every plan balances", () => {
    const i = ipo([app(mine, { result: "yes", shares: 150, resultOn: "2026-12-04", sells: [{ id: "s", date: "2026-12-08", shares: 150, price: 0.1, charges: 40 }] }), app(asha, { result: "no", resultOn: "2026-12-04" })]);
    expect(trialBalance(pages, book(i)).balanced).toBe(true);
    expect(bal(i)[IPO_PAGE_ID]).toBe(0);
    expect(planTxns(i).every((t) => t.amount > 0)).toBe(true);
  });
  it("saving twice changes nothing; an edit touches only what changed; a removed step goes", () => {
    const i = ipo([app(asha, { result: "no", resultOn: "2026-12-04", got: [{ id: "g", date: "2026-12-05", amount: 15000 }] })]);
    const saved = book(i);
    expect(reconcile(planTxns(i), saved)).toEqual({ add: [], change: [], drop: [] });
    const dearer = { ...i, price: 110 };
    const r = reconcile(planTxns(dearer), saved);
    expect(r.add).toEqual([]);
    expect(r.change.map((t) => t.amount)).toEqual([16500]);
    expect(r.change[0].id).toBe(saved[0].id);
    const undone = { ...i, apps: [{ ...i.apps[0], got: [] }] };
    expect(reconcile(planTxns(undone), saved).drop).toEqual([saved[1].id]);
  });
  it("drops an entry that was made twice, and can be told not to write in the khata", () => {
    const i = ipo([app(asha)]);
    const [t] = book(i);
    expect(reconcile(planTxns(i), [t, { ...t, id: "copy" }]).drop).toEqual(["copy"]);
    expect(planTxns({ ...i, book: false })).toEqual([]);
  });
  it("skips a step whose bank or person page is not known", () => {
    expect(planTxns(ipo([app({ ...asha, bank: undefined }), app({ ...asha, id: "d3", page: undefined })]))).toEqual([]);
  });
});

describe("IPO: totals", () => {
  const list = [
    ipo([app(mine, { result: "yes", shares: 150, resultOn: "2026-12-04", sells: [{ id: "s", date: "2026-12-08", shares: 150, price: 120 }] }), app(asha, { result: "no", resultOn: "2026-12-04" })]),
    ipo([app(mine), app(asha)], { id: "i2", name: "Waiting Ltd", closeOn: "2027-04-02", allotOn: "2027-04-05", listOn: undefined }),
  ];
  it("adds up profit, money out, and what is to come back", () => {
    expect(ipoTotals(list)).toMatchObject({ applied: 4, decided: 2, allotted: 1, profit: 3000, blocked: 15000, withThem: 15000, due: 15000 });
    expect(ipoTotals(list, "2026-27")).toMatchObject({ applied: 2, profit: 3000 });
  });
  it("uses the Indian financial year", () => {
    expect(fyOf("2026-03-31")).toBe("2025-26");
    expect(fyOf("2026-04-01")).toBe("2026-27");
    expect(fyOf("2099-05-01")).toBe("2099-00");
  });
  it("groups by demat and by who must send money", () => {
    expect(byDemat(list).find((d) => d.demat === "d1")).toMatchObject({ applied: 2, allotted: 1, profit: 3000 });
    expect(collectFrom(list)).toEqual([{ page: "asha", name: "Asha", amount: 15000, ipos: ["Example Ltd"] }]);
  });
  it("lists what needs doing on a day, and nothing early", () => {
    expect(nextSteps(list, "2026-12-04").map((s) => s.kind)).toEqual(["collect"]);
    expect(nextSteps(list, "2027-04-05").map((s) => s.kind)).toEqual(["check", "collect"]);
  });
  it("shows paper gain from the price now, only on shares still held", () => {
    const i = ipo([app(mine, { result: "yes", shares: 150, resultOn: "2026-12-04" })], { now: 130 });
    expect(calc(i, i.apps[0])).toMatchObject({ paper: 4500, profit: 0 });
  });
  it("exports one line per application, safe to open in a spreadsheet", () => {
    const csv = ipoCsv([{ ...list[0], name: '=HYPERLINK("x")' }]);
    expect(csv.split("\n")).toHaveLength(3);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });
});
