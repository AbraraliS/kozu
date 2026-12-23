import { describe, expect, it } from "vitest";
import { cleanForm, dayIn, formPrompt, guessForm, mergeForm, missing, readForm, timeIn } from "../src/lib/fill";
import { readActs } from "../src/lib/askact";

const D = "2026-12-23"; // a Wednesday
const NOW = new Date(2026, 11, 23, 11, 0);
const read = (k: any, s: string) => readForm(k, s, D, [], NOW) as any;

describe("days and times ahead", () => {
  it.each([["25 Dec", "2026-12-25"], ["5 jan", "2027-01-05"], ["March 3, 2028", "2028-03-03"], ["by June 2027", "2027-06-30"], ["tomorrow", "2026-12-24"], ["kal", "2026-12-24"], ["in 2 weeks", "2027-01-06"], ["friday", "2026-12-25"], ["3 months", "2027-03-23"], ["31/12", "2026-12-31"]])("%s", (s, d) => {
    expect(dayIn(s, D).date).toBe(d);
  });
  it("looks back for a purchase", () => {
    expect(dayIn("5 jan", D, "back").date).toBe("2026-01-05");
    expect(dayIn("yesterday", D, "back").date).toBe("2026-12-22");
  });
  it.each([["at 5 pm", 1020], ["17:30", 1050], ["shaam 6 baje", 1080], ["subah 6 baje", 360], ["12 am", 0], ["at 5", 1020]])("%s", (s, m) => {
    expect(timeIn(s).min).toBe(m);
  });
});

describe("which form", () => {
  it.each([
    ["Applied for Sample Foods IPO price 100 lot 150", "ipo"], ["remind me to pay rent on 5 jan", "note"], ["FD 1 lakh SBI 7.1% 2 years opened", "holding"],
    ["save 50000 for a trip by June 2027", "goal"], ["add person Meera owes 500", "page"], ["bought 10 shares of Sample Steel at 120", "holding"],
  ])("%s", (s, k) => { expect(guessForm(s)?.kind).toBe(k); });
  it("leaves ordinary entries and long writing alone", () => {
    for (const s of ["Petrol 450 cash", "Rahul ko 2000 diye", "SBI me 20000 hai", "sold 10 shares of Sample for 900", "salary 50000 in bank", "gold loan emi 5000 paid"]) expect(guessForm(s), s).toBeNull();
    expect(guessForm("Went out in the morning. Applied for an IPO at lunch. Then petrol 500. Then chai 20. Then home.")).toBeNull();
  });
});

describe("filling on the phone", () => {
  it("IPO", () => {
    expect(read("ipo", "Applied for Sample Foods IPO, price 1,100, lot 150, 2 lots, closes 28 Dec, listing 4 jan")).toEqual({ kind: "ipo", name: "Sample Foods", price: 1100, lot: 150, lots: 2, closeOn: "2026-12-28", listOn: "2027-01-04" });
  });
  it("deposit, with its maturity", () => {
    expect(read("holding", "FD 1 lakh in SBI at 7.1% for 2 years")).toEqual({ kind: "holding", asset: "fd", name: "SBI FD", where: "SBI", rate: 7.1, invested: 100000, maturity: "2028-12-23" });
  });
  it("shares: total from count and price", () => {
    expect(read("holding", "bought 10 shares of Sample Steel at 120 on 5 jan from Zerodha")).toMatchObject({ asset: "stock", name: "Sample Steel", units: 10, price: 120, invested: 1200, where: "Zerodha", since: "2026-01-05" });
  });
  it("gold and coins", () => {
    expect(read("holding", "bought 5 grams gold for 60000")).toMatchObject({ asset: "gold", name: "Gold", units: 5, invested: 60000 });
    expect(read("holding", "invested 5000 in bitcoin")).toMatchObject({ asset: "crypto", name: "Bitcoin", invested: 5000 });
  });
  it("goal", () => {
    expect(read("goal", "save 50,000 for a trip by June 2027")).toEqual({ kind: "goal", name: "Trip", target: 50000, by: "2027-06-30" });
    expect(read("goal", "bike ke liye 80k bachana hai")).toMatchObject({ name: "Bike", target: 80000 });
  });
  it("reminder", () => {
    expect(read("note", "remind me to pay rent on 5 jan at 6 pm")).toEqual({ kind: "note", title: "Pay rent", remindAt: new Date(2027, 0, 5, 18, 0).getTime() });
    expect(read("note", "remind me to call Meera")).toMatchObject({ title: "Call Meera", remindAt: new Date(2026, 11, 24, 9, 0).getTime() });
    expect(read("note", "note: buy milk")).toEqual({ kind: "note", title: "Buy milk" });
  });
  it("page", () => {
    expect(read("page", "add person Meera owes 500 due 5 jan")).toEqual({ kind: "page", pageKind: "person", name: "Meera", opening: 500, due: "2027-01-05" });
  });
});

describe("what the AI may fill", () => {
  it("keeps known fields of the right type only", () => {
    expect(cleanForm("ipo", { name: " Sample ", price: "1,100", lot: 1.5, lots: 2, closeOn: "2026-02-31", pan: "x", apps: [] })).toEqual({ kind: "ipo", name: "Sample", price: 1100, lots: 2 });
    expect(cleanForm("holding", { asset: "house", invested: -5, rate: 700, name: "A" })).toEqual({ kind: "holding", name: "A" });
    expect(cleanForm("goal", "x")).toBeNull();
  });
  it("adds to what the phone read", () => {
    const quick = readForm("ipo", "Sample IPO price 100", D);
    expect(missing(quick)).toEqual(["lot"]);
    expect(missing(mergeForm(quick, cleanForm("ipo", { lot: 150 })))).toEqual([]);
    expect(formPrompt("ipo", D)).toContain("never guess");
  });
  it("comes through the chat as a form to check", () => {
    const { acts, text } = readActs('Check it below.\n```kozu\n{"do":[{"type":"form","form":"goal","fields":{"name":"Trip","target":50000}},{"type":"form","form":"card","fields":{"number":"4111"}},{"type":"form","form":"ipo","fields":{}}]}\n```', [], D);
    expect(text).toBe("Check it below.");
    expect(acts).toEqual([{ type: "form", form: { kind: "goal", name: "Trip", target: 50000 } }]);
  });
});
