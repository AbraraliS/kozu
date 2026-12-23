// Investments: what you hold (shares, mutual funds, FD/RD, crypto, gold, PPF/NPS...), where it sits (a demat
// broker, a bank, an exchange) and what it is worth. Pure and tested: FD/RD growth, current values, gains and
// the split by type and by account. Prices come from lib/prices.ts only when the owner asks.

import { inIndia } from "./currency";

export type HoldingType = "stock" | "mf" | "fd" | "rd" | "crypto" | "gold" | "ppf" | "nps" | "bond" | "other";
export type Compound = "quarterly" | "monthly" | "half" | "yearly" | "simple";

export type Holding = {
  id: string;
  asset: HoldingType;
  name: string;
  /** Where it is held: a broker or bank name (Zerodha, Groww, SBI, WazirX). */
  where?: string;
  /** NSE symbol (stock), AMFI scheme code (mf), CoinGecko id (crypto). */
  code?: string;
  units?: number;
  /** Total money put in (all buys, after fees). */
  invested: number;
  /** Last known price per unit, and when it was read (ms). */
  price?: number;
  priceAt?: number;
  /** Value typed by hand (PPF passbook, NPS statement); wins over units × price. */
  value?: number;
  /** FD / RD terms. RD: invested is the monthly instalment. */
  rate?: number;
  start?: string;
  /** Day of the first purchase, for anything that is not a deposit (`start` was filled by itself there). */
  since?: string;
  maturity?: string;
  compound?: Compound;
  note?: string;
  closed?: boolean;
  /** Buys, part sales and payouts added after the first purchase, oldest first. `units` and `invested` above are
   *  always the live numbers, so anything that only reads those stays right. */
  trades?: Trade[];
};
export type Trade = {
  id: string;
  kind: "buy" | "sell" | "income";
  date: string;
  /** Money paid, or received after charges. */
  amount: number;
  units?: number;
  /** For a sale: what the sold units had cost (average cost). */
  cost?: number;
};

export const TYPE_INFO: Record<HoldingType, { label: string; color: string; icon: string; priced?: boolean }> = {
  stock: { label: "Shares", color: "#3E6AE1", icon: "chart" },
  mf: { label: "Mutual funds", color: "#2F9E6B", icon: "piggy", priced: true },
  fd: { label: "Fixed deposits", color: "#B8862B", icon: "bank" },
  rd: { label: "Recurring deposits", color: "#C9972F", icon: "sync" },
  crypto: { label: "Crypto", color: "#E07B1A", icon: "bolt", priced: true },
  gold: { label: "Gold", color: "#D4A017", icon: "star" },
  ppf: { label: "PPF / EPF", color: "#7A4FD0", icon: "shield" },
  nps: { label: "NPS", color: "#8E4FE0", icon: "shield" },
  bond: { label: "Bonds", color: "#4A7C8C", icon: "doc" },
  other: { label: "Other", color: "#8E8E93", icon: "other" },
};

/** Kinds offered when adding: the Indian schemes only with rupees at home. */
export const holdingTypes = () => (Object.keys(TYPE_INFO) as HoldingType[]).filter((k) => inIndia() || k !== "nps");
export const typeLabel = (k: HoldingType) => (inIndia() ? TYPE_INFO[k].label : k === "ppf" ? "Retirement" : k === "mf" ? "Funds" : TYPE_INFO[k].label);

const DAY = 86400000;
const toDate = (k: string) => new Date(k + "T00:00:00Z").getTime();
const PER_YEAR: Record<Compound, number> = { quarterly: 4, monthly: 12, half: 2, yearly: 1, simple: 0 };

/** FD value on a day: principal grown at rate% a year, compounded n times a year (simple interest when n = 0).
 *  Stops growing at maturity. */
export function fdValue(principal: number, rate: number, start: string, day: string, compound: Compound = "quarterly", maturity?: string) {
  const end = maturity && maturity < day ? maturity : day;
  const years = Math.max(0, (toDate(end) - toDate(start)) / (365 * DAY));
  const r = rate / 100;
  const n = PER_YEAR[compound];
  const v = n ? principal * Math.pow(1 + r / n, n * years) : principal * (1 + r * years);
  return Math.round(v * 100) / 100;
}

