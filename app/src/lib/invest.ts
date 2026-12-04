// Investments: what you hold (shares, mutual funds, FD/RD, crypto, gold, PPF/NPS...), where it sits (a demat
// broker, a bank, an exchange) and what it is worth. Pure and tested: FD/RD growth, current values, gains and
// the split by type and by account. Prices come from lib/prices.ts only when the owner asks.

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
  maturity?: string;
  compound?: Compound;
  note?: string;
  closed?: boolean;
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
