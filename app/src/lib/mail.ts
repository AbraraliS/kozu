// What a bank's mail says. Pure, tested. A mail counts only when Gmail itself checked that the bank's own domain signed it
// (DKIM), so a copy with a forged sender is nobody's. Alerts are exact layouts or nothing; they are handed on in the words
// of a bank SMS, so one set of rules (lib/sms, lib/billsms) decides what they mean and joins the two when both came.
// The alert layouts and searches follow CardDocket (MIT, Copyright (c) 2026 krtk.dev; see THIRD-PARTY-LICENSES.md).
import { BANKS, type BankId } from "./bills";
import { paise } from "./cardbill";
import { latin } from "./imap";

// ---------- A mail's parts ----------
export type Mail = { headers: [string, string][]; subject: string; text: string; pdfs: Uint8Array[] };
const utf8 = (b: Uint8Array) => { try { return new TextDecoder("utf-8").decode(b); } catch { return latin(b); } };
const decode = (b: Uint8Array, charset?: string) => (/^(iso-8859|latin|windows-125|us-ascii)/i.test(charset || "") ? latin(b) : utf8(b));
const fromLatin = (s: string) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
const SIX = (() => { const t = new Uint8Array(256).fill(255), a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"; for (let i = 0; i < 64; i++) t[a.charCodeAt(i)] = i; return t; })();
/** Straight from the mail's bytes: an attachment never becomes a long string on the way. A cut-off piece loses only its end. */
export function base64(b: Uint8Array, from = 0, to = b.length) {
  const out = new Uint8Array(Math.ceil(((to - from) * 3) / 4));
  let n = 0, hold = 0, bits = 0;
  for (let i = from; i < to; i++) {
    const v = SIX[b[i]];
    if (v === 255) continue;
    hold = ((hold << 6) | v) & 0xffff;
    if ((bits += 6) >= 8) { bits -= 8; out[n++] = (hold >> bits) & 255; }
  }
  return out.subarray(0, n);
}
const quoted = (s: string) => fromLatin(s.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))));
const word = (s: string) => s.replace(/(=\?[^?]+\?[bq]\?[^?]*\?=)\s+(?==\?)/gi, "$1").replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (_, c, how, t) => decode(/b/i.test(how) ? base64(fromLatin(t)) : quoted(t.replace(/_/g, " ")), c));

