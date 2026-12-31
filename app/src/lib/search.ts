// One search across the whole app: pages (with balances), entries, cards and passwords, notes, investments.
// Every word must match somewhere (any order, any case, Hindi or Gujarati writing too); a number also finds entries of
// that amount, "over 500" and "100-300" a range, "yesterday", "last month", "dec 2026" or "4 dec" the days.
// When nothing matches, one wrong letter per word is forgiven. Names that start with the words come first.
// Secret values (card numbers, passwords, CVV) are never searched or shown, only names.
import { hasIndic, toLatin } from "./indic";
import { addDays, kindOf, type Account, type Txn } from "./money";

export type SearchData = {
  accounts: Account[];
  txns: Txn[];
  cards: Record<string, any>[];
  notes: { id: string; title?: string; folder?: string; locked?: boolean; blocks?: { k?: string; text?: string; ocr?: string }[]; archived?: boolean }[];
  holdings: { id: string; name: string; where?: string; asset?: string }[];
  ipos?: { id: string; name: string; note?: string; apps: { name: string; broker?: string }[] }[];
  /** Diary days (plain-text copy of the words and moments). */
  diary?: { id: string; date: string; text?: string }[];
  /** What went on the cards, from their statements (lib/cardspends); amounts in paise. */
  spends?: { id: string; day: string; name: string; cat?: string; a: number; bank: string; last4: string }[];
  cardLabel: (c: Record<string, any>) => string;
};

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
/** Does every word of the query appear in the text? */
export const matches = (text: string, w: string[]) => {
  const t = norm(text);
  return w.length > 0 && w.every((x) => t.includes(x));
};

/** One letter wrong, missing, extra or swapped. */
function near(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  const x = a.slice(i, a.length - j), y = b.slice(i, b.length - j);
  return (x.length <= 1 && y.length <= 1) || (x.length === 2 && y.length === 2 && x[0] === y[1] && x[1] === y[0]);
}
/** Like `matches`, but a word of four letters or more may have one letter wrong (also at the start of a longer word). */
export const almost = (text: string, w: string[]) => {
  const t = norm(text), parts = t.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return w.length > 0 && w.every((x) => t.includes(x) || (x.length >= 4 && !/\d/.test(x) && parts.some((p) => near(x, p) || (p.length > x.length && near(x, p.slice(0, x.length))))));
};

const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const two = (n: number) => String(n).padStart(2, "0");
const monthEnd = (y: number, m: number) => `${y}-${two(m)}-${two(new Date(y, m, 0).getDate())}`;
export type Asked = { words: string[]; min?: number; max?: number; from?: string; to?: string };

/** What the typed words ask for: days and amounts taken out, the rest are words. */
export function readQuery(q: string, now: string): Asked {
  const [ny, nm] = now.split("-").map(Number);
  const out: Asked = { words: [] };
  let s = ` ${norm(hasIndic(q) ? toLatin(q) : q).replace(/[₹$€£¥,]/g, "").replace(/\s+/g, " ").trim()} `;
  const take = (re: RegExp, f: (m: RegExpMatchArray) => void) => { const m = s.match(re); if (m) { f(m); s = s.replace(m[0], " "); } };
  const span = (from: string, to: string) => { out.from = from; out.to = to; };
  const month = (y: number, m: number) => span(`${y}-${two(m)}-01`, monthEnd(y, m));
  take(/ (over|above|more than|under|below|less than|>|<) ?(\d+(?:\.\d+)?)(?= )/, (m) => { if (/over|above|more|>/.test(m[1])) out.min = Number(m[2]); else out.max = Number(m[2]); });
  take(/ (\d+(?:\.\d+)?) ?(?:-|to) ?(\d+(?:\.\d+)?)(?= )/, (m) => { out.min = Math.min(Number(m[1]), Number(m[2])); out.max = Math.max(Number(m[1]), Number(m[2])); });
  take(/ (\d{4})-(\d{2})-(\d{2})(?= )/, (m) => span(m[0].trim(), m[0].trim()));
  take(/ today(?= )/, () => span(now, now));
  take(/ yesterday(?= )/, () => span(addDays(now, -1), addDays(now, -1)));
  take(/ (this|last) (week|month|year)(?= )/, (m) => {
    const back = m[1] === "last" ? 1 : 0;
    if (m[2] === "year") return span(`${ny - back}-01-01`, `${ny - back}-12-31`);
    if (m[2] === "month") { const d = new Date(ny, nm - 1 - back, 1); return month(d.getFullYear(), d.getMonth() + 1); }
    const mon = addDays(now, -((new Date(`${now}T12:00:00`).getDay() + 6) % 7) - back * 7);
    span(mon, addDays(mon, 6));
  });
  // "4 dec", "dec 2026", "december". "may" and "mar" alone could be ordinary words, so those need a day or a year.
  if (!out.from) take(/ (?:(\d{1,2}) )?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?: (\d{4}))?(?= )/, (m) => {
    if (!m[1] && !m[3] && /^(may|mar)$/.test(m[2])) { out.words.push(m[2]); return; }
    const mo = MON.indexOf(m[2].slice(0, 3)) + 1;
    const y = m[3] ? Number(m[3]) : mo > nm ? ny - 1 : ny;
    const d = Number(m[1]);
    if (d >= 1 && d <= new Date(y, mo, 0).getDate()) { const k = `${y}-${two(mo)}-${two(d)}`; span(k, k); } else month(y, mo);
  });
  out.words.push(...s.split(" ").filter(Boolean));
  return out;
}

