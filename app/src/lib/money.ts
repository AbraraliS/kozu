// Money as a khata: every place money sits (cash, bank, UPI, card, loan, gold) and every party you
// deal with (a person, the shop) is a page. An entry moves money from one page to another:
//   expense   from a page to a spending category            { from, category }
//   income    from a source category into a page            { to, category }
//   transfer  between two pages (deposit, lend, settle up)   { from, to }
// A party page above zero means they owe you; below zero means you owe them, or you are holding
// their money (the shop's cash in your pocket). "Mine" is everything you hold minus what belongs
// to others, minus card and loan dues.

export type Kind = "cash" | "bank" | "wallet" | "card" | "loan" | "investment" | "gold" | "person" | "business" | "other";
export type Account = {
  id: string;
  name: string;
  kind: Kind;
  opening?: number;
  openingDate?: string;
  color?: string;
  last4?: string;
  aliases?: string;
  holder?: string;
  hideOnToday?: boolean;
  excludeFromTodayBalance?: boolean;
  archived?: boolean;
  limit?: number;
  phone?: string;
  createdAt?: number;
  /** People: the day the open amount should be settled (YYYY-MM-DD). */
  due?: string;
  /** Kept in its own currency (ISO 4217); missing means the home currency. Its entries are in this currency. */
  currency?: string;
};
export type TxnKind = "expense" | "income" | "transfer";
/** Category of entries that only correct a balance ("SBI has 20,000"): not income or spending. */
export const BALANCE_FIX = "Balance fix";
const counts = (t: { category?: string }) => t.category !== BALANCE_FIX;
import { incomeParts, postingsOf, spendParts, spentIn, type Split } from "./postings";
import { rateOf, toHome } from "./currency";
export type Txn = {
  id: string;
  kind: TxnKind;
  amount: number;
  from?: string;
  to?: string;
  date: string;
  time?: string;
  category?: string;
  note?: string;
  source?: "manual" | "voice" | "sms" | "scan" | "ai" | "diary" | "import";
  ref?: string;
  photoId?: string;
  createdAt?: number;
  /** One payment in parts: my spending plus what others owe, or several categories (lib/postings). */
  splits?: Split[];
  /** A move between pages in different currencies: what arrived on `to`, in its currency (`amount` left `from`). */
  toAmount?: number;
  /** Written by the IPO tracker (lib/ipo): the IPO it belongs to and which step of it. */
  ipo?: string;
  ipoKey?: string;
  /** Earlier versions of this entry, newest last: the audit trail (kept by vault.put). */
  rev?: Revision[];
};
/** What an entry looked like before an edit. */
export type Revision = { at: number; kind: TxnKind; amount: number; from?: string; to?: string; date: string; category?: string; note?: string; splits?: Split[] };
export type CashCount = { id: string; date: string; account: string; denoms: Record<string, number>; counted: number; book: number; createdAt?: number };

export const KINDS: { id: Kind; label: string; icon: string; tint: string; liability?: boolean; party?: boolean; place?: boolean }[] = [
  { id: "cash", label: "Cash", icon: "Money", tint: "#34C759", place: true },
  { id: "bank", label: "Bank", icon: "Bank", tint: "#0A84FF", place: true },
  { id: "wallet", label: "UPI / Wallet", icon: "DeviceMobile", tint: "#5E5CE6", place: true },
  { id: "card", label: "Credit card", icon: "CreditCard", tint: "#FF9F0A", liability: true, place: true },
  { id: "loan", label: "Loan / EMI", icon: "Receipt", tint: "#FF453A", liability: true, place: true },
  { id: "investment", label: "Investment", icon: "TrendUp", tint: "#30B0C7", place: true },
  { id: "gold", label: "Gold", icon: "Coins", tint: "#D4A72C", place: true },
  { id: "person", label: "Person", icon: "User", tint: "#BF5AF2", party: true },
  { id: "business", label: "Business", icon: "Storefront", tint: "#FF6B3D", party: true },
  { id: "other", label: "Other", icon: "Package", tint: "#8E8E93", place: true },
];
export const kindOf = (id?: string) => KINDS.find((k) => k.id === id) || KINDS[KINDS.length - 1];
export const isParty = (a?: Account) => !!a && kindOf(a.kind).party === true;
export const isLiquid = (a?: Account) => !!a && (a.kind === "cash" || a.kind === "bank" || a.kind === "wallet");

