// IPO tracker: one IPO, applied for from several demats (mine and other people's). Pure and tested.
//
// The record is the truth; the khata entries are worked out from it (planTxns) and brought in step on every save
// (reconcile), so an edit or a delete corrects the khata by itself and nothing is counted twice.
//
// Money can start in two ways:
//   block  it stays in my bank, only blocked (ASBA / UPI mandate). Nothing moves unless shares are allotted.
//   send   I send it to the holder's bank and they apply. They owe it back until it returns.
// Allotted shares sit at cost on the "IPO shares" page until sold. The sale money lands with whoever owns the
// demat: my bank for mine, the holder's page for theirs (less the share of the profit they keep).
import { liveHints, type IpoHint } from "./ipohints";
import { inIndia } from "./currency";
import type { Txn, TxnKind } from "./money";

/** Fixed id of the "IPO shares" page, so two phones never make two of them. */
export const IPO_PAGE_ID = "00000000-0000-4000-8000-000000000002";
export const IPO_PROFIT = "IPO profit";
export const IPO_LOSS = "IPO loss";

export type Route = "block" | "send";
/** A demat I apply from. Kept in settings; an application copies what it needs, so old records never change. */
export type Demat = {
  id: string;
  /** Whose demat it is. */
  name: string;
  mine: boolean;
  /** The holder's khata page (not mine). */
  page?: string;
  broker?: string;
  route: Route;
  /** My bank the money leaves from and comes back to. */
  bank?: string;
  /** What the holder keeps of the profit: a percent, or a fixed amount for the whole application. */
  cut?: number;
  cutIn?: "percent" | "amount";
  /** Their ID numbers, all optional. Only here: never copied into an application, an export or an AI request. */
  ids?: DematIds;
};
export type DematIds = { pan?: string; demat?: string; upi?: string; account?: string };
export const DEMAT_IDS: { key: keyof DematIds; label: string; hint: string }[] = [
  { key: "pan", label: "PAN", hint: "ABCDE1234F" },
  { key: "demat", label: "Demat number", hint: "16 digits, or IN and 14 digits" },
  { key: "upi", label: "UPI ID", hint: "name@bank" },
  { key: "account", label: "Bank account", hint: "Account number" },
];
/** The numbers asked for here: outside India there is no PAN, UPI or demat, only a tax and an account number. */
export const dematIds = () => (inIndia() ? DEMAT_IDS : DEMAT_IDS.filter((x) => x.key !== "upi").map((x) => ({ ...x, hint: "", label: x.key === "pan" ? "Tax ID" : x.key === "demat" ? "Broker account number" : x.label })));
/** What a demat is called: a broker account anywhere else. */
export const dematWord = () => (inIndia() ? "demat" : "broker account");
/** Trims and tidies the numbers; an empty one is left out. */
export function cleanIds(ids?: DematIds): DematIds | undefined {
  const out: DematIds = {};
  for (const { key } of DEMAT_IDS) {
    const x = (ids?.[key] || "").replace(/\s+/g, "");
    if (x) out[key] = key === "pan" || key === "demat" ? x.toUpperCase() : x;
  }
  return Object.keys(out).length ? out : undefined;
}
const plain = (s: unknown) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
/** People already in the khata who have no demat saved yet; what is typed narrows the list. */
export function peopleFor<A extends { id: string; name: string; kind: string }>(accounts: A[], demats: Demat[], typed = ""): A[] {
  const q = plain(typed);
  const taken = new Set(demats.filter((d) => !d.mine).flatMap((d) => [d.page, plain(d.name)]));
  return accounts.filter((a) => (a.kind === "person" || a.kind === "business") && !taken.has(a.id) && !taken.has(plain(a.name)) && plain(a.name).includes(q));
}
/** The PAN card saved in Wallet for this name, if there is exactly one number for it. */
export function walletPan(cards: Record<string, any>[], name: string): string | undefined {
  const q = plain(name);
  if (!q) return;
  const found = new Set(cards.filter((c) => c.cardType === "pan" && c.number && [c.owner, c.holder].some((x) => plain(x) === q)).map((c) => String(c.number).replace(/\s/g, "").toUpperCase()));
  return found.size === 1 ? [...found][0] : undefined;
}
/** What looks mistyped, in words, or nothing. */
export function idsProblem(ids?: DematIds): string | undefined {
  if (!inIndia()) return;
  const x = cleanIds(ids);
  if (x?.pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(x.pan)) return "A PAN is 5 letters, 4 digits and a letter.";
  if (x?.demat && !/^(\d{16}|IN\d{14})$/.test(x.demat)) return "A demat number is 16 digits, or IN and 14 digits.";
  if (x?.upi && !/^[\w.-]+@[\w.-]+$/.test(x.upi)) return "A UPI ID looks like name@bank.";
}
export type Sell = { id: string; date: string; shares: number; price: number; charges?: number };
export type Got = { id: string; date: string; amount: number };
export type IpoApp = Omit<Demat, "id" | "ids"> & {
  id: string;
  demat: string;
  lots: number;
  /** Day I applied. */
  on: string;
  result?: "yes" | "no";
  shares?: number;
  resultOn?: string;
  sells?: Sell[];
  /** Money the holder sent back to me. */
  got?: Got[];
};
export type Ipo = {
  id: string;
  name: string;
  /** Price per share I applied at (cut-off). */
  price: number;
  /** Shares in one lot. */
  lot: number;
  closeOn?: string;
  allotOn?: string;
  listOn?: string;
  /** Price per share now, typed by hand, for shares not sold yet. */
  now?: number;
  note?: string;
  /** false: only track it, write nothing in the khata. */
  book?: boolean;
  apps: IpoApp[];
  /** Registrar whose page shows the allotment (lib/ipohints REGISTRARS). */
  registrar?: string;
  /** Results found in messages, waiting for a tap; and the ones dealt with. */
  hints?: IpoHint[];
  hintsDone?: string[];
  createdAt?: number;
};

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const sum = <T>(l: T[] | undefined, f: (x: T) => number) => r2((l || []).reduce((s, x) => s + (f(x) || 0), 0));

