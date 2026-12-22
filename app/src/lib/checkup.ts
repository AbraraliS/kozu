// The monthly check-up: how a month went against the ones before, what stands out, what repeats and what was maybe
// written twice. All sums are Kozu's own, on the phone, with no AI. Amounts are home money (pass inHome entries). Pure.
import { BALANCE_FIX, periodSummary, type Txn } from "./money";

const r2 = (n: number) => Math.round(n * 100) / 100;
export const monthBack = (m: string, n: number) => { const [y, mo] = m.split("-").map(Number); const i = y * 12 + mo - 1 - n; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`; };
const median = (l: number[]) => { const s = [...l].sort((a, b) => a - b), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
/** "Swiggy 12/3 #88" and "swiggy" are the same payee. */
const payee = (t: Txn) => (t.note || "").toLowerCase().replace(/[\d#/.,:-]+/g, " ").replace(/\s+/g, " ").trim();
const spends = (l: Txn[]) => l.filter((t) => t.kind === "expense" && t.category !== BALANCE_FIX);

export type Odd = { t: Txn; usual: number };
export type Repeat = { name: string; amount: number; months: number; last: string; ids: string[] };
export type Twin = { a: Txn; b: Txn };

/** A spend far above what its category usually costs: 3 times the usual and a real share of the month. */
export function unusual(txns: Txn[], month: string): Odd[] {
  const all = spends(txns), floor = periodSummary(txns, month).expense * 0.03;
  const past = new Map<string, number[]>();
  for (const t of all) if (t.date.slice(0, 7) < month && t.date.slice(0, 7) >= monthBack(month, 6)) past.set(t.category || "Other", [...(past.get(t.category || "Other") || []), t.amount]);
  return all.filter((t) => t.date.startsWith(month)).flatMap((t) => {
    const l = past.get(t.category || "Other") || [];
    if (l.length < 4) return [];
    const usual = median(l);
    return t.amount >= usual * 3 && t.amount >= floor ? [{ t, usual: r2(usual) }] : [];
  }).sort((a, b) => b.t.amount - a.t.amount).slice(0, 5);
}

/** Payments that came at about the same amount in at least 3 of the last 4 months: subscriptions, rent, fees. */
export function repeats(txns: Txn[], month: string): Repeat[] {
  const from = monthBack(month, 3);
  const by = new Map<string, Txn[]>();
  for (const t of spends(txns)) if (t.date.slice(0, 7) >= from && t.date.slice(0, 7) <= month && payee(t).length > 2) by.set(payee(t), [...(by.get(payee(t)) || []), t]);
  const out: Repeat[] = [];
  for (const l of by.values()) {
    const mid = median(l.map((t) => t.amount));
    const near = l.filter((t) => Math.abs(t.amount - mid) <= mid * 0.15);
    const months = new Set(near.map((t) => t.date.slice(0, 7))).size;
    // Milk every day is a habit, not a subscription.
    if (months < 3 || near.length > months + 1) continue;
    const last = [...near].sort((a, b) => b.date.localeCompare(a.date))[0];
    out.push({ name: last.note!, amount: last.amount, months, last: last.date, ids: near.map((t) => t.id) });
  }
  return out.sort((a, b) => b.amount - a.amount);
}

/** The same amount for the same thing on the same day, once by hand and once from a message, or saved twice. */
export function twins(txns: Txn[], month: string): Twin[] {
  const seen = new Map<string, Txn>(), out: Twin[] = [];
  for (const t of txns) {
    if (!t.date.startsWith(month) || t.category === BALANCE_FIX) continue;
    const k = [t.date, t.kind, t.amount, t.from || "", t.to || ""].join("|"), a = seen.get(k) as any, b = t as any;
    if (!a) { seen.set(k, t); continue; }
    if (a.ref && b.ref && a.ref !== b.ref) continue; // two bank references: two real payments
    const pa = payee(a), pb = payee(b);
    if (pa === pb || !pa || !pb || pa.includes(pb) || pb.includes(pa)) out.push({ a, b });
  }
  return out.slice(0, 10);
}

export function checkup(txns: Txn[], month: string, day: string) {
  const now = periodSummary(txns, month);
  // A month still running is compared with the same days of the months before.
  const running = month === day.slice(0, 7), upto = day.slice(8);
  const part = running ? txns.filter((t) => t.date.slice(8) <= upto) : txns;
  const months = [1, 2, 3].map((n) => monthBack(month, n)).filter((m) => txns.some((t) => t.date.startsWith(m)));
  const before = months.map((m) => periodSummary(part, m)).filter((s) => s.expense > 0); // a month with nothing written yet says nothing about "usual"
  const avg = (f: (s: ReturnType<typeof periodSummary>) => number) => (before.length ? r2(before.reduce((s, x) => s + f(x), 0) / before.length) : 0);
  const usualOut = avg((s) => s.expense);
  const cats = new Set([...now.byCat.map((c) => c[0]), ...before.flatMap((s) => s.byCat.map((c) => c[0]))]);
  const moved = before.length ? [...cats].map((name) => {
    const v = now.byCat.find((c) => c[0] === name)?.[1] || 0, usual = avg((s) => s.byCat.find((c) => c[0] === name)?.[1] || 0);
    return { name, now: r2(v), usual, diff: r2(v - usual) };
  }).filter((c) => Math.abs(c.diff) >= Math.max(1, usualOut * 0.05)).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 4) : [];
  return { month, running, income: r2(now.income), spent: r2(now.expense), kept: r2(now.kept), usualOut, usualIn: avg((s) => s.income), months: before.length, top: now.byCat.slice(0, 6), moved,
    unusual: unusual(txns, month), repeats: repeats(txns, month), twins: twins(txns, month) };
}
