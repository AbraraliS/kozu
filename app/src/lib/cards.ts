// Wallet items: bank cards, bank accounts, Indian government IDs, passes and documents.
// Each type lists its fields; the card face is drawn from them.

export type Field = {
  key: string;
  label: string;
  primary?: boolean;
  secret?: boolean;
  numeric?: boolean;
  upper?: boolean;
  date?: boolean;
  expiry?: boolean;
  multiline?: boolean;
  options?: string[];
  placeholder?: string;
  mask?: "card" | "aadhaar";
};
export type CardType = {
  id: string;
  label: string;
  group: "payment" | "id" | "pass" | "doc" | "secret";
  icon: string;
  style: keyof typeof STYLES;
  barcode?: boolean;
  scan?: "card" | "id" | "mrz" | "qr";
  fields: Field[];
  face: (v: Record<string, any>) => { title: string; tag?: string; number?: string; name?: string; right?: string };
};

// Card finishes: one flat colour, ink colour.
export const STYLES = {
  graphite: { c: "#2C2C2E", ink: "#FFFFFF" },
  black: { c: "#0B0B0D", ink: "#E8C36A" },
  midnight: { c: "#16275E", ink: "#FFFFFF" },
  ocean: { c: "#1D6FC4", ink: "#FFFFFF" },
  emerald: { c: "#0B7A57", ink: "#FFFFFF" },
  gold: { c: "#D9B26A", ink: "#2B1E0A" },
  rose: { c: "#B92F52", ink: "#FFFFFF" },
  violet: { c: "#6240B8", ink: "#FFFFFF" },
  saffron: { c: "#C2560F", ink: "#FFFFFF" },
  ivory: { c: "#F4F1EA", ink: "#1C1C1E" },
  forest: { c: "#155E36", ink: "#FFFFFF" },
  sky: { c: "#0A73AB", ink: "#FFFFFF" },
} as const;

/** The finish a card wears: the one picked, else a bank card gets one from its bank's name, so two banks tell apart at a
 *  glance and one bank always looks the same. */
const BANK_FINISH = ["graphite", "midnight", "ocean", "emerald", "rose", "violet", "saffron", "forest", "sky"] as const;
export function finishOf(c: { style?: unknown; cardType?: string; bank?: unknown }, usual: keyof typeof STYLES): keyof typeof STYLES {
  if (typeof c.style === "string" && c.style in STYLES) return c.style as keyof typeof STYLES;
  const bank = c.cardType === "payment" ? String(c.bank || "").toLowerCase().replace(/[^a-z]/g, "").replace(/bank$|card$/, "") : "";
  return bank ? BANK_FINISH[[...bank].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 248) % BANK_FINISH.length] : usual;
}

/** The engraving on a bank card: its bank and last digits pick it, so two cards of one bank tell apart and each keeps its own. */
export const ENGRAVED = ["tide", "rings", "rays", "rose", "hills", "weave"] as const;
export const engravingOf = (c: { number?: unknown; bank?: unknown; cardType?: string }) => {
  const n = Number(String(c.number || "").replace(/\D/g, "").slice(-4)) || String(c.bank || "").length;
  return ENGRAVED[(n * 7 + (n % 13)) % ENGRAVED.length];
};

const f = (key: string, label: string, extra: Partial<Field> = {}): Field => ({ key, label, ...extra });
export const fmtDate = (iso?: string) => {
  if (!iso) return "";
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso);
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[2]) - 1];
  return `${Number(m[3])} ${mon} ${m[1]}`;
};