/** RD: a fixed instalment every month from start; each instalment grows like a quarterly FD from its own date. */
export function rdValue(monthly: number, rate: number, start: string, day: string, maturity?: string) {
  const end = maturity && maturity < day ? maturity : day;
  let total = 0;
  const [y, m, d] = start.split("-").map(Number);
  for (let i = 0; i < 600; i++) {
    const dt = new Date(Date.UTC(y, m - 1 + i, d)).toISOString().slice(0, 10);
    if (dt > end) break;
    total += fdValue(monthly, rate, dt, end, "quarterly");
  }
  return Math.round(total * 100) / 100;
}

/** Money put in so far (an RD's instalments add up month by month). */
export function investedSoFar(h: Holding, day: string) {
  if (h.asset !== "rd" || !h.start) return h.invested;
  const end = h.maturity && h.maturity < day ? h.maturity : day;
  const [y1, m1, d1] = h.start.split("-").map(Number);
  const [y2, m2, d2] = end.split("-").map(Number);
  const months = (y2 - y1) * 12 + (m2 - m1) + (d2 >= d1 ? 1 : 0);
  return Math.max(0, months) * h.invested;
}

export function holdingValue(h: Holding, day: string) {
  if (h.value != null && Number.isFinite(h.value)) return h.value;
  if ((h.asset === "fd" || h.asset === "bond") && h.rate && h.start) return fdValue(h.invested, h.rate, h.start, day, h.compound || "quarterly", h.maturity);
  if (h.asset === "rd" && h.rate && h.start) return rdValue(h.invested, h.rate, h.start, day, h.maturity);
  if (h.units && h.price) return Math.round(h.units * h.price * 100) / 100;
  return investedSoFar(h, day);
}

export type Group = { key: string; invested: number; current: number; gain: number; pct: number; items: Holding[] };

export function summary(list: Holding[], day: string) {
  const open = list.filter((h) => !h.closed);
  const add = (map: Map<string, Group>, key: string, h: Holding) => {
    const g = map.get(key) || { key, invested: 0, current: 0, gain: 0, pct: 0, items: [] };
    g.invested += investedSoFar(h, day);
    g.current += holdingValue(h, day);
    g.items.push(h);
    map.set(key, g);
  };
  const byType = new Map<string, Group>();
  const byWhere = new Map<string, Group>();
  for (const h of open) {
    add(byType, h.asset, h);
    add(byWhere, h.where?.trim() || "Not set", h);
  }
  const finish = (m: Map<string, Group>) =>
    [...m.values()].map((g) => ({ ...g, gain: g.current - g.invested, pct: g.invested ? ((g.current - g.invested) / g.invested) * 100 : 0 })).sort((a, b) => b.current - a.current);
  const invested = open.reduce((s, h) => s + investedSoFar(h, day), 0);
  const current = open.reduce((s, h) => s + holdingValue(h, day), 0);
  return { invested, current, gain: current - invested, pct: invested ? ((current - invested) / invested) * 100 : 0, byType: finish(byType), byWhere: finish(byWhere) };
}

/** FDs and RDs that mature within `days` days (for a reminder on Today). */
export function maturingSoon(list: Holding[], day: string, days = 30) {
  const until = new Date(toDate(day) + days * DAY).toISOString().slice(0, 10);
  return list.filter((h) => !h.closed && h.maturity && h.maturity >= day && h.maturity <= until).sort((a, b) => a.maturity!.localeCompare(b.maturity!));
}

// ---------- Buying more, selling part, payouts ----------
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const r8 = (n: number) => Math.round(n * 1e8) / 1e8;

/** Kinds counted in units, where a part can be sold. */
export const hasUnits = (a: HoldingType) => a === "stock" || a === "mf" || a === "crypto" || a === "gold";

export function tradeProblem(h: Holding, t: Omit<Trade, "id">) {
  if (!(t.amount > 0)) return "Add the amount.";
  if (t.kind === "income") return null;
  if (!(Number(t.units) > 0)) return "Add how many.";
  if (t.kind === "sell" && t.units! > (h.units || 0) + 1e-9) return `You hold ${h.units || 0}.`;
  return null;
}

