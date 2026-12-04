// Repeating entries (rent, EMI, SIP, salary). Kozu never books them silently: due ones wait on the
// Today page for one tap, so the book only holds money that really moved.
import { dayKey, type TxnKind } from "./money";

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

/** "Every month on the 5th" / "Every Monday". */
export function describe(r: Pick<Recurring, "every" | "day">) {
  if (r.every === "week") return `Every ${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][r.day]}`;
  const n = r.day;
  const suf = n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th";
  return `Every month on the ${n}${suf}`;
}

/** A friendly reminder for someone who owes you, ready for WhatsApp or SMS. */
export function reminderText(name: string, amount: number, myName?: string) {
  const amt = `₹${Math.round(amount).toLocaleString("en-IN")}`;
  return `Hi ${name}, a gentle reminder about the ${amt} from me. Please send it when you can. Thank you!${myName ? `\n– ${myName}` : ""}`;
}
