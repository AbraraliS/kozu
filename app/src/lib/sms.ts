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
const NOT_NAME = /^(your|you|a\/?c|ac|acct|account|card|vpa|upi|imps|neft|rtgs|nach|ach|bank|the|self a\/c|date|mobile|beneficiary|ref|rs|inr)\b|\d{4,}|^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/i;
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

/** What a payment app wrote ("Ravi paid you ₹500", "₹250 paid to Chai Point"), else read like a bank message. */
const NOTICE_SKIP = /\b(request(?:s|ed|ing)?|reminds?|scratch card|rewards?|voucher|pending|processing|try again|expired|split|pay now|upcoming)\b/i;
const PAID = "(?:paid|sent|transferred)", HOW = "(?:₹|rs\\.?|inr)\\s*([\\d,]+(?:\\.\\d{1,2})?)", WHO = "([^₹\\n]{2,50}?)(?=\\s*(?:[.,!:;(\\n]|$|\\b(?:successfully|successful|was|is|has|via|using|from|on|upi)\\b))";
const NOTICE_RES: [RegExp, "in" | "out", number, number][] = [
  [new RegExp(`^(.{2,50}?)\\s+(?:has |have )?${PAID}\\s+you\\s+${HOW}`, "i"), "in", 2, 1],
  [new RegExp(`\\breceived\\s+${HOW}\\s+from\\s+${WHO}`, "i"), "in", 1, 2],
  [new RegExp(`${HOW}\\s+(?:has been |was )?received\\s+from\\s+${WHO}`, "i"), "in", 1, 2],
  [new RegExp(`\\b(?:you(?:'ve| have)?\\s+)?${PAID}\\s+${HOW}\\s+to\\s+${WHO}`, "i"), "out", 1, 2],
  [new RegExp(`${HOW}\\s+(?:has been |was )?${PAID}\\s+to\\s+${WHO}`, "i"), "out", 1, 2],
  [new RegExp(`\\bpayment of\\s+${HOW}\\s+(?:made |done )?to\\s+${WHO}`, "i"), "out", 1, 2],
];
export function readNotice(title: string, text: string): BankSms | null {
  const t = title.replace(/\s+/g, " ").trim(), b = text.replace(/\s+/g, " ").trim(), s = `${t}. ${b}`;
  if (OTP_RE.test(s) || SKIP_RE.test(s) || NOTICE_SKIP.test(s)) return null;
  const more = readBankSms(s);
  for (const part of [t, b]) for (const [re, direction, amt, who] of NOTICE_RES) {
    const m = part.match(re);
    const amount = m ? Number(m[amt].replace(/,/g, "")) : 0;
    if (!m || !(amount > 0)) continue;
    const party = m[who].replace(/^(?:mr|mrs|ms)\.?\s+/i, "").trim();
    const category = guess(categoriesFor(direction === "out" ? "expense" : "income"), party);
    return { amount, direction, method: "upi", ...(NOT_NAME.test(party) ? {} : { party }), category, last4: more?.last4, vpa: more?.vpa, ref: more?.ref, date: more?.date, balance: more?.balance };
  }
  return more;
}

/** Which channel told about a payment: the SMS inbox, one app ("n:<package>:<time>"), or the bank's mail ("m:..."). */
const channel = (id: string) => (id.startsWith("n:") ? id.split(":")[1] : id.startsWith("m:") ? "mail" : "sms");
const SAME_MS = 10 * 60_000;
export const payeeKey = (s: Pick<BankSms, "vpa" | "party">) => (s.vpa || s.party || "").toLowerCase().trim();
/** What the person made of this payee last time (name, category, whose page): the newest entry they kept. */
export function learned(payee: string, direction: "in" | "out", txns: any[], accounts: Account[]) {
  if (!payee) return undefined;
  const party = (id?: string) => { const a = accounts.find((x) => x.id === id); return a && !a.archived && isParty(a) ? a.id : undefined; };
  let best: any;
  for (const t of txns) {
    if (t.payee !== payee || t.splits?.length) continue;
    const out = t.kind === "expense" || (t.kind === "transfer" && !!party(t.to)), into = t.kind === "income" || (t.kind === "transfer" && !!party(t.from));
    if (direction === "out" ? !out : !into) continue;
    if (!best || `${t.date}${t.time || ""}` > `${best.date}${best.time || ""}`) best = t;
  }
  return best ? { kind: best.kind as "expense" | "income" | "transfer", category: best.category as string | undefined, note: best.note as string | undefined, page: party(direction === "out" ? best.to : best.from) } : undefined;
}