export function newApp(d: Demat, lots: number, on: string): Omit<IpoApp, "id"> {
  const { id, ids: _private, ...rest } = d;
  return { ...rest, demat: id, lots, on };
}

const sellNet = (s: Sell) => r2(s.shares * s.price - (s.charges || 0));

/** Everything worth knowing about one application. */
export function calc(ipo: Pick<Ipo, "price" | "lot" | "now">, a: IpoApp) {
  const amount = r2(ipo.price * ipo.lot * a.lots);
  const shares = a.result === "yes" ? a.shares || 0 : 0;
  const cost = r2(shares * ipo.price);
  const sold = sum(a.sells, (s) => s.shares);
  const left = Math.max(0, r2(shares - sold));
  const proceeds = sum(a.sells, sellNet);
  const gross = r2(proceeds - sold * ipo.price);
  const share = Math.max(0, a.cut || 0);
  // Never more than was made, and nothing on a loss.
  const holderCut = !a.mine && gross > 0 ? r2(Math.min(gross, a.cutIn === "amount" ? share : (gross * share) / 100)) : 0;
  const waiting = !a.result;
  const back = a.route === "send" && !waiting ? r2(amount - cost) : 0;
  const got = sum(a.got, (g) => g.amount);
  const due = waiting ? 0 : r2(back + (a.mine ? 0 : proceeds - holderCut) - got);
  return {
    amount, shares, cost, sold, left, proceeds, gross, holderCut,
    profit: r2(gross - holderCut),
    paper: ipo.now ? r2(left * (ipo.now - ipo.price)) : 0,
    blocked: waiting && a.route === "block" ? amount : 0,
    withThem: waiting && a.route === "send" ? r2(amount - got) : 0,
    /** What the holder still has to send me. */
    due,
  };
}

export type Stage = "applied" | "holding" | "collect" | "done";
export function stageOf(ipo: Ipo, a: IpoApp): Stage {
  if (!a.result) return "applied";
  const c = calc(ipo, a);
  return c.left > 0 ? "holding" : c.due > 0.005 ? "collect" : "done";
}

