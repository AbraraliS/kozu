// Readers that turn text from the camera (ML Kit on the phone) into filled fields.
// All of this runs offline on the phone; nothing is uploaded.
import { inflate } from "pako";
import { parse as parseMrz } from "mrz";
import { luhnOk, network, verhoeffOk } from "./cards";
import { parseAmount } from "./parse";

export type Filled = { cardType?: string; fields: Record<string, string>; found: string[] };

const BANKS = [
  "State Bank of India", "SBI", "HDFC Bank", "HDFC", "ICICI Bank", "ICICI", "Axis Bank", "Axis", "Kotak", "Kotak Mahindra Bank",
  "Bank of Baroda", "BOB", "Punjab National Bank", "PNB", "Canara Bank", "Union Bank", "IndusInd", "Yes Bank", "IDFC First", "IDFC FIRST",
  "AU Small Finance", "Federal Bank", "Bank of India", "Central Bank", "Indian Bank", "Indian Overseas Bank", "UCO Bank", "RBL",
  "Standard Chartered", "HSBC", "Citi", "American Express", "SBI Card", "OneCard", "Slice", "Jupiter", "Fi", "Paytm Payments Bank",
  "Airtel Payments Bank", "Bandhan Bank", "IDBI", "South Indian Bank", "Karnataka Bank", "Kalupur", "Saraswat", "Anand",
];

/** The name a card's chip gives its payment app ("SBI DEBIT", "HDFC BANK CREDIT", "RuPay Debit"): bank and type. */
export function fromChipLabel(label: string) {
  const flat = String(label || "").replace(/\s+/g, " ").trim();
  const out: { bank?: string; variant?: string } = {};
  if (!flat) return out;
  const bank = BANKS.find((b) => new RegExp(`\\b${b.replace(/\s+/g, "\\s*")}\\b`, "i").test(flat));
  if (bank) out.bank = bank.length <= 5 ? bank.toUpperCase() : bank;
  if (/\bdebit\b/i.test(flat)) out.variant = "Debit";
  else if (/\bcredit\b/i.test(flat)) out.variant = "Credit";
  else if (/\bprepaid\b/i.test(flat)) out.variant = "Prepaid";
  return out;
}

// OCR often reads O as 0, I/l as 1, S as 5, B as 8 inside numbers.
const digitsFix = (s: string) => s.replace(/[Oo]/g, "0").replace(/[Il|]/g, "1").replace(/S/g, "5").replace(/B/g, "8");

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n: number | string) => String(n).padStart(2, "0");

/** Every date in the text as ISO yyyy-mm-dd (dd/mm/yyyy, dd-mm-yyyy, dd.mm.yy, 12 Mar 2026). */
export function findDates(text: string): string[] {
  const out: string[] = [];
  const re = /\b(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4}|\d{2})\b|\b(\d{1,2})[\s-]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s,-]*(\d{4}|\d{2})\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    let d: number, mo: number, y: number;
    if (m[1]) {
      d = Number(m[1]);
      mo = Number(m[2]);
      y = Number(m[3]);
    } else {
      d = Number(m[4]);
      mo = MONTHS[m[5].toLowerCase().slice(0, 3)];
      y = Number(m[6]);
    }
    if (y < 100) y += y > 50 ? 1900 : 2000;
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) continue;
    out.push(`${y}-${pad(mo)}-${pad(d)}`);
  }
  return out;
}

