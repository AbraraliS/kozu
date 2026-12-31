// A credit card statement's text -> the bill and every line on it. Each bank prints its own sum, so a statement is
// proved: its lines must add up to the total the bank printed. One that does not is shown as not proved, and nothing is
// ever filled in by guessing. The bank layouts are from CardDocket (MIT, Copyright (c) 2026 krtk.dev; see
// THIRD-PARTY-LICENSES.md). Money is whole paise here, so the check is exact. Pure, tested with made-up statements.
import type { Glyph } from "./pdf";

export type Layout = "hdfc" | "icici" | "idfc" | "axis";
/** [day, the bank's words, paise]; money in (a payment, a refund) is negative. */
export type Line = [string, string, number];
export type Sheet = { last4: string; day: string; due?: string; total: number; min: number; prev: number; credits: number; debits: number; lines: Line[] };
export type Read = Sheet & { issuer: Layout; product?: string; /** What the bank rounded off (HDFC rounds its total to the rupee). */ rounded: number; /** Every line adds up to the bank's own total. */ proved: boolean };

const M = String.raw`([0-9][0-9,]*\.[0-9]{2})`, N = String.raw`(-?[0-9][0-9,]*\.[0-9]{2})`;
/** "1,234.50" -> 123450. */
export function paise(s: string) {
  const m = s.replace(/[,\s]/g, "").match(/^(-?)(\d+)(?:\.(\d{1,2}))?$/);
  if (!m) throw new Error("amount not understood");
  return (m[1] ? -1 : 1) * (Number(m[2]) * 100 + Number(((m[3] || "") + "00").slice(0, 2)));
}
const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** A real date written the Indian way (05/01/2027, 05-Jan-27, 5 January 2027) or "January 5, 2027", as YYYY-MM-DD. */
export function readDay(s: string): string | undefined {
  const p = s.trim().split(/[ ,/.-]+/).filter(Boolean);
  if (p.length !== 3) return undefined;
  const mon = (x: string) => (/^[A-Za-z]{3,9}$/.test(x) ? MON.indexOf(x.slice(0, 3).toLowerCase()) + 1 : 0);
  const [d, m] = mon(p[0]) ? [Number(p[1]), mon(p[0])] : [Number(p[0]), mon(p[1]) || Number(p[1])];
  if (!/^(\d{2}|\d{4})$/.test(p[2])) return undefined;
  const y = p[2].length === 2 ? 2000 + Number(p[2]) : Number(p[2]), at = new Date(Date.UTC(y, m - 1, d));
  return Number.isInteger(d) && Number.isInteger(m) && y >= 2000 && y < 2100 && at.getUTCMonth() === m - 1 && at.getUTCDate() === d ? at.toISOString().slice(0, 10) : undefined;
}
const day = (s: string) => { const d = readDay(s); if (!d) throw new Error("date not understood"); return d; };
const find = (re: string, text: string) => { const m = new RegExp(re, "s").exec(text); if (!m) throw new Error(`missing: ${re.slice(0, 40)}`); return m; };
const all = (re: string, text: string) => [...text.matchAll(new RegExp(re, "gm"))];

/** Since December 2026 ICICI draws its amounts in a font where A is 0, R is 1 ... Z is 9, over hidden digits that are
 *  wrong. Keep what a person sees: read the drawn copy, drop whatever lies under it. */
const DRAWN: Record<string, string> = Object.fromEntries([..."ARSTUVWXYZ"].map((c, i) => [c, String(i)]));
export function visible(chars: Glyph[]): Glyph[] {
  const drawn = (c: Glyph) => c.font.includes("VartaSet");
  if (!chars.some(drawn)) return chars;
  const mid = (c: Glyph) => (c.top + c.bottom) / 2, rows = new Map<number, Glyph[]>();
  for (const c of chars) { const k = Math.trunc(mid(c)); const r = rows.get(k); if (r) r.push(c); else rows.set(k, [c]); }
  const near = (c: Glyph) => { const out: Glyph[] = [], k = Math.trunc(mid(c)); for (let y = k - 3; y < k + 4; y++) for (const d of rows.get(y) || []) if (drawn(d) !== drawn(c) && Math.abs(mid(d) - mid(c)) < 3) out.push(d); return out; };
  return chars.flatMap((c) => {
    if (drawn(c)) {
      // It sits slightly off its row, which would read as a line of its own: give it its nearest neighbour's height.
      const n = near(c).reduce<Glyph | undefined>((a, b) => (!a || Math.abs(b.x0 - c.x0) < Math.abs(a.x0 - c.x0) ? b : a), undefined) || c;
      return [{ ...c, text: DRAWN[c.text] ?? c.text, top: n.top, bottom: n.bottom }];
    }
    return c.text === "`" || c.text === " " || !near(c).some((d) => Math.min(c.x1, d.x1) - Math.max(c.x0, d.x0) > 0.2) ? [c] : [];
  });
}