export const CARD_TYPES: CardType[] = [
  {
    id: "login", label: "Password", group: "secret", icon: "Key", style: "graphite",
    fields: [
      f("site", "Website or app", { primary: true, placeholder: "Gmail, Netflix, Zerodha" }),
      f("username", "Username or email"),
      f("password", "Password", { secret: true }),
      f("url", "Link", { placeholder: "https://" }),
      f("totp", "2FA key (authenticator)", { secret: true, placeholder: "Base32 key or otpauth:// link" }),
    ],
    face: (v) => ({ title: v.site || "Password", name: v.username }),
  },
  {
    id: "netbank", label: "Net banking", group: "secret", icon: "Bank", style: "midnight",
    fields: [
      f("bank", "Bank", { primary: true, placeholder: "SBI" }),
      f("username", "Customer ID / username"),
      f("password", "Login password", { secret: true }),
      f("txnPassword", "Transaction password", { secret: true }),
      f("loginPin", "Login PIN / MPIN", { secret: true, numeric: true }),
      f("tpin", "T-PIN (phone banking)", { secret: true, numeric: true }),
      f("profilePassword", "Profile password", { secret: true }),
      f("security", "Security questions", { secret: true, multiline: true }),
      f("mobile", "Registered mobile", { numeric: true }),
      f("email", "Registered email"),
      f("url", "Link", { placeholder: "https://" }),
    ],
    face: (v) => ({ title: v.bank || "Net banking", tag: "Net banking", name: v.username }),
  },
  {
    id: "apikey", label: "Secret key", group: "secret", icon: "Key", style: "black",
    fields: [
      f("title", "Name", { primary: true, placeholder: "OpenAI key, SSH key, server" }),
      f("service", "Service or link"),
      f("keyId", "Key ID / username"),
      f("secretKey", "Secret", { secret: true, multiline: true }),
      f("expiry", "Expires", { date: true, expiry: true }),
    ],
    face: (v) => ({ title: v.title || "Secret key", tag: v.service }),
  },
  {
    id: "seed", label: "Recovery phrase", group: "secret", icon: "Key", style: "forest",
    fields: [
      f("title", "Wallet", { primary: true, placeholder: "MetaMask, Ledger" }),
      f("phrase", "Recovery words", { secret: true, multiline: true }),
      f("passphrase", "Extra passphrase", { secret: true }),
    ],
    face: (v) => ({ title: v.title || "Recovery phrase", tag: "Crypto wallet" }),
  },
  {
    id: "payment", label: "Bank card", group: "payment", icon: "CreditCard", style: "graphite", scan: "card",
    fields: [
      f("bank", "Bank", { placeholder: "HDFC Bank" }),
      f("product", "Card name", { placeholder: "Regalia, Flipkart" }),
      f("variant", "Type", { options: ["Credit", "Debit", "Prepaid", "Forex"] }),
      f("number", "Card number", { numeric: true, mask: "card", primary: true }),
      f("holder", "Name on card", { upper: true }),
      f("expiry", "Valid thru", { placeholder: "MM/YY", expiry: true }),
      f("cvv", "CVV", { numeric: true, secret: true }),
      f("pin", "PIN", { numeric: true, secret: true }),
      f("limit", "Credit limit", { numeric: true }),
      f("billDay", "Bill day", { numeric: true, placeholder: "15" }),
      f("helpline", "Helpline", { numeric: true }),
    ],
    face: (v) => ({ title: v.bank || "Card", tag: [v.product, v.variant].filter(Boolean).join(" · "), number: v.number, name: v.holder, right: v.expiry }),
  },
  {
    id: "account", label: "Bank account", group: "payment", icon: "Bank", style: "midnight", scan: "id",
    fields: [
      f("bank", "Bank", { placeholder: "State Bank of India" }),
      f("number", "Account number", { numeric: true, primary: true }),
      f("ifsc", "IFSC", { upper: true }),
      f("holder", "Account holder", { upper: true }),
      f("branch", "Branch"),
      f("accountType", "Account type", { options: ["Savings", "Current", "Salary", "NRE", "NRO", "FD"] }),
      f("upi", "UPI ID"),
      f("customerId", "Customer ID", { secret: true }),
      f("netbanking", "Net banking user", { secret: true }),
    ],
    face: (v) => ({ title: v.bank || "Bank account", tag: v.accountType, number: v.number, name: v.holder, right: v.ifsc }),
  },
  {
    id: "aadhaar", label: "Aadhaar", group: "id", icon: "IdentificationCard", style: "ivory", scan: "qr",
    fields: [
      f("number", "Aadhaar number", { numeric: true, mask: "aadhaar", primary: true }),
      f("holder", "Name"),
      f("dob", "Date of birth", { date: true }),
      f("gender", "Gender", { options: ["Male", "Female", "Other"] }),
      f("vid", "Virtual ID", { numeric: true, secret: true }),
      f("address", "Address", { multiline: true }),
      f("mobile", "Linked mobile", { numeric: true }),
    ],
    face: (v) => ({ title: "Aadhaar", tag: "Government of India", number: v.number, name: v.holder, right: v.dob ? `DOB ${fmtDate(v.dob)}` : "" }),
  },
  {
    id: "pan", label: "PAN", group: "id", icon: "IdentificationBadge", style: "sky", scan: "id",
    fields: [f("number", "PAN", { upper: true, primary: true, placeholder: "ABCDE1234F" }), f("holder", "Name"), f("father", "Father's name"), f("dob", "Date of birth", { date: true })],
    face: (v) => ({ title: "PAN card", tag: "Income Tax Department", number: v.number, name: v.holder, right: v.dob ? fmtDate(v.dob) : "" }),
  },
  {
    id: "dl", label: "Driving licence", group: "id", icon: "Steering", style: "violet", scan: "id",
    fields: [
      f("number", "Licence number", { upper: true, primary: true }),
      f("holder", "Name"),
      f("dob", "Date of birth", { date: true }),
      f("classes", "Vehicle classes", { placeholder: "LMV, MCWG" }),
      f("issued", "Issued on", { date: true }),
      f("expiry", "Valid till", { date: true, expiry: true }),
      f("authority", "RTO"),
    ],
    face: (v) => ({ title: "Driving Licence", tag: v.classes, number: v.number, name: v.holder, right: v.expiry ? `Till ${fmtDate(v.expiry)}` : "" }),
  },
  {
    id: "passport", label: "Passport", group: "id", icon: "Globe", style: "forest", scan: "mrz",
    fields: [
      f("number", "Passport number", { upper: true, primary: true }),
      f("holder", "Name"),
      f("nationality", "Nationality", { placeholder: "Indian" }),
      f("dob", "Date of birth", { date: true }),
      f("gender", "Sex", { options: ["Male", "Female", "Other"] }),
      f("place", "Place of issue"),
      f("issued", "Issued on", { date: true }),
      f("expiry", "Expires on", { date: true, expiry: true }),
      f("file", "File number", { secret: true }),
    ],
    face: (v) => ({ title: "Passport", tag: v.nationality || "Republic of India", number: v.number, name: v.holder, right: v.expiry ? `Exp ${fmtDate(v.expiry)}` : "" }),
  },
  {
    id: "voter", label: "Voter ID", group: "id", icon: "Archive", style: "saffron", scan: "id",
    fields: [f("number", "EPIC number", { upper: true, primary: true }), f("holder", "Name"), f("father", "Father / husband"), f("dob", "Date of birth", { date: true }), f("constituency", "Constituency")],
    face: (v) => ({ title: "Election Commission of India", tag: "Voter ID", number: v.number, name: v.holder, right: v.constituency }),
  },
  {
    id: "rc", label: "Vehicle RC", group: "id", icon: "Motorcycle", style: "black", scan: "id",
    fields: [
      f("number", "Registration no.", { upper: true, primary: true, placeholder: "GJ01AB1234" }),
      f("model", "Make / model"),
      f("holder", "Owner"),
      f("chassis", "Chassis no.", { upper: true, secret: true }),
      f("engine", "Engine no.", { upper: true, secret: true }),
      f("registered", "Registered on", { date: true }),
      f("insurer", "Insurance"),
      f("expiry", "Insurance till", { date: true, expiry: true }),
      f("puc", "PUC till", { date: true, expiry: true }),
    ],
    face: (v) => ({ title: v.model || "Vehicle", tag: "Registration", number: v.number, name: v.holder, right: v.expiry ? `Ins. ${fmtDate(v.expiry)}` : "" }),
  },
  {
    id: "insurance", label: "Insurance", group: "id", icon: "ShieldCheck", style: "emerald", scan: "id",
    fields: [
      f("insurer", "Insurer"), f("plan", "Plan"), f("number", "Policy number", { primary: true }), f("holder", "Insured"),
      f("sum", "Sum insured", { numeric: true }), f("premium", "Premium", { numeric: true }),
      f("expiry", "Renews on", { date: true, expiry: true }), f("helpline", "Claims helpline", { numeric: true }),
    ],
    face: (v) => ({ title: v.insurer || "Insurance", tag: v.plan, number: v.number, name: v.holder, right: v.expiry ? `Renew ${fmtDate(v.expiry)}` : "" }),
  },
  {
    id: "health", label: "Health / ABHA", group: "id", icon: "Heartbeat", style: "rose", scan: "id", barcode: true,
    fields: [f("number", "ABHA number", { primary: true }), f("address", "ABHA address"), f("holder", "Name"), f("dob", "Date of birth", { date: true }), f("blood", "Blood group", { options: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] }), f("allergies", "Allergies", { multiline: true }), f("emergency", "Emergency contact")],
    face: (v) => ({ title: "Health", tag: v.blood ? `Blood ${v.blood}` : "ABHA", number: v.number, name: v.holder }),
  },
  {
    id: "loyalty", label: "Loyalty / store", group: "pass", icon: "Tag", style: "rose", barcode: true, scan: "qr",
    fields: [f("store", "Store", { placeholder: "DMart, Reliance" }), f("number", "Member number", { primary: true }), f("holder", "Name"), f("points", "Points", { numeric: true }), f("expiry", "Expires", { date: true, expiry: true })],
    face: (v) => ({ title: v.store || "Loyalty card", tag: v.points ? `${v.points} pts` : "", number: v.number, name: v.holder }),
  },
  {
    id: "membership", label: "Membership", group: "pass", icon: "Medal", style: "gold", barcode: true, scan: "qr",
    fields: [f("org", "Club / gym / library"), f("number", "Member ID", { primary: true }), f("holder", "Name"), f("plan", "Plan"), f("expiry", "Valid till", { date: true, expiry: true })],
    face: (v) => ({ title: v.org || "Membership", tag: v.plan, number: v.number, name: v.holder, right: v.expiry ? `Till ${fmtDate(v.expiry)}` : "" }),
  },
  {
    id: "ticket", label: "Ticket / pass", group: "pass", icon: "Ticket", style: "violet", barcode: true, scan: "qr",
    fields: [f("event", "Event / journey"), f("date", "Date", { date: true, expiry: true }), f("venue", "From / venue"), f("to", "To"), f("seat", "Seat / coach"), f("number", "PNR / booking ID", { primary: true })],
    face: (v) => ({ title: v.event || "Ticket", tag: v.date ? fmtDate(v.date) : "", number: v.number, name: [v.venue, v.to].filter(Boolean).join(" → "), right: v.seat }),
  },
  {
    id: "warranty", label: "Bill / warranty", group: "doc", icon: "Receipt", style: "graphite", scan: "id",
    fields: [f("title", "Item"), f("store", "Bought from"), f("number", "Invoice no.", { primary: true }), f("price", "Price", { numeric: true }), f("issued", "Bought on", { date: true }), f("expiry", "Warranty till", { date: true, expiry: true })],
    face: (v) => ({ title: v.title || "Bill", tag: v.store, number: v.number, right: v.expiry ? `Warranty ${fmtDate(v.expiry)}` : "" }),
  },
  {
    id: "other", label: "Other", group: "doc", icon: "Folder", style: "graphite", barcode: true, scan: "id",
    fields: [f("title", "Title"), f("number", "Number / ID", { primary: true }), f("holder", "Name"), f("expiry", "Expires", { date: true, expiry: true })],
    face: (v) => ({ title: v.title || "Document", number: v.number, name: v.holder, right: v.expiry ? fmtDate(v.expiry) : "" }),
  },
];
export const typeOf = (id?: string) => CARD_TYPES.find((t) => t.id === id) || CARD_TYPES[CARD_TYPES.length - 1];