function headersOf(s: string): [string, string][] {
  return s.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/).flatMap((l) => { const i = l.indexOf(":"); return i > 0 ? [[l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()] as [string, string]] : []; });
}
const param = (v: string, name: string) => { const m = new RegExp(`[;\\s]${name}\\*?=(?:"([^"]*)"|([^;\\s]+))`, "i").exec(v); return m ? m[1] ?? m[2] : ""; };
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "'", "#8377": "₹", "#x20b9": "₹" };
export const plainOf = (html: string) => html.replace(/<(style|script)\b[\s\S]*?(<\/\1>|$)/gi, " ").replace(/<!--[\s\S]*?(-->|$)/g, " ").replace(/<[^>]*(>|$)/g, " ")
  .replace(/&(#?\w{1,8});/g, (m, e) => ENT[String(e).toLowerCase()] ?? (/^#\d+$/.test(e) ? String.fromCodePoint(Math.min(0x10ffff, Number(e.slice(1)))) : m)).replace(/[\s\u00a0\u200b-\u200d\ufeff]+/g, " ").trim();

/** Only words and PDFs are looked at; pictures and everything else are passed over unread. Works on the bytes, so a big
 *  attachment costs one pass. */
export function openMail(raw: Uint8Array): Mail {
  const rich: string[] = [], plain: string[] = [], pdfs: Uint8Array[] = [];
  let count = 0;
  const lineEnd = (at: number, to: number) => { const i = raw.indexOf(10, at); return i < 0 || i >= to ? to : i + 1; };
  const walk = (from: number, to: number, depth: number): [string, string][] => {
    let body = from;
    while (body < to) { const e = lineEnd(body, to), empty = e - body <= 2 && (raw[body] === 10 || (raw[body] === 13 && raw[body + 1] === 10)); body = e; if (empty) break; }
    const headers = headersOf(latin(raw.subarray(from, body))), get = (k: string) => headers.find((x) => x[0] === k)?.[1] || "";
    if (depth > 8 || ++count > 60) return headers;
    const type = get("content-type") || "text/plain", kind = type.split(";")[0].trim().toLowerCase(), edge = param(type, "boundary");
    if (kind.startsWith("multipart/") && edge) {
      const mark = fromLatin("--" + edge);
      for (let at = body, start = -1; at <= to; ) {
        const e = at < to ? lineEnd(at, to) : to;
        const hit = at === to || (raw[at] === 45 && raw[at + 1] === 45 && at + mark.length <= to && mark.every((x, i) => raw[at + i] === x) && /^(--)?[ \t]*\r?\n?$/.test(latin(raw.subarray(at + mark.length, e))));
        if (hit) {
          if (start >= 0) walk(start, at < to && raw[at - 1] === 10 ? at - (raw[at - 2] === 13 ? 2 : 1) : at, depth + 1);
          if (at === to || (raw[at + mark.length] === 45 && raw[at + mark.length + 1] === 45)) break;
          start = e;
        }
        at = Math.max(e, at + 1);
      }
      return headers;
    }
    const disp = get("content-disposition"), name = word(param(disp, "filename") || param(type, "name")), how = get("content-transfer-encoding").toLowerCase();
    const bytes = () => (how.includes("base64") ? base64(raw, body, to) : how.includes("quoted") ? quoted(latin(raw.subarray(body, to))) : raw.slice(body, to));
    if (kind === "application/pdf" || /\.pdf$/i.test(name)) pdfs.push(bytes());
    else if ((kind === "text/plain" || kind === "text/html") && !/^attachment/i.test(disp)) (kind === "text/html" ? rich : plain).push(decode(bytes(), param(type, "charset")));
    return headers;
  };
  const headers = walk(0, raw.length, 0);
  return { headers, subject: word(headers.find((h) => h[0] === "subject")?.[1] || ""), text: (plainOf(rich.join(" ")) + " " + plain.join(" ").replace(/\s+/g, " ")).trim(), pdfs };
}

// ---------- Who signed it ----------
/** Each bank's own mail domains. ".bank.in" is given only to banks. */
const DOMAINS: Partial<Record<BankId | "cred", string[]>> = {
  hdfc: ["hdfcbank.net", "hdfcbank.com", "hdfcbank.bank.in", "hdfc.bank.in"], icici: ["icicibank.com", "icici.bank.in"],
  axis: ["axisbank.com", "axis.bank.in", "axisbankmail.bank.in"], idfc: ["idfcfirstbank.com", "idfcfirst.bank.in"], cred: ["cred.club"],
};
const owner = (d: string) => (Object.keys(DOMAINS) as (BankId | "cred")[]).find((k) => DOMAINS[k]!.some((x) => d === x || d.endsWith("." + x)));
/** The bank that signed this mail, by the result Gmail wrote on top. Both the signature and the shown sender must be the
 *  bank's; a result further down could have been written by anyone, so only the first one is read. */
export function signedBy(headers: [string, string][]): BankId | "cred" | undefined {
  const auth = headers.find((h) => h[0] === "authentication-results")?.[1] || "", from = headers.filter((h) => h[0] === "from");
  if (!/^mx\.google\.com\s*;/i.test(auth) || from.length !== 1) return undefined;
  const shown = owner(/@([\w.-]+)>?\s*$/.exec(from[0][1])?.[1].toLowerCase() || "");
  // Comments in brackets and quoted text may hold what the sender wrote.
  const said = auth.replace(/\([^)]*\)/g, " ").replace(/"[^"]*"/g, " ");
  return shown && [...said.matchAll(/(?:^|;)\s*dkim=pass\b([^;]*)/gi)].some((m) => [...m[1].matchAll(/header\.[id]=@?([\w.-]+)/gi)].some((x) => owner(x[1].toLowerCase()) === shown)) ? shown : undefined;
}

// ---------- Searches ----------
// Both the old addresses and the ".bank.in" ones banks moved to: a year of bills needs both.
export const FIND_BILLS = "from:{cc.statements@axis.bank.in cc.statements@axisbank.com credit_cards@icici.bank.in credit_cards@icicibank.com emailstatements.cards@hdfcbank.bank.in emailstatements.cards@hdfcbank.net statement@idfcfirst.bank.in statement@idfcfirstbank.com} has:attachment filename:pdf";
export const FIND_ALERTS = '{(from:cred.club subject:"bill payment was successful") (from:alerts@hdfcbank.bank.in subject:("payment was made using your credit card" OR "UPI txn")) (from:credit_cards@icici.bank.in subject:("transaction alert" OR "payment")) (from:noreply@idfcfirstbank.com subject:"debit alert") (from:idfcfirstbank.com subject:"payment received")}';

// ---------- Alerts ----------
const A = String.raw`([0-9][0-9,]*(?:\.[0-9]{1,2})?)`;
type Rule = [bank: BankId, kind: "spend" | "paid", re: RegExp];
const rule = (b: BankId, k: "spend" | "paid", re: string): Rule => [b, k, new RegExp(re, "i")];
const RULES: Rule[] = [
  rule("hdfc", "spend", String.raw`Rs\.? ?(?<amt>${A}) has been debited from your HDFC Bank (?:[\w®+]+ ){0,4}?Credit Card ending (?<l4>\d{4}) towards (?<who>.+?) on (?<day>\d{1,2} \w{3}, \d{4}) at `),
  rule("hdfc", "spend", String.raw`Rs\.? ?(?<amt>${A}) (?:is|was|has been) debited from your (?:(?!Rs\.).){0,60}?Credit Card\s?(?:ending )?\(?(?:ending )?[xX*]*(?<l4>\d{4})\)? (?:and credited )?(?:to|towards) (?<who>.+?) on (?<day>\d\d-\d\d-\d\d(?:\d\d)?|\d{1,2} \w{3},? \d{4})`),
  rule("hdfc", "spend", String.raw`Rs\.? ?(?<amt>${A}) has been debited from your RuPay Credit Card \(ending (?<l4>\d{4})\) Paid to:? (?<who>.+?) Date: (?<day>\d\d-\d\d-\d\d)\b`),
  rule("icici", "spend", String.raw`Credit Card XX(?<l4>\d{4}) has been used for a transaction of INR (?<amt>${A}) on (?<day>\w{3} \d{1,2}, \d{4}) at [\d:]+\. Info: (?<who>.+?)\.? The Available Credit Limit`),
  rule("icici", "paid", String.raw`payment of INR (?<amt>${A}) (?:(?!INR).){0,80}?Credit Card (?:account )?(?:\d{4} XXXX XXXX |XX)(?<l4>\d{4})(?:(?!INR).){0,60}? on (?<day>\w+ \d{1,2}, ?\d{4}|\d{1,2}[- /]\w+[- /]\d{2,4})`),
  rule("idfc", "spend", String.raw`INR (?<amt>${A}) (?:\w+ ){0,2}?spent (?:on|using|from) your IDFC FIRST (?:[\w®+]+ ){0,4}?Credit Card ending XX(?<l4>\d{4}) at (?<who>.+?) on (?<day>\d{1,2} \w{3} \d{4})`),
  rule("idfc", "paid", String.raw`payment of Rs\.? ?(?<amt>${A}) (?:(?!Rs\.).){0,40}?received on your FIRST (?:(?!Rs\.).){0,70}?XX(?<l4>\d{4}) on (?<day>\d{1,2} \w{3} \d{4})`),
];
const CRED = new RegExp(String.raw`(?<bank>HDFC|ICICI|Axis|IDFC First) Bank\W+(?<l4>\d{4}) payment details amount paid ₹ ?(?<amt>${A}) payment date (?<day>\w{3} \d\d?, \d{4}) credited to card \w{3} \d\d?, \d{4}`, "i");
const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** "05 Dec, 2026", "Dec 05, 2026", "05-12-26" -> "2026-12-05" */
export function mailDay(s: string) {
  const p = s.toLowerCase().split(/[ ,/-]+/).filter(Boolean);
  if (p.length !== 3) return undefined;
  const word = p.findIndex((x) => /^[a-z]/.test(x)), m = word < 0 ? Number(p[1]) : MON.indexOf(p[word].slice(0, 3)) + 1, d = Number(p[word === 0 ? 1 : 0]), y = Number(p[2]) + (p[2].length === 2 ? 2000 : 0);
  const k = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, t = new Date(`${k}T12:00:00Z`);
  return m >= 1 && m <= 12 && !Number.isNaN(t.getTime()) && t.getUTCDate() === d ? k : undefined;
}
export type Alert = { kind: "spend" | "paid"; bank: BankId; last4: string; a: number; day: string; who?: string };
export function readAlert(by: BankId | "cred", text: string): Alert | null {
  const t = text.replace(/\s+/g, " ");
  const made = (m: RegExpExecArray | null, bank: BankId, kind: "spend" | "paid"): Alert | null => {
    const g = m?.groups, day = g && mailDay(g.day);
    if (!g || !day) return null;
    const who = g.who?.replace(/\s+/g, " ").replace(/^[ .]+|[ .]+$/g, "").slice(0, 80);
    return { kind, bank, last4: g.l4, a: paise(g.amt), day, ...(who ? { who } : {}) };
  };
  if (by === "cred") { const m = CRED.exec(t); return made(m, (m?.groups?.bank.split(" ")[0].toLowerCase() || "hdfc") as BankId, "paid"); }
  for (const [b, k, re] of RULES) { if (b !== by) continue; const a = made(re.exec(t), b, k); if (a) return a; }
  return null;
}
const SENDER: Partial<Record<BankId, string>> = { hdfc: "AX-HDFCBK-S", icici: "AX-ICICIT-S", axis: "AX-AXISBK-S", idfc: "AX-IDFCFB-S" };
/** The same news in the words of the bank's SMS, made only from the facts read above: nothing else of the mail goes on. */
export function asSms(al: Alert, id: string, at: number) {
  const [y, m, d] = al.day.split("-"), day = `${d}-${m}-${y}`, amt = `Rs ${Math.floor(al.a / 100)}.${String(al.a % 100).padStart(2, "0")}`, card = `${BANKS[al.bank].name} Credit Card XX${al.last4}`;
  return { _id: id, address: SENDER[al.bank] || "", date: at, body: al.kind === "spend" ? `${amt} spent using ${card} on ${day} at ${(al.who || "").replace(/[^\p{L}\p{N}@&'*./ -]/gu, " ").trim()}.` : `Payment of ${amt} has been received on your ${card} on ${day}.` };
}
/** The card's own name, when the subject says it: "Flipkart Axis", "Regalia". */
const NAMES: [BankId, RegExp, string][] = [
  ["axis", /flipkart/i, "Flipkart"], ["axis", /samsung/i, "Samsung"], ["axis", /airtel/i, "Airtel"], ["axis", /my ?zone/i, "My Zone"], ["axis", /magnus/i, "Magnus"], ["axis", /\batlas\b/i, "Atlas"], ["axis", /\bace\b/i, "Ace"], ["axis", /\bneo\b/i, "Neo"], ["axis", /\bselect\b/i, "Select"],
  ["icici", /amazon/i, "Amazon Pay"], ["icici", /coral/i, "Coral"], ["icici", /rubyx/i, "Rubyx"], ["icici", /sapphiro/i, "Sapphiro"], ["icici", /emeralde/i, "Emeralde"], ["icici", /hpcl/i, "HPCL"], ["icici", /make ?my ?trip/i, "MakeMyTrip"],
];
export function productOf(bank: BankId, subject: string) {
  const m = bank === "hdfc" ? /HDFC Bank\s*[-–]\s*(\S.{1,24}?)\s+(?:HDFC Bank\s+)?Credit Card Statement/i.exec(subject) : bank === "idfc" ? /FIRST (Wealth|Select|Classic|Millennia|Power\+?|SWYP|WOW!?|Mayura|Ashva)\b/i.exec(subject) : null;
  return m?.[1] || NAMES.find(([b, re]) => b === bank && re.test(subject))?.[2];
}
export const isCardStatement = (subject: string) => /credit card/i.test(subject) && /statement|ending xx/i.test(subject);
/** An app password is 16 letters, shown in fours. Anything else is not sent anywhere. */
export const appPassword = (s: string) => { const p = s.replace(/\s+/g, "").toLowerCase(); return /^[a-z]{16}$/.test(p) ? p : null; };
