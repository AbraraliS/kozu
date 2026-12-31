// Bank messages about a credit card bill: "statement generated, total due, pay by", and "payment received". Read on the
// phone only. Exact or not at all: a message must name the card, one total and one due date, or it is left alone.
// Only the bank's own sender name counts, never a phone number, and no message can set who a bill is paid to.
import { BANKS, last4Of, bankIn, isCredit, type Bill, type BankId, type Heard } from "./bills";
import { paise, readDay } from "./cardbill";
import { OTP_RE } from "./redact";

/** The bank behind an SMS sender like "AX-HDFCBK-S". Promotional senders ("-P") and phone numbers are nobody. */
export function senderBank(address: string): BankId | undefined {
  const m = String(address || "").toUpperCase().trim().match(/^(?:[A-Z]{2}[- ])?([A-Z][A-Z0-9]{2,10})(?:-([A-Z]))?$/);
  return !m || m[2] === "P" ? undefined : (Object.keys(BANKS) as BankId[]).find((k) => BANKS[k].sender.test(m[1]));
}

const CUR = String.raw`(?:rs\.?|inr|₹)\s*`, NUM = String.raw`([\d,]*\d(?:\.\d{1,2})?)`;
const DAY = String.raw`(\d{1,2}[-/. ](?:\d{1,2}|[a-z]{3,9})[-/., ]+\d{2,4})\b`;
const CARD = /\bcard\b(?:\s+(?:account|a\/c|no\.?|number|ending|ending with|ending in|with|in))*\s*[:.]?\s*[x*•.\s]*(\d{2,4})\b/i;
const TOTAL = new RegExp(String.raw`\btotal\s*(?:(?:amount|amt\.?|payment|o\/s)\s*)?(?:due|payable|outstanding|of)\b\s*(?:is|of)?\s*[:\-]?\s*${CUR}${NUM}\s*(cr\b)?`, "gi");
const MIN = new RegExp(String.raw`\bmin(?:imum|\.)?\s*(?:(?:amount|amt\.?|payment)\s*)?(?:due|payable|of)?\s*(?:is|of)?\s*[:\-]?\s*${CUR}${NUM}`, "gi");
const DUE = new RegExp(String.raw`\b(?:due\s*(?:date|by|on)|payable\s*(?:by|on)|pay(?:ment)?\s*(?:by|before))\b\s*(?:is|on|by)?\s*[:\-]?\s*${DAY}`, "gi");
const LIMIT = new RegExp(String.raw`\b(?:avl|avail(?:able)?|credit|cash)\.?\s*(?:credit\s*)?(?:limit|lmt|bal(?:ance)?)\b.{0,30}?${CUR}${NUM}`, "gi");
// Not a bill or a payment: future, failed or taken back, an offer, or someone collecting an old debt.
const NOT = /\b(failed|declined|unsuccessful|revers(?:ed|al)|bounced|returned|not (?:been )?received|will be|convert|emi|offer|cashback|reward|voucher|overdue|legal|settlement|pre-?approved)\b/i;

export type Told = { kind: "bill"; bank: BankId; last: string; total: number; min?: number; due: string } | { kind: "paid"; bank: BankId; last: string; a: number; day?: string };
const one = <X>(list: (X | undefined)[]) => { const s = new Set(list); return s.size === 1 ? [...s][0] : undefined; };
const amount = (s: string) => { try { return paise(s); } catch { return undefined; } };