export function searchAll(d: SearchData, q: string, limit = 60, now = new Date().toLocaleDateString("en-CA")) {
  const a = readQuery(q, now);
  const first = run(d, a, limit, matches);
  return first.total || !a.words.some((w) => w.length >= 4) ? first : { ...run(d, a, limit, almost), loose: true };
}

function run(d: SearchData, { words: w, min, max, from, to }: Asked, limit: number, hit: typeof matches) {
  const empty = { pages: [] as Account[], entries: [] as Txn[], cards: [] as Record<string, any>[], notes: [] as SearchData["notes"], holdings: [] as SearchData["holdings"], ipos: [] as NonNullable<SearchData["ipos"]>, spends: [] as NonNullable<SearchData["spends"]>, diary: [] as NonNullable<SearchData["diary"]>, total: 0, spent: 0, loose: false };
  const money = min != null || max != null, dated = !!from;
  if (!w.length && !money && !dated) return empty;
  const amount = w.length === 1 && /^\d+(\.\d+)?$/.test(w[0]) ? Number(w[0]) : null;
  const name = new Map(d.accounts.map((a) => [a.id, a.name]));
  // Days and amounts narrow entries and the diary; other lists answer only plain words.
  const plain = !money && !dated;
  const rank = <T>(list: T[], title: (x: T) => string) => {
    const at = (x: T) => { const s = norm(title(x)); return s === w.join(" ") ? 0 : s.startsWith(w[0]) ? 1 : s.split(/\s+/).some((p) => p.startsWith(w[0])) ? 2 : 3; };
    return list.map((x, i) => ({ x, i, r: at(x) })).sort((p, n) => p.r - n.r || p.i - n.i).map((p) => p.x);
  };

  const pages = plain ? rank(d.accounts.filter((a) => hit([a.name, a.aliases, a.holder, a.last4, kindOf(a.kind).label].filter(Boolean).join(" "), w)), (a) => a.name) : [];
  const entries: Txn[] = [];
  let spent = 0;
  for (const t of d.txns) {
    if ((from && t.date < from) || (to && t.date > to) || (min != null && t.amount < min) || (max != null && t.amount > max)) continue;
    const hay = [t.note, t.category, name.get(t.from || ""), name.get(t.to || ""), ...(t.splits || []).map((s) => name.get(s.acct || "")), t.kind === "expense" ? "spent" : t.kind === "income" ? "got" : "moved"].filter(Boolean).join(" ");
    if (!((amount != null && Math.abs(t.amount - amount) < 0.005) || !w.length || hit(hay, w))) continue;
    if (t.kind === "expense") spent += Number(t.amount) || 0;
    if (entries.length < limit) entries.push(t);
  }
  const spends = (d.spends || []).filter((s) => { const v = Math.abs(s.a) / 100; return !((from && s.day < from) || (to && s.day > to) || (min != null && v < min) || (max != null && v > max)) && ((amount != null && Math.abs(v - amount) < 0.005) || !w.length || hit(`${s.name} ${s.cat || ""} ${s.bank} ${s.last4} card`, w)); }).slice(0, limit);
  const cards = plain ? rank(d.cards.filter((c) => hit([d.cardLabel(c), c.bank, c.title, c.store, c.holder, c.name, c.website, c.username, c.last4, c.owner].filter((x) => typeof x === "string").join(" "), w)), d.cardLabel) : [];
  const notes = plain ? rank(d.notes.filter((n) => !n.archived && hit([n.title, n.folder, ...(n.locked ? [] : (n.blocks || []).flatMap((b) => [b.k === "p" ? b.ocr : b.text]))].filter(Boolean).join(" "), w)), (n) => n.title || "") : [];
  const holdings = plain ? rank(d.holdings.filter((h) => hit([h.name, h.where, h.asset].filter(Boolean).join(" "), w)), (h) => h.name) : [];
  const ipos = plain ? rank((d.ipos || []).filter((i) => hit(["ipo", i.name, i.note, ...i.apps.flatMap((a) => [a.name, a.broker])].filter(Boolean).join(" "), w)), (i) => i.name) : [];
  const diary = money ? [] : (d.diary || []).filter((x) => (!from || (x.date >= from && x.date <= to!)) && (!w.length ? !!x.text : hit(`${x.date} ${x.text || ""}`, w))).sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit);
  return { pages, entries, spends, cards, notes, holdings, ipos, diary, spent, loose: false, total: spends.length + ipos.length + pages.length + entries.length + cards.length + notes.length + holdings.length + diary.length };
}

/** The part of a long text around the first word found, so the result shows why it is there. */
export function snippet(text: string, w: string[], len = 90) {
  const one = text.replace(/\s+/g, " ").trim();
  const low = one.toLowerCase();
  const at = Math.min(...w.map((x) => low.indexOf(x)).filter((i) => i >= 0), Infinity);
  if (!Number.isFinite(at) || at < len / 2) return one.slice(0, len);
  return `…${one.slice(at - 20, at - 20 + len)}`;
}