export const STAGES: Stage[] = ["applied", "holding", "collect", "done"];
/** The stage of the whole IPO: the first one that still needs you. */
export const ipoStage = (i: Ipo): Stage => (["applied", "collect", "holding", "done"] as Stage[]).find((s) => i.apps.some((a) => stageOf(i, a) === s)) || "done";
/** A list split by stage in the order it needs you, empty ones left out. */
export function byStage<X>(list: X[], stage: (x: X) => Stage): { stage: Stage; items: X[] }[] {
  return STAGES.map((s) => ({ stage: s, items: list.filter((x) => stage(x) === s) })).filter((g) => g.items.length);
}
/** What is wrong with an edited application, or nothing. */
export function appProblem(ipo: Ipo, a: Pick<IpoApp, "lots" | "on" | "result" | "shares" | "resultOn" | "bank" | "cut" | "cutIn">) {
  if (!(a.lots >= 1) || !Number.isInteger(a.lots)) return "At least one lot.";
  if (a.result === "yes" && (a.shares || 0) > a.lots * ipo.lot) return `${a.shares} shares were allotted. That is more than these lots.`;
  if (a.resultOn && a.on > a.resultOn) return "Applied after the result? Check the day.";
  if (!a.bank && ipo.book !== false) return "Pick the bank the money left from.";
  if ((a.cut || 0) < 0 || (a.cutIn !== "amount" && (a.cut || 0) > 100)) return "A share is between 0 and 100%.";
  return null;
}
export const dropApp = (ipo: Ipo, appId: string): Ipo => ({ ...ipo, apps: ipo.apps.filter((a) => a.id !== appId) });

/** Record the allotment: 0 shares means not allotted. */
export function setResult(ipo: Ipo, appId: string, shares: number, on: string): Ipo {
  return { ...ipo, apps: ipo.apps.map((a) => a.id !== appId ? a : { ...a, result: shares > 0 ? "yes" : "no", shares: shares > 0 ? shares : undefined, resultOn: on, sells: shares > 0 ? a.sells : undefined }) };
}
/** Every application still waiting becomes "not allotted". */
export const noneAllotted = (ipo: Ipo, on: string): Ipo => ipo.apps.filter((a) => !a.result).reduce((x, a) => setResult(x, a.id, 0, on), ipo);
export const patchApp = (ipo: Ipo, appId: string, p: Partial<IpoApp>): Ipo => ({ ...ipo, apps: ipo.apps.map((a) => (a.id === appId ? { ...a, ...p } : a)) });

/** Shares are allotted in whole lots; a plain message when what was typed cannot be right. */
export function sellProblem(ipo: Ipo, a: IpoApp, s: Pick<Sell, "shares" | "price" | "charges">, editing?: string) {
  const free = calc(ipo, { ...a, sells: (a.sells || []).filter((x) => x.id !== editing) }).left;
  if (!(s.shares > 0)) return "How many shares were sold?";
  if (!Number.isInteger(s.shares)) return "Shares are whole numbers.";
  if (s.shares > free) return `Only ${free} shares are left to sell.`;
  if (!(s.price > 0)) return "Add the selling price per share.";
  if ((s.charges || 0) < 0) return "Charges cannot be below zero.";
  return null;
}

// ---------- Khata entries ----------
export type Planned = { ipo: string; ipoKey: string; kind: TxnKind; amount: number; from?: string; to?: string; date: string; category?: string; note: string; source: "manual" };

/** The khata entries this record stands for. A step whose bank or person page is missing is left out. */
export function planTxns(ipo: Ipo): Planned[] {
  if (ipo.book === false) return [];
  const out: Planned[] = [];
  for (const a of ipo.apps) {
    const home = a.route === "send" ? a.page : a.bank; // where the application money sat
    const sink = a.mine ? a.bank : a.page; // where sale money lands
    if (!a.bank || !home || !sink) continue;
    const c = calc(ipo, a);
    const who = a.mine ? "" : ` · ${a.name}`;
    const add = (key: string, t: Omit<Planned, "ipo" | "ipoKey" | "source" | "note"> & { note: string }) => {
      const amount = r2(t.amount);
      if (amount > 0) out.push({ ...t, amount, note: `${ipo.name} IPO: ${t.note}${who}`, ipo: ipo.id, ipoKey: `${a.id}:${key}`, source: "manual" });
    };
    if (a.route === "send") add("send", { kind: "transfer", from: a.bank, to: a.page, amount: c.amount, date: a.on, note: "sent to apply" });
    if (a.result === "yes") add("allot", { kind: "transfer", from: home, to: IPO_PAGE_ID, amount: c.cost, date: a.resultOn || a.on, note: "allotted" });
    let cut = c.holderCut; // taken off the gains, so what I book is only my profit
    for (const s of a.result === "yes" ? a.sells || [] : []) {
      const cost = r2(s.shares * ipo.price);
      const net = sellNet(s);
      add(`sell:${s.id}`, { kind: "transfer", from: IPO_PAGE_ID, to: sink, amount: Math.min(cost, Math.max(0, net)), date: s.date, note: "sold" });
      const gain = r2(net - cost);
      if (gain > 0) {
        const off = Math.min(gain, cut);
        cut = r2(cut - off);
        add(`gain:${s.id}`, { kind: "income", to: sink, amount: gain - off, date: s.date, category: IPO_PROFIT, note: "profit" });
      } else {
        add(`loss:${s.id}`, { kind: "expense", from: IPO_PAGE_ID, amount: Math.min(cost, -gain), date: s.date, category: IPO_LOSS, note: "loss" });
        if (net < 0) add(`fees:${s.id}`, { kind: "expense", from: sink, amount: -net, date: s.date, category: IPO_LOSS, note: "charges" });
      }
    }
    // Only where the holder has my money to give back.
    if (!a.mine || a.route === "send") for (const g of a.got || []) add(`got:${g.id}`, { kind: "transfer", from: a.page, to: a.bank, amount: g.amount, date: g.date, note: "money back" });
  }
  return out;
}

