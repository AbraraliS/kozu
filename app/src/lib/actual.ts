// Features ported from Actual Budget (MIT, github.com/actualbudget/actual), written fresh for Kozu's ledger:
// move money between budget categories, #tags on entries, even split remainders, bank statement (CSV) import with
// duplicate detection, and for khata pages the age of open debt and simple interest. Pure, so it is tested
// (tests/actual.test.ts). Amounts are rupees with paise; every sum is kept exact to the paisa.
import type { Txn } from "./money";
import { deltaFor } from "./postings";

const r2 = (n: number) => Math.round(n * 100) / 100;
const paise = (n: number) => Math.round(n * 100);

// ---------- Budget: move money between categories ----------
/** Move `amount` of this month's target from one category to another (Actual's "transfer to category"). The total
 *  stays the same to the paisa. `left` is what the giving category still has; you cannot move more than that. */
export function moveBudget(plan: Record<string, number>, from: string, to: string, amount: number, left?: number) {
  const a = r2(amount);
  if (!(a > 0)) throw new Error("Enter an amount.");
  if (from === to) throw new Error("Pick two different categories.");
  if (!(from in plan)) throw new Error(`${from} has no budget this month.`);
  if (left != null && a > r2(left) + 1e-9) throw new Error(`${from} has only ${r2(Math.max(0, left))} left.`);
  return { ...plan, [from]: r2(plan[from] - a), [to]: r2((plan[to] || 0) + a) };
}

