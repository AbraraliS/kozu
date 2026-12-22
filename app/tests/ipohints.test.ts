import { describe, expect, it } from "vitest";
import { catOf } from "../src/lib/money";
import { blockedIn, effects, nextSteps, noBank, newApp, planTxns, setResult, type Demat, type Ipo, type IpoApp } from "../src/lib/ipo";
import { dropHint, findHints, isShareCredit, liveHints, readAllotment } from "../src/lib/ipohints";

// Made-up companies and messages.
const mine: Demat = { id: "d1", name: "Me", mine: true, route: "block", bank: "bank" };
const asha: Demat = { id: "d2", name: "Asha", mine: false, page: "asha", route: "send", bank: "bank" };
const app = (d: Demat, p: Partial<IpoApp> = {}): IpoApp => ({ ...newApp(d, 1, "2026-12-01"), id: "a-" + d.id, ...p });
const ipo = (apps: IpoApp[], p: Partial<Ipo> = {}): Ipo => ({ id: "i1", name: "Example Foods Ltd", price: 100, lot: 150, apps, ...p });
const at = Date.parse("2026-12-05T10:00:00Z");
const msg = (body: string, _id = "m1") => ({ _id, body, date: at });

describe("IPO results in messages", () => {
  it("reads the common wordings", () => {
    expect(readAllotment("Dear Investor, you have not been allotted any shares in Example Foods IPO")).toMatchObject({ result: "no" });
    expect(readAllotment("Your IPO mandate of Rs.15,000.00 has been revoked by the bank")).toMatchObject({ result: "no", amount: 15000, via: "freed" });
    expect(readAllotment("ASBA: Rs 15000 unblocked in A/c XX1234 for EXAMPLE FOODS IPO")).toMatchObject({ result: "no", amount: 15000 });
    expect(readAllotment("CDSL: Your demat a/c *1234 is credited with 150 shares of EXAMPLE FOODS LTD")).toMatchObject({ result: "yes", shares: 150 });
    expect(readAllotment("A/c XX1234 debited Rs 15000 towards IPO EXAMPLE FOODS")).toMatchObject({ result: "yes", amount: 15000, via: "debit" });
  });
  it("leaves codes, promises and other money alone", () => {
    for (const s of ["482913 is the OTP for your IPO mandate of Rs 15000", "Shares will be allotted on 4 Dec", "Rs 15000 debited to Test Bazaar", "Your order of 150 shares was released"]) expect(readAllotment(s)).toBeNull();
  });
  it("a share credit is not money", () => {
    expect(isShareCredit("CDSL: demat a/c *1234 credited with 150 shares of EXAMPLE FOODS")).toBe(true);
    expect(isShareCredit("Rs 500 credited to your demat ledger")).toBe(false);
  });
  it("finds the one IPO and application it is about", () => {
    const i = ipo([app(mine), app(asha)]);
    expect(findHints([i], [msg("CDSL: demat a/c *1234 credited with 150 shares of EXAMPLE FOODS LTD")])[0]).toMatchObject({ ipo: "i1", hint: { result: "yes", shares: 150, app: "a-d1" } });
    // The bank does not name the company: the exact blocked amount is enough.
    expect(findHints([i], [msg("IPO mandate of Rs 15000 revoked")])[0].hint).toMatchObject({ result: "no", app: "a-d1" });
    expect(findHints([i], [msg("IPO mandate of Rs 14000 revoked")])).toEqual([]);
    expect(findHints([i], [msg("CDSL: demat a/c *1234 credited with 150 shares of OTHER LTD")])).toEqual([]);
    expect(findHints([i], [msg("CDSL: demat a/c *1234 credited with 70 shares of EXAMPLE FOODS LTD")])).toEqual([]);
  });
  it("two IPOs of the same amount: no guess", () => {
    expect(findHints([ipo([app(mine)]), ipo([app(mine)], { id: "i2", name: "Sample Steel" })], [msg("IPO mandate of Rs 15000 revoked")])).toEqual([]);
  });
  it("two demats it could be: says so without picking one", () => {
    const second = { ...mine, id: "d3", name: "Me 2" };
    expect(findHints([ipo([app(mine), app(second)])], [msg("Not allotted: EXAMPLE FOODS IPO")])[0].hint.app).toBeUndefined();
  });
  it("goes away once decided, used or turned away, and does not return", () => {
    const i = ipo([app(mine)]);
    const m = msg("Not allotted: EXAMPLE FOODS IPO");
    const h = findHints([i], [m])[0].hint;
    const withHint = { ...i, hints: [h] };
    expect(liveHints(withHint)).toHaveLength(1);
    expect(liveHints(setResult(withHint, "a-d1", 0, "2026-12-05"))).toEqual([]);
    const gone = dropHint(withHint, "m1");
    expect([liveHints(gone), findHints([gone], [m])]).toEqual([[], []]);
  });
});

describe("IPO money, both sides", () => {
  it("a result found in a message shows under To do, even with no allotment day set", () => {
    const i = ipo([app(mine)]);
    expect(nextSteps([i], "2026-12-05")).toEqual([]);
    expect(nextSteps([{ ...i, hints: [{ id: "m1", result: "yes", shares: 150, app: "a-d1", at }] }], "2026-12-05")).toMatchObject([{ kind: "check" }]);
    expect(catOf("income", "IPO profit")[0]).toBe("IPO profit");
  });
  it("shows what each page gained and lost, and the total is the profit", () => {
    const sold = setResult(ipo([app(mine)]), "a-d1", 150, "2026-12-04");
    sold.apps[0].sells = [{ id: "s", date: "2026-12-08", shares: 150, price: 130 }];
    const e = effects(planTxns(sold));
    expect(e).toEqual([{ page: "bank", change: 4500 }]); // cost back plus profit; the shares page is empty again
    const held = effects(planTxns(setResult(ipo([app(mine)]), "a-d1", 150, "2026-12-04")));
    expect(held.map((x) => x.change).sort((a, b) => a - b)).toEqual([-15000, 15000]);
  });
  it("knows what is blocked in a bank and which bank is missing", () => {
    const i = ipo([app(mine), app(asha)]);
    expect([blockedIn([i], "bank"), blockedIn([i], "other")]).toEqual([15000, 0]);
    expect(noBank(i, (x) => x === "bank")).toEqual([]);
    expect(noBank(i, () => false)).toHaveLength(2);
    expect(noBank({ ...i, book: false }, () => false)).toEqual([]);
  });
});