/** Applications whose bank page is missing or gone: their money cannot be written in the khata. */
export const noBank = (ipo: Ipo, has: (id: string) => boolean) => (ipo.book === false ? [] : ipo.apps.filter((a) => !a.bank || !has(a.bank)));
/** Still in this bank's balance but held for IPOs that are waiting. */
export const blockedIn = (list: Ipo[], bank: string) => r2(list.reduce((n, i) => n + i.apps.reduce((m, a) => m + (a.bank === bank ? calc(i, a).blocked : 0), 0), 0));
/** What the whole IPO did to each page: money in and out, both sides of every step. Profit and loss are the only
 *  amounts with one side, since that money is new or gone. */
export function effects(plan: Planned[]) {
  const m = new Map<string, number>();
  const put = (id: string | undefined, n: number) => { if (id) m.set(id, r2((m.get(id) || 0) + n)); };
  for (const t of plan) { put(t.from, -t.amount); put(t.to, t.amount); }
  return [...m].map(([page, change]) => ({ page, change })).filter((x) => x.change);
}

const SAME = ["kind", "amount", "from", "to", "date", "category", "note"] as const;
/** What to add, change and remove so the saved entries match the plan. */
export function reconcile(plan: Planned[], saved: Txn[]) {
  const left = new Map(plan.map((p) => [p.ipoKey, p]));
  const change: Txn[] = [];
  const drop: string[] = [];
  for (const t of saved) {
    const p = left.get(t.ipoKey || "");
    if (!p) { drop.push(t.id); continue; }
    left.delete(p.ipoKey);
    if (SAME.some((k) => (t[k] ?? undefined) !== p[k])) change.push({ ...t, ...Object.fromEntries(SAME.map((k) => [k, p[k]])) } as Txn);
  }
  return { add: [...left.values()], change, drop };
}

// ---------- Totals ----------
/** The year a day counts in: April to March in India ("2026-27"), the calendar year elsewhere. */
export function fyOf(day: string) {
  if (!inIndia()) return day.slice(0, 4);
  const [y, m] = day.split("-").map(Number);
  const a = m >= 4 ? y : y - 1;
  return `${a}-${String((a + 1) % 100).padStart(2, "0")}`;
}
export const ipoDay = (i: Ipo) => i.closeOn || i.apps[0]?.on || i.allotOn || i.listOn || "";
const inFy = (list: Ipo[], fy?: string) => (fy ? list.filter((i) => ipoDay(i) && fyOf(ipoDay(i)) === fy) : list);
export const fysOf = (list: Ipo[]) => [...new Set(list.map(ipoDay).filter(Boolean).map(fyOf))].sort().reverse();

type Tally = { applied: number; decided: number; allotted: number; profit: number; paper: number; blocked: number; withThem: number; due: number };
const zero = (): Tally => ({ applied: 0, decided: 0, allotted: 0, profit: 0, paper: 0, blocked: 0, withThem: 0, due: 0 });
function tally(t: Tally, ipo: Ipo, a: IpoApp) {
  const c = calc(ipo, a);
  t.applied++;
  if (a.result) t.decided++;
  if (a.result === "yes") t.allotted++;
  for (const k of ["profit", "paper", "blocked", "withThem"] as const) t[k] = r2(t[k] + c[k]);
  t.due = r2(t.due + Math.max(0, c.due));
}
export function ipoTotals(list: Ipo[], fy?: string) {
  const t = zero();
  for (const i of inFy(list, fy)) for (const a of i.apps) tally(t, i, a);
  return t;
}
export function byDemat(list: Ipo[], fy?: string) {
  const m = new Map<string, Tally & { demat: string; name: string; broker?: string }>();
  for (const i of inFy(list, fy)) for (const a of i.apps) {
    const row = m.get(a.demat) || { ...zero(), demat: a.demat, name: a.name, broker: a.broker };
    tally(row, i, a);
    m.set(a.demat, row);
  }
  return [...m.values()].sort((a, b) => b.profit - a.profit || b.allotted - a.allotted || a.name.localeCompare(b.name));
}
/** Who still has to send me money, biggest first. */
export function collectFrom(list: Ipo[]) {
  const m = new Map<string, { page: string; name: string; amount: number; ipos: string[] }>();
  for (const i of list) for (const a of i.apps) {
    const due = calc(i, a).due;
    if (due <= 0.005) continue;
    const key = a.page || a.name;
    const row = m.get(key) || { page: key, name: a.name, amount: 0, ipos: [] };
    row.amount = r2(row.amount + due);
    if (!row.ipos.includes(i.name)) row.ipos.push(i.name);
    m.set(key, row);
  }
  return [...m.values()].sort((a, b) => b.amount - a.amount);
}

