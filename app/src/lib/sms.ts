// Bank, card and UPI SMS -> diary entries waiting for one tap. Read on the phone only; the SMS text
// never leaves it. OTPs, offers, failed and declined payments are skipped.
import { Account, categoriesFor, Cat } from "./money";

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

const SKIP = /\b(otp|one[ -]time[ -](?:password|passcode|code)|verification[ -]code|security[ -]code|do not share|never share (?:this|your) (?:code|otp)|offer|win|cashback upto|pre-?approved|apply now|eligible|loan of|congratulations|declined|failed|unsuccessful|reversed? (?:will|shall)|will be debited|due (?:on|by)|reminder|minimum amount due|statement)\b/i;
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