export const GROUPS: [string, string][] = [
  ["all", "All"],
  ["payment", "Cards"],
  ["secret", "Passwords"],
  ["id", "IDs"],
  ["pass", "Passes"],
  ["doc", "Docs"],
];

// ---------- Numbers ----------
export function network(num?: string) {
  const n = String(num || "").replace(/\D/g, "");
  if (/^4/.test(n)) return "VISA";
  if (/^(5[1-5]|2[2-7])/.test(n)) return "Mastercard";
  if (/^3[47]/.test(n)) return "AMEX";
  if (/^(60|65|81|82|508|353|356)/.test(n)) return "RuPay";
  if (/^(36|38|30[0-5])/.test(n)) return "Diners";
  if (/^6011|^64[4-9]/.test(n)) return "Discover";
  return "";
}
export function luhnOk(num?: string) {
  const d = String(num || "").replace(/\D/g, "");
  if (d.length < 12) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let x = Number(d[d.length - 1 - i]);
    if (i % 2) {
      x *= 2;
      if (x > 9) x -= 9;
    }
    sum += x;
  }
  return sum % 10 === 0;
}
// Verhoeff check used by Aadhaar numbers.
const VD = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
const VP = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];
export function verhoeffOk(num?: string) {
  const d = String(num || "").replace(/\D/g, "");
  if (d.length !== 12 || /^[01]/.test(d)) return false;
  let c = 0;
  for (let i = 0; i < d.length; i++) c = VD[c][VP[i % 8][Number(d[d.length - 1 - i])]];
  return c === 0;
}
export const groupCard = (num?: string) => {
  const d = String(num || "").replace(/\s/g, "");
  if (/^3[47]\d{13}$/.test(d)) return `${d.slice(0, 4)} ${d.slice(4, 10)} ${d.slice(10)}`;
  return d.replace(/(.{4})/g, "$1 ").trim();
};
/** A card or ID number as it is typed: digits, in groups of four. Only what is added at the end is grouped, so a fix in
 *  the middle never moves the cursor. */
