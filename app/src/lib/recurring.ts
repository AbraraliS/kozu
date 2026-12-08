// Repeating entries (rent, EMI, SIP, salary). By default due ones wait on the Today page for one tap, so the
// book only holds money that really moved. A repeat marked "auto" is booked by itself on its day, but only
// when Kozu is sure (its pages still exist, the date is recent); anything else still waits for a tap.
import { formatMoney } from "./currency";
import { addDays, dayKey, type Account, type TxnKind } from "./money";

export type Every = "month" | "week";
export type Recurring = {
  id: string;
  kind: TxnKind;
  amount: number;
  from?: string;
  to?: string;
  category?: string;
  note: string;
  every: Every;
  /** Day of the month (1-31; short months use their last day) or weekday (0 = Sunday). */
  day: number;
  /** First date it applies from (YYYY-MM-DD). */
  start: string;
  /** Last date that was booked or skipped. */
  last?: string;
  paused?: boolean;
  /** Book by itself on the day (when sure) instead of waiting on Today. */
  auto?: boolean;
};

const parse = (k: string) => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const daysInMonth = (y: number, m: number) => new Date(y, m + 1, 0).getDate();

/** Every date this repeat falls on, after `after` (exclusive) and up to `upTo` (inclusive). */
export function occurrences(r: Pick<Recurring, "every" | "day" | "start">, after: string | undefined, upTo: string, max = 12): string[] {
  const out: string[] = [];
  const from = after && after >= r.start ? after : undefined;
  const begin = parse(from || r.start);
  if (r.every === "month") {
    let y = begin.getFullYear();
    let m = begin.getMonth();
    for (let i = 0; i < 400 && out.length < max; i++) {
      const d = new Date(y, m, Math.min(r.day, daysInMonth(y, m)));
      const k = dayKey(d);
      if (k > upTo) break;
      if (k >= r.start && (!from || k > from)) out.push(k);
      m++;
      if (m > 11) { m = 0; y++; }
    }
  } else {
    const d = new Date(begin);
    d.setDate(d.getDate() + ((r.day - d.getDay() + 7) % 7));
    for (let i = 0; i < 400 && out.length < max; i++) {
      const k = dayKey(d);
      if (k > upTo) break;
      if (k >= r.start && (!from || k > from)) out.push(k);
      d.setDate(d.getDate() + 7);
    }
  }
  return out;
}

/** What is due today or earlier and not yet booked or skipped. At most 3 back per repeat. */
export function dueRecurring(list: Recurring[], today: string) {
  const due: { r: Recurring; date: string }[] = [];
  for (const r of list) {
    if (r.paused) continue;
    const dates = occurrences(r, r.last, today, 36).slice(-3);
    for (const date of dates) due.push({ r, date });
  }
  return due.sort((a, b) => a.date.localeCompare(b.date));
}

/** Repeats coming in the next `days` days (after today), soonest first: the bills to keep money for. */
export function upcomingRecurring(list: Recurring[], today: string, days = 7) {
  const out: { r: Recurring; date: string }[] = [];
  for (const r of list) {
    if (r.paused) continue;
    const after = r.last && r.last > today ? r.last : today;
    for (const date of occurrences(r, after, addDays(today, days), 2)) out.push({ r, date });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Of the due repeats, the ones to book by themselves: marked auto, at most 3 days late, with a positive amount
 *  and every page they use still there (not archived). The rest stay on Today for a tap. */
export function autoPostable(due: { r: Recurring; date: string }[], accounts: Account[], today: string) {
  const ok = (id?: string) => !id || accounts.some((a) => a.id === id && !a.archived);
  return due.filter(({ r, date }) => {
    if (!r.auto || !(r.amount > 0) || date < addDays(today, -3) || date > today) return false;
    if (r.kind === "expense") return !!r.from && ok(r.from);
    if (r.kind === "income") return !!r.to && ok(r.to);
    return !!r.from && !!r.to && ok(r.from) && ok(r.to);
  });
}

/** Money the next `days` days of repeats will take out and bring in (expense and income only). */
export function upcomingTotals(items: { r: Recurring }[]) {
  let out = 0;
  let inn = 0;
  for (const { r } of items) {
    if (r.kind === "expense") out += r.amount;
    else if (r.kind === "income") inn += r.amount;
  }
  return { out, in: inn };
}

/** "Every month on the 5th" / "Every Monday". */
export function describe(r: Pick<Recurring, "every" | "day">) {
  if (r.every === "week") return `Every ${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][r.day]}`;
  const n = r.day;
  const suf = n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th";
  return `Every month on the ${n}${suf}`;
}

/** A friendly reminder for someone who owes you, ready for WhatsApp or SMS. */
export function reminderText(name: string, amount: number, myName?: string, currency?: string) {
  const amt = formatMoney(Math.round(Math.abs(amount)), currency);
  return `Hi ${name}, a gentle reminder about the ${amt} from me. Please send it when you can. Thank you!${myName ? `\n– ${myName}` : ""}`;
}
