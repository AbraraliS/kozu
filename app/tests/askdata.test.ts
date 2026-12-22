import { describe, expect, it } from "vitest";
import { ACT_RULES, beforeActs, readActs } from "../src/lib/askact";
import { citations, ownSums, planLocal, rangeIn, readLooks, Refs, runLooks, type AskData } from "../src/lib/askdata";
import { checkup } from "../src/lib/checkup";

const DAY = "2026-12-22";
const A = (id: string, name: string, kind: any, x = {}) => ({ id, name, kind, opening: 0, ...x }) as any;
const accounts = [A("cash", "Cash", "cash", { opening: 1000 }), A("sbi", "SBI", "bank", { opening: 50000, last4: "4321" }), A("ravi", "Ravi", "person", { due: "2026-12-25" }), A("meena", "Meena", "person", { aliases: "meenu" })];
let n = 0;
const T = (date: string, kind: string, amount: number, x = {}) => ({ id: `real-id-${++n}`, date, kind, amount, ...x }) as any;
const txns = [
  T("2026-12-20", "expense", 2400, { from: "sbi", category: "Fuel", note: "Petrol" }),
  T("2026-12-18", "transfer", 5000, { from: "sbi", to: "ravi", note: "Udhar" }),
  T("2026-12-05", "expense", 199, { from: "sbi", category: "Fun", note: "Music app 12/26" }),
  T("2026-11-25", "expense", 9999, { from: "sbi", category: "Shopping", note: "Late November" }),
  T("2026-11-05", "expense", 199, { from: "sbi", category: "Fun", note: "Music app 11/26" }),
  T("2026-10-05", "expense", 199, { from: "sbi", category: "Fun", note: "Music app" }),
  ...["2026-11-20", "2026-11-10", "2026-10-20", "2026-10-10"].map((d) => T(d, "expense", 500, { from: "cash", category: "Fuel", note: "पेट्रोल" })),
];
const note = (id: string, title: string, text: string, x = {}) => ({ id, title, blocks: [{ k: "c", text }, { k: "c", text: "done one", done: true }], ...x }) as any;
const data: AskData = { day: DAY, accounts, txns, notes: [note("note-1", "Goa trip", "Book the hotel"), note("note-2", "Secret plan", "hidden words", { locked: true }), note("note-3", "My template", "tpl words", { tpl: true })],
  cards: [{ id: "c1", cardType: "login", title: "Mail", username: "someone", password: "hunter2" }, { id: "c2", cardType: "credit", bank: "SBI", number: "4111111111111111", cvv: "123" }] as any,
  holdings: [], ipos: [], diary: [{ id: "d", date: "2026-12-19", text: "Met Ravi at the station", mood: 4 }], recurring: [], goals: [], plans: { "2026-12": { Fuel: 2000 } } };
const look = (l: any, refs = new Refs()) => runLooks(readLooks({ look: [l] }), data, refs);

describe("look-ups run on the phone", () => {
  it("adds up itself, and only what was asked", () => {
    const s = look({ tool: "entries", words: ["petrol", "पेट्रोल"], from: "2026-11-01", to: "2026-12-31" });
    expect(s).toContain("3 entries; spent ₹3,400");
    expect(s).not.toContain("Late November");
    expect(look({ tool: "spending", from: "2026-12-01", to: "2026-12-31", by: "category" })).toMatch(/spent ₹2,599.*\nSpending: Fuel ₹2,400; Fun ₹199/);
    expect(look({ tool: "person", name: "ravi" })).toMatch(/owes me ₹5,000, due in 3 days/);
    expect(look({ tool: "budget" })).toContain("over by ₹400");
  });
  it("never lets out real ids, locked notes, templates, passwords or card numbers", () => {
    const s = runLooks(["balances", "entries", "spending", "notes", "diary", "upcoming", "checkup"].map((tool) => ({ tool }) as any), data, new Refs());
    for (const bad of ["real-id", "Secret plan", "hidden words", "tpl words", "hunter2", "someone", "4111", "4321"]) expect(s).not.toContain(bad);
    expect(s).toContain("Goa trip");
  });
  it("open to-dos leave out ticked ones", () => {
    const s = look({ tool: "notes", open: true });
    expect(s).toContain("Book the hotel");
    expect(s).not.toContain("done one");
  });
  it("a made-up plan from the model is cleaned", () => {
    expect(readLooks({ look: [{ tool: "delete_all" }, { tool: "entries", from: "2026-12-31", to: "2026-12-01", min: "abc", words: "petrol", kind: "x" }] })).toEqual([{ tool: "entries", words: ["petrol"], from: "2026-12-01", to: "2026-12-31", min: undefined, max: undefined }]);
    expect(readLooks(null)).toEqual([]);
    expect(readLooks({ look: Array(20).fill({ tool: "balances" }) })).toHaveLength(6);
  });
  it("an answer's refs become sources, unknown ones vanish", () => {
    const refs = new Refs();
    look({ tool: "entries", words: ["petrol"] }, refs);
    const c = citations("Petrol was ₹2,400 [e1]. Also [e1, e99] fine [z].", refs.list);
    expect(c.text).toBe("Petrol was ₹2,400. Also fine [z].");
    expect(c.used).toEqual([{ ref: "e1", type: "txn", id: "real-id-1", label: "Petrol · 20/12" }]);
  });
  it("marks money that is not in the data", () => {
    expect(ownSums("You spent ₹2,400 and ₹7,777.", "spent ₹2,400")).toEqual(["₹7,777"]);
    expect(ownSums("₹2,400.50 is about ₹2,401", "2400.5 2401")).toEqual([]);
  });
});