/** A long description wraps above and below its own amount, leaving that row blank. Put it back. */
function unwrap(text: string, lines: Line[], blank: string, other: string): Line[] {
  const rows = text.split("\n"), b = new RegExp(`^(?:${blank})`), o = new RegExp(other);
  const found = rows.flatMap((r, n) => (b.test(r) ? [[n - 1, n + 1].filter((j) => rows[j] != null && !o.test(rows[j])).map((j) => rows[j].trim()).join(" ")] : []));
  return lines.map(([d, t, a]) => [d, t || found.shift() || "", a]);
}

const READ: Record<Layout, (text: string) => Sheet> = {
  hdfc(text) {
    const cut = text.indexOf("DATE & TIME"), head = cut >= 0 ? text.slice(0, cut) : text;
    const [total, prev, credits, buys, fees] = find(String.raw`FINANCE CHARGES.*?C ?${N}\s+C ?${N}\s+C ?${N}\s*\+\s*C ?${N}\s*\+\s*C ?${N}\s*=`, head).slice(1).map(paise);
    const lines = unwrap(text, all(String.raw`^(\d\d/\d\d/\d{4}) ?\| ?\d\d:\d\d (.*?)\s*(\+ ?)?C ?${M}(?: l)?\s*$`, text).map((m): Line => [day(m[1]), m[2].trim(), (m[3] ? -1 : 1) * paise(m[4])]),
      String.raw`\d\d/\d\d/\d{4} ?\| ?\d\d:\d\d\s+(?:\+ ?)?C ?${M}(?: l)?\s*$`, String.raw`^\d\d/\d\d/\d{4} ?\||DATE & TIME|^Page |^\*|^(?:Domestic|International) Transactions`);
    const due = find(String.raw`DUE DATE.*?C ?${M}(?: (\d\d \w{3}, \d{4}))?`, head);
    return { last4: find(String.raw`Credit Card No\. [\dX]+?(\d{4})\b`, head)[1], day: day(find(String.raw`Statement Date (\d\d \w{3}, \d{4})`, head)[1]), due: due[2] ? day(due[2]) : undefined,
      min: paise(due[1]), total, prev, credits, debits: buys + fees, lines };
  },
  idfc(text) {
    const g = (w: string, sign: string) => paise(find(String.raw`${w}\s*${sign}\s*r ?${M}`, text)[1]);
    const prev = find(String.raw`Opening Balance\s+r ?${M}( CR)?`, text);
    const top = find(String.raw`Payment Due Date.*?r ?${M}( [DC]R)? r ?${M}(?: [DC]R)? r ?[\d,.]+ (\d\d/\w{3}/\d{4}) (\d\d/\w{3}/\d{4}) - (\d\d/\w{3}/\d{4})`, text);
    const lines = unwrap(text, all(String.raw`^(\d\d \w{3} \d\d) (.*?)\s*${M} (DR|CR)\s*$`, text).map((m): Line => [day(m[1]), m[2].trim(), (m[4] === "CR" ? -1 : 1) * paise(m[3])]),
      String.raw`\d\d \w{3} \d\d ${M} (?:DR|CR)\s*$`, String.raw`^\d\d \w{3} \d\d |Payments & Other|Purchases, |Card Number|^Transaction |^Date `);
    return { last4: find(String.raw`Card Number: X+ ?(\d{4})`, text)[1], day: day(top[6]), due: day(top[4]), min: paise(top[3]), total: paise(top[1]) * (top[2] === " CR" ? -1 : 1),
      prev: paise(prev[1]) * (prev[2] ? -1 : 1), credits: g("Payments & Refunds", "-"), debits: g("Purchases", String.raw`\+`) + g("EMI & Other Debits", String.raw`\+`), lines };
  },
  axis(text) {
    const top = find(String.raw`Payment Due Date.*?${M}(?: Dr| Cr)? ${M}(?: Dr| Cr)? \d\d/\d\d/\d{4} - (\d\d/\d\d/\d{4}) (\d\d/\d\d/\d{4}) (\d\d/\d\d/\d{4})`, text);
    const s = find(String.raw`Previous Balance.*?${M}( Dr| Cr)? ${M} ${M} ${M} ${M} ${M} ${M}( Cr)?`, text);
    const [prev, paid, credit, buys, cash, other, total] = [1, 3, 4, 5, 6, 7, 8].map((i) => paise(s[i]));
    // Some cards add a cashback column.
    const lines = all(String.raw`^(\d\d/\d\d/\d{4}) (.*?)\s*${M} (Dr|Cr)(?: ${M} (?:Dr|Cr))?\s*$`, text).map((m): Line => [day(m[1]), m[2].trim(), (m[4] === "Cr" ? -1 : 1) * paise(m[3])]);
    return { last4: find(String.raw`\d{6}\*+(\d{4})`, text)[1], day: day(top[5]), due: day(top[4]), min: paise(top[2]), total: total * (s[9] ? -1 : 1), prev: prev * (s[2] === " Cr" ? -1 : 1), credits: paid + credit, debits: buys + cash + other, lines };
  },
  icici(raw) {
    const text = raw.replace(/`[ARSTUVWXYZ]+`/g, "`").replace(/`/g, ""); // a hidden letter can stick out between the two rupee signs
    const [total, prev, buys, cash, credits] = find(String.raw`Total Amount due Previous Balance Purchases / Charges Cash Advances Payments / Credits\s*${N}(?: CR)? = \+ \+ -\s*${N}(?: CR)? ${N} ${N} ${N}`, text).slice(1).map(paise);
    const date = String.raw`(?:[^\n]*\n){1,4}?([A-Z][a-z]+ \d{1,2}, \d{4})`; // a line of side text can come in between
    const due = new RegExp("PAYMENT DUE DATE" + date).exec(text);
    // Words, then reward points, then the amount in a foreign currency if any, then rupees.
    const lines = all(String.raw`(\d\d/\d\d/\d{4}) \d{9,} (.*?) ${M}( CR)?\s*$`, text).map((m): Line => [day(m[1]), m[2].trim().replace(/ -?\d+(?: [\d,.]+ [A-Z]{3})?$/, ""), (m[4] ? -1 : 1) * paise(m[3])]);
    return { last4: find(String.raw`\b\d{4}X{8}(\d{4})`, text)[1], day: day(find("STATEMENT DATE" + date, text)[1]), due: due ? day(due[1]) : undefined,
      min: paise(find(String.raw`Minimum Amount due[^\n]*\n\D*?${M}`, text)[1]), total, prev, credits, debits: buys + cash, lines };
  },
};

function check(issuer: Layout, s: Sheet): Read {
  const plus = s.lines.reduce((n, l) => n + Math.max(0, l[2]), 0), minus = s.lines.reduce((n, l) => n + Math.max(0, -l[2]), 0);
  const rounded = s.total - (s.prev + s.debits - s.credits);
  const sum = rounded === 0 || (issuer === "hdfc" && Math.abs(rounded) <= 50 && s.total % 100 === 0);
  return { ...s, issuer, rounded, proved: sum && plus === s.debits && minus === s.credits };
}

const PRODUCTS: [Layout, RegExp, string][] = [
  ["axis", /flipkart/i, "Flipkart Axis"], ["axis", /samsung/i, "Samsung Axis"], ["axis", /airtel/i, "Airtel Axis"], ["axis", /my ?zone/i, "My Zone"], ["axis", /magnus/i, "Magnus"], ["axis", /\batlas\b/i, "Atlas"], ["axis", /\bneo\b/i, "Neo"],
  ["icici", /amazon pay icici/i, "Amazon Pay"], ["icici", /\bcoral\b/i, "Coral"], ["icici", /rubyx/i, "Rubyx"], ["icici", /sapphiro/i, "Sapphiro"], ["icici", /emeralde/i, "Emeralde"],
  ["idfc", /FIRST (Wealth|Select|Classic|Millennia|Power\+?|SWYP|WOW!?|Mayura|Ashva)\b/, ""], ["hdfc", /\b(Millennia|Regalia(?: Gold)?|Diners Club(?: Black| Privilege)?|MoneyBack\+?|Infinia|Swiggy|Tata Neu(?: Infinity| Plus)?|Pixel(?: Play| Go)?)\b(?=[^\n]*Credit Card)/, ""],
];
/** Which bank's layout this is and what it says. null when no layout fits. */
export function readSheet(text: string): Read | null {
  let best: Read | null = null;
  for (const issuer of Object.keys(READ) as Layout[]) {
    try {
      const r = check(issuer, READ[issuer](text));
      // Its name, from the part above the entries only: a shop on the statement may be called the same.
      const head = text.slice(0, Math.max(0, r.lines.length ? text.search(/^\d\d[/ ]\w{2,3}[/ ]\d{2,4}[ |]/m) : 1500));
      const p = PRODUCTS.find(([i, re]) => i === issuer && re.test(head));
      if (p) r.product = p[2] || head.match(p[1])![1];
      if (r.proved) return r;
      best ||= r;
    } catch {}
  }
  return best;
}

/** Total, minimum and due date by their printed names alone, for a bank without a layout. It only fills the form a
 *  person then checks. An amount or date printed two ways is left out. */
export function glance(text: string): { total?: number; min?: number; due?: string; last4?: string } {
  const t = text.replace(/\s+/g, " "), cur = String.raw`(?:rs\.?|inr|₹)?\s*`, date = String.raw`(\d{1,2}[/. -](?:\d{1,2}|[A-Za-z]{3,9})[/., -]+\d{2,4}|[A-Za-z]{3,9} \d{1,2}, \d{4})`;
  const only = <X>(re: string, f: (s: string) => X | undefined) => { const v = new Set([...t.matchAll(new RegExp(re, "gi"))].map((m) => f(m[1])).filter((x) => x !== undefined)); return v.size === 1 ? [...v][0] : undefined; };
  const amount = (s: string) => { try { return paise(s); } catch { return undefined; } };
  return {
    total: only(String.raw`\btotal (?:amount|payment|amt\.?)? ?(?:due|outstanding)\b ?[:(₹\w.)]{0,8} ?${cur}${M}`, amount),
    min: only(String.raw`\bminimum (?:amount|payment|amt\.?)? ?due\b ?[:(₹\w.)]{0,8} ?${cur}${M}`, amount),
    due: only(String.raw`\b(?:payment )?due date\b ?:? ?${date}`, readDay),
    last4: only(String.raw`(?:\d{4}|\d{2}[X*]{2}|[X*]{4})[ -]?[X*]{4}[ -]?[X*]{4}[ -]?(\d{4})\b`, (s) => s),
  };
}

/** What banks lock a statement with, as their own mails describe it: four letters of the name with the birth date or
 *  the card's last digits, or the birth date (with the last digits). */
export function passwords(names: string[], births: string[], last4s: string[]): string[] {
  const heads = [...new Set(names.flatMap((n) => {
    const w = n.replace(/^\s*(mr|mrs|ms|dr)\.?\s+/i, "").replace(/[^A-Za-z ]/g, "").split(/\s+/).filter(Boolean);
    return [w.join("").slice(0, 4), w[0]?.slice(0, 4), w[w.length - 1]?.slice(0, 4)].filter((x): x is string => !!x).map((x) => x.toLowerCase());
  }))];
  const days = [...new Set(births.filter((b) => /^\d{4}-\d{2}-\d{2}$/.test(b)))].map((b) => { const [y, m, d] = b.split("-"); return [d + m, d + m + y, d + m + y.slice(2), y]; });
  const four = [...new Set(last4s.filter((x) => /^\d{4}$/.test(x)))];
  const out = heads.flatMap((h) => [...days.flat(), ...four].flatMap((e) => [h, h.toUpperCase(), h[0].toUpperCase() + h.slice(1)].map((x) => x + e)));
  return [...new Set([...out, ...days.flat(), ...days.flatMap((d) => four.map((x) => d[1] + x))])].slice(0, 400);
}