/** The holding after a trade. A sale takes out its share of the cost (average cost); selling everything closes it. */
export function addTrade(h: Holding, t: Trade): Holding {
  const trades = [...(h.trades || [])];
  const put = (x: Trade, p: Partial<Holding>): Holding => ({ ...h, ...p, trades: [...trades, x].sort((a, b) => a.date.localeCompare(b.date)) });
  if (t.kind === "income") return put(t, {});
  const units = h.units || 0;
  const n = t.units || 0;
  // A value typed by hand was for the old number of units.
  const each = r2(t.amount / n);
  // Funds and coins with a code get a live price; a share's symbol is only a label.
  const live = (h.asset === "mf" || h.asset === "crypto") && h.code && h.price;
  const price = live ? {} : { price: each, priceAt: toDate(t.date) };
  if (t.kind === "buy") return put(t, { units: r8(units + n), invested: r2(h.invested + t.amount), value: undefined, closed: false, ...price });
  const all = n >= units - 1e-9;
  const cost = all ? h.invested : r2((h.invested * n) / units);
  return put({ ...t, cost }, { units: all ? 0 : r8(units - n), invested: all ? 0 : r2(h.invested - cost), value: undefined, closed: all || h.closed, ...price });
}

/** Profit already in hand: sales over their cost, and payouts such as dividends. */
export function earned(h: Holding) {
  let sales = 0, income = 0;
  for (const t of h.trades || []) {
    if (t.kind === "sell") sales += t.amount - (t.cost || 0);
    if (t.kind === "income") income += t.amount;
  }
  return { sales: r2(sales), income: r2(income), total: r2(sales + income) };
}

/** Yearly return (XIRR) in percent from dated money in (-) and out (+); undefined when it says nothing. */
export function xirr(flows: { date: string; amount: number }[]): number | undefined {
  if (!flows.some((f) => f.amount < 0) || !flows.some((f) => f.amount > 0)) return undefined;
  const t0 = Math.min(...flows.map((f) => toDate(f.date)));
  if (Math.max(...flows.map((f) => toDate(f.date))) - t0 < 30 * DAY) return undefined; // a few days blown up to a year misleads
  const npv = (r: number) => flows.reduce((s, f) => s + f.amount / Math.pow(1 + r, (toDate(f.date) - t0) / (365 * DAY)), 0);
  let lo = -0.9999, hi = 10;
  if (npv(lo) * npv(hi) > 0) return undefined;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (npv(lo) * npv(mid) <= 0) hi = mid; else lo = mid;
  }
  return Math.round(((lo + hi) / 2) * 1000) / 10;
}

/** The dated money of one holding, or nothing when its first purchase has no day. */
export function flowsOf(h: Holding, day: string): { date: string; amount: number }[] | undefined {
  const begin = h.asset === "fd" || h.asset === "rd" || h.asset === "bond" ? h.start : h.since;
  if (!begin || begin > day) return undefined;
  const now = h.closed ? 0 : holdingValue(h, day);
  if (h.asset === "rd") {
    const n = Math.round(investedSoFar(h, day) / (h.invested || 1));
    const [y, m, d] = begin.split("-").map(Number);
    return [...Array.from({ length: n }, (_, i) => ({ date: new Date(Date.UTC(y, m - 1 + i, d)).toISOString().slice(0, 10), amount: -h.invested })), { date: h.maturity && h.maturity < day ? h.maturity : day, amount: now }];
  }
  const trades = h.trades || [];
  if (h.closed && !trades.some((t) => t.kind === "sell")) return undefined; // closed by hand: what it sold for is not known
  const first = r2(h.invested - trades.reduce((s, t) => s + (t.kind === "buy" ? t.amount : t.kind === "sell" ? -(t.cost || 0) : 0), 0));
  return [{ date: begin, amount: -first }, ...trades.map((t) => ({ date: t.date, amount: t.kind === "buy" ? -t.amount : t.amount })), { date: h.maturity && h.maturity < day ? h.maturity : day, amount: now }].filter((f) => f.amount);
}
export const yearly = (h: Holding, day: string) => { const f = flowsOf(h, day); return f && xirr(f); };
/** Yearly return of everything together, only when every open holding has its first day. */
export function yearlyAll(list: Holding[], day: string) {
  if (list.some((h) => !h.closed && !flowsOf(h, day))) return undefined;
  return xirr(list.flatMap((h) => flowsOf(h, day) || []));
}

/** Reminders at 10:00: a week before a deposit matures (time to decide) and on the day. */
export function maturityReminders(list: Holding[], day: string) {
  return list.filter((h) => !h.closed && h.maturity && h.maturity >= day).flatMap((h) => {
    const week = new Date(toDate(h.maturity!) - 7 * DAY).toISOString().slice(0, 10);
    return [
      ...(week >= day ? [{ date: week, title: `${h.name} matures in a week`, body: "Renew it or take the money out?" }] : []),
      { date: h.maturity!, title: `${h.name} matures today`, body: "Open Kozu to close or renew it." },
    ];
  }).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 40);
}
