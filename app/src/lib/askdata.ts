// What Kozu AI may look up to answer a question. The AI (or, without it, planLocal) names look-ups; Kozu runs them on
// the phone, does every sum itself, and sends back only those results. Each entry, note, page or day gets a short ref
// (e1, n2, p3, d4, i5) that the answer cites; real ids never leave the phone.
// Never here: locked notes, photos, card and ID numbers, passwords (only names and expiry of other wallet items).
import { expiries, isSecretType, typeOf } from "./cards";
import { checkup } from "./checkup";
import { formatMoney, moneyNote, txnCurrency } from "./currency";
import { goalState, type Goal } from "./goals";
import type { Card, Note } from "./hooks";
import { holdingValue, summary, type Holding } from "./invest";
import { byDemat, collectFrom, fyOf, ipoDay, ipoTotals, stageOf, type Ipo } from "./ipo";
import { dues, dueText } from "./khata";
import { addDays, balances, budgetLeft, inHome, isParty, monthKey, periodSummary, totals, whoseMoney, type Account, type Txn } from "./money";
import { profitLoss } from "./reports";
import { describe, upcomingRecurring, type Recurring } from "./recurring";

export type AskData = {
  day: string; accounts: Account[]; txns: Txn[]; notes: Note[]; cards: Card[]; holdings: Holding[]; ipos: Ipo[];
  diary: { id: string; date: string; text?: string; mood?: number }[]; recurring: Recurring[]; goals: Goal[];
  plans: Record<string, Record<string, number>>; rollover?: boolean;
};
export const TOOLS = ["balances", "entries", "spending", "person", "notes", "diary", "ipos", "investments", "budget", "upcoming", "checkup", "compare", "forecast"] as const;
export type Tool = (typeof TOOLS)[number];
export type Look = { tool: Tool; words?: string[]; name?: string; category?: string; kind?: "expense" | "income" | "transfer"; from?: string; to?: string; min?: number; max?: number; by?: "category" | "month" | "day" | "page"; open?: boolean };
export type Source = { ref: string; type: "txn" | "note" | "page" | "diary" | "ipo"; id: string; label: string };

export class Refs {
  list: Source[] = [];
  private seen = new Map<string, string>();
  add(type: Source["type"], id: string, label: string) {
    const k = type + id, had = this.seen.get(k);
    if (had) return had;
    const ref = `${{ txn: "e", note: "n", page: "p", diary: "d", ipo: "i" }[type]}${this.list.length + 1}`;
    this.seen.set(k, ref);
    this.list.push({ ref, type, id, label });
    return ref;
  }
}

const norm = (s: string) => s.toLowerCase().normalize("NFKC");
/** Any of the phrases is in the text; every word of a phrase must be there. */
const has = (text: string, phrases?: string[]) => { if (!phrases?.length) return true; const t = norm(text); return phrases.some((p) => norm(p).split(/\s+/).filter(Boolean).every((w) => t.includes(w))); };
const m = (n: number, c?: string) => formatMoney(Math.round(n * 100) / 100, c);
const isDay = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d));

/** The model's reply made safe: known look-ups only, sane dates and sizes, at most 6. */
export function readLooks(j: any): Look[] {
  const list = Array.isArray(j?.look) ? j.look : Array.isArray(j) ? j : [];
  const out: Look[] = [];
  for (const x of list) {
    if (!TOOLS.includes(x?.tool) || out.length >= 6) continue;
    const words = (Array.isArray(x.words) ? x.words : typeof x.words === "string" ? [x.words] : []).map((w: unknown) => String(w).trim().slice(0, 40)).filter(Boolean).slice(0, 8);
    let from = isDay(x.from) ? x.from : undefined, to = isDay(x.to) ? x.to : undefined;
    if (from && to && from > to) [from, to] = [to, from];
    const num = (v: unknown) => (v != null && v !== "" && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : undefined);
    out.push({ tool: x.tool, ...(words.length ? { words } : {}), ...(x.name ? { name: String(x.name).slice(0, 60) } : {}), ...(x.category ? { category: String(x.category).slice(0, 40) } : {}),
      ...(["expense", "income", "transfer"].includes(x.kind) ? { kind: x.kind } : {}), from, to, min: num(x.min), max: num(x.max), ...(["category", "month", "day", "page"].includes(x.by) ? { by: x.by } : {}), ...(x.open ? { open: true } : {}) });
  }
  return out;
}