export type Step = { kind: "close" | "check" | "sell" | "collect"; ipo: string; name: string; app?: string; who?: string; amount?: number };
const ORDER = { close: 0, check: 1, sell: 2, collect: 3 };
/** What needs doing on a day: approve the mandate, check the allotment, sell on listing, collect money. */
export function nextSteps(list: Ipo[], day: string): Step[] {
  const out: Step[] = [];
  for (const i of list) {
    const waiting = i.apps.some((a) => !a.result);
    if (waiting && ((i.allotOn && i.allotOn <= day) || liveHints(i).length)) out.push({ kind: "check", ipo: i.id, name: i.name });
    else if (i.closeOn === day && i.apps.some((a) => !a.result && a.route === "block")) out.push({ kind: "close", ipo: i.id, name: i.name });
    if (i.listOn && i.listOn <= day && i.apps.some((a) => calc(i, a).left > 0)) out.push({ kind: "sell", ipo: i.id, name: i.name });
    for (const a of i.apps) {
      const due = calc(i, a).due;
      if (due > 0.005) out.push({ kind: "collect", ipo: i.id, name: i.name, app: a.id, who: a.name, amount: due });
    }
  }
  return out.sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
}

/** Reminders to plan: 10 am on the closing, allotment and listing days that still matter. */
export function ipoReminders(list: Ipo[], day: string) {
  const out: { ipo: string; date: string; title: string; body: string }[] = [];
  for (const i of list) {
    const waiting = i.apps.some((a) => !a.result);
    const add = (date: string | undefined, title: string, body: string) => { if (date && date >= day) out.push({ ipo: i.id, date, title, body }); };
    if (waiting) {
      add(i.closeOn, `${i.name} IPO closes today`, "Check that every UPI mandate is approved.");
      add(i.allotOn, `${i.name} IPO: allotment day`, "Check each demat and mark it in Kozu.");
    }
    if (i.apps.some((a) => (a.result === "yes" ? calc(i, a).left > 0 : !a.result))) add(i.listOn, `${i.name} lists today`, "Sold it? Add the price in Kozu.");
  }
  return out;
}

/** A message asking the holder for what is due. */
export const dueText = (name: string, amount: string, ipos: string[]) => `Hi ${name}, ${amount} from the ${ipos.join(", ")} IPO${ipos.length > 1 ? "s" : ""} is to come back to me. Please send it when you can.`;

// ---------- Export ----------
export function ipoCsv(list: Ipo[]) {
  // A leading = + - @ would run as a formula in a spreadsheet; numbers are left alone.
  const esc = (v: unknown) => { const s = String(v ?? ""); return `"${(typeof v === "string" && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
  const rows: unknown[][] = [["IPO", "Applied on", "Demat", "Broker", "Lots", "Price", "Amount", "Result", "Shares", "Cost", "Sold shares", "Sale money", "Holder's share", "My profit", "Came back", "Still due"]];
  for (const i of [...list].sort((a, b) => ipoDay(b).localeCompare(ipoDay(a)))) for (const a of i.apps) {
    const c = calc(i, a);
    rows.push([i.name, a.on, a.name, a.broker || "", a.lots, i.price, c.amount, a.result === "yes" ? "Allotted" : a.result === "no" ? "Not allotted" : "Waiting", c.shares, c.cost, c.sold, c.proceeds, c.holderCut, c.profit, sum(a.got, (g) => g.amount), Math.max(0, c.due)]);
  }
  return rows.map((r) => r.map(esc).join(",")).join("\n");
}
