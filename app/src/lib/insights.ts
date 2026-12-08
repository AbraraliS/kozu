// Small offline insights for the Today page. Pure, so it is tested. Spending = expense entries,
// without "Balance fix" corrections.
import { addDays, BALANCE_FIX, budgetAlerts, type Txn } from "./money";
import { spendParts, spentIn } from "./postings";

const spent = (t: Txn) => t.kind === "expense" && t.category !== BALANCE_FIX;
// My own share: a split dinner counts only what I ate, not what friends owe.
const mine = (t: Txn) => (t.splits?.length ? spentIn(t) : t.amount);

/** Spending per day for the 7 days ending on `day` (oldest first). */
export function week(txns: Txn[], day: string) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(day, i - 6));
  const sum = new Map(days.map((d) => [d, 0]));
  for (const t of txns) if (spent(t) && sum.has(t.date)) sum.set(t.date, sum.get(t.date)! + mine(t));
  return days.map((d) => ({ day: d, out: sum.get(d)! }));
}

const total = (txns: Txn[], from: string, to: string) => txns.filter((t) => spent(t) && t.date >= from && t.date <= to).reduce((s, t) => s + mine(t), 0);

export type Insight = { icon: "trend" | "tag" | "calm" | "warn"; text: string };

/** At most two short lines: this week against last week, and where most money went this month. */
export function insights(txns: Txn[], day: string, fmt: (n: number) => string, budget?: { plans?: Record<string, Record<string, number>>; rollover?: boolean }): Insight[] {
  const out: Insight[] = [];
  // A budget gone over (or about to) comes first: one line, the worst category.
  if (budget?.plans && Object.keys(budget.plans).length) {
    const a = budgetAlerts(txns, budget.plans, day.slice(0, 7), day, budget.rollover)[0];
    if (a) out.push({ icon: "warn", text: a.kind === "over" ? `${a.name} is ${fmt(a.amount)} over budget this month` : `${a.name}: ${a.pct}% of the budget used, ${fmt(a.amount)} left` });
  }
  const thisWeek = total(txns, addDays(day, -6), day);
  const lastWeek = total(txns, addDays(day, -13), addDays(day, -7));
  if (thisWeek && lastWeek) {
    const diff = thisWeek - lastWeek;
    const pct = Math.round((Math.abs(diff) / lastWeek) * 100);
    if (pct >= 5) out.push({ icon: "trend", text: `${fmt(thisWeek)} spent in 7 days, ${pct}% ${diff > 0 ? "more" : "less"} than the week before` });
    else out.push({ icon: "calm", text: `${fmt(thisWeek)} spent in 7 days, about the same as the week before` });
  } else if (thisWeek) out.push({ icon: "trend", text: `${fmt(thisWeek)} spent in the last 7 days` });
  const month = day.slice(0, 7);
  const cats = new Map<string, number>();
  for (const t of txns) if (spent(t) && t.date.startsWith(month)) for (const p of spendParts(t)) cats.set(p.category, (cats.get(p.category) || 0) + p.amount);
  const top = [...cats.entries()].sort((a, b) => b[1] - a[1])[0];
  const all = [...cats.values()].reduce((a, b) => a + b, 0);
  if (top && cats.size > 1) out.push({ icon: "tag", text: `${top[0]} is ${Math.round((top[1] / all) * 100)}% of this month's spending (${fmt(top[1])})` });
  return out;
}

/** Questions worth asking your AI, picked from what the data has. */
export function suggestions(txns: Txn[], day: string): string[] {
  const q = ["Where did my money go this week?"];
  if (txns.some((t) => t.kind === "transfer")) q.push("Who owes me money?");
  if (txns.filter((t) => t.date.startsWith(day.slice(0, 7))).length > 5) q.push("How can I spend less this month?");
  q.push("Summarise this month");
  return q.slice(0, 4);
}

/** Spending per day (YYYY-MM-DD -> rupees), built once so the week strip and calendar can page freely. */
export function spentByDay(txns: Txn[]) {
  const m = new Map<string, number>();
  for (const t of txns) if (spent(t)) m.set(t.date, (m.get(t.date) || 0) + mine(t));
  return m;
}

/** Whole days from a to b (b later is positive). */
export function daysBetween(a: string, b: string) {
  const [y1, m1, d1] = a.split("-").map(Number);
  const [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

/** Week pages back from `end`: page 0 ends on `end`, page 1 the week before... */
export const weekPageOf = (day: string, end: string) => Math.max(0, Math.floor(daysBetween(day, end) / 7));
export const weekPageDays = (page: number, end: string) => Array.from({ length: 7 }, (_, i) => addDays(end, i - 6 - page * 7));