export function lookPrompt(d: Pick<AskData, "day" | "accounts">, categories: string[]) {
  const pages = d.accounts.filter((a) => !a.archived);
  return `You choose what to look up in the owner's private money and notes app so that a question can be answered. You do not answer it.
Today: ${d.day}. My places: ${pages.filter((a) => !isParty(a)).map((a) => a.name).join(", ")}. People: ${pages.filter(isParty).map((a) => a.name).join(", ") || "none"}. Categories: ${categories.join(", ")}.
Look-ups (all fields optional except tool):
balances: what is in every place, who owes whom. spending: totals worked out by the app {from,to,by:"category|month|day|page",category,words}. entries: single entries {words,name,category,kind,from,to,min,max}. person: one person's or place's full account {name}. notes: {words,open:true for unticked to-dos}. diary: {from,to,words}. ipos: IPO applications {words}. investments. budget: {from}. upcoming: dues, repeats, expiries, goals. checkup: a month reviewed, unusual and repeated payments {from}. compare: a period against the one before it, by category {from,to}. forecast: what will be in hand at the end of the month, and what is safe to spend.
"words" is a list of alternatives; give the word in each language it may be written in (petrol, fuel, पेट्रोल). Dates are YYYY-MM-DD. Use 1 to 4 look-ups; use [] when the question needs no personal data (a general question, a greeting, writing a message).
Reply with JSON only: {"look":[{"tool":"spending","from":"2026-11-01","to":"2026-11-30","by":"category"}]}`;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const monthRange = (k: string) => { const [y, mo] = k.split("-").map(Number); return { from: `${k}-01`, to: `${k}-${String(new Date(y, mo, 0).getDate()).padStart(2, "0")}` }; };
const shift = (k: string, n: number) => { const [y, mo] = k.split("-").map(Number), i = y * 12 + mo - 1 + n; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`; };
/** The days a question is about, in English, Hinglish, Hindi or Gujarati. */
export function rangeIn(q: string, day: string): { from: string; to: string } | undefined {
  const s = norm(q), cur = monthKey(day);
  if (/\b(last|previous|pichh?le|pichhla|gaye|gaya)\s+(month|mahine|mahina|mahino)\b|पिछले महीने|ગયા મહિને/.test(s)) return monthRange(shift(cur, -1));
  if (/\b(this|is|aa)\s+(month|mahine|mahina)\b|इस महीने|આ મહિને/.test(s)) return { from: `${cur}-01`, to: day };
  if (/\b(last|past|pichh?le)\s+(week|hafte|7 days)\b|पिछले हफ्ते|ગયા અઠવાડિયે/.test(s)) return { from: addDays(day, -7), to: day };
  if (/\b(this|is|aa)\s+(week|hafte|athvadiye)\b|इस हफ्ते|આ અઠવાડિયે/.test(s)) return { from: addDays(day, -6), to: day };
  if (/\b(yesterday|kal|gai kale)\b|(^|\s)कल(\s|$)|ગઈકાલે/.test(s)) return { from: addDays(day, -1), to: addDays(day, -1) };
  if (/\b(today|aaj|aaje)\b|आज|આજે/.test(s)) return { from: day, to: day };
  if (/\b(this|is|aa)\s+(year|saal|varsh)\b|इस साल|આ વર્ષે/.test(s)) return { from: `${day.slice(0, 4)}-01-01`, to: day };
  const mo = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)(?:uary|ruary|ch|il|e|y|ust|t|tember|ober|ember)?\b(?:\s+(20\d{2}))?/);
  if (mo) { const n = String(MONTHS.indexOf(mo[1]) + 1).padStart(2, "0"); const y = mo[2] || (`${day.slice(0, 4)}-${n}` > cur ? String(+day.slice(0, 4) - 1) : day.slice(0, 4)); return monthRange(`${y}-${n}`); }
  return undefined;
}

const SMALL = new Set("the and for did how much many what where when who whom which was were have has had you your show tell list give about from with this that last month week year today yesterday spend spent paid pay money total kitna kitne kitni kiya kiye karo batao mera mere meri maine kaha kahan kya hai hain tha the aur par pe se ko ka ki ke mein me kharch kharcha paisa paise mahine hafte saal aaj kal is on in of to my me do does are can any all our its it he she they than most more less out into get got notes note entry entries".split(" "));
/** Without AI help (own small server, or its plan failed): look-ups picked from the words of the question. */
export function planLocal(q: string, d: AskData): Look[] {
  const s = norm(q), r = rangeIn(q, d.day), out: Look[] = [];
  const page = d.accounts.filter((a) => !a.archived).find((a) => [a.name, ...(a.aliases || "").split(",")].some((n) => { const w = norm(n).trim(); return w.length > 1 && new RegExp(`(^|[^\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}])`, "u").test(s); }));
  if (page) out.push({ tool: "person", name: page.name });
  if (/\b(note|notes|list|to-?do|checklist|likha)\b|नोट|નોંધ/.test(s)) out.push({ tool: "notes", ...(/\b(open|pending|left|baki|baaki|to-?do)\b|बाकी|બાકી/.test(s) ? { open: true } : {}) });
  if (/\b(diary|journal|mood)\b|डायरी|ડાયરી/.test(s)) out.push({ tool: "diary", ...r });
  if (/\bipos?\b|allot/.test(s)) out.push({ tool: "ipos" });
  if (/\b(invest|stock|share|mutual|fund|fd|sip|gold|crypto|nivesh)/.test(s)) out.push({ tool: "investments" });
  if (/\bbudget\b|बजट|બજેટ/.test(s)) out.push({ tool: "budget", ...r });
  if (/\b(due|upcoming|expir|renew|bill|emi|goal)/.test(s)) out.push({ tool: "upcoming" });
  if (/\b(unusual|subscription|repeat|review|save more|spend less|summari[sz]e)\b/.test(s)) out.push({ tool: "checkup", ...r });
  if (/\b(compare|than last|versus|vs|more than|less than|zyada|jyada|kam)\b/.test(s)) out.push({ tool: "compare", ...r });
  if (/\b(afford|forecast|predict|month end|end of (the )?month|safe to spend|bachega|bachenge)\b/.test(s)) out.push({ tool: "forecast" });
  if (/\b(spen[dt]|kharch\w*|expense|earn|income|kamai|category)\b|खर्च|ખર્ચ|કમાણી|कमाई/.test(s)) out.push({ tool: "spending", from: r?.from || `${monthKey(d.day)}-01`, to: r?.to || d.day, by: "category" });
  const words = [...new Set(s.split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 2 && !SMALL.has(w) && !/^\d+$/.test(w) && !(page && norm(page.name).includes(w))))].slice(0, 6);
  const hit = words.filter((w) => d.txns.some((t) => norm(`${t.note || ""} ${t.category || ""}`).includes(w)));
  if (hit.length) out.push({ tool: "entries", words: hit, ...r });
  const inNotes = words.filter((w) => !hit.includes(w) && d.notes.some((n) => !n.locked && norm(n.title || "").includes(w)));
  if (inNotes.length && !out.some((l) => l.tool === "notes")) out.push({ tool: "notes", words: inNotes });
  if (!out.length || /\b(balance|cash|bank|owe|owes|udhar|baki|baaki|lena|dena|have|worth)\b|उधार|ઉધાર|बाकी|બાકી/.test(s)) out.unshift({ tool: "balances" });
  return out.slice(0, 5);
}

const span = (l: Look) => (l.from || l.to ? `${l.from || "start"} to ${l.to || "today"}` : "all time");
const inSpan = (date: string, l: Look) => (!l.from || date >= l.from) && (!l.to || date <= l.to);

function run(l: Look, d: AskData, refs: Refs, small: boolean): string {
  const name = new Map(d.accounts.map((a) => [a.id, a.name]));
  const find = (n?: string) => { if (!n) return undefined; const w = norm(n).trim(); const live = d.accounts; return live.find((a) => norm(a.name) === w || (a.aliases || "").split(",").some((x) => norm(x).trim() === w)) || live.find((a) => norm(a.name).includes(w)); };
  const row = (t: Txn) => `[${refs.add("txn", t.id, `${t.note || t.category || "Entry"} · ${t.date.slice(8)}/${t.date.slice(5, 7)}`)}] ${t.date} ${t.kind} ${m(t.amount, txnCurrency(t, d.accounts))}${t.from ? ` from ${name.get(t.from) || "?"}` : ""}${t.to ? ` to ${name.get(t.to) || "?"}` : ""}${t.category ? ` (${t.category})` : ""}${t.note ? ` "${t.note.slice(0, 80)}"` : ""}`;
  const cap = small ? 15 : 40;
  const filter = () => {
    const p = find(l.name);
    if (l.name && !p) return { p, list: [] as Txn[] };
    return { p, list: d.txns.filter((t) => inSpan(t.date, l) && (!l.kind || t.kind === l.kind) && (!p || t.from === p.id || t.to === p.id) && (!l.category || norm(t.category || "") === norm(l.category) || !!t.splits?.some((x: any) => norm(x.category || "") === norm(l.category!)))
      && (!l.min || t.amount >= l.min) && (!l.max || t.amount <= l.max) && has(`${t.note || ""} ${t.category || ""} ${name.get(t.from || "") || ""} ${name.get(t.to || "") || ""}`, l.words)) };
  };
  const totalsOf = (list: Txn[]) => { const p = profitLoss(inHome(list, d.accounts)); const tr = list.filter((t) => t.kind === "transfer"); return `${list.length} entries; spent ${m(p.totalExpense)}; income ${m(p.totalIncome)}${tr.length ? `; ${tr.length} transfers of ${m(inHome(tr, d.accounts).reduce((s, t) => s + t.amount, 0))}` : ""}`; };

  switch (l.tool) {
    case "balances": {
      const bal = balances(d.accounts, d.txns), t = totals(d.accounts, bal), w = whoseMoney(d.accounts, bal), inv = summary(d.holdings, d.day).current;
      return `BALANCES today\nIn hand (cash, bank, UPI) ${m(t.inHand)}. Investments ${m(inv)}. Mine after dues and others' money, with investments ${m(t.mine + inv)}. Card and loan dues ${m(t.dues)}. Others owe me ${m(t.owedToMe)}. I owe or hold ${m(t.iOwe)}.\nWhose money is in hand: mine ${m(w.mine)}${w.others.map((o) => `, ${o.account.name} ${m(o.amount)}`).join("")}.\n${d.accounts.filter((a) => !a.archived && (bal[a.id] || !isParty(a))).slice(0, 80).map((a) => { const v = bal[a.id] || 0; return `[${refs.add("page", a.id, a.name)}] ${a.name} (${a.kind}) ${isParty(a) ? (v > 0 ? `owes me ${m(v, a.currency)}` : v < 0 ? `I owe ${m(-v, a.currency)}` : "settled") : m(v, a.currency)}`; }).join("\n")}`;
    }
    case "entries": {
      const { p, list } = filter();
      if (l.name && !p) return `ENTRIES: no page called "${l.name}".`;
      return `ENTRIES ${[l.words?.join(" / "), p?.name, l.category, l.kind].filter(Boolean).join(", ") || "all"}, ${span(l)}: ${totalsOf(list)}\n${list.slice(0, cap).map(row).join("\n")}${list.length > cap ? `\n(newest ${cap} of ${list.length} shown; the totals count all)` : ""}`;
    }
    case "spending": {
      const { list } = filter(), home = inHome(list, d.accounts);
      const p = profitLoss(home);
      const head = `TOTALS ${[l.category, l.words?.join(" / "), l.name].filter(Boolean).join(", ")} ${span(l)}: spent ${m(p.totalExpense)}, income ${m(p.totalIncome)}, kept ${m(p.net)}, ${list.length} entries`;
      if (l.by === "month" || l.by === "day") {
        const keys = [...new Set(home.map((t) => (l.by === "month" ? monthKey(t.date) : t.date)))].sort().slice(-(l.by === "month" ? 24 : 31));
        return `${head}\n${keys.map((k) => { const x = profitLoss(home.filter((t) => t.date.startsWith(k))); return `${k}: spent ${m(x.totalExpense)}, income ${m(x.totalIncome)}`; }).join("\n")}`;
      }
      if (l.by === "page") { const by = new Map<string, number>(); for (const t of home) if (t.kind === "expense") by.set(t.from || "", (by.get(t.from || "") || 0) + t.amount); return `${head}\nSpent from: ${[...by].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${name.get(k) || "?"} ${m(v)}`).join("; ")}`; }
      return `${head}\nSpending: ${p.expense.map((c) => `${c.name} ${m(c.amount)}`).join("; ") || "none"}\nIncome: ${p.income.map((c) => `${c.name} ${m(c.amount)}`).join("; ") || "none"}`;
    }
    case "person": {
      const p = find(l.name);
      if (!p) return `No page called "${l.name || ""}".`;
      const bal = balances(d.accounts, d.txns)[p.id] || 0, list = d.txns.filter((t) => t.from === p.id || t.to === p.id), due = dues([p], { [p.id]: bal }, d.day)[0];
      const sum = (side: "from" | "to") => m(list.filter((t) => t[side] === p.id).reduce((s, t) => s + (side === "to" ? (t as any).toAmount || t.amount : t.amount), 0), p.currency);
      return `ACCOUNT [${refs.add("page", p.id, p.name)}] ${p.name}: ${isParty(p) ? (bal > 0 ? `owes me ${m(bal, p.currency)}` : bal < 0 ? `I owe ${m(-bal, p.currency)}` : "settled") : `balance ${m(bal, p.currency)}`}${due ? `, ${dueText(due.days).toLowerCase()} (${due.date})` : ""}. ${isParty(p) ? `Given to them ${sum("to")}, got from them ${sum("from")}` : `In ${sum("to")}, out ${sum("from")}`}, ${list.length} entries${p.opening ? `, opening ${m(p.opening, p.currency)}` : ""}.\n${list.slice(0, cap).map(row).join("\n")}`;
    }
    case "notes": {
      const text = (n: Note) => n.blocks.map((b) => (b.k === "p" ? b.ocr || "" : (b.k === "c" ? `[${b.done ? "x" : " "}] ` : b.k === "b" ? "- " : "") + b.text)).filter(Boolean);
      const pool = d.notes.filter((n) => !n.locked && !n.tpl && !n.archived && (!l.open || n.blocks.some((b) => b.k === "c" && !b.done)));
      const list = pool.filter((n) => has(`${n.title} ${(n.labels || []).join(" ")} ${n.folder || ""} ${text(n).join(" ")}`, l.words));
      const full = small ? 3 : 8, size = small ? 500 : 1800;
      return `NOTES ${l.words?.join(" / ") || ""}${l.open ? " with unticked to-dos" : ""}: ${list.length} found\n${list.slice(0, full).map((n) => { const x = l.open ? n.blocks.filter((b) => b.k === "c" && !b.done).map((b) => `[ ] ${b.text}`) : text(n); return `[${refs.add("note", n.id, n.title || "Untitled note")}] "${n.title || "Untitled"}"\n${x.join("\n").slice(0, size)}`; }).join("\n\n")}${list.length > full ? `\nOther titles: ${list.slice(full, full + 30).map((n) => n.title || "Untitled").join("; ")}` : ""}`;
    }
    case "diary": {
      const list = d.diary.filter((x) => x.text?.trim() && inSpan(x.date, l) && has(x.text, l.words)).sort((a, b) => b.date.localeCompare(a.date));
      return `DIARY ${span(l)}: ${list.length} days\n${list.slice(0, small ? 4 : 14).map((x) => `[${refs.add("diary", x.date, `Diary ${x.date.slice(8)}/${x.date.slice(5, 7)}`)}] ${x.date}${x.mood ? ` mood ${x.mood}/5` : ""}: ${x.text!.slice(0, small ? 250 : 700)}`).join("\n")}`;
    }
    case "ipos": {
      const list = d.ipos.filter((i) => has(`${i.name} ${i.apps.map((a) => a.name).join(" ")}`, l.words)).sort((a, b) => ipoDay(b).localeCompare(ipoDay(a)));
      const say = (t: ReturnType<typeof ipoTotals>) => `${t.applied} applied, ${t.allotted} allotted, profit ${m(t.profit)}, still to come back ${m(t.due)}`;
      const years = [...new Set(list.map((i) => fyOf(ipoDay(i) || d.day)))];
      return `IPOS all: ${say(ipoTotals(list))}\n${years.map((y) => `${y}: ${say(ipoTotals(list, y))}`).join("\n")}\nBy demat: ${byDemat(list).map((x) => `${x.name} ${x.allotted}/${x.applied} allotted, profit ${m(x.profit)}`).join("; ")}\nTo collect: ${collectFrom(list).map((x) => `${x.name} ${m(x.amount)}`).join("; ") || "nothing"}\n${list.slice(0, small ? 6 : 15).map((i) => `[${refs.add("ipo", i.id, `${i.name} IPO`)}] ${i.name}: ${i.apps.map((a) => `${a.name} ${stageOf(i, a)}`).join(", ")}`).join("\n")}`;
    }
    case "investments": {
      const s = summary(d.holdings, d.day);
      return `INVESTMENTS now ${m(s.current)}, put in ${m(s.invested)}, gain ${m(s.current - s.invested)}\n${d.holdings.filter((h) => !h.closed).slice(0, 40).map((h) => `${h.name} (${h.asset})${h.where ? ` at ${h.where}` : ""} ${m(holdingValue(h, d.day))}${h.maturity ? `, matures ${h.maturity}` : ""}`).join("\n")}`;
    }
    case "budget": {
      const k = monthKey(l.from || d.day), rows = budgetLeft(inHome(d.txns, d.accounts), d.plans, k, d.rollover);
      return rows.length ? `BUDGET ${k}\n${rows.map((r) => `${r.name}: planned ${m(r.target + r.carried)}, spent ${m(r.spent)}, ${r.left < 0 ? `over by ${m(-r.left)}` : `left ${m(r.left)}`}`).join("\n")}` : `BUDGET ${k}: none set. Spent so far: ${periodSummary(inHome(d.txns, d.accounts), k).byCat.slice(0, 10).map(([c, v]) => `${c} ${m(v)}`).join("; ")}`;
    }
    case "upcoming": {
      const bal = balances(d.accounts, d.txns);
      return `COMING UP\nMoney with people: ${dues(d.accounts, bal, d.day).map((x) => `${x.name} ${m(Math.abs(x.amount))} ${dueText(x.days).toLowerCase()}`).join("; ") || "no due dates"}\nRepeats in 30 days: ${upcomingRecurring(d.recurring, d.day, 30).slice(0, 20).map((x: any) => `${x.r.note || x.r.category} ${m(x.r.amount)} on ${x.date} (${describe(x.r)})`).join("; ") || "none"}\nInvestments maturing: ${d.holdings.filter((h) => !h.closed && h.maturity && h.maturity >= d.day).map((h) => `${h.name} ${h.maturity}`).join("; ") || "none"}\nWallet expiring: ${d.cards.filter((c) => !isSecretType(c.cardType)).flatMap((c) => { const e = expiries(c)[0]; return e && e.days <= 90 ? [`${typeOf(c.cardType).label} in ${e.days} days`] : []; }).join("; ") || "none"}\nGoals: ${d.goals.map((g) => { const s = goalState(g, bal, d.day); return `${g.name} ${m(s.saved)} of ${m(g.target)}${g.by ? ` by ${g.by}` : ""}${s.perMonth ? `, needs ${m(s.perMonth)} a month` : ""}`; }).join("; ") || "none"}`;
    }
    case "compare": {
      const from = l.from || `${monthKey(d.day)}-01`, to = l.to && l.to < d.day ? l.to : d.day;
      const before = periodBefore(from, to);
      const of = (a: string, b: string) => profitLoss(inHome(d.txns.filter((t) => t.date >= a && t.date <= b), d.accounts));
      const now = of(from, to), old = of(before.from, before.to);
      const was = new Map(old.expense.map((c) => [c.name, c.amount])), is = new Map(now.expense.map((c) => [c.name, c.amount]));
      const rows = [...new Set([...is.keys(), ...was.keys()])].map((k) => ({ k, a: is.get(k) || 0, b: was.get(k) || 0 })).sort((x, y) => Math.abs(y.a - y.b) - Math.abs(x.a - x.b)).slice(0, 20);
      const by = (a: number, b: number) => `${a >= b ? "+" : "-"}${m(Math.abs(a - b))}`;
      return `COMPARE ${from} to ${to} with ${before.from} to ${before.to}\nSpent ${m(now.totalExpense)}, before ${m(old.totalExpense)} (${by(now.totalExpense, old.totalExpense)}). Income ${m(now.totalIncome)}, before ${m(old.totalIncome)} (${by(now.totalIncome, old.totalIncome)}).\n${rows.map((r) => `${r.k}: ${m(r.a)}, before ${m(r.b)} (${by(r.a, r.b)})`).join("\n")}`;
    }
    case "forecast": {
      const f = forecast(d);
      return `FORECAST for ${f.end} (an estimate by the app, ${f.days} days left)\nIn hand now, mine only ${m(f.mine)}. Repeats still to come: in ${m(f.repeatIn)}, out ${m(f.repeatOut)}. Usual other spending ${m(f.daily)} a day (last ${f.basis} days), so about ${m(f.usual)} more. Likely left at the end: ${m(f.left)}.${f.days ? ` Safe to spend a day without going below zero: ${m(Math.max(0, f.safe))}.` : ""}${f.dues ? ` Card and loan dues not taken off: ${m(f.dues)}.` : ""}`;
    }
    case "checkup": {
      const c = checkup(inHome(d.txns, d.accounts), monthKey(l.from || d.day), d.day);
      return `MONTH ${c.month}${c.running ? " (still running, compared with the same days of earlier months)" : ""}: spent ${m(c.spent)}${c.months ? ` (usual ${m(c.usualOut)})` : ""}, income ${m(c.income)}, kept ${m(c.kept)}\nBiggest: ${c.top.map(([k, v]) => `${k} ${m(v)}`).join("; ")}\nChanged most: ${c.moved.map((x) => `${x.name} ${m(x.now)} (usual ${m(x.usual)})`).join("; ") || "nothing"}\nUnusual:\n${c.unusual.map((x) => `${row(x.t)}, usual ${m(x.usual)}`).join("\n") || "none"}\nRepeats every month: ${c.repeats.map((x) => `${x.name} ${m(x.amount)}`).join("; ") || "none"}\nMaybe written twice:\n${c.twins.map((x) => `${row(x.a)} and ${row(x.b)}`).join("\n") || "none"}`;
    }
  }
}

/** The period just before: the same days of the month before when it starts on the 1st, else as many days. */
export function periodBefore(from: string, to: string) {
  const len = Math.round((Date.parse(to) - Date.parse(from)) / 86400_000);
  if (from.endsWith("-01") && from.slice(0, 7) === to.slice(0, 7)) {
    const r = monthRange(shift(from.slice(0, 7), -1)), whole = to === monthRange(from.slice(0, 7)).to;
    const same = `${r.from.slice(0, 8)}${to.slice(8)}`;
    return { from: r.from, to: whole || same > r.to ? r.to : same };
  }
  return { from: addDays(from, -len - 1), to: addDays(from, -1) };
}

/** What will likely be in hand when the month ends: my money, repeats still due, and the usual spending a day. */
export function forecast(d: AskData) {
  const end = monthRange(monthKey(d.day)).to, days = Math.max(0, Math.round((Date.parse(end) - Date.parse(d.day)) / 86400_000));
  const bal = balances(d.accounts, d.txns), mine = whoseMoney(d.accounts, bal).mine, dueNow = totals(d.accounts, bal).dues;
  const due = days ? upcomingRecurring(d.recurring, d.day, days) : [];
  const sum = (kind: string) => due.filter((x) => (x.r as any).kind === kind).reduce((s, x) => s + x.r.amount, 0);
  // Repeats are counted on their own, so what they are made of is left out of the usual day.
  const repeats = new Set(d.recurring.map((r) => norm(`${(r as any).category || ""}|${(r as any).note || ""}`)));
  const first = d.txns.reduce((a, t) => (t.date < a ? t.date : a), d.day);
  const start = first > addDays(d.day, -90) ? first : addDays(d.day, -90), basis = Math.max(1, Math.round((Date.parse(d.day) - Date.parse(start)) / 86400_000));
  const daily = inHome(d.txns, d.accounts).filter((t) => t.kind === "expense" && t.date > start && t.date <= d.day && !repeats.has(norm(`${t.category || ""}|${t.note || ""}`)) && t.category !== "Balance fix").reduce((s, t) => s + t.amount, 0) / basis;
  const repeatIn = sum("income"), repeatOut = sum("expense"), usual = daily * days, left = mine + repeatIn - repeatOut - usual;
  return { end, days, mine, repeatIn, repeatOut, daily, usual, left, safe: days ? (mine + repeatIn - repeatOut) / days : 0, basis, dues: dueNow };
}

export function runLooks(looks: Look[], d: AskData, refs: Refs, small = false) {
  const max = small ? 6000 : 24000;
  let out = `Today: ${d.day}\n${moneyNote()}`;
  for (const l of looks) { const part = run(l, d, refs, small); out += `\n\n${part.length > max / 2 ? `${part.slice(0, max / 2)}\n(cut short)` : part}`; }
  return out.slice(0, max);
}

/** The refs an answer cites, in order, and the answer without them. */
export function citations(text: string, all: Source[]) {
  const used: Source[] = [];
  const clean = text.replace(/ ?\[((?:[enpdi]\d+)(?:\s*[,;]\s*[enpdi]\d+)*)\]/g, (_, l: string) => {
    for (const ref of l.split(/\s*[,;]\s*/)) { const s = all.find((x) => x.ref === ref); if (s && !used.includes(s)) used.push(s); }
    return "";
  });
  return { text: clean, used };
}

const numbers = (s: string) => new Set([...s.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((x) => Number(x[0].replace(/,/g, ""))));
/** Money in the answer that is in neither the looked-up data nor the question: the AI's own sum, or a mistake. */
export function ownSums(answer: string, given: string) {
  const known = numbers(given), whole = new Set([...known].map(Math.round));
  const out = new Set<string>();
  for (const x of answer.matchAll(/(?:₹|\bRs\.?|\bINR)\s*(\d[\d,]*(?:\.\d+)?)(?!\s*(?:k|l|lakh|cr)\b)/gi)) {
    const n = Number(x[1].replace(/,/g, "").replace(/\.$/, ""));
    if (n > 0 && !known.has(n) && !whole.has(Math.round(n))) out.add(x[0].trim());
  }
  return [...out].slice(0, 4);
}