type InboxSms = { _id: string; address: string; body: string; date: number; /** Title of an app notification. */ title?: string };
const titleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** Money sent to a credit card: by its UPI ID, or through an app that pays card bills. */
const CARD_BILL = /\b(?:cc\.91|ccpay\.)\d|\.cc@idfc|\bcred\b|credit ?card|\bcard ?(?:bill|payment)\b|\bbbps\b|billdesk/i;
const BILL_MS = 3 * 86400_000;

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
  /** Saved entries this batch also told about: they keep the message ids so it is matched only once. */
  const touched: any[] = [];
  const saved = Object.values(data.txn) as any[];
  for (const x of [...saved, ...Object.values(data.pending)] as any[]) for (const id of x.also || []) seen.add(String(id));
  const change = (list: any[], stored: any) => { let c = list.find((x) => x.id === stored.id); if (!c) { c = { ...stored, proposal: stored.proposal && { ...stored.proposal } }; list.push(c); } return c; };
  const add: any[] = [];
  let newest = since;
  for (const m of list) {
    newest = Math.max(newest, m.date + 1);
    if (seen.has(String(m._id))) continue;
    const s = m.title != null ? readNotice(m.title, m.body) : readBankSms(m.body, m.address);
    if (!s) continue;
    const id = String(m._id);
    // Another channel already told about this payment (the bank's SMS and the app's notification): one entry.
    const told = (x: any) => [x.smsId, ...(x.also || [])].filter(Boolean).map((v) => channel(String(v)));
    const same = (x: any, amount: number, dir: string, at: number) => amount === s.amount && dir === s.direction && Math.abs(at - m.date) <= SAME_MS && !(x.ref && s.ref && x.ref !== s.ref) && told(x).length > 0 && !told(x).includes(channel(id));
    const dirOf = (k: string, from?: string) => (k === "income" ? "in" : k === "expense" ? "out" : isParty(accounts.find((a) => a.id === from)) ? "in" : "out");
    const twin = [...add, ...joined.filter((x) => x.proposal), ...(Object.values(data.pending) as any[]).filter((p) => !joined.some((j) => j.id === p.id))].find((x) => x.source === "sms" && same(x, x.proposal.amount, dirOf(x.proposal.kind, x.proposal.from), x.at));
    if (twin) {
      const x = add.includes(twin) || joined.includes(twin) ? twin : change(joined, twin);
      x.also = [...(x.also || []), id];
      x.proposal.also = x.also;
      if (s.ref && !x.ref) { x.ref = s.ref; x.proposal.ref = s.ref; refs.add(s.ref); }
      // The app knows the name, the bank knows the account: keep the better of each.
      if (!x.proposal.note && s.party) { x.proposal.note = titleCase(s.party); x.proposal.payee ||= payeeKey(s); if (s.category && x.proposal.category === "Other") x.proposal.category = s.category; }
      const own = s.last4 ? matchAccount({ ...s, method: "other" }, accounts.filter((a) => a.last4), m.address) : undefined;
      if (own?.last4 && (own.last4.endsWith(s.last4!) || s.last4!.endsWith(own.last4))) { if (s.direction === "out") x.proposal.from = own.id; else x.proposal.to = own.id; }
      seen.add(id);
      continue;
    }
    const at = (t: any) => new Date(`${t.date}T${t.time || "12:00"}:00`).getTime();
    const booked = saved.find((t) => { const c = touched.find((x) => x.id === t.id) || t; return same(c, t.amount, dirOf(t.kind, t.from), at(t)); });
    if (booked) { const c = change(touched, booked); c.also = [...(c.also || []), id]; seen.add(id); continue; }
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
    // Money the IPO tracker already booked on this page (a refund, or what was sent to apply) is not suggested again.
    const day = s.date || date;
    const near = (t: any, days: number) => Math.abs(Date.parse(t.date) - Date.parse(day)) <= days * 86400_000;
    const mineSide = (t: any) => (s.direction === "in" ? t.to : t.from);
    const ipo = saved.find((t) => t.ipo && t.amount === s.amount && mineSide(t) && (!acc || mineSide(t) === acc.id) && near(t, 5) && !(touched.find((x) => x.id === t.id) || t).also?.length);
    if (ipo) { const c = change(touched, ipo); c.also = [id]; seen.add(id); if (s.ref) refs.add(s.ref); continue; }
    // One written by hand for the same amount, page and day: suggested, but marked.
    const maybe = saved.find((t) => !t.smsId && !t.ipo && !t.also?.length && t.amount === s.amount && near(t, 1) && (!acc || mineSide(t) === acc.id) && dirOf(t.kind, t.from) === s.direction && !add.some((x) => x.maybe === t.id));
    // A bill payment tells twice: the bank account it left and the card it reached. It is one move between two pages, not
    // spending and not income. The bank page is only filled in when the other message plainly paid a card.
    const acts = m.title == null && acc?.kind === "card" && s.direction === "in" && /\bpayment\b/i.test(m.body) && !/\b(refund|cashback|reversal|reversed)\b/i.test(m.body);
    const open = [...add, ...joined.filter((x) => x.proposal), ...(Object.values(data.pending) as any[]).filter((p) => p.source === "sms" && !joined.some((j) => j.id === p.id))];
    const half = (x: any) => x.proposal && Number(x.proposal.amount) === s.amount && Math.abs(x.at - m.date) <= BILL_MS;
    const other = acts ? open.find((x) => half(x) && x.proposal.kind === "expense" && x.proposal.from && x.proposal.from !== acc!.id && CARD_BILL.test(`${x.proposal.payee || ""} ${x.proposal.note || ""}`))
      : s.direction === "out" && acc && acc.kind !== "card" && CARD_BILL.test(`${s.vpa || ""} ${s.party || ""}`) ? open.find((x) => half(x) && x.cardBill && !x.proposal.from) : undefined;
    if (other) {
      const x = add.includes(other) || joined.includes(other) ? other : change(joined, other);
      const { category: _c, ...rest } = x.proposal;
      x.proposal = { ...rest, kind: "transfer", from: acts ? x.proposal.from : acc!.id, to: acts ? acc!.id : x.proposal.to, note: "Card bill", also: [...(x.also || []), id] };
      x.also = x.proposal.also;
      x.cardBill = true;
      if (s.ref) refs.add(s.ref);
      seen.add(id);
      continue;
    }
    const party = accounts.find((a) => isParty(a) && s.party && [a.name, ...(a.aliases || "").split(",")].some((n) => n.trim().toLowerCase() === s.party!.toLowerCase()));
    const note = s.party ? titleCase(s.party) : s.method === "atm" ? "ATM" : "";
    const summary = [s.direction === "out" ? "Debited" : "Credited", `INR ${s.amount}`, s.method === "other" ? "" : s.method?.toUpperCase()].filter(Boolean).join(" ");
    let proposal: Proposal;
    if (s.method === "atm") proposal = { kind: "transfer", amount: s.amount, from: acc?.id, to: accounts.find((a) => a.kind === "cash")?.id, note: "ATM withdrawal", date, time, confidence: "high", text: summary };
    else if (acts) proposal = { kind: "transfer", amount: s.amount, to: acc!.id, note: "Card bill", date, time, confidence: "low", text: summary };
    else if (party) proposal = s.direction === "out"
      ? { kind: "transfer", amount: s.amount, from: acc?.id, to: party.id, note, date, time, confidence: "high", text: summary }
      : { kind: "transfer", amount: s.amount, from: party.id, to: acc?.id, note, date, time, confidence: "high", text: summary };
    else proposal = s.direction === "out"
      ? { kind: "expense", amount: s.amount, from: acc?.id, category: s.category || "Other", note, date, time, confidence: "high", text: summary }
      : { kind: "income", amount: s.amount, to: acc?.id, category: s.category || "Other", note, date, time, confidence: "high", text: summary };
    const payee = payeeKey(s), last = s.method === "atm" || acts ? undefined : learned(payee, s.direction, saved, accounts);
    if (last && !party) {
      const base = { ...proposal, note: last.note || note };
      if (last.page) proposal = { ...base, kind: "transfer", category: undefined, from: s.direction === "out" ? acc?.id : last.page, to: s.direction === "out" ? last.page : acc?.id };
      else if (last.kind !== "transfer") proposal = { ...base, category: last.category || proposal.category };
    }
    // The person's own rules (Settings › Money › Rules) sort it before review; the sender id can be matched too.
    if (rules?.length && !proposal.action && !acts) proposal = applyRules(rules, proposal as any, { accounts, sender: m.address }).entry as Proposal;
    Object.assign(proposal, { smsId: String(m._id), ...(s.ref ? { ref: s.ref } : {}), ...(payee ? { payee } : {}) });
    if (s.ref) refs.add(s.ref);
    seen.add(String(m._id));
    add.push({ source: "sms", proposal, raw: summary, smsId: String(m._id), at: m.date, ref: s.ref, ...(acts ? { cardBill: true } : {}), ...(maybe ? { maybe: maybe.id } : {}) });
  }
  return { add, joined, touched, newest };
}