// ---------- Tags ----------
const TAG_RE = /(^|[\s(,;])#([\p{L}\p{N}_-]{1,32})/gu;
/** #tags in an entry's note ("petrol #trip #goa"), lower-cased, each once, in order. */
export function transactionTags(note?: string) {
  const out: string[] = [];
  for (const m of String(note || "").matchAll(TAG_RE)) {
    const t = m[2].toLowerCase();
    if (!out.includes(t)) out.push(t);
  }
  return out;
}
/** Spending per tag in a month (or all time without `month`), biggest first. A split entry counts once per tag. */
export function tagTotals(txns: Txn[], month?: string) {
  const sum = new Map<string, { spent: number; count: number }>();
  for (const t of txns) {
    if (t.kind !== "expense" || (month && !t.date.startsWith(month))) continue;
    for (const tag of transactionTags(t.note)) {
      const s = sum.get(tag) || { spent: 0, count: 0 };
      s.spent = r2(s.spent + t.amount);
      s.count++;
      sum.set(tag, s);
    }
  }
  return [...sum].map(([tag, v]) => ({ tag, ...v })).sort((a, b) => b.spent - a.spent || a.tag.localeCompare(b.tag));
}
/** Rename a tag in a note, leaving other words alone. */
export function renameTag(note: string, from: string, to: string) {
  const clean = to.replace(/^#/, "").replace(/[^\p{L}\p{N}_-]/gu, "");
  return note.replace(TAG_RE, (all, pre, tag) => (tag.toLowerCase() === from.toLowerCase() ? `${pre}#${clean}` : all));
}

// ---------- Splits ----------
/** Share `total` by weights (equal when none), in paise, so the parts add up exactly: leftover paise go to the
 *  largest shares first (Actual's "distribute remainder"). */
export function distributeRemainder(total: number, weights: number[]) {
  const n = weights.length;
  if (!n) return [];
  const w = weights.some((x) => x > 0) ? weights.map((x) => Math.max(0, x)) : weights.map(() => 1);
  const W = w.reduce((s, x) => s + x, 0);
  const T = paise(total);
  const raw = w.map((x) => (T * x) / W);
  const base = raw.map((x) => Math.floor(x));
  let left = T - base.reduce((s, x) => s + x, 0);
  const order = raw.map((x, i) => ({ i, frac: x - Math.floor(x), w: w[i] })).sort((a, b) => b.frac - a.frac || b.w - a.w || a.i - b.i);
  for (const o of order) {
    if (left <= 0) break;
    base[o.i]++;
    left--;
  }
  return base.map((p) => p / 100);
}

// ---------- Bank statement (CSV) import ----------
/** RFC 4180 CSV: quoted fields, doubled quotes, commas and line breaks inside quotes; also ; or tab separated. */
export function parseCsv(text: string): string[][] {
  const src = String(text || "").replace(/^﻿/, "");
  const first = src.split(/\r?\n/, 1)[0] || "";
  const sep = [",", ";", "\t"].map((c) => [c, first.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim())) rows.push(row.map((c) => c.trim()));
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row.map((c) => c.trim()));
  return rows;
}

export type CsvMap = { date: number; note: number; /** Balance after each row, when the bank gives it. */ balance?: number; amount?: number; debit?: number; credit?: number; dayFirst: boolean };
// Short words (dr, cr) must be whole words: "description" is not a credit column.
const has = (h: string, ...w: string[]) => w.some((x) => (x.length <= 2 ? new RegExp(`(^|[^a-z])${x}([^a-z]|$)`).test(h) : h.includes(x)));
/** Guess which columns hold the date, the description and the money, from the header row (Indian bank exports:
 *  "Txn Date", "Narration", "Withdrawal Amt.", "Deposit Amt.", or a single signed "Amount"). */
export function guessCsvMap(header: string[], sample: string[][] = []): CsvMap | null {
  const h = header.map((x) => x.toLowerCase());
  const find = (pred: (s: string) => boolean) => h.findIndex(pred);
  const date = find((s) => has(s, "date") && !has(s, "value date")) >= 0 ? find((s) => has(s, "date") && !has(s, "value date")) : find((s) => has(s, "date"));
  const note = find((s) => has(s, "narration", "description", "particular", "details", "remark", "payee", "memo"));
  const debit = find((s) => has(s, "withdrawal", "debit", "dr", "paid out", "spent") && !has(s, "credit"));
  const credit = find((s) => has(s, "deposit", "credit", "cr", "paid in", "received") && !has(s, "debit"));
  const amount = find((s) => s === "amount" || has(s, "amount (inr)", "amount(inr)", "txn amount", "transaction amount"));
  if (date < 0 || (debit < 0 && credit < 0 && amount < 0)) return null;
  // Day-first unless a sample date can only be month-first (13+ in the second place).
  const dayFirst = !sample.some((r) => { const m = /^(\d{1,2})[/.-](\d{1,2})[/.-]/.exec(r[date] || ""); return !!m && Number(m[2]) > 12; });
  const balance = find((s) => has(s, "balance"));
  return { date, note: note >= 0 ? note : -1, ...(balance >= 0 ? { balance } : {}), ...(debit >= 0 || credit >= 0 ? { debit: debit >= 0 ? debit : undefined, credit: credit >= 0 ? credit : undefined } : { amount }), dayFirst };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** 2026-12-05, 05/12/2026, 05-12-26, 5 Dec 2026, 05-Dec-2026 -> 2026-12-05 (null if not a date). */
export function csvDate(s: string, dayFirst = true): string | null {
  const t = String(s || "").trim();
  let y: number, m: number, d: number;
  let x = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  if (x) [y, m, d] = [Number(x[1]), Number(x[2]), Number(x[3])];
  else if ((x = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(t))) {
    const a = Number(x[1]), b = Number(x[2]);
    [d, m] = dayFirst ? [a, b] : [b, a];
    y = Number(x[3]) < 100 ? 2000 + Number(x[3]) : Number(x[3]);
  } else if ((x = /^(\d{1,2})[\s-]([A-Za-z]{3})[A-Za-z]*[\s-,]+(\d{2,4})/.exec(t))) {
    d = Number(x[1]); m = MONTHS.indexOf(x[2].toLowerCase()) + 1; y = Number(x[3]) < 100 ? 2000 + Number(x[3]) : Number(x[3]);
  } else return null;
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y > 1990 && y < 2200)) return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getMonth() !== m - 1) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
/** "1,23,456.78", "(500.00)", "-500", "500 Dr", "₹ 500" -> signed number (Dr/brackets negative). */
export function csvAmount(s: string): number | null {
  const t = String(s || "").trim();
  if (!t || t === "-") return null;
  const neg = /^\(.*\)$/.test(t) || /-\s*[\d₹]/.test(t) || /\bdr\.?$/i.test(t);
  // "120,5" / "1.234,56": a decimal comma (European exports); "1,20,000.00" keeps commas as grouping.
  const dec = /,\d{1,2}(\s*(dr|cr)\.?)?$/i.test(t) && !/\.\d{1,2}(\s|$)/.test(t);
  const n = Number((dec ? t.replace(/\./g, "").replace(",", ".") : t).replace(/[^\d.]/g, ""));
  if (!Number.isFinite(n) || !/\d/.test(t)) return null;
  return r2(neg ? -n : n);
}

export type StatementRow = { date: string; amount: number; kind: "expense" | "income"; note: string; line: number; balance?: number };
/** Rows of a statement as entries for one account: money out is spending, money in is income. Bad rows are
 *  skipped and counted. */
export function statementRows(rows: string[][], map: CsvMap) {
  const out: StatementRow[] = [];
  let skipped = 0;
  rows.forEach((r, i) => {
    const date = csvDate(r[map.date], map.dayFirst);
    let signed: number | null = null;
    if (map.amount != null) signed = csvAmount(r[map.amount]);
    else {
      const dr = map.debit != null ? csvAmount(r[map.debit]) : null;
      const cr = map.credit != null ? csvAmount(r[map.credit]) : null;
      if (dr && Math.abs(dr) > 0) signed = -Math.abs(dr);
      else if (cr && Math.abs(cr) > 0) signed = Math.abs(cr);
    }
    if (!date || !signed) { skipped++; return; }
    out.push({ date, amount: Math.abs(signed), kind: signed < 0 ? "expense" : "income", note: (map.note >= 0 ? r[map.note] : "").replace(/\s+/g, " ").slice(0, 140), ...(map.balance != null && csvAmount(r[map.balance]) != null ? { balance: csvAmount(r[map.balance])! } : {}), line: i + 2 });
  });
  return { rows: out, skipped };
}

