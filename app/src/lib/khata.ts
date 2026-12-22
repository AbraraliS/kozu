// People in the khata: due dates, reminders, what a payment leaves open, and a statement to send as text. Pure, tested.
import { formatMoney, pageCurrency } from "./currency";
import type { Ledger } from "./ledger";
import { addDays, isParty, type Account, type Txn } from "./money";
import { deltaFor } from "./postings";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dayText = (d: string) => { const [y, m, day] = d.split("-").map(Number); return `${day} ${MON[m - 1]} ${y}`; };
const daysTo = (d: string, day: string) => Math.round((Date.parse(d) - Date.parse(day)) / 86400000);

export type Due = { id: string; name: string; date: string; amount: number; days: number };
/** People with a due date and something still open, soonest first. `days` is negative when it has passed. */
export function dues(accounts: Account[], bal: Record<string, number>, day: string): Due[] {
  return accounts.filter((a) => isParty(a) && !a.archived && a.due && Math.abs(bal[a.id] || 0) >= 0.005)
    .map((a) => ({ id: a.id, name: a.name, date: a.due!, amount: bal[a.id], days: daysTo(a.due!, day) })).sort((a, b) => a.date.localeCompare(b.date));
}
export const dueText = (days: number) => (days === 0 ? "Due today" : days === 1 ? "Due tomorrow" : days > 0 ? `Due in ${days} days` : days === -1 ? "Due yesterday" : `${-days} days late`);

/** Reminders at 10:00: the day before, the day itself, and three days after when it is still open. */
export function dueReminders(list: Due[], day: string) {
  return list.flatMap((d) => [-1, 0, 3].map((n) => ({ page: d.id, date: addDays(d.date, n), title: n < 0 ? `${d.name}: due tomorrow` : n === 0 ? `${d.name}: due today` : `${d.name}: still open`,
    body: d.amount > 0 ? "They owe you. Tap to see the page." : "You owe them. Tap to see the page." }))).filter((r) => r.date >= day);
}

/** What is left on a page after `paid` settles against `balance`; paying more than is open turns it round. */
export function afterPayment(balance: number, paid: number) {
  const left = Math.round((balance > 0 ? balance - paid : balance + paid) * 100) / 100;
  return { left, state: left === 0 ? "settled" : Math.sign(left) === Math.sign(balance) ? "part" : "over" } as { left: number; state: "settled" | "part" | "over" };
}

/** Totals of one person's page: money given to them, money got from them, and the last time anything moved. */
export function personTotals(id: string, txns: Txn[]) {
  let given = 0, got = 0, count = 0, last = "";
  for (const t of txns) {
    const d = deltaFor(t, id);
    if (!d) continue;
    count++;
    if (d > 0) given += d; else got -= d;
    if (t.date > last) last = t.date;
  }
  return { given: Math.round(given * 100) / 100, got: Math.round(got * 100) / 100, count, last };
}

/** A short statement for a chat message: opening, each entry, and what is open now. Never more than 60 lines. */
export function statementText(a: Account, l: Ledger, period: string, myName?: string) {
  const cur = pageCurrency(a);
  const m = (n: number) => formatMoney(Math.abs(n), cur);
  const rows = l.rows.slice(-60).map((r) => `${dayText(r.date)}  ${r.dr ? `gave ${m(r.dr)}` : `got ${m(r.cr)}`}${r.txn.note ? `  ${r.txn.note}` : ""}`);
  const end = l.closing > 0 ? `${a.name} owes ${myName || "me"} ${m(l.closing)}` : l.closing < 0 ? `${myName || "I"} ${myName ? "owes" : "owe"} ${a.name} ${m(l.closing)}` : "All settled";
  return [`${a.name}, ${period}`, l.opening ? `Before: ${m(l.opening)} ${l.opening > 0 ? "to come" : "to pay"}` : "", ...(l.rows.length > 60 ? [`(${l.rows.length - 60} earlier entries left out)`] : []), ...rows, "", end].filter((x, i, all) => x || i === all.length - 2).join("\n");
}
