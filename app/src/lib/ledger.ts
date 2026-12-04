// A real ledger (khata / bahi) for one page, the way an accountant keeps it:
// Date · Particulars · Dr (money into this page / given to this person) · Cr (money out / got from them)
// · running Balance marked Dr or Cr. Opening balance brought forward (b/f) from before the period, closing
// carried forward (c/f), period totals. For a person, a Dr balance means they owe you ("lena"),
// Cr means you owe them ("dena"). Pure and tested; the screen and the PDF statement only draw it.
import { BALANCE_FIX, type Account, type Txn } from "./money";
import { deltaFor, touches } from "./postings";

export type Period = { id: string; label: string; from?: string; to?: string };
export type LedgerRow = { id: string; date: string; particulars: string; dr: number; cr: number; balance: number; txn: Txn };
export type Ledger = { opening: number; rows: LedgerRow[]; dr: number; cr: number; closing: number };

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Periods: this month, last month, this financial year (April to March, as in India), all. */
export function periods(day: string): Period[] {
  const [y, m] = day.split("-").map(Number);
  const mm = (n: number) => String(n).padStart(2, "0");
  const last = (yy: number, mo: number) => new Date(yy, mo, 0).getDate();
  const ly = m === 1 ? y - 1 : y, lm = m === 1 ? 12 : m - 1;
  const fy = m >= 4 ? y : y - 1;
  return [
    { id: "month", label: "This month", from: `${y}-${mm(m)}-01`, to: `${y}-${mm(m)}-${last(y, m)}` },
    { id: "last", label: "Last month", from: `${ly}-${mm(lm)}-01`, to: `${ly}-${mm(lm)}-${last(ly, lm)}` },
    { id: "fy", label: `FY ${String(fy).slice(2)}-${String(fy + 1).slice(2)}`, from: `${fy}-04-01`, to: `${fy + 1}-03-31` },
    { id: "all", label: "All" },
  ];
}

/** Dr / Cr suffix for a balance: positive is Dr. */
export const side = (n: number) => (n > 0 ? "Dr" : n < 0 ? "Cr" : "");

export function ledger(account: Account, txns: Txn[], accounts: Account[], from?: string, to?: string): Ledger {
  const id = account.id;
  const name = (x?: string) => accounts.find((a) => a.id === x)?.name || "—";
  const mine = txns
    .filter((t) => touches(t, id))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time || "").localeCompare(b.time || "") || (a.createdAt || 0) - (b.createdAt || 0));
  const od = account.openingDate;
  const openInPeriod = !!account.opening && !!od && (!from || od >= from) && (!to || od <= to);
  const openingBase = openInPeriod || (od && to && od > to) ? 0 : Number(account.opening) || 0;
  let opening = openingBase;
  for (const t of mine) if (from && t.date < from) opening += deltaFor(t, id);
  let bal = r2(opening);
  // An opening balance that starts inside the period shows as its own first row.
  const rows: LedgerRow[] = [];
  if (openInPeriod) {
    const o = Number(account.opening);
    bal = r2(bal + o);
    rows.push({ id: "opening", date: od!, particulars: "Opening balance", dr: o > 0 ? o : 0, cr: o < 0 ? -o : 0, balance: bal, txn: { id: "opening", kind: "income", amount: Math.abs(o), date: od! } });
  }
  for (const t of mine) {
    if ((from && t.date < from) || (to && t.date > to)) continue;
    const delta = deltaFor(t, id);
    if (!delta) continue;
    const isDr = delta > 0;
    const amt = Math.abs(delta);
    const other = isDr ? t.from : t.to;
    const split = !!t.splits?.length;
    const what = t.category === BALANCE_FIX ? "Balance fix"
      : split && t.from && t.from !== id ? `Share of ${t.category || "split"} · paid by ${name(t.from)}`
      : split && t.to && t.to !== id ? `Share of ${t.category || "split"} · into ${name(t.to)}`
      : split ? `Split ${t.category || ""}`.trim()
      : t.kind === "transfer" ? (isDr ? `By ${name(other)}` : `To ${name(other)}`)
      : t.kind === "income" ? `By ${t.category || "Income"}`
      : `To ${t.category || "Expense"}`;
    bal = r2(bal + delta);
    rows.push({ id: t.id, date: t.date, particulars: t.note && t.note !== t.category ? `${what} · ${t.note}` : what, dr: isDr ? amt : 0, cr: isDr ? 0 : amt, balance: bal, txn: t });
  }
  const dr = r2(rows.reduce((s, x) => s + x.dr, 0));
  const cr = r2(rows.reduce((s, x) => s + x.cr, 0));
  return { opening: r2(opening), rows, dr, cr, closing: bal };
}

/** What the balance means in plain words for this kind of page. */
export function meaning(account: Account, n: number) {
  const party = account.kind === "person" || account.kind === "business";
  if (!n) return "Settled";
  if (party) return n > 0 ? "They owe you" : "You owe them";
  if (account.kind === "card" || account.kind === "loan") return n < 0 ? "You owe" : "In credit";
  return n > 0 ? "Balance" : "Overdrawn";
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** A printable statement (HTML for the phone's PDF printer). */
export function statementHtml(account: Account, l: Ledger, period: string, fmt: (n: number) => string, made: string) {
  const d = (s: string) => s.split("-").reverse().join("-");
  const amt = (n: number) => (n ? fmt(n) : "");
  const bal = (n: number) => `${fmt(Math.abs(n))} ${side(n)}`;
  const rows = l.rows.map((r) => `<tr><td>${d(r.date)}</td><td>${esc(r.particulars)}</td><td class=n>${amt(r.dr)}</td><td class=n>${amt(r.cr)}</td><td class=n>${bal(r.balance)}</td></tr>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:-apple-system,Roboto,sans-serif;color:#111;padding:28px}h1{font-size:22px;margin:0}p{color:#555;margin:4px 0 18px}
table{width:100%;border-collapse:collapse;font-size:12px}th,td{padding:7px 6px;border-bottom:1px solid #e3e3e3;text-align:left}
th{background:#f4efe3;font-weight:600}.n{text-align:right;font-variant-numeric:tabular-nums}tfoot td{font-weight:700;border-top:2px solid #111}
.bf td{color:#555;font-style:italic}small{color:#888}
</style></head><body><h1>${esc(account.name)} · Ledger</h1><p>${esc(period)} · ${esc(meaning(account, l.closing))}: ${bal(l.closing)}</p>
<table><thead><tr><th>Date</th><th>Particulars</th><th class=n>Dr</th><th class=n>Cr</th><th class=n>Balance</th></tr></thead><tbody>
<tr class=bf><td></td><td>Balance b/f</td><td></td><td></td><td class=n>${bal(l.opening)}</td></tr>${rows}</tbody>
<tfoot><tr><td></td><td>Total</td><td class=n>${fmt(l.dr)}</td><td class=n>${fmt(l.cr)}</td><td class=n>${bal(l.closing)}</td></tr></tfoot></table>
<p><small>Balance c/f ${bal(l.closing)} · Made with Kozu on ${esc(made)}</small></p></body></html>`;
}