const words = (s?: string) => new Set(String(s || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));
/** Statement rows matched to entries of this account (same amount and direction, within `days`, the most alike note
 *  first). Each entry matches one row at most. Returns line number -> entry id. */
export function matchStatement(rows: StatementRow[], txns: Txn[], accountId: string, days = 1) {
  const near = (a: string, b: string) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) <= days * 86_400_000 + 3_600_000;
  const pool = txns.map((t) => ({ t, d: deltaFor(t, accountId) })).filter((x) => x.d !== 0);
  const used = new Set<string>();
  const out = new Map<number, string>();
  for (const r of rows) {
    const want = r.kind === "expense" ? -r.amount : r.amount;
    const cand = pool.filter(({ t, d }) => !used.has(t.id) && Math.abs(d - want) < 0.005 && near(t.date, r.date)).map((x) => x.t);
    if (!cand.length) continue;
    const w = words(r.note);
    const like = (t: Txn) => [...words(t.note)].filter((x) => w.has(x)).length;
    const far = (t: Txn) => Math.abs(new Date(t.date).getTime() - new Date(r.date).getTime());
    cand.sort((a, b) => like(b) - like(a) || far(a) - far(b));
    used.add(cand[0].id);
    out.set(r.line, cand[0].id);
  }
  return out;
}
/** Rows already in the book (from bank SMS, for example): their line numbers. */
export const duplicateLines = (rows: StatementRow[], txns: Txn[], accountId: string) => new Set(matchStatement(rows, txns, accountId).keys());

/** A bank statement held against one page: what matches, what only the bank has, what only Kozu has in those days
 *  (with a day's slack at both ends), and how the closing balances differ when the file has them. */
export function reconcile(rows: StatementRow[], txns: Txn[], accountId: string, opening = 0) {
  const match = matchStatement(rows, txns, accountId, 3);
  const found = new Set(match.values());
  const dates = rows.map((r) => r.date).sort();
  const from = dates[0], to = dates[dates.length - 1];
  const extra = txns.filter((t) => t.date >= from && t.date <= to && !found.has(t.id) && deltaFor(t, accountId) !== 0);
  // Banks list oldest first or newest first: the closing balance is on the last row of the last day either way.
  const newestFirst = rows.length > 1 && rows[0].date > rows[rows.length - 1].date;
  const last = (newestFirst ? rows : [...rows].reverse()).find((r) => r.date === to);
  const bank = last?.balance;
  const mine = r2(opening + txns.filter((t) => t.date <= to).reduce((s, t) => s + deltaFor(t, accountId), 0));
  return { from, to, matched: match.size, missing: rows.filter((r) => !match.has(r.line)), extra, bank, mine, diff: bank == null ? undefined : r2(bank - mine) };
}

// ---------- Khata: age of open debt, interest ----------
/** Open amounts on a person's or business's page, oldest first: each payment back settles the oldest advance
 *  (FIFO). `sign` +1 means they owe you. Returns what is still open, with the date each part was given. */
export function openItems(accountId: string, txns: Txn[], opening = 0, openingDate = "0000-00-00") {
  const moves = txns.map((t) => ({ date: t.date, d: deltaFor(t, accountId) })).filter((m) => m.d !== 0).sort((a, b) => a.date.localeCompare(b.date));
  if (opening) moves.unshift({ date: openingDate, d: opening });
  const open: { date: string; amount: number }[] = [];
  for (const m of moves) {
    let rest = paise(m.d);
    // A move against the open side settles oldest first; what remains opens on the other side.
    while (rest !== 0 && open.length && Math.sign(paise(open[0].amount)) !== Math.sign(rest)) {
      const o = paise(open[0].amount);
      if (Math.abs(o) <= Math.abs(rest)) { rest += o; open.shift(); }
      else { open[0].amount = (o + rest) / 100; rest = 0; }
    }
    if (rest !== 0) open.push({ date: m.date, amount: rest / 100 });
  }
  return open;
}
/** Open debt by age on `day`: 0-30, 31-60, 61-90 and 90+ days. Positive = they owe you. */
export function agingBuckets(open: { date: string; amount: number }[], day: string) {
  const b = [0, 0, 0, 0];
  const now = new Date(day).getTime();
  for (const o of open) {
    const age = Math.floor((now - new Date(o.date).getTime()) / 86_400_000);
    b[age <= 30 ? 0 : age <= 60 ? 1 : age <= 90 ? 2 : 3] += paise(o.amount);
  }
  return { "0-30": b[0] / 100, "31-60": b[1] / 100, "61-90": b[2] / 100, "90+": b[3] / 100, oldestDays: open.length ? Math.floor((now - new Date(open[0].date).getTime()) / 86_400_000) : 0 };
}
/** Simple interest on what is open, day by day (actual/365), from each part's date to `day`. Only a preview:
 *  nothing is booked until you choose to. */
export function simpleInterest(open: { date: string; amount: number }[], ratePct: number, day: string) {
  const now = new Date(day).getTime();
  let total = 0;
  for (const o of open) {
    const days = Math.max(0, Math.floor((now - new Date(o.date).getTime()) / 86_400_000));
    total += (o.amount * ratePct * days) / 36500;
  }
  return r2(total);
}
