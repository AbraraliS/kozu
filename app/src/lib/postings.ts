// Double-entry underneath the diary. Every entry is a set of postings that add up to zero: positive is Dr
// (money into a page, or spent on a category), negative is Cr (money out of a page, or earned in a category).
// Plain entries keep their simple shape (amount, from, to, category); a split entry adds `splits`, so one
// payment can be part my spending and part money others owe me ("dinner 1200: me 400, Rahul 400, Amit 400").
// Old entries need no change: without splits they make the same two postings they always meant.
// Modelled on plain-text accounting (Beancount, hledger), written here because those are GPL and server-side.
import type { Account, Txn } from "./money";

/** One part of a split entry: a page (person, place) or a category, and its share. */
export type Split = { acct?: string; category?: string; amount: number; note?: string };
/** Where a posting lands: a page, a spending or income category, or opening balances (equity). */
export type Posting = { key: string; amount: number };

export const accKey = (id: string) => `acc:${id}`;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** The postings of one entry. They always sum to zero. */
export function postingsOf(t: Pick<Txn, "kind" | "amount" | "from" | "to" | "category"> & { splits?: Split[]; toAmount?: number }): Posting[] {
  const amt = Number(t.amount) || 0;
  const parts = (t.splits || []).filter((s) => (Number(s.amount) || 0) > 0);
  if (t.kind === "transfer") {
    // Between pages in different currencies `toAmount` is what arrived (these two postings are then in two currencies).
    const got = Number(t.toAmount) > 0 ? Number(t.toAmount) : amt;
    if (!parts.length) return [...(t.from ? [{ key: accKey(t.from), amount: -amt }] : []), ...(t.to ? [{ key: accKey(t.to), amount: got }] : [])];
    // Moved from one page to several (or several to one).
    const out: Posting[] = [];
    if (t.from) out.push({ key: accKey(t.from), amount: -amt });
    for (const s of parts) if (s.acct) out.push({ key: accKey(s.acct), amount: s.amount });
    return balanceOff(out, t.to ? accKey(t.to) : "");
  }
  if (t.kind === "expense") {
    const out: Posting[] = t.from ? [{ key: accKey(t.from), amount: -amt }] : [];
    if (!parts.length) return [...out, { key: `exp:${t.category || "Other"}`, amount: amt }];
    for (const s of parts) out.push({ key: s.acct ? accKey(s.acct) : `exp:${s.category || t.category || "Other"}`, amount: s.amount });
    return balanceOff(out, `exp:${t.category || "Other"}`);
  }
  // income
  const out: Posting[] = t.to ? [{ key: accKey(t.to), amount: amt }] : [];
  if (!parts.length) return [...out, { key: `inc:${t.category || "Other"}`, amount: -amt }];
  for (const s of parts) out.push({ key: s.acct ? accKey(s.acct) : `inc:${s.category || t.category || "Other"}`, amount: -s.amount });
  return balanceOff(out, `inc:${t.category || "Other"}`);
}

/** Whatever the parts leave unassigned goes to `rest` (my share), so the entry always balances. */
function balanceOff(list: Posting[], rest: string): Posting[] {
  const left = r2(-list.reduce((s, p) => s + p.amount, 0));
  if (left && rest) list.push({ key: rest, amount: left });
  return list;
}

/** How much one entry changes one page (positive: into it / they owe more). */
export const deltaFor = (t: Txn, accountId: string) => r2(postingsOf(t).filter((p) => p.key === accKey(accountId)).reduce((s, p) => s + p.amount, 0));
/** True when the entry touches the page at all. */
export const touches = (t: Txn, accountId: string) => t.from === accountId || t.to === accountId || !!(t as any).splits?.some((s: Split) => s.acct === accountId);
/** My own spending in an entry, by category (a split leaves out what others owe). */
export const spendParts = (t: Txn) => postingsOf(t).filter((p) => p.key.startsWith("exp:")).map((p) => ({ category: p.key.slice(4), amount: p.amount }));
/** Income in an entry, by category. */
export const incomeParts = (t: Txn) => postingsOf(t).filter((p) => p.key.startsWith("inc:")).map((p) => ({ category: p.key.slice(4), amount: -p.amount }));
export const spentIn = (t: Txn) => r2(spendParts(t).reduce((s, p) => s + p.amount, 0));

export type TrialRow = { key: string; name: string; dr: number; cr: number };
/** Trial balance: every page, category and opening equity with its Dr or Cr total. Dr always equals Cr. */
export function trialBalance(accounts: Account[], txns: Txn[], to?: string) {
  const sum = new Map<string, number>();
  const add = (k: string, v: number) => sum.set(k, r2((sum.get(k) || 0) + v));
  for (const a of accounts) {
    const o = Number(a.opening) || 0;
    if (!o || (to && a.openingDate && a.openingDate > to)) continue;
    add(accKey(a.id), o);
    add("eq:opening", -o);
  }
  for (const t of txns) {
    if (to && t.date > to) continue;
    for (const p of postingsOf(t as any)) add(p.key, p.amount);
  }
  const name = (k: string) => k === "eq:opening" ? "Opening balances" : k.startsWith("acc:") ? accounts.find((a) => accKey(a.id) === k)?.name || "Deleted page" : k.slice(4);
  const rows: TrialRow[] = [...sum].filter(([, v]) => v).map(([k, v]) => ({ key: k, name: name(k), dr: v > 0 ? v : 0, cr: v < 0 ? -v : 0 }))
    .sort((a, b) => order(a.key) - order(b.key) || a.name.localeCompare(b.name));
  const dr = r2(rows.reduce((s, r) => s + r.dr, 0));
  const cr = r2(rows.reduce((s, r) => s + r.cr, 0));
  return { rows, dr, cr, balanced: Math.abs(dr - cr) < 0.01 };
}
const order = (k: string) => (k.startsWith("acc:") ? 0 : k.startsWith("inc:") ? 1 : k.startsWith("exp:") ? 2 : 3);

/** Since when a person has owed (or been owed) the open balance: older dues are cleared first (FIFO). */
export function oldestOpen(accountId: string, opening: number, openingDate: string | undefined, txns: Txn[]): string | null {
  const moves: { date: string; v: number }[] = [];
  if (opening) moves.push({ date: openingDate || "0000-00-00", v: opening });
  for (const t of txns) { const v = deltaFor(t, accountId); if (v) moves.push({ date: t.date, v }); }
  moves.sort((a, b) => a.date.localeCompare(b.date));
  const total = r2(moves.reduce((s, m) => s + m.v, 0));
  if (!total) return null;
  const sign = Math.sign(total);
  // Walk from the newest back: the newest dues of the open side make up the balance; the oldest of those is the answer.
  let need = Math.abs(total);
  for (let i = moves.length - 1; i >= 0; i--) {
    const m = moves[i];
    if (Math.sign(m.v) !== sign) continue;
    need = r2(need - Math.abs(m.v));
    if (need <= 0) return m.date;
  }
  return moves.find((m) => Math.sign(m.v) === sign)?.date || null;
}