export const typeNumber = (next: string, was: string) => {
  const v = next.replace(/[^\d\s]/g, "");
  return next.length > was.length && next.startsWith(was) ? groupCard(v) : v;
};
/** Valid thru as it is typed: "12" becomes "12/", a lone "5" becomes "05/". Taking away stays plain. */
export const typeExpiry = (next: string, was: string) => {
  const v = next.replace(/[^\d/]/g, "").replace(/\/+/g, "/").slice(0, 7);
  if (v.length <= was.length || v.includes("/")) return v;
  if (/^[2-9]$/.test(v)) return `0${v}/`;
  return v.length >= 2 ? `${v.slice(0, 2)}/${v.slice(2)}` : v;
};
export const maskNumber = (num?: string, keep = 4) => {
  const d = String(num || "").replace(/\s/g, "");
  if (d.length <= keep) return d;
  return `•••• ${d.slice(-keep)}`;
};

/** Expiry as a Date: "MM/YY" (end of that month) or an ISO date. */
export function expiryDate(v?: string) {
  if (!v) return null;
  const mm = String(v).match(/^(\d{1,2})\s*\/\s*(\d{2,4})$/);
  if (mm) {
    const y = mm[2].length === 2 ? 2000 + Number(mm[2]) : Number(mm[2]);
    return new Date(y, Number(mm[1]), 0);
  }
  const iso = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return iso ? new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])) : null;
}
export function daysLeft(v?: string, now = new Date()) {
  const d = expiryDate(v);
  if (!d) return null;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((d.getTime() - start.getTime()) / 86400000);
}
/** All expiry-like dates on a card, soonest first. */
export function expiries(card: Record<string, any>) {
  const t = typeOf(card.cardType);
  return t.fields
    .filter((fl) => fl.expiry && card[fl.key])
    .map((fl) => ({ label: fl.label, value: card[fl.key] as string, days: daysLeft(card[fl.key])! }))
    .filter((e) => e.days != null)
    .sort((a, b) => a.days - b.days);
}

/** Extra details any wallet item can carry: card PIN, net-banking login, registered email/mobile, custom notes. */
export type Extra = { label: string; value: string; secret?: boolean };
export const EXTRA_PRESETS: { label: string; secret?: boolean; numeric?: boolean }[] = [
  { label: "Email" }, { label: "Mobile", numeric: true }, { label: "Username" }, { label: "Password", secret: true },
  { label: "Login PIN", secret: true, numeric: true }, { label: "ATM PIN", secret: true, numeric: true },
  { label: "T-PIN", secret: true, numeric: true }, { label: "MPIN", secret: true, numeric: true },
  { label: "UPI PIN", secret: true, numeric: true }, { label: "Customer ID" }, { label: "IFSC" }, { label: "Security answer", secret: true },
];
/** Secrets never leave for the AI: whole password items are left out of what it sees (lib/askdata.ts). */
export const isSecretType = (cardType?: string) => CARD_TYPES.find((x) => x.id === cardType)?.group === "secret";
