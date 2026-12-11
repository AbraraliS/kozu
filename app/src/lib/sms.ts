// Bank, card and UPI SMS -> diary entries waiting for one tap. Read on the phone only; the SMS text
// never leaves it. OTPs, offers, failed and declined payments are skipped.
// Tested against made-up samples of every common Indian bank format: tests/fixtures/sms-in.ts.
import { Account, categoriesFor, Cat, isParty } from "./money";
import type { Proposal } from "./parse";
import { OTP_RE } from "./redact";
import { applyRules, type Rule } from "./rules";

export type BankSms = {
  amount: number;
  direction: "out" | "in";
  last4?: string;
  party?: string;
  vpa?: string;
  ref?: string;
  balance?: number;
  date?: string;
  method?: "upi" | "card" | "atm" | "neft" | "imps" | "other";
  category?: string;
};

// Login, payment and mandate codes. Kept in step with OTP in modules/kosh-sms SmsAlertReceiver.kt: a message that
// matches never reaches JavaScript, is never stored and never goes to the AI.
export { OTP_RE };
/** True for any login, payment or mandate code message: such a message is dropped on the phone at once. */
export const isSensitiveSms = (body: string) => OTP_RE.test(String(body || "").replace(/\s+/g, " "));

// Offers, failed or future payments, requests and reminders: not money that moved.
export const SKIP_RE = /\b(offer|win|cashback upto|pre-?approved|apply now|eligible|loan of|congratulations|declined|failed|unsuccessful|reversed? (?:will|shall)|will be (?:debited|deducted|charged)|is due|due (?:on|by|date)|reminder|minimum amount due|statement|has requested|requested money|collect request|request of|e-?mandate (?:of|for)|autopay (?:of|set)|scheduled for)\b/i;
const OUT = /\b(debited|spent|paid|withdrawn|sent|purchase|txn of|transaction of|transferred to|deducted|dr\b)/i;
const IN = /\b(credited|received|deposited|refund(?:ed)?|cr\b|added to)/i;
const CUR = String.raw`(?:rs\.?|inr|₹)`;
const NUM = String.raw`(\d[\d,]*(?:\.\d{1,2})?)`;
// Balance and limit figures, with or without a word before ("Avl Bal for A/c XX12 is Rs 5", "Total Bal:Rs.10CR",
// "Avlbl Amt:Rs.10", "Avl Lmt Rs 49", "Updated Balance: Rs.401"). Removed before the amount is looked for.
const BAL_RE = new RegExp(String.raw`\b(?:(?:(?:total|updated|avl|avlbl|avail(?:able)?|clear|closing|net)\.?\s*)+(?:bal(?:ance)?|limit|lmt|amt|amount)|bal(?:ance)?)\b.{0,30}?${CUR}\s*${NUM}(?:\s*cr\b)?`, "gi");
const AMT_RE = new RegExp(`${CUR}\\s*${NUM}`, "i");
const VERB_AMT_RE = new RegExp(String.raw`\b(?:debited|credited|deducted|withdrawn|paid|sent|received)\s+(?:by|for|with|of)?\s*${NUM}\b`, "i");

const MONS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const ymd = (y: number, m: number, d: number) =>
  m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y < 100 ? y + 2000 : y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : undefined;
/** The first real date in the message: 2026-12-07, 03Dec26, 08-Dec-26, 05/12/26, 03-12-2026. */
export function smsDate(s: string): string | undefined {
  const iso = s.match(/\b(20\d{2})-(\d{2})-(\d{2})/);
  if (iso) return ymd(+iso[1], +iso[2], +iso[3]);
  for (const m of s.matchAll(/\b(\d{1,2})[-/ ]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-/ ,]?\s*'?(\d{2,4})\b/gi)) {
    const d = ymd(+m[3], MONS.indexOf(m[2].toLowerCase()) + 1, +m[1]);
    if (d) return d;
  }
  for (const m of s.matchAll(/\b(\d{1,2})([-/.])(\d{1,2})\2(\d{2}|\d{4})\b/g)) {
    const d = ymd(+m[4], +m[3], +m[1]);
    if (d) return d;
  }
  return undefined;
}

