// Bank, card and UPI SMS -> diary entries waiting for one tap. Read on the phone only; the SMS text
// never leaves it. OTPs, offers, failed and declined payments are skipped.
import { Account, categoriesFor, Cat, isParty } from "./money";
import type { Proposal } from "./parse";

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

// Codes first (kept in step with OTP in modules/kosh-sms SmsAlertReceiver.kt), then offers and failed payments.
const SKIP = /\b(otp|one[ -]time[ -](?:password|passcode|code|pin)|verification[ -]code|security[ -]code|login[ -]code|auth(?:entication)?[ -]code|passcode|is your (?:[a-z]+ ){0,3}(?:code|pin)|do not share|never share (?:this|your) (?:code|otp)|offer|win|cashback upto|pre-?approved|apply now|eligible|loan of|congratulations|declined|failed|unsuccessful|reversed? (?:will|shall)|will be debited|due (?:on|by)|reminder|minimum amount due|statement)\b/i;
const OUT = /\b(debited|spent|paid|withdrawn|sent|purchase|txn of|transaction of|transferred to|deducted|dr\b)/i;
const IN = /\b(credited|received|deposited|refund(?:ed)?|cr\b|added to)/i;

function guess(list: Cat[], s: string) {
  const t = ` ${s.toLowerCase()} `;
  for (const [name, , , kw] of list) if (kw.some((w) => t.includes(w))) return name;
  return undefined;
}

export function readBankSms(body: string, sender = ""): BankSms | null {
  const s = String(body || "").replace(/\s+/g, " ");
  if (SKIP.test(s)) return null;
  // Available balance can appear before the transaction amount.
  const transaction = s.replace(/\b(?:avail(?:able)?|avl)\.?\s*(?:balance|bal|limit|lmt)\.?\s*(?:is|:)?\s*(?:rs\.?|inr|\u20b9)?\s*[\d,]+(?:\.\d{1,2})?/gi, " ");
  const amt =
    transaction.match(/(?:rs\.?|inr|₹)\s?([\d,]+(?:\.\d{1,2})?)/i) ||
    transaction.match(/\b(?:debited|credited|deducted|withdrawn|paid|sent|received)\s+(?:by|for|with|of)?\s*([\d,]+(?:\.\d{1,2})?)\b/i);
  if (!amt) return null;
  const amount = Number(amt[1].replace(/,/g, ""));
  if (!(amount > 0)) return null;
  // The first verb decides: "debited ... credited to X" is money going out.
  const o = s.search(OUT);
  const i = s.search(IN);
  if (o < 0 && i < 0) return null;
  const direction: "out" | "in" = o >= 0 && (i < 0 || o < i) ? "out" : "in";
  const last4 = s.match(/(?:a\/?c|acct|account|card|ac)\s*(?:no\.?|number)?\s*(?:ending\s*(?:with|in)?\s*)?[:\-]?\s*[xX*.\s]*(\d{3,4})\b/i)?.[1];
  const vpa = s.match(/\b([a-z0-9._-]{2,}@[a-z]{2,})\b/i)?.[1];
  const partyM =
    s.match(/\b(?:to|towards|at|paid to|trf to|transfer to)\s+(?:vpa\s+)?([A-Za-z][A-Za-z0-9 .&'-]{1,40}?)(?=\s+(?:on|ref|upi|via|for|from|avl|a\/c|dated|\.|$)|[.,;]|$)/i) ||
    s.match(/\b(?:from|by)\s+(?:vpa\s+)?([A-Za-z][A-Za-z0-9 .&'-]{1,40}?)(?=\s+(?:on|ref|upi|via|to|avl|a\/c|dated|\.|$)|[.,;]|$)/i);
  let party = partyM?.[1]?.trim();
  if (party && /^(your|a\/c|ac|account|card|vpa|upi|bank|the)\b/i.test(party)) party = undefined;
  const ref = s.match(/(?:upi\s*ref(?:\s*no)?|ref(?:erence)?\s*(?:no|number)?|utr|txn\s*id|rrn)\s*[:.\-]?\s*([A-Z0-9]{6,22})/i)?.[1];
  const bal = s.match(/(?:avl\.?\s*bal(?:ance)?|available balance|bal)\s*(?:is|:)?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{1,2})?)/i);
  const dm = s.match(/\b(\d{1,2})[-/ ]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d{1,2})[a-z]*[-/ ]?(\d{2,4})\b/i);
  let date: string | undefined;
  if (dm) {
    const mons = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    const mo = /\d/.test(dm[2]) ? Number(dm[2]) : mons.indexOf(dm[2].toLowerCase().slice(0, 3)) + 1;
    let y = Number(dm[3]);
    if (y < 100) y += 2000;
    if (mo >= 1 && mo <= 12 && Number(dm[1]) <= 31) date = `${y}-${String(mo).padStart(2, "0")}-${dm[1].padStart(2, "0")}`;
  }
  const method = /\bupi\b|vpa|@/i.test(s) ? "upi" : /\batm\b|withdrawn/i.test(s) ? "atm" : /\bcard\b|pos\b/i.test(s) ? "card" : /\bneft\b/i.test(s) ? "neft" : /\bimps\b/i.test(s) ? "imps" : "other";
  const text = `${party || ""} ${vpa || ""} ${sender}`;
  const category = direction === "out" ? guess(categoriesFor("expense"), text) : guess(categoriesFor("income"), `${s}`);
  return { amount, direction, last4, party, vpa, ref, balance: bal ? Number(bal[1].replace(/,/g, "")) : undefined, date, method, category };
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
export function planSms(list: InboxSms[], since: number, data: { pending: Record<string, any>; txn: Record<string, any> }, smsDone: string[], accounts: Account[]) {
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
    Object.assign(proposal, { smsId: String(m._id), ...(s.ref ? { ref: s.ref } : {}) });
    if (s.ref) refs.add(s.ref);
    seen.add(String(m._id));
    add.push({ source: "sms", proposal, raw: summary, smsId: String(m._id), at: m.date, ref: s.ref });
  }
  return { add, joined, newest };
}