// [name, icon, tint, keywords]
export type Cat = [string, string, string, string[]];
export const EXPENSE_CATEGORIES: Cat[] = [
  ["Food", "ForkKnife", "#FF9F0A", ["food", "lunch", "dinner", "breakfast", "swiggy", "zomato", "restaurant", "hotel", "tea", "chai", "nasta", "snack", "pizza", "cafe", "khana", "jamvanu"]],
  ["Groceries", "ShoppingCart", "#34C759", ["grocery", "groceries", "vegetable", "sabji", "shak", "milk", "doodh", "dudh", "kirana", "ration", "blinkit", "zepto", "bigbasket", "dmart"]],
  ["Fuel", "GasPump", "#FF453A", ["petrol", "diesel", "fuel", "cng", "pump"]],
  ["Travel", "Car", "#0A84FF", ["uber", "ola", "auto", "rickshaw", "rapido", "bus", "train", "flight", "taxi", "metro", "toll", "fastag", "irctc", "bhadu", "travel"]],
  ["Bills", "Lightning", "#FFD60A", ["electricity", "light bill", "bijli", "bill", "recharge", "wifi", "internet", "broadband", "jio", "airtel", "dth", "gas", "water", "pani"]],
  ["Rent", "House", "#AC8E68", ["rent", "bhada", "kiraya", "maintenance"]],
  ["Shopping", "ShoppingBag", "#FF375F", ["amazon", "flipkart", "myntra", "shopping", "clothes", "kapda", "shoes", "meesho", "ajio"]],
  ["Health", "FirstAid", "#FF453A", ["medicine", "dawa", "dava", "doctor", "hospital", "pharmacy", "medical", "gym", "health", "test", "lab"]],
  ["Education", "GraduationCap", "#5E5CE6", ["fees", "fee", "school", "college", "course", "book", "tuition", "class"]],
  ["EMI", "Bank", "#8E8E93", ["emi", "installment", "kist", "hapto"]],
  ["Subscriptions", "Repeat", "#BF5AF2", ["netflix", "spotify", "prime", "hotstar", "youtube", "subscription", "icloud", "google one", "chatgpt"]],
  ["Family", "Users", "#FF6B3D", ["family", "ghar", "home", "ammi", "abbu", "mom", "dad", "gift", "bhet"]],
  ["Business", "Storefront", "#FF9F0A", ["stock", "maal", "supplier", "business", "purchase", "kharidi", "inventory", "dukan"]],
  ["Charity", "HandHeart", "#30D158", ["zakat", "sadaqah", "sadka", "donation", "daan", "charity", "masjid", "mandir"]],
  ["Fees & tax", "Scales", "#8E8E93", ["tax", "gst", "charges", "fine", "penalty", "challan"]],
  ["Other", "DotsThreeCircle", "#8E8E93", []],
];
export const INCOME_CATEGORIES: Cat[] = [
  ["Salary", "Briefcase", "#34C759", ["salary", "pagar", "tankha", "payroll", "stipend"]],
  ["Sales", "Storefront", "#30D158", ["sale", "sales", "becha", "bechi", "vechan", "vechyu", "galla", "counter", "order", "client", "invoice"]],
  ["Freelance", "Laptop", "#0A84FF", ["freelance", "project", "gig", "website"]],
  ["Interest", "Percent", "#30B0C7", ["interest", "byaj", "vyaj", "dividend", "fd"]],
  ["Refund", "ArrowCounterClockwise", "#5E5CE6", ["refund", "cashback", "reversal", "return"]],
  ["Gift", "Gift", "#FF375F", ["gift", "shagun", "eidi", "bhet"]],
  ["Rent", "House", "#AC8E68", ["rent received", "bhada aavyu", "kiraya mila"]],
  ["Other", "DotsThreeCircle", "#8E8E93", []],
];
/** A category the person (or Kozu AI) made. Kept in settings; its words help the offline reader. */
export type CustomCat = { name: string; kind: "expense" | "income"; icon?: string; tint?: string; words?: string[] };
const CAT_TINTS = ["#FF9F0A", "#30B0C7", "#BF5AF2", "#FF375F", "#34C759", "#5E5CE6", "#FF6B3D", "#0A84FF"];
let custom: { expense: Cat[]; income: Cat[] } = { expense: [], income: [] };
/** Load the person's own categories (called whenever settings change). */
export function setCustomCategories(list: CustomCat[] = []) {
  const make = (c: CustomCat, i: number): Cat => [c.name, c.icon || "Tag", c.tint || CAT_TINTS[i % CAT_TINTS.length], [c.name.toLowerCase(), ...(c.words || []).map((w) => w.toLowerCase())]];
  custom = { expense: list.filter((c) => c.kind === "expense").map(make), income: list.filter((c) => c.kind === "income").map(make) };
}
/** Built-in categories, then the person's own, with "Other" last. */
export function categoriesFor(kind: TxnKind): Cat[] {
  const base = kind === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  return [...base.slice(0, -1), ...custom[kind === "income" ? "income" : "expense"], base[base.length - 1]];
}
export const isCustomCat = (kind: TxnKind, name?: string) => !!name && custom[kind === "income" ? "income" : "expense"].some(([n]) => n === name);
/** Tidy a new category name: trimmed, short, first letters capitalised ("pet care" -> "Pet Care"). */
export const cleanCatName = (s: string) => s.replace(/[^\p{L}\p{N}&' -]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 24).replace(/(^|\s)(\p{Ll})/gu, (_, a, b) => a + b.toUpperCase());
/** The known category with this name, ignoring case ("food" -> "Food"), or undefined. */
export const knownCat = (kind: TxnKind, name?: string) => (name ? categoriesFor(kind).find(([n]) => n.toLowerCase() === name.trim().toLowerCase())?.[0] : undefined);
/** Written by the IPO tracker, so shown by name but never offered when picking a category. */
const AUTO_CATS: Cat[] = [["IPO profit", "TrendUp", "#34C759", []], ["IPO loss", "TrendDown", "#FF453A", []]];
export const catOf = (kind: TxnKind, name?: string): Cat =>
  categoriesFor(kind).find(([n]) => n === name) || AUTO_CATS.find(([n]) => n === name) || categoriesFor(kind).slice(-1)[0];

// ---------- Dates ----------
const pad = (n: number) => String(n).padStart(2, "0");
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => dayKey(new Date());
export const addDays = (key: string, n: number) => {
  const [y, m, d] = key.split("-").map(Number);
  return dayKey(new Date(y, m - 1, d + n));
};
export const monthKey = (date?: string) => String(date || "").slice(0, 7);
export const nowTime = () => {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const byTime = (a: Txn, b: Txn) =>
  (b.date || "").localeCompare(a.date || "") || (b.time || "").localeCompare(a.time || "") || (b.createdAt || 0) - (a.createdAt || 0);

// ---------- Balances ----------
/** Balance of every page. With `upTo`, only entries on or before that day (and openings on or before it). */
export function balances(accounts: Account[], txns: Txn[], upTo?: string, before?: boolean) {
  const bal: Record<string, number> = {};
  const inRange = (d?: string) => !upTo || (before ? (d || "") < upTo : (d || "") <= upTo);
  for (const a of accounts) bal[a.id] = inRange(a.openingDate) ? Number(a.opening) || 0 : 0;
  for (const t of txns) {
    if (!inRange(t.date)) continue;
    if (!t.splits?.length) {
      const amt = Number(t.amount) || 0;
      if ((t.kind === "expense" || t.kind === "transfer") && t.from && t.from in bal) bal[t.from] -= amt;
      if (t.kind === "income" && t.to && t.to in bal) bal[t.to] += amt;
      if (t.kind === "transfer" && t.to && t.to in bal) bal[t.to] += t.toAmount != null && Number(t.toAmount) > 0 ? Number(t.toAmount) : amt;
      continue;
    }
    for (const p of postingsOf(t)) if (p.key.startsWith("acc:") && p.key.slice(4) in bal) bal[p.key.slice(4)] += p.amount;
  }
  return bal;
}

export function totals(accounts: Account[], bal: Record<string, number>) {
  let inHand = 0; // cash + bank + UPI
  let other = 0; // investments, gold, other assets
  let dues = 0; // credit cards and loans owed
  let owedToMe = 0;
  let iOwe = 0; // to people and businesses (including their money I hold)
  const missing: Account[] = []; // pages in a currency with no rate: left out of the totals
  for (const a of accounts) {
    if (a.archived) continue;
    const hv = toHome(bal[a.id] || 0, a.currency);
    if (hv === null) { missing.push(a); continue; }
    const v = hv;
    const k = kindOf(a.kind);
    if (k.party) {
      if (v > 0) owedToMe += v;
      else iOwe += -v;
    } else if (k.liability) {
      if (v < 0) dues += -v;
      else inHand += v;
    } else if (isLiquid(a)) inHand += v;
    else other += v;
  }
  const mine = inHand + other + owedToMe - dues - iOwe;
  return { inHand, other, dues, owedToMe, iOwe, mine, missing };
}

/** Of the money in hand, whose is it? Parties with a negative page are people whose money you hold. */
export function whoseMoney(accounts: Account[], bal: Record<string, number>) {
  const t = totals(accounts, bal);
  const others = accounts
    .filter((a) => !a.archived && isParty(a) && (bal[a.id] || 0) < 0)
    .map((a) => ({ account: a, amount: -(toHome(bal[a.id] || 0, a.currency) ?? 0) }))
    .filter((o) => o.amount > 0)
    .sort((a, b) => b.amount - a.amount);
  const held = others.reduce((s, o) => s + o.amount, 0);
  return { inHand: t.inHand, mine: t.inHand - held, others };
}

// ---------- Day page ----------
export type DayPage = {
  date: string;
  entries: Txn[];
  income: number;
  expense: number;
  moved: number;
  opening: Record<string, number>;
  closing: Record<string, number>;
  /** Places whose balance changed today, with opening and closing. */
  changed: { account: Account; open: number; close: number }[];
};
/** How an entry reads on the day page: money that came to me (in), left me (out), or only moved between my own
 *  places. Money from a person into my bank is "in"; paying a person from my cash is "out". */
export function flowOf(t: Txn, accounts: Account[]): "income" | "expense" | "transfer" {
  if (t.kind !== "transfer") return t.kind;
  const from = accounts.find((a) => a.id === t.from);
  const to = accounts.find((a) => a.id === t.to);
  if (isParty(from) && to && !isParty(to)) return "income";
  if (isParty(to) && from && !isParty(from)) return "expense";
  return "transfer";
}

export function dayPage(accounts: Account[], txns: Txn[], date: string): DayPage {
  const entries = txns.filter((t) => t.date === date).sort((a, b) => (a.time || "").localeCompare(b.time || "") || (a.createdAt || 0) - (b.createdAt || 0));
  const opening = balances(accounts, txns, date, true);
  const closing = balances(accounts, txns, date);
  let income = 0;
  let expense = 0;
  let moved = 0;
  for (const t of inHome(entries, accounts)) {
    if (!counts(t)) continue;
    if (t.splits?.length && t.kind !== "transfer") {
      // A split: only my share is income or spending; the rest is money moved to or from people.
      const mine = t.kind === "expense" ? spentIn(t) : incomeParts(t).reduce((s, p) => s + p.amount, 0);
      if (t.kind === "expense") expense += mine; else income += mine;
      moved += t.amount - mine;
      continue;
    }
    const f = flowOf(t, accounts);
    if (f === "income") income += t.amount;
    else if (f === "expense") expense += t.amount;
    else moved += t.amount;
  }
  const changed = accounts
    .filter((a) => !a.archived && (opening[a.id] || 0) !== (closing[a.id] || 0))
    .map((a) => ({ account: a, open: opening[a.id] || 0, close: closing[a.id] || 0 }));
  return { date, entries, income, expense, moved, opening, closing, changed };
}

/** Entries with amounts in the home currency, for totals. An entry on a page kept in another currency is
 *  converted with Settings.rates; one whose currency has no rate is left out. Same list when nothing is foreign. */
export function inHome(txns: Txn[], accounts: Account[]): Txn[] {
  const foreign = new Map(accounts.filter((a) => a.currency).map((a) => [a.id, a.currency!]));
  if (!foreign.size) return txns;
  const out: Txn[] = [];
  for (const t of txns) {
    const page = t.kind === "income" ? t.to : t.from;
    const code = page ? foreign.get(page) : undefined;
    const rate = code ? rateOf(code) : 1;
    if (rate === null) continue;
    if (rate === 1 && !t.toAmount) { out.push(t); continue; }
    const r = (n: number) => Math.round(n * rate * 100) / 100;
    out.push({ ...t, amount: r(t.amount), toAmount: undefined, splits: t.splits?.map((p) => ({ ...p, amount: r(p.amount) })) });
  }
  return out;
}

/** Days that have entries, newest first, for the diary timeline. */
export function activeDays(txns: Txn[]) {
  return [...new Set(txns.map((t) => t.date))].sort().reverse();
}

// ---------- Period summary ----------
export function periodSummary(txns: Txn[], period: string) {
  let income = 0;
  let expense = 0;
  const byCat: Record<string, number> = {};
  const byDay: Record<string, number> = {};
  for (const t of txns) {
    if (period !== "all" && monthKey(t.date) !== period) continue;
    if (!counts(t)) continue;
    if (t.kind === "income") for (const p of incomeParts(t)) income += p.amount;
    if (t.kind === "expense") {
      for (const p of spendParts(t)) {
        expense += p.amount;
        byCat[p.category] = (byCat[p.category] || 0) + p.amount;
        byDay[t.date] = (byDay[t.date] || 0) + p.amount;
      }
    }
  }
  return {
    income,
    expense,
    kept: income - expense,
    byCat: Object.entries(byCat).sort((a, b) => b[1] - a[1]),
    byDay,
  };
}

/** Where money came from and went this month: sources -> places -> spending, netted, no loops. */
export function flows(accounts: Account[], txns: Txn[], period: string) {
  const acc = Object.fromEntries(accounts.map((a) => [a.id, a]));
  const edges = new Map<string, number>();
  const add = (a: string, b: string, v: number) => {
    if (a === b || v <= 0) return;
    edges.set(`${a}>${b}`, (edges.get(`${a}>${b}`) || 0) + v);
  };
  for (const t of txns) {
    if (period !== "all" && monthKey(t.date) !== period) continue;
    if (!counts(t)) continue;
    if (t.splits?.length && t.kind !== "transfer") {
      // Each part of a split is its own flow: page to category, or page to person.
      const home = t.kind === "expense" ? t.from : t.to;
      if (!home || !acc[home]) continue;
      for (const p of postingsOf(t)) {
        if (p.key === `acc:${home}`) continue;
        const other = p.key.startsWith("acc:") ? p.key : p.key.startsWith("exp:") ? `out:${p.key.slice(4)}` : `in:${p.key.slice(4)}`;
        if (p.key.startsWith("acc:") && !acc[p.key.slice(4)]) continue;
        if (t.kind === "expense") add(`acc:${home}`, other, p.amount); else add(other, `acc:${home}`, -p.amount);
      }
      continue;
    }
    if (t.kind === "income" && t.to && acc[t.to]) add(`in:${t.category || "Other"}`, `acc:${t.to}`, t.amount);
    if (t.kind === "expense" && t.from && acc[t.from]) add(`acc:${t.from}`, `out:${t.category || "Other"}`, t.amount);
    if (t.kind === "transfer" && t.from && t.to && acc[t.from] && acc[t.to]) add(`acc:${t.from}`, `acc:${t.to}`, t.amount);
  }
  for (const [k, v] of [...edges]) {
    if (!edges.has(k)) continue;
    const [a, b] = k.split(">");
    const back = edges.get(`${b}>${a}`);
    if (!back) continue;
    edges.delete(k);
    edges.delete(`${b}>${a}`);
    if (v > back) edges.set(k, v - back);
    else if (back > v) edges.set(`${b}>${a}`, back - v);
  }
  return [...edges].map(([k, v]) => {
    const [a, b] = k.split(">");
    return { from: a, to: b, value: v };
  }).sort((x, y) => y.value - x.value);
}

// ---------- Cash count ----------
export const DENOMS = [500, 200, 100, 50, 20, 10, 5, 2, 1];
export const countTotal = (denoms: Record<string, number>) =>
  DENOMS.reduce((s, d) => s + d * (Number(denoms[String(d)]) || 0), 0);

// ---------- Export ----------
export function toCsv(accounts: Account[], txns: Txn[]) {
  const name = Object.fromEntries(accounts.map((a) => [a.id, a.name]));
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows: unknown[][] = [["Date", "Time", "Type", "Amount", "From", "To", "Category", "Note", "Source"]];
  for (const t of [...txns].sort(byTime)) rows.push([t.date, t.time || "", t.kind, t.amount, name[t.from!] || "", name[t.to!] || "", t.category || "", t.note || "", t.source || ""]);
  return rows.map((r) => r.map(esc).join(",")).join("\n");
}

/** The spending targets in force for a month: its own, else the latest earlier month's. */
export function planFor(plans: Record<string, Record<string, number>>, month: string) {
  if (plans[month]) return plans[month];
  const earlier = Object.keys(plans).filter((k) => k < month && Object.keys(plans[k] || {}).length).sort().pop();
  return earlier ? plans[earlier] : {};
}

const nextMonthKey = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
};

/** Per category: target, what is spent and what is left this month. With rollover, money left unspent in a
 * category moves into the same category next month (overspending does not carry). */
export function budgetLeft(txns: Txn[], plans: Record<string, Record<string, number>>, month: string, rollover = false) {
  const first = Object.keys(plans).sort()[0];
  let m = rollover && first && first < month ? first : month;
  let carry: Record<string, number> = {};
  for (let i = 0; i < 240; i++) {
    const spent = Object.fromEntries(periodSummary(txns, m).byCat);
    const rows = Object.entries(planFor(plans, m)).map(([name, target]) => {
      const carried = rollover ? carry[name] || 0 : 0;
      const used = spent[name] || 0;
      return { name, target, carried, spent: used, left: Math.round((target + carried - used) * 100) / 100 };
    });
    if (m >= month) return rows;
    carry = Object.fromEntries(rows.map((r) => [r.name, Math.max(0, r.left)]));
    m = nextMonthKey(m);
  }
  return [];
}

// ---------- Budget helpers (Actual Budget-style) ----------
const prevMonthKey = (m: string, n = 1) => {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(y, mo - 1 - n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const daysIn = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(y, mo, 0).getDate();
};

/** "Fill from average": per category, the average spent in the `months` months before `month` (only months that
 *  have any entries count, so a new book is not diluted), rounded up to the next 100. */
export function averageSpend(txns: Txn[], month: string, months = 3) {
  const used = new Set(txns.map((t) => monthKey(t.date)));
  const sums: Record<string, number> = {};
  let n = 0;
  for (let i = 1; i <= months; i++) {
    const m = prevMonthKey(month, i);
    if (!used.has(m)) continue;
    n++;
    for (const [c, v] of periodSummary(txns, m).byCat) sums[c] = (sums[c] || 0) + v;
  }
  const out: Record<string, number> = {};
  if (!n) return out;
  for (const [c, v] of Object.entries(sums)) {
    const avg = Math.ceil(v / n / 100) * 100;
    if (avg > 0 && c !== "Other") out[c] = avg;
  }
  return out;
}

/** Income against targets: what is still free to plan this month. Before any income is booked this month, the
 *  average of the last 3 months stands in (expected = true). */
export function leftToPlan(txns: Txn[], plan: Record<string, number>, month: string) {
  let income = periodSummary(txns, month).income;
  let expected = false;
  if (!income) {
    const past = [1, 2, 3].map((i) => periodSummary(txns, prevMonthKey(month, i)).income).filter((v) => v > 0);
    if (past.length) { income = Math.round(past.reduce((a, b) => a + b, 0) / past.length); expected = true; }
  }
  const planned = Object.values(plan).reduce((s, v) => s + (Number(v) || 0), 0);
  return { income, planned, left: Math.round((income - planned) * 100) / 100, expected };
}

export type BudgetAlert = { name: string; kind: "over" | "pace"; amount: number; pct: number };
/** Categories over their target, or spending faster than the month allows (past 90% of the target with more than
 *  a week to go). Biggest first. `day` is today (YYYY-MM-DD) inside `month`. */
export function budgetAlerts(txns: Txn[], plans: Record<string, Record<string, number>>, month: string, day: string, rollover = false): BudgetAlert[] {
  const left = daysIn(month) - Number(day.slice(8, 10));
  const out: BudgetAlert[] = [];
  for (const r of budgetLeft(txns, plans, month, rollover)) {
    const cap = r.target + r.carried;
    if (cap <= 0) continue;
    const pct = Math.round((r.spent / cap) * 100);
    if (r.left < 0) out.push({ name: r.name, kind: "over", amount: -r.left, pct });
    else if (pct >= 90 && left > 7) out.push({ name: r.name, kind: "pace", amount: r.left, pct });
  }
  return out.sort((a, b) => Number(b.kind === "over") - Number(a.kind === "over") || b.pct - a.pct);
}

/** Share of income kept (0-100, can be negative), or undefined without income. */
export const savingsRate = (income: number, expense: number) => (income > 0 ? Math.round(((income - expense) / income) * 100) : undefined);

/** "Mine" (after dues and others' money) at the end of each of the last `months` months, oldest first. Pages only;
 *  investments tracked on the Investments screen are not in it. */
export function netWorthTrend(accounts: Account[], txns: Txn[], month: string, months = 6) {
  const out: { month: string; mine: number }[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const m = prevMonthKey(month, i);
    const end = `${m}-${String(daysIn(m)).padStart(2, "0")}`;
    out.push({ month: m, mine: Math.round(totals(accounts, balances(accounts, txns, end)).mine) });
  }
  return out;
}

// ---------- Loans ----------
/** Monthly EMI for a loan: principal, yearly interest rate in percent, number of months. */
export function emiFor(principal: number, ratePct: number, months: number) {
  if (!(principal > 0) || !(months > 0)) return 0;
  const r = ratePct / 1200;
  if (!r) return Math.round((principal / months) * 100) / 100;
  const f = (1 + r) ** months;
  return Math.round(((principal * r * f) / (f - 1)) * 100) / 100;
}

/** How a loan is paid off month by month (reducing balance): interest and principal in each EMI, what is still
 *  owed, and the total interest. With `paid` months done, `owed` is what is left now. */
export function loanSchedule(principal: number, ratePct: number, months: number, paid = 0) {
  const emi = emiFor(principal, ratePct, months);
  const r = ratePct / 1200;
  const rows: { n: number; interest: number; principal: number; balance: number }[] = [];
  let bal = principal;
  for (let n = 1; n <= months && bal > 0.005; n++) {
    const interest = Math.round(bal * r * 100) / 100;
    const part = n === months ? bal : Math.min(bal, Math.round((emi - interest) * 100) / 100);
    bal = Math.round((bal - part) * 100) / 100;
    rows.push({ n, interest, principal: part, balance: bal });
  }
  const totalInterest = Math.round(rows.reduce((s, x) => s + x.interest, 0) * 100) / 100;
  const owed = paid <= 0 ? principal : rows[Math.min(paid, rows.length) - 1]?.balance ?? 0;
  return { emi, rows, totalInterest, totalPaid: Math.round((principal + totalInterest) * 100) / 100, owed };
}

/** Actual Budget's "cover overspending": money left in other categories this month moves to the ones that went
 *  over, biggest leftover first, so every category ends at zero or above. Returns the new targets for the month
 *  and what moved. Nothing moves when nothing is left anywhere. */
export function coverOverspending(rows: { name: string; target: number; left: number }[], plan: Record<string, number>) {
  const next = { ...plan };
  const moves: { from: string; to: string; amount: number }[] = [];
  const spare = rows.filter((r) => r.left > 0).map((r) => ({ ...r })).sort((a, b) => b.left - a.left);
  for (const over of rows.filter((r) => r.left < 0)) {
    let need = -over.left;
    for (const s of spare) {
      if (need <= 0) break;
      const take = Math.min(s.left, need);
      if (take <= 0) continue;
      s.left -= take;
      need -= take;
      next[s.name] = Math.round(((next[s.name] ?? s.target) - take) * 100) / 100;
      next[over.name] = Math.round(((next[over.name] ?? over.target) + take) * 100) / 100;
      moves.push({ from: s.name, to: over.name, amount: Math.round(take * 100) / 100 });
    }
  }
  return { plan: next, moves };
}

/** How far through the month the spending is against the target, for a bar: 0-1 spent share, and whether it is
 *  ahead of the calendar (spending faster than the days pass). */
export function budgetPace(spent: number, cap: number, day: string) {
  const share = cap > 0 ? Math.min(1, Math.max(0, spent / cap)) : spent > 0 ? 1 : 0;
  const m = day.slice(0, 7);
  const through = Number(day.slice(8, 10)) / daysIn(m);
  return { share, ahead: cap > 0 && spent / cap > through + 0.1 };
}