// Who the money went to or came from, best pattern first. Each is tried on every match until one is a name.
const STOP = String.raw`(?=\s+(?:on|ref|refno|upi|via|for|from|avl|avbl|a\/c|dated|not you|info|total|thru|is|has|and|[A-Za-z]+ bank)\b|\s*[.,;:(]|\s*$)`;
const NAME = String.raw`([A-Za-z][A-Za-z0-9 .&'-]{1,40}?)`;
const PARTY_RES = [
  new RegExp(String.raw`\b(?:upi|neft|imps|rtgs|nach|ach)(?:\/[A-Za-z0-9-]+)*\/${NAME}(?=\s+(?:not you|[A-Za-z]+ bank)\b|[\/.,;]|\s*$)`, "gi"),
  new RegExp(String.raw`\b(?:trf to|transfer to|paid to|sent to|to|towards|at)\s+(?:vpa\s+)?${NAME}${STOP}`, "gi"),
  new RegExp(String.raw`[;.]\s*${NAME}\s+credited\b`, "gi"),
  new RegExp(String.raw`(?:^|\s)@\s*${NAME}${STOP}`, "gi"),
  new RegExp(String.raw`\b(?:from|by)\s+(?:vpa\s+)?${NAME}${STOP}`, "gi"),
  new RegExp(String.raw`\bon\s+${NAME}(?=\s*[.,;]|\s+avl)`, "gi"),
];
const NOT_NAME = /^(your|you|a\/?c|ac|acct|account|card|vpa|upi|imps|neft|rtgs|nach|ach|bank|the|self a\/c|date|mobile|beneficiary|ref)\b|\d{4,}|^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/i;
function findParty(s: string) {
  for (const re of PARTY_RES) {
    for (const m of s.matchAll(re)) {
      const p = m[1].trim().replace(/[\s.'-]+$/, "");
      if (p.length >= 2 && !NOT_NAME.test(p) && !/\bbank$/i.test(p)) return p;
    }
  }
  return undefined;
}

function guess(list: Cat[], s: string) {
  const t = ` ${s.toLowerCase()} `;
  for (const [name, , , kw] of list) if (kw.some((w) => t.includes(w))) return name;
  return undefined;
}

export function readBankSms(body: string, sender = ""): BankSms | null {
  const s = String(body || "").replace(/\s+/g, " ").trim();
  if (!s || OTP_RE.test(s) || SKIP_RE.test(s)) return null;
  // Available balance can appear before the transaction amount.
  const balances = [...s.matchAll(BAL_RE)];
  const transaction = s.replace(BAL_RE, " ");
  const amt = transaction.match(AMT_RE) || transaction.match(VERB_AMT_RE);
  if (!amt) return null;
  const amount = Number(amt[1].replace(/,/g, ""));
  if (!(amount > 0)) return null;
  // The first verb decides: "debited ... credited to X" is money going out.
  const o = transaction.search(OUT);
  const i = transaction.search(IN);
  if (o < 0 && i < 0) return null;
  const direction: "out" | "in" = o >= 0 && (i < 0 || o < i) ? "out" : "in";
  const acct = s.match(/(?<![a-z])(?:a\/?c|acct|account|card|ac)\.?\s*(?:no\.?|number|ending(?:\s*(?:with|in))?)?\s*[:\-]?\s*[xX*.#\s]*(\d{3,6})\b/i)?.[1];
  const last4 = acct ? acct.slice(-4) : undefined;
  const vpa = s.match(/\b([a-z0-9._-]{2,}@[a-z]{2,})\b/i)?.[1];
  const party = findParty(s);
  const ref =
    s.match(/\b(?:upi|imps|neft)[\/:](?:p2[mp]\/)?(\d{9,22})\b/i)?.[1] ||
    s.match(/(?:upi\s*ref(?:\s*no)?|ref(?:erence)?\s*(?:no|number)?|utr|txn\s*id|rrn)\s*[:.\-]?\s*([A-Z0-9]{6,22})/i)?.[1];
  const balNum = balances.find((b) => !/limit|lmt/i.test(b[0]))?.[1];
  const date = smsDate(s);
  const method: BankSms["method"] = /\batm\b|withdrawn/i.test(s) ? "atm"
    : /\bupi\b|\bvpa\b|[a-z0-9._-]@[a-z]{2,}/i.test(s) ? "upi"
    : /\bcard\b|\bpos\b/i.test(s) ? "card" : /\bneft\b/i.test(s) ? "neft" : /\bimps\b/i.test(s) ? "imps" : "other";
  const text = `${party || ""} ${vpa || ""} ${sender}`;
  const category = direction === "out" ? guess(categoriesFor("expense"), text) : guess(categoriesFor("income"), `${s}`);
  return { amount, direction, last4, party, vpa, ref, balance: balNum ? Number(balNum.replace(/,/g, "")) : undefined, date, method, category };
}

/** Which page an SMS belongs to: by card/account ending, then by bank name in the sender id. */
export function matchAccount(sms: BankSms, accounts: Account[], sender = "") {
  const live = accounts.filter((a) => !a.archived && !["person", "business"].includes(a.kind));
  if (sms.last4) {
    const hit = live.find((a) => a.last4 && (a.last4.endsWith(sms.last4!) || sms.last4!.endsWith(a.last4)));
    if (hit) return hit;
  }
  const snd = sender.toUpperCase();
  const byName = live.find((a) => a.name && snd.includes(a.name.replace(/\s+/g, "").toUpperCase().slice(0, 4)));
  if (byName) return byName;
  if (sms.method === "upi") return live.find((a) => a.kind === "wallet") || live.find((a) => a.kind === "bank");
  return live.find((a) => a.kind === (sms.method === "card" ? "card" : "bank"));
}

type InboxSms = { _id: string; address: string; body: string; date: number };
const titleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** Turns inbox messages into review items (pure, so it is tested): skips seen ones, keeps one item per bank
 * reference, and joins the two messages of a move between your own banks into one transfer. */
export function planSms(list: InboxSms[], since: number, data: { pending: Record<string, any>; txn: Record<string, any> }, smsDone: string[], accounts: Account[], rules?: Rule[]) {
  const seen = new Set([
    ...Object.values(data.pending).map((p: any) => String(p.smsId)),
    ...smsDone,
    ...Object.values(data.txn).map((t: any) => t.smsId).filter(Boolean).map(String),
  ]);
  const refs = new Set([...Object.values(data.txn), ...Object.values(data.pending)].map((t: any) => t.ref).filter(Boolean));
  // A move between two of your own banks sends two messages with one reference: join them into one transfer.
  const pendingByRef = new Map<string, any>();
  for (const p of Object.values(data.pending) as any[]) if (p.ref && p.source === "sms") pendingByRef.set(p.ref, { ...p }); // a copy: never edit the stored record
  const joined: any[] = [];
  const add: any[] = [];
  let newest = since;
  for (const m of list) {
    newest = Math.max(newest, m.date + 1);
    if (seen.has(String(m._id))) continue;
    const s = readBankSms(m.body, m.address);
    if (!s) continue;
    if (s.ref && refs.has(s.ref)) {
      const other = pendingByRef.get(s.ref) || add.find((x) => x.ref === s.ref);
      const own = matchAccount(s, accounts, m.address);
      const op = other?.proposal;
      if (op && own && !isParty(own) && Number(op.amount) === s.amount) {
        const otherAcc = op.kind === "expense" ? op.from : op.kind === "income" ? op.to : undefined;
        const otherOut = op.kind === "expense";
        if (otherAcc && otherAcc !== own.id && otherOut !== (s.direction === "out")) {
          const from = otherOut ? otherAcc : own.id;
          const to = otherOut ? own.id : otherAcc;
          const { category: _c, ...rest } = op;
          other.proposal = { ...rest, kind: "transfer", from, to, note: rest.note || "Own transfer" };
          other.raw = `Moved INR ${s.amount}`;
          if (!add.includes(other) && !joined.includes(other)) joined.push(other);
        }
      }
      seen.add(String(m._id));
      continue;
    }
    // No card or account number matched: with only one bank (or UPI) page, that is where it went.
    const banks = accounts.filter((a) => !a.archived && (a.kind === "bank" || (s.method === "upi" && a.kind === "wallet")));
    const acc = matchAccount(s, accounts, m.address) || (banks.length === 1 ? banks[0] : undefined);
    const d = new Date(m.date);
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const party = accounts.find((a) => isParty(a) && s.party && a.name.toLowerCase() === s.party.toLowerCase());
    const note = s.party ? titleCase(s.party) : s.method === "atm" ? "ATM" : "";
    const summary = [s.direction === "out" ? "Debited" : "Credited", `INR ${s.amount}`, s.method === "other" ? "" : s.method?.toUpperCase()].filter(Boolean).join(" ");
    let proposal: Proposal;
    if (s.method === "atm") proposal = { kind: "transfer", amount: s.amount, from: acc?.id, to: accounts.find((a) => a.kind === "cash")?.id, note: "ATM withdrawal", date, time, confidence: "high", text: summary };
    else if (party) proposal = s.direction === "out"
      ? { kind: "transfer", amount: s.amount, from: acc?.id, to: party.id, note, date, time, confidence: "high", text: summary }
      : { kind: "transfer", amount: s.amount, from: party.id, to: acc?.id, note, date, time, confidence: "high", text: summary };
    else proposal = s.direction === "out"
      ? { kind: "expense", amount: s.amount, from: acc?.id, category: s.category || "Other", note, date, time, confidence: "high", text: summary }
      : { kind: "income", amount: s.amount, to: acc?.id, category: s.category || "Other", note, date, time, confidence: "high", text: summary };
    // The person's own rules (Settings › Money › Rules) sort it before review; the sender id can be matched too.
    if (rules?.length && !proposal.action) proposal = applyRules(rules, proposal as any, { accounts, sender: m.address }).entry as Proposal;
    Object.assign(proposal, { smsId: String(m._id), ...(s.ref ? { ref: s.ref } : {}) });
    if (s.ref) refs.add(s.ref);
    seen.add(String(m._id));
    add.push({ source: "sms", proposal, raw: summary, smsId: String(m._id), at: m.date, ref: s.ref });
  }
  return { add, joined, newest };
}