describe("the fixed questions, without AI (made-up data)", () => {
  const Q: [string, string[], Record<string, unknown>?][] = [
    ["Who owes me money?", ["balances"]],
    ["How much did I spend last month?", ["spending"], { from: "2026-11-01", to: "2026-11-30" }],
    ["pichhle mahine kitna kharch hua", ["spending"], { from: "2026-11-01", to: "2026-11-30" }],
    ["पिछले महीने कितना खर्च हुआ", ["spending"], { from: "2026-11-01", to: "2026-11-30" }],
    ["ગયા મહિને કેટલો ખર્ચ થયો", ["spending"], { from: "2026-11-01", to: "2026-11-30" }],
    ["Ravi ka hisaab batao", ["person"], { name: "Ravi" }],
    ["meenu ko kitna dena hai", ["person"], { name: "Meena" }],
    ["petrol pe kitna gaya is mahine", ["entries"], { from: "2026-12-01", to: DAY, words: ["petrol"] }],
    ["What is still open in my notes?", ["notes"], { open: true }],
    ["goa trip ka kya plan hai", ["notes"], { words: ["goa", "trip"] }],
    ["any ipo allotted?", ["ipos"]],
    ["budget kaisa chal raha hai", ["budget"]],
    ["diary me kal kya likha", ["diary"], { from: "2026-12-21", to: "2026-12-21" }],
  ];
  it.each(Q)("%s", (q, tools, fields) => {
    const got = planLocal(q, data), hit = got.find((l) => l.tool === tools[0]);
    expect(hit, JSON.stringify(got)).toBeTruthy();
    if (fields) expect(hit).toMatchObject(fields);
  });
  it("months by name look back", () => {
    expect(rangeIn("in february", DAY)).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(rangeIn("march 2025", DAY)).toEqual({ from: "2025-03-01", to: "2025-03-31" });
    expect(rangeIn("how are you", DAY)).toBeUndefined();
  });
});

describe("things it offers to do", () => {
  const now = new Date(2026, 11, 22, 10).getTime();
  const wrap = (x: unknown) => `Check it below.\n\`\`\`kozu\n${JSON.stringify({ do: x })}\n\`\`\``;
  it("reads each kind and hides the block", () => {
    const r = readActs(wrap([{ type: "entry", kind: "expense", amount: 300, from: "SBI", category: "Food", note: "Lunch" }, { type: "note", title: "Trip", text: "- [ ] Bags" }, { type: "remind", title: "Call bank", at: "2026-12-23T10:00" }, { type: "budget", category: "food", amount: 4000 }]), accounts, DAY, now);
    expect(r.text).toBe("Check it below.");
    expect(r.acts.map((a) => a.type)).toEqual(["entry", "note", "remind", "budget"]);
    expect(r.acts[0]).toMatchObject({ p: { from: "sbi", amount: 300, date: DAY } });
    expect(r.acts[1]).toMatchObject({ blocks: [{ k: "c", text: "Bags", done: false }] });
    expect(beforeActs("Hi\n```kozu\n{\"do\"")).toBe("Hi");
  });
  it("refuses deletes, past reminders, bad amounts and broken JSON", () => {
    expect(readActs(wrap([{ type: "delete", ref: "e1" }, { type: "entry", action: "delete", ref: "r1", amount: 0 }, { type: "remind", title: "x", at: "2020-01-01T10:00" }, { type: "budget", category: "Nope", amount: 5 }]), accounts, DAY, now).acts).toEqual([]);
    expect(readActs("ok\n```kozu\n{bad", accounts, DAY, now)).toEqual({ text: "ok", acts: [] });
    expect(ACT_RULES).toContain("confirm");
  });
});

describe("monthly check-up", () => {
  it("compares the same days, finds the odd, the repeated and the doubled", () => {
    const c = checkup([...txns, T("2026-12-20", "expense", 2400, { from: "sbi", category: "Fuel", note: "petrol", smsId: "1" })], "2026-12", DAY);
    expect(c.running).toBe(true);
    expect(c.usualOut).toBeCloseTo((199 + 1000 + 199 + 1000) / 2, 2); // 25 November is after "today", so left out
    expect(c.unusual[0]).toMatchObject({ usual: 500 });
    expect(c.repeats).toMatchObject([{ amount: 199, months: 3 }]);
    expect(c.twins).toHaveLength(1);
  });
  it("two payments with their own bank references are not a double", () => {
    const t = [T("2026-12-01", "expense", 50, { from: "sbi", note: "Tea", ref: "A1" }), T("2026-12-01", "expense", 50, { from: "sbi", note: "Tea", ref: "B2" })];
    expect(checkup(t, "2026-12", DAY).twins).toEqual([]);
  });
  it("the first month has no \"usual\" to be over", () => {
    const c = checkup([T("2026-11-28", "income", 100, { to: "sbi" }), T("2026-12-03", "expense", 900, { from: "sbi", category: "Food" })], "2026-12", DAY);
    expect([c.months, c.moved]).toEqual([0, []]);
  });
});