export function readCardSms(body: string, address: string): Told | null {
  const bank = senderBank(address), s = String(body || "").replace(/\s+/g, " ").trim();
  if (!bank || !s || s.length > 1000 || OTP_RE.test(s) || !/\b(?:credit card|sbi card|cardmember|card ?member)\b/i.test(s)) return null;
  const said = bankIn(s), last = CARD.exec(s)?.[1];
  if (!last || last.length === 3 || (said && said !== bank)) return null;
  // The payment first: its message can name a total too.
  if (/\bpayment\b/i.test(s) && /\b(?:received|credited)\b/i.test(s) && !NOT.test(s)) {
    const t = s.replace(LIMIT, " "), got = [...t.matchAll(new RegExp(CUR + NUM, "gi"))].map((m) => amount(m[1])), a = got[0];
    // "Received Rs 500. Total due Rs 900" names two amounts: the one beside the word payment or received is meant.
    const near = one([...t.matchAll(new RegExp(String.raw`\b(?:payment|received|credited)\b(?:\s+(?:of|for|with|a|payment|amount|your))*\s*${CUR}${NUM}`, "gi"))].map((m) => amount(m[1])));
    const v = got.length === 1 ? a : near;
    if (v) return { kind: "paid", bank, last, a: v, day: one([...t.matchAll(new RegExp(String.raw`\bon\s*:?\s*${DAY}`, "gi"))].map((m) => readDay(m[1]))) };
    return null;
  }
  if (NOT.test(s)) return null;
  const totals = [...s.matchAll(TOTAL)].map((m) => { const v = amount(m[1]); return v == null ? undefined : m[2] ? -v : v; });
  const total = totals.length ? one(totals) : undefined, dues = [...s.matchAll(DUE)].map((m) => readDay(m[1])), due = dues.length ? one(dues) : undefined;
  if (total == null || !due) return null;
  const mins = [...s.matchAll(MIN)].map((m) => amount(m[1])), min = mins.length ? one(mins) : undefined;
  return { kind: "bill", bank, last, total, due, ...(min != null && min <= Math.max(0, total) ? { min } : {}) };
}

/** The card a message means. Two digits ("ending 12") are enough only when one card of that bank fits. */
function resolve(bank: BankId, last: string, known: string[]) {
  const hits = [...new Set(known.filter((k) => k.startsWith(`${bank}-`) && k.endsWith(last)).map((k) => k.slice(-4)))];
  return hits.length === 1 ? hits[0] : last.length === 4 ? last : undefined;
}

type Sms = { _id: string; address: string; body: string; date: number };
const localDay = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
/** New bills and payments in the messages, oldest first. Nothing is stored of a message but these few facts. */
export function planCardSms(list: Sms[], bills: Bill[], cards: Record<string, any>[], place: (next: Omit<Bill, "id">, have: Bill[]) => (Omit<Bill, "id"> & { id?: string }) | null) {
  const now = [...bills], changed = new Set<string>();
  const known = [...now.map((b) => `${b.bank}-${b.last4}`), ...cards.filter(isCredit).flatMap((c) => { const b = bankIn(String(c.bank || "")); return b && last4Of(c).length === 4 ? [`${b}-${last4Of(c)}`] : []; })];
  const fresh: { d: string; id: string; bank: BankId; last4: string; a: number }[] = [];
  let made = 0;
  for (const m of [...list].sort((a, b) => a.date - b.date)) {
    const t = readCardSms(m.body, m.address);
    if (!t) continue;
    const last4 = resolve(t.bank, t.last, known), at = localDay(m.date);
    if (!last4) continue;
    if (t.kind === "paid") { fresh.push({ id: String(m._id), bank: t.bank, last4, a: t.a, d: t.day && t.day <= at ? t.day : at }); continue; }
    // A bill is due within about two months of its message; anything else was misread.
    const ahead = (Date.parse(t.due) - Date.parse(at)) / 86400_000;
    if (ahead < 0 || ahead > 62) continue;
    const next = place({ bank: t.bank, last4, day: at, due: t.due, total: t.total, min: t.min, from: "sms" }, now);
    if (!next) continue;
    const id = next.id || `new-${++made}`, i = now.findIndex((b) => b.id === id);
    if (i >= 0) now[i] = { ...next, id }; else now.push({ ...next, id });
    known.push(`${t.bank}-${last4}`);
    changed.add(id);
  }
  // Each payment belongs to the newest bill made on or before its day.
  for (const p of fresh) {
    const mine = now.filter((b) => b.bank === p.bank && b.last4 === p.last4).sort((a, b) => b.day.localeCompare(a.day));
    if (mine.some((b) => b.heard?.some((h) => h.id === p.id))) continue;
    const b = mine.find((x) => x.day <= p.d) || (mine[0] && Date.parse(mine[mine.length - 1].day) - Date.parse(p.d) <= 3 * 86400_000 ? mine[mine.length - 1] : undefined);
    if (!b) continue;
    const heard: Heard[] = [...(b.heard || []), { id: p.id, a: p.a, d: p.d }];
    now[now.indexOf(b)] = { ...b, heard };
    changed.add(b.id);
  }
  return now.filter((b) => changed.has(b.id)).map((b) => (b.id.startsWith("new-") ? { ...b, id: undefined as unknown as string } : b));
}