const lines = (t: string) => t.split(/\n+/).map((s) => s.trim()).filter(Boolean);
const titleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
const isNameLine = (s: string) => /^[A-Za-z][A-Za-z .']{2,40}$/.test(s) && s.trim().split(/\s+/).length >= 2 && s.trim().split(/\s+/).length <= 5;
const IGNORE_NAME = /(government|india|bank|card|valid|thru|from|date|birth|male|female|income|tax|department|signature|address|authority|licence|license|union|republic|election|commission|platinum|gold|titanium|rupay|visa|master|debit|credit|member|since|customer|identity|transport|father|name)/i;

// ---------- Payment cards ----------
/** A card number anywhere in OCR text: digit groups in reading order (across line breaks and odd spacing),
 *  joined into 15, 16 or 19 digits that pass the Luhn check. Embossed digits misread as letters are fixed first. */
export function cardNumberIn(text: string): string {
  const tokens = (String(text).match(/[0-9OoIlSB]{3,19}/g) || [])
    .map((t) => digitsFix(t))
    .filter((t) => /^\d+$/.test(t));
  // Card networks start with 2-6 (Visa, Mastercard, RuPay, Amex, Discover) or 8 (some RuPay).
  const ok = (n: string) => /^[2-68]/.test(n) && luhnOk(n) && !/^(\d)\1+$/.test(n);
  // One unbroken run of 15, 16 or 19 digits.
  for (const t of tokens) if ([15, 16, 19].includes(t.length) && ok(t)) return t;
  // Embossed groups next to each other: 4-4-4-4, 4-6-5 (Amex), 4-4-4-4-3 (19 digits).
  const shapes = [[4, 4, 4, 4], [4, 6, 5], [4, 4, 4, 4, 3]];
  for (let i = 0; i < tokens.length; i++) {
    for (const shape of shapes) {
      const part = tokens.slice(i, i + shape.length);
      if (part.length === shape.length && part.every((t, k) => t.length === shape[k]) && ok(part.join(""))) return part.join("");
    }
  }
  return "";
}

/** The expiry: MM/YY, MM-YY, MM/YYYY; the date beside "valid thru / exp / good thru" wins, else the latest one. */
export function expiryIn(text: string): string {
  const flat = String(text).replace(/\n/g, " ");
  const re = /\b(0[1-9]|1[0-2])\s?[\/\-]\s?(\d{4}|\d{2})\b/g;
  const all: { v: string; at: number }[] = [];
  for (const m of flat.matchAll(re)) {
    const yy = m[2].slice(-2);
    if (Number(yy) < 15 || Number(yy) > 60) continue; // not a card year
    all.push({ v: `${m[1]}/${yy}`, at: m.index || 0 });
  }
  if (!all.length) return "";
  const label = flat.search(/valid\s*(thru|through|upto|till)|good\s*thru|exp(iry|ires)?\b|\bthru\b/i);
  if (label >= 0) {
    const after = all.filter((d) => d.at > label).sort((a, b) => a.at - b.at)[0];
    if (after && after.at - label < 40) return after.v;
  }
  return all.map((d) => d.v).sort((a, b) => (a.slice(3) + a.slice(0, 2)).localeCompare(b.slice(3) + b.slice(0, 2))).pop()!;
}

export function readPaymentCard(text: string): Filled {
  const fields: Record<string, string> = {};
  const found: string[] = [];
  const flat = text.replace(/\n/g, " ");
  const number = cardNumberIn(text);
  if (number) {
    fields.number = number;
    found.push("number");
  }
  const expiry = expiryIn(text);
  if (expiry) {
    fields.expiry = expiry;
    found.push("expiry");
  }
  const bank = BANKS.find((b) => new RegExp(`\\b${b.replace(/\s+/g, "\\s*")}\\b`, "i").test(flat));
  if (bank) {
    fields.bank = bank.length <= 5 ? bank.toUpperCase() : bank;
    found.push("bank");
  }
  if (/\bdebit\b/i.test(flat)) fields.variant = "Debit";
  else if (/\bcredit\b|platinum|signature|infinite|world|regalia|millennia|select/i.test(flat)) fields.variant = "Credit";
  const name = lines(text).reverse().find((l) => /^[A-Z][A-Z .]{3,30}$/.test(l) && l.split(/\s+/).length >= 2 && !IGNORE_NAME.test(l) && !BANKS.some((b) => l.includes(b.toUpperCase())));
  if (name) {
    fields.holder = name.replace(/\s+/g, " ").trim();
    found.push("holder");
  }
  if (fields.number) fields.network = network(fields.number);
  return { cardType: "payment", fields, found };
}

// ---------- Government IDs ----------
function nameNear(ls: string[], labelRe: RegExp, notRe?: RegExp) {
  for (let i = 0; i < ls.length; i++) {
    if (!labelRe.test(ls[i])) continue;
    const inline = ls[i].replace(labelRe, "").replace(/^[\s:/-]+/, "").trim();
    if (isNameLine(inline) && !IGNORE_NAME.test(inline)) return titleCase(inline);
    const next = ls[i + 1];
    if (next && isNameLine(next) && !IGNORE_NAME.test(next) && !(notRe && notRe.test(next))) return titleCase(next);
  }
  return "";
}

export function readIdText(text: string): Filled {
  const t = text;
  const flat = t.replace(/\n/g, " ");
  const ls = lines(t);
  const dates = findDates(flat);
  const fields: Record<string, string> = {};
  const found: string[] = [];
  const set = (k: string, v?: string) => {
    if (v) {
      fields[k] = v;
      found.push(k);
    }
  };
  const gender = /\bfemale\b/i.test(flat) ? "Female" : /\bmale\b/i.test(flat) ? "Male" : /transgender/i.test(flat) ? "Other" : "";

  // Passport (machine readable zone).
  const mrz = ls.map((l) => l.replace(/\s/g, "").toUpperCase()).filter((l) => /^[A-Z0-9<]{40,46}$/.test(l));
  if (mrz.length >= 2) {
    const r = readMrz(mrz.slice(-2));
    if (r) return r;
  }

  const pan = flat.match(/\b[A-Z]{5}[0-9]{4}[A-Z]\b/);
  if (pan || /income\s*tax|permanent\s*account/i.test(flat)) {
    set("number", pan?.[0]);
    set("holder", nameNear(ls, /^(?:name|नाम)\b.*?(?=[A-Z]{2})|^(?:नाम\s*\/\s*)?name$/i) || ls.find((l) => isNameLine(l) && !IGNORE_NAME.test(l) && l === l.toUpperCase()));
    set("father", nameNear(ls, /father'?s?\s*name/i));
    set("dob", dates[0]);
    if (fields.holder && fields.father === fields.holder) delete fields.father;
    return { cardType: "pan", fields, found };
  }

  const aad = flat.match(/\b[2-9]\d{3}\s?\d{4}\s?\d{4}\b/g)?.map((s) => s.replace(/\s/g, "")).find(verhoeffOk);
  if (aad || /aadhaar|unique identification|आधार/i.test(flat)) {
    set("number", aad);
    const vid = flat.match(/\bVID\s*:?\s*(\d{4}\s?\d{4}\s?\d{4}\s?\d{4})/i);
    set("vid", vid?.[1].replace(/\s/g, ""));
    const yob = flat.match(/year of birth\s*[:/]?\s*(\d{4})/i);
    set("dob", dates[0] || (yob ? `${yob[1]}-01-01` : ""));
    set("gender", gender);
    const dobIdx = ls.findIndex((l) => /dob|birth|जन्म/i.test(l));
    const nm = dobIdx > 0 ? [...ls.slice(0, dobIdx)].reverse().find((l) => isNameLine(l) && !IGNORE_NAME.test(l)) : "";
    set("holder", nm ? titleCase(nm) : "");
    const addr = flat.match(/address\s*:?\s*(.+?\b\d{6}\b)/i);
    set("address", addr?.[1].trim());
    return { cardType: "aadhaar", fields, found };
  }

  const dl = flat.match(/\b([A-Z]{2})[-\s]?(\d{2})[-\s]?((?:19|20)\d{2})[-\s]?(\d{7})\b/);
  if (dl || /driving\s*licen[cs]e|transport department|\bDL\s*No/i.test(flat)) {
    set("number", dl ? `${dl[1]}${dl[2]} ${dl[3]}${dl[4]}` : "");
    const sorted = [...new Set(dates)].sort();
    set("dob", sorted[0]);
    if (sorted.length >= 3) set("issued", sorted[1]);
    if (sorted.length >= 2) set("expiry", sorted[sorted.length - 1]);
    set("holder", nameNear(ls, /^name\b/i));
    const cls = flat.match(/\b(LMV(?:-NT)?|MCWG|MCWOG|HMV|TRANS|LMV-TR|MCW|INVCRG|HPMV|HGMV)\b/g);
    set("classes", cls ? [...new Set(cls)].join(", ") : "");
    return { cardType: "dl", fields, found };
  }

  const epic = flat.match(/\b[A-Z]{3}\d{7}\b/);
  if (epic || /election commission|elector/i.test(flat)) {
    set("number", epic?.[0]);
    set("holder", nameNear(ls, /(elector'?s?\s*)?name/i));
    set("father", nameNear(ls, /(father|husband)'?s?\s*name/i));
    set("dob", dates[0]);
    return { cardType: "voter", fields, found };
  }

  const reg = flat.match(/\b([A-Z]{2})\s?(\d{1,2})\s?([A-Z]{1,3})\s?(\d{4})\b/);
  if (/registration|regn|chassis|engine no|certificate of registration/i.test(flat) && reg) {
    set("number", `${reg[1]}${reg[2].padStart(2, "0")}${reg[3]}${reg[4]}`);
    set("chassis", flat.match(/\b[A-HJ-NPR-Z0-9]{17}\b/)?.[0]);
    const eng = flat.match(/engine\s*(?:no|number)?\.?\s*:?\s*([A-Z0-9]{6,})/i);
    set("engine", eng?.[1]);
    set("holder", nameNear(ls, /owner'?s?\s*name/i));
    set("registered", dates[0]);
    return { cardType: "rc", fields, found };
  }

  const ifsc = flat.match(/\b[A-Z]{4}0[A-Z0-9]{6}\b/);
  if (ifsc) {
    set("ifsc", ifsc[0]);
    const acc = flat.match(/(?:a\/?c|account)\s*(?:no|number)?\.?\s*:?\s*(\d{9,18})/i) || flat.match(/\b(\d{11,18})\b/);
    set("number", acc?.[1]);
    const bank = BANKS.find((b) => new RegExp(`\\b${b}\\b`, "i").test(flat));
    set("bank", bank);
    set("holder", nameNear(ls, /(account holder|name)/i));
    return { cardType: "account", fields, found };
  }

  // Unknown: keep the longest ID-like token and the latest date.
  const id = flat.match(/\b[A-Z0-9-]{6,20}\b/g)?.filter((s) => /\d/.test(s)).sort((a, b) => b.length - a.length)[0];
  set("number", id);
  if (dates.length) set("expiry", [...dates].sort().pop());
  return { cardType: "other", fields, found };
}

export function readMrz(rows: string[]): Filled | null {
  try {
    const r = parseMrz(rows.map((l) => l.padEnd(44, "<").slice(0, 44)));
    const f = r.fields;
    const iso = (yymmdd?: string | null, future = false) => {
      if (!yymmdd || !/^\d{6}$/.test(yymmdd)) return "";
      const yy = Number(yymmdd.slice(0, 2));
      const nowYY = new Date().getFullYear() % 100;
      const century = future ? 2000 : yy > nowYY ? 1900 : 2000;
      return `${century + yy}-${yymmdd.slice(2, 4)}-${yymmdd.slice(4, 6)}`;
    };
    const fields: Record<string, string> = {
      number: f.documentNumber || "",
      holder: titleCase([f.firstName, f.lastName].filter(Boolean).join(" ")),
      nationality: f.nationality === "IND" ? "Indian" : f.nationality || "",
      dob: iso(f.birthDate),
      expiry: iso(f.expirationDate, true),
      gender: f.sex === "male" ? "Male" : f.sex === "female" ? "Female" : "",
    };
    for (const k of Object.keys(fields)) if (!fields[k]) delete fields[k];
    return { cardType: "passport", fields, found: Object.keys(fields) };
  } catch {
    return null;
  }
}

// ---------- Aadhaar secure QR ----------
/** Decode the big-number QR on Aadhaar cards (secure QR v2 and older) or the old XML QR. */
export function readAadhaarQr(data: string): Filled | null {
  const s = String(data || "").trim();
  if (s.startsWith("<?xml") || s.includes("PrintLetterBarcodeData")) {
    const attr = (k: string) => s.match(new RegExp(`\\b${k}="([^"]*)"`))?.[1] || "";
    const fields: Record<string, string> = {
      number: attr("uid"),
      holder: attr("name"),
      gender: { M: "Male", F: "Female", T: "Other" }[attr("gender")] || "",
      dob: (() => {
        const d = attr("dob");
        const m = d.match(/(\d{2})[/-](\d{2})[/-](\d{4})/);
        return m ? `${m[3]}-${m[2]}-${m[1]}` : attr("yob") ? `${attr("yob")}-01-01` : "";
      })(),
      address: [attr("house"), attr("street"), attr("lm"), attr("loc"), attr("vtc"), attr("dist"), attr("state"), attr("pc")].filter(Boolean).join(", "),
    };
    for (const k of Object.keys(fields)) if (!fields[k]) delete fields[k];
    return { cardType: "aadhaar", fields, found: Object.keys(fields) };
  }
  if (!/^\d{200,}$/.test(s)) return null;
  try {
    let n = BigInt(s);
    const bytes: number[] = [];
    while (n > 0n) {
      bytes.unshift(Number(n & 255n));
      n >>= 8n;
    }
    const raw = inflate(new Uint8Array(bytes));
    // Text fields are separated by byte 255; the photo and signature follow.
    const parts: string[] = [];
    let start = 0;
    const dec = new TextDecoder("iso-8859-1");
    for (let i = 0; i < raw.length && parts.length < 18; i++) {
      if (raw[i] === 255) {
        parts.push(dec.decode(raw.subarray(start, i)));
        start = i + 1;
      }
    }
    const off = parts[0]?.startsWith("V") ? 1 : 0; // V2 / V3 start with a version field
    const p = (i: number) => (parts[i + off] || "").trim();
    const dobRaw = p(3);
    const dm = dobRaw.match(/(\d{2})[/-](\d{2})[/-](\d{4})/);
    const fields: Record<string, string> = {
      holder: p(2),
      dob: dm ? `${dm[3]}-${dm[2]}-${dm[1]}` : "",
      gender: { M: "Male", F: "Female", T: "Other" }[p(4)] || "",
      address: [p(8), p(13), p(7), p(9), p(15), p(14), p(6), p(12), p(10)].filter(Boolean).join(", "),
      last4: p(1).slice(0, 4),
    };
    for (const k of Object.keys(fields)) if (!fields[k]) delete fields[k];
    return { cardType: "aadhaar", fields, found: Object.keys(fields) };
  } catch {
    return null;
  }
}

// ---------- Bills and payment screenshots ----------
export type Money = { amount?: number; date?: string; time?: string; party?: string; direction?: "out" | "in"; ref?: string; app?: string; merchant?: string; category?: string };

export function readPaymentScreenshot(text: string): Money | null {
  const flat = text.replace(/\n/g, " ");
  const app = /phonepe/i.test(flat) ? "PhonePe" : /google pay|gpay|g pay/i.test(flat) ? "GPay" : /paytm/i.test(flat) ? "Paytm" : /bhim/i.test(flat) ? "BHIM" : /cred\b/i.test(flat) ? "CRED" : "";
  const isUpi = app || /\bupi\b|transaction id|utr|upi ref|paid to|received from|payment successful|money sent/i.test(flat);
  if (!isUpi) return null;
  const amtM = flat.match(/₹\s?([\d,]+(?:\.\d{1,2})?)/) || flat.match(/(?:rs\.?|inr)\s?([\d,]+(?:\.\d{1,2})?)/i);
  const amount = amtM ? Number(amtM[1].replace(/,/g, "")) : parseAmount(flat)?.value;
  const direction: "in" | "out" = /received from|money received|credited|you received|received ₹/i.test(flat) ? "in" : "out";
  const ls = lines(text);
  let party = "";
  for (let i = 0; i < ls.length; i++) {
    const m = ls[i].match(/^(?:paid to|to|sent to|received from|from|banking name)\s*:?\s*(.*)$/i);
    if (m) {
      party = (m[1] || ls[i + 1] || "").replace(/[₹\d,.]+$/, "").trim();
      if (party && !/@/.test(party) && !/^(your|bank|upi)/i.test(party)) break;
    }
  }
  const ref = flat.match(/(?:utr|upi (?:ref(?:erence)?|transaction id)|transaction id|ref(?:erence)? no\.?)\s*:?\s*([A-Z0-9]{10,24})/i)?.[1];
  const date = findDates(flat)[0];
  const time = flat.match(/\b(\d{1,2}:\d{2})\s?(am|pm)?\b/i);
  return {
    amount,
    direction,
    party: party ? titleCase(party) : undefined,
    ref,
    app: app || undefined,
    date,
    time: time ? to24(time[1], time[2]) : undefined,
  };
}

const to24 = (hm: string, ap?: string) => {
  let [h, m] = hm.split(":").map(Number);
  if (ap && /pm/i.test(ap) && h < 12) h += 12;
  if (ap && /am/i.test(ap) && h === 12) h = 0;
  return `${pad(h)}:${pad(m)}`;
};

export function readBill(text: string): Money {
  const ls = lines(text);
  const flat = text.replace(/\n/g, " ");
  let amount: number | undefined;
  const totalRe = /(grand\s*total|net\s*(?:amount|payable|total)|amount\s*(?:payable|due|paid)|total\s*(?:amount|payable|due)?|bill\s*amount|to\s*pay)\s*[:₹rs.\s]*([\d,]+(?:\.\d{1,2})?)/gi;
  let m: RegExpExecArray | null;
  const totals: number[] = [];
  while ((m = totalRe.exec(flat))) totals.push(Number(m[2].replace(/,/g, "")));
  if (totals.length) amount = Math.max(...totals.filter((v) => v > 0));
  if (!amount) {
    const all = [...flat.matchAll(/(?:₹|rs\.?|inr)\s?([\d,]+(?:\.\d{1,2})?)/gi)].map((x) => Number(x[1].replace(/,/g, "")));
    if (all.length) amount = Math.max(...all);
  }
  const merchant = ls.find((l) => /[A-Za-z]{3,}/.test(l) && !/invoice|bill|receipt|gst|tax|date|phone|mob|tel|cash memo|www|@/i.test(l));
  const time = flat.match(/\b(\d{1,2}:\d{2})\s?(am|pm)?\b/i);
  return { amount, date: findDates(flat)[0], time: time ? to24(time[1], time[2]) : undefined, merchant: merchant ? titleCase(merchant) : undefined, direction: "out" };
}

// ---------- What was scanned ----------
export type ScanKind = "card" | "payment" | "bill" | "upi" | "doc";

/** Decide what a scanned page is, from its text and any codes found: a card or ID, a payment
 *  screenshot, a bill, a UPI QR, or just a document (which becomes a note). */
export function whatIs(text: string, codes: string[] = []): ScanKind {
  if (codes.some((c) => readAadhaarQr(c))) return "card";
  if (readPaymentCard(text).fields.number) return "card";
  const id = readIdText(text);
  if (id.cardType && id.cardType !== "other" && id.found.length >= 2) return "card";
  if (readPaymentScreenshot(text)?.amount) return "payment";
  if (codes.some((c) => /^upi:\/\/pay/i.test(c))) return "upi";
  const b = readBill(text);
  if (b.amount && /total|amount|invoice|bill|receipt|qty|gst|subtotal|cash memo/i.test(text)) return "bill";
  return "doc";
}

/** Payee from a UPI QR: upi://pay?pa=shop@bank&pn=Shop%20Name&am=120 */
export function readUpiQr(code: string): { vpa: string; name?: string; amount?: number } | null {
  if (!/^upi:\/\/pay/i.test(code)) return null;
  const q = new URLSearchParams(code.slice(code.indexOf("?") + 1));
  const vpa = q.get("pa");
  if (!vpa) return null;
  const am = Number(q.get("am"));
  return { vpa, name: q.get("pn") || undefined, amount: am > 0 ? am : undefined };
}
