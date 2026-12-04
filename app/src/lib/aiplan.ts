// The AI diary reader's rules and the pure step that turns its JSON into proposals. Kept apart from
// lib/ai.ts (network) so it is tested: whole stories with dates, new banks, money held for someone,
// paying on someone's behalf, and monthly duties.
import { type Account, type Kind, type Txn, addDays } from "./money";
import type { Proposal } from "./parse";

// A stable prompt prefix, so Ollama can reuse its cache between calls (much faster on 2 CPU cores).
export const DIARY_RULES = `You turn a personal money diary (English, Hindi, Gujarati or a mix, any script) into ledger actions.
It may be one line or a long story over many days. Read it all, in order, and give one item per money movement.
Each item has an "action":
- "add": a new money movement.
  kind "expense": spent from one of MY places ("from" = place, "category" = spending type).
  kind "income": earned into one of MY places ("to" = place).
  kind "transfer": between pages: my place to my place (deposit, withdraw, cash into bank), or between me and a person
  or business (lend, borrow, repay, settle). Giving to a person: from = my place, to = person. A person giving or
  returning: from = person, to = my place.
  Money someone hands me to keep or manage for them (or for someone else) is NOT income: it is a transfer from that
  person to my place, so their page shows I hold it.
  Buying or paying FOR someone ("X ke liye", "for X", "X ni dukan mate") is NOT my expense:
  it is a transfer from my place to that person, so they owe me. When they pay back, a transfer from them to my place
  for the full amount they sent; any difference stays on their page.
  Shop sales put the shop's money in my hands: from = "Shop" page, to = my place.
  My share of money that someone else received (a partner got paid and owes me half): kind "income" with to = that
  person (they now hold my money) for MY share only. Nothing moves in my places until they pay me.
- "repeat": a promise that repeats ("give him 5000 every month", "rent 8000 har mahine 5 tarikh"). Set kind, amount,
  from, to, "every": "month" or "week", "day" (1-31 for a month, 0-6 for a week day, Sunday = 0) and "start" (date).
  Do not also "add" it unless the text says it was already paid. If it is paid out of money I hold for someone, it goes
  from my place to THAT person's page (their money gets used), not to a shop, chemist or school.
- "balance": the owner states how much a place HOLDS now ("SBI me 20000 hai", "cash 3500 bache").
  Set "place" and "amount". For a person: amount > 0 if they owe me, < 0 if I owe them.
- "fix": the owner corrects an earlier entry ("petrol 600 tha, 500 nahi"). Set "ref" to the id of that entry from
  Recent and "amount" to the right amount.
- "delete": the owner wants an earlier entry removed. Set "ref" to its id from Recent.
Dates: every item gets "date" as YYYY-MM-DD. Today is given. "1/12" or "1 Dec" means day 1 of month 12. A date stays
until the story names a new one. Never a future date.
Places: use page names exactly as listed. A person not listed: their name with "newParty": true. A bank, wallet or
cash place not listed (a new bank account): its short name with "newPlace": "bank" or "wallet" or "cash". "Papa",
"mummy", "bhai", "brother" are people. If no place is said for a spend or income, use "Cash". UPI apps (GPay,
PhonePe, Paytm) mean the UPI page. An online order (Flipkart, Amazon) with no place said is paid from UPI.
Categories: use one of the listed names for spending or income. When none fits, give a short new name (1-2 words,
Title Case, like "Pet Care" or "Tuition Income"), never "Other" for something clear.
Amounts are rupee numbers (1L = 100000, 5k = 5000). Skip sentences with no money. Never invent a ref.
Reply with JSON only: {"items":[{"action":"add","kind":"","amount":0,"from":"","to":"","category":"","note":"","date":"","newParty":false,"newPlace":""}]}
Example (today 2026-03-20): "10/3 Meena didi gave me 50k to keep for her son's fees, I will pay the school 10k every
month on the 15th. 12/3 put 20k of it in HDFC. 14/3 bought a mixer on Amazon for 1850 for Ravi, he sent 1900."
{"items":[{"action":"add","kind":"transfer","amount":50000,"from":"Meena didi","to":"Cash","note":"To keep for son's fees","date":"2026-03-10","newParty":true},{"action":"repeat","kind":"transfer","amount":10000,"from":"Cash","to":"Meena didi","note":"School fees from her money","every":"month","day":15,"start":"2026-03-15"},{"action":"add","kind":"transfer","amount":20000,"from":"Cash","to":"HDFC","note":"Deposit","date":"2026-03-12","newPlace":"bank"},{"action":"add","kind":"transfer","amount":1850,"from":"UPI","to":"Ravi","note":"Mixer on Amazon","date":"2026-03-14","newParty":true},{"action":"add","kind":"transfer","amount":1900,"from":"Ravi","to":"UPI","note":"Paid back for mixer","date":"2026-03-14"}]}
Example: "Sunil ko client se 9000 mile, mera aadha baad me dega."
{"items":[{"action":"add","kind":"income","amount":4500,"to":"Sunil","note":"My half of client payment","newParty":true}]}`;

