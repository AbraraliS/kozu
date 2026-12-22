// One search across the whole app: pages (with balances), entries, cards and passwords, notes, investments.
// Every word must match somewhere (any order, any case); a number also finds entries of that amount.
// Secret values (card numbers, passwords, CVV) are never searched or shown, only names.
import { kindOf, type Account, type Txn } from "./money";

export type SearchData = {
  accounts: Account[];
  txns: Txn[];
  cards: Record<string, any>[];
  notes: { id: string; title?: string; folder?: string; locked?: boolean; blocks?: { k?: string; text?: string; ocr?: string }[]; archived?: boolean }[];
  holdings: { id: string; name: string; where?: string; asset?: string }[];
  ipos?: { id: string; name: string; note?: string; apps: { name: string; broker?: string }[] }[];
  /** Diary days (plain-text copy of the words and moments). */
  diary?: { id: string; date: string; text?: string }[];
  cardLabel: (c: Record<string, any>) => string;
};

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
const words = (q: string) => norm(q).split(/\s+/).filter(Boolean);
/** Does every word of the query appear in the text? */
export const matches = (text: string, w: string[]) => {
  const t = norm(text);
  return w.length > 0 && w.every((x) => t.includes(x));
};

export function searchAll(d: SearchData, q: string, limit = 60) {
  const w = words(q.replace(/[₹$€£¥,]/g, " "));
  const empty = { pages: [] as Account[], entries: [] as Txn[], cards: [] as Record<string, any>[], notes: [] as SearchData["notes"], holdings: [] as SearchData["holdings"], ipos: [] as NonNullable<SearchData["ipos"]>, diary: [] as NonNullable<SearchData["diary"]>, total: 0 };
  if (!w.length) return empty;
  const amount = /^\d+(\.\d+)?$/.test(q.replace(/[₹$€£¥,\s]/g, "")) ? Number(q.replace(/[₹$€£¥,\s]/g, "")) : null;
  const name = new Map(d.accounts.map((a) => [a.id, a.name]));

  const pages = d.accounts.filter((a) => matches([a.name, a.aliases, a.holder, a.last4, kindOf(a.kind).label].filter(Boolean).join(" "), w));
  const entries: Txn[] = [];
  for (const t of d.txns) {
    if (entries.length >= limit) break;
    const hay = [t.note, t.category, name.get(t.from || ""), name.get(t.to || ""), ...(t.splits || []).map((s) => name.get(s.acct || "")), t.kind === "expense" ? "spent" : t.kind === "income" ? "got" : "moved"].filter(Boolean).join(" ");
    if ((amount != null && Math.abs(t.amount - amount) < 0.005) || matches(hay, w)) entries.push(t);
  }
  const cards = d.cards.filter((c) => matches([d.cardLabel(c), c.bank, c.title, c.store, c.holder, c.name, c.website, c.username, c.last4, c.owner].filter((x) => typeof x === "string").join(" "), w));
  const notes = d.notes.filter((n) => !n.archived && matches([n.title, n.folder, ...(n.locked ? [] : (n.blocks || []).flatMap((b) => [b.k === "p" ? b.ocr : b.text]))].filter(Boolean).join(" "), w));
  const holdings = d.holdings.filter((h) => matches([h.name, h.where, h.asset].filter(Boolean).join(" "), w));
  const ipos = (d.ipos || []).filter((i) => matches(["ipo", i.name, i.note, ...i.apps.flatMap((a) => [a.name, a.broker])].filter(Boolean).join(" "), w));
  const diary = (d.diary || []).filter((x) => matches(`${x.date} ${x.text || ""}`, w)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit);
  return { pages, entries, cards, notes, holdings, ipos, diary, total: ipos.length + pages.length + entries.length + cards.length + notes.length + holdings.length + diary.length };
}