const PLACE_KINDS: Kind[] = ["bank", "wallet", "cash"];

/** A YYYY-MM-DD the model gave, kept only if real, not in the future and not absurdly old. */
export function validDate(d: unknown, day: string): string | undefined {
  const s = String(d || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
  const t = new Date(s + "T12:00:00");
  if (isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== s) return undefined;
  if (s > day || s < addDays(day, -400)) return undefined;
  return s;
}

/** The model's items as proposals. Unknown names become new pages (person, or the place kind it said). */
export function toProposals(items: any[], accounts: Account[], refs: Txn[], day: string, text: string, time?: string): Proposal[] {
  const pages = accounts.filter((a) => !a.archived);
  const byName = (n?: string) => {
    if (!n) return undefined;
    const l = String(n).toLowerCase().trim();
    return pages.find((a) => a.name.toLowerCase() === l || (a.aliases || "").toLowerCase().split(",").map((s) => s.trim()).includes(l));
  };
  const cash = pages.find((a) => a.kind === "cash")?.id;
  const out: Proposal[] = [];
  let lastDate = day;
  for (const e of items || []) {
    const action = e.action || "add";
    const amount = Number(e.amount);
    const date = validDate(e.date, day) || lastDate;
    lastDate = date;
    const at = date === day ? time : undefined;
    if (action === "fix" || action === "delete") {
      const t = refs[Number(String(e.ref || "").replace(/\D/g, "")) - 1];
      if (!t) continue;
      if (action === "fix" && !(amount > 0)) continue;
      out.push({ kind: t.kind, from: t.from, to: t.to, category: e.category || t.category, note: e.note || t.note || t.category || "", date: t.date, time: t.time,
        amount: action === "fix" ? amount : t.amount, was: t.amount, action, target: t.id, confidence: "high", text });
      continue;
    }
    if (action === "balance") {
      if (!Number.isFinite(amount) || !e.place) continue;
      const page = byName(e.place);
      const kind = PLACE_KINDS.includes(e.newPlace) ? e.newPlace : "bank";
      out.push({ kind: page && (page.kind === "person" || page.kind === "business") ? "transfer" : "income", amount, to: page?.id || `new:${String(e.place).trim()}`,
        newKind: page ? undefined : kind, note: "Balance", action: "balance", date, time: at, confidence: page ? "high" : "low", text });
      continue;
    }
    if (!(amount > 0) || !["expense", "income", "transfer"].includes(e.kind)) continue;
    const ref = (n: unknown) => {
      if (!n) return undefined;
      const page = byName(String(n));
      return page ? page.id : `new:${String(n).trim()}`;
    };
    const p: Proposal = { kind: e.kind, amount, note: String(e.note || ""), category: e.kind === "transfer" ? undefined : e.category || undefined, date, time: at, confidence: "high", text };
    if (e.kind !== "income") p.from = ref(e.from);
    if (e.kind !== "expense") p.to = ref(e.to);
    // An unknown name as the place of a spend or income is a guess, so it falls back to Cash, unless the model
    // says it is a new bank/wallet, or a person who now holds my share.
    if (e.kind === "expense" && (!p.from || p.from.startsWith("new:") && !e.newPlace)) p.from = cash;
    if (e.kind === "income" && (!p.to || p.to.startsWith("new:") && !e.newPlace && !e.newParty)) p.to = cash;
    const fresh = [p.from, p.to].find((r) => r?.startsWith("new:"));
    if (fresh) {
      if (PLACE_KINDS.includes(e.newPlace)) p.newKind = e.newPlace;
      else p.newParty = fresh.slice(4);
    }
    if (action === "repeat") {
      const every = e.every === "week" ? "week" : "month";
      const max = every === "week" ? 6 : 31;
      const d = Math.round(Number(e.day));
      // A start may be past or up to a year ahead ("from next month").
      const start = validDate(e.start, day) || (validDate(e.start, addDays(day, 366)) && String(e.start) > day ? String(e.start) : undefined) || date;
      p.action = "repeat";
      p.every = every;
      p.date = start;
      p.time = undefined;
      p.repeatDay = d >= (every === "week" ? 0 : 1) && d <= max ? d : every === "week" ? new Date(start + "T12:00:00").getDay() : Number(start.slice(8));
    }
    out.push(p);
  }
  return shares(onBehalf(out, accounts), accounts);
}

/** "Farhan got 5,500 from Joseph, he will send me half": money between two other people only matters for my share.
 *  A move with neither side one of my places becomes my share as income that the receiver holds for me (half, a
 *  third, a quarter); with no share said it stays for review, marked unsure. */
export function shares(list: Proposal[], accounts: Account[]): Proposal[] {
  const mine = (ref?: string) => !!ref && !ref.startsWith("new:") && !["person", "business"].includes(accounts.find((a) => a.id === ref)?.kind || "person");
  return list.map((p) => {
    if (p.action || p.kind !== "transfer" || mine(p.from) || mine(p.to) || !p.to) return p;
    const t = `${p.note} ${p.text}`.toLowerCase();
    const part = /\b(aadha|aadhe|adha|aadho|addho|half|50 ?%)\b/.test(t) ? 1 / 2 : /\b(tihai|third|ek tihai)\b/.test(t) ? 1 / 3 : /\b(chautha|quarter|25 ?%)\b/.test(t) ? 1 / 4 : 0;
    if (!part) return { ...p, confidence: "low" as const };
    const who = p.to.startsWith("new:") ? p.to.slice(4) : undefined;
    return { ...p, kind: "income" as const, from: undefined, amount: Math.round(p.amount * part * 100) / 100, category: "Other",
      note: p.note || "My share", newParty: who };
  });
}

/** Safety net for "bought X for Ravi, Ravi paid me back": when a spend is followed in the same story by a person
 *  paying back about the same amount (within 15%), and the spend names that person, it was on their behalf. */
export function onBehalf(list: Proposal[], accounts: Account[]): Proposal[] {
  const name = (ref?: string) => (ref?.startsWith("new:") ? ref.slice(4) : accounts.find((a) => a.id === ref)?.name || "");
  const isPerson = (ref?: string) => !!ref && (ref.startsWith("new:") || ["person", "business"].includes(accounts.find((a) => a.id === ref)?.kind || ""));
  return list.map((p, i) => {
    if (p.action || p.kind !== "expense") return p;
    const back = list.slice(i + 1).find((q) => !q.action && q.kind === "transfer" && isPerson(q.from) && Math.abs(q.amount - p.amount) <= p.amount * 0.15);
    if (!back) return p;
    const who = name(back.from);
    const said = `${p.note} ${p.text}`.toLowerCase();
    if (!who || !said.includes(who.toLowerCase())) return p;
    return { ...p, kind: "transfer" as const, to: back.from, category: undefined, newParty: back.from?.startsWith("new:") ? who : undefined };
  });
}

/** A long, many-part entry ("story"): several amounts with dates or several sentences. The offline reader
 *  is built for short lines, so these go to the AI first when it is connected. */
export function isStory(text: string) {
  const amounts = (text.match(/\d[\d,]*(?:\.\d+)?\s*(?:k|l|lakh|lac|hazar|rs|₹)?/gi) || []).filter((m) => /\d{2,}|\d\s*(k|l|lakh|lac)/i.test(m)).length;
  const dates = (text.match(/\b\d{1,2}\s*[/.-]\s*\d{1,2}\b|\b\d{1,2}\s*(?:tarikh|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/gi) || []).length;
  const sentences = text.split(/[.!?\n]|\s-\s/).filter((s) => s.trim().length > 12).length;
  return amounts >= 3 && (dates >= 2 || sentences >= 3);
}
