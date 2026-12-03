// Wallet card types: bank cards, Indian government IDs, loyalty/membership cards, tickets and more.
// Each type lists its fields; the card face is drawn from them.

export const STYLES = {
  graphite: { bg: "linear-gradient(135deg,#3a3a3c 0%,#1c1c1e 100%)" },
  midnight: { bg: "linear-gradient(135deg,#1e3a8a 0%,#0f172a 100%)" },
  ocean: { bg: "linear-gradient(135deg,#0ea5e9 0%,#1e40af 100%)" },
  emerald: { bg: "linear-gradient(135deg,#10b981 0%,#065f46 100%)" },
  gold: { bg: "linear-gradient(135deg,#f3d7a0 0%,#c79a4b 55%,#9a6b2a 100%)", ink: "light" },
  rose: { bg: "linear-gradient(135deg,#fb7185 0%,#9f1239 100%)" },
  violet: { bg: "linear-gradient(135deg,#a78bfa 0%,#5b21b6 100%)" },
  saffron: { bg: "linear-gradient(135deg,#ffb35c 0%,#f97316 50%,#c2410c 100%)" },
  ivory: { bg: "linear-gradient(135deg,#fafaf9 0%,#e7e5e4 100%)", ink: "light" },
  forest: { bg: "linear-gradient(135deg,#166534 0%,#052e16 100%)" },
};

const f = (key, label, extra = {}) => ({ key, label, ...extra });

export const CARD_TYPES = [
  {
    id: "payment",
    label: "Bank Card",
    group: "payment",
    emoji: "💳",
    style: "graphite",
    fields: [
      f("bank", "Bank", { placeholder: "HDFC Bank" }),
      f("variant", "Type", { options: ["Credit", "Debit", "Prepaid", "Forex"] }),
      f("number", "Card number", { inputMode: "numeric", mask: "card", primary: true }),
      f("holder", "Name on card"),
      f("expiry", "Valid thru", { placeholder: "MM/YY", expiry: true }),
      f("cvv", "CVV", { inputMode: "numeric", secret: true }),
      f("pin", "PIN", { inputMode: "numeric", secret: true }),
      f("limit", "Credit limit", { inputMode: "decimal" }),
      f("billDay", "Bill date", { placeholder: "e.g. 15" }),
      f("helpline", "Helpline", { inputMode: "tel" }),
    ],
    face: (v) => ({ title: v.bank || "Card", tag: v.variant, number: v.number, name: v.holder, right: v.expiry }),
  },
  {
    id: "aadhaar",
    label: "Aadhaar",
    group: "id",
    emoji: "🪪",
    style: "ivory",
    fields: [
      f("number", "Aadhaar number", { inputMode: "numeric", mask: "aadhaar", primary: true }),
      f("holder", "Name"),
      f("dob", "Date of birth", { type: "date" }),
      f("gender", "Gender", { options: ["Male", "Female", "Other"] }),
      f("vid", "Virtual ID", { inputMode: "numeric", secret: true }),
      f("address", "Address", { multiline: true }),
      f("mobile", "Linked mobile", { inputMode: "tel" }),
    ],
    face: (v) => ({ title: "Aadhaar", tag: "Government of India", number: v.number, name: v.holder, right: v.dob ? `DOB ${fmtDate(v.dob)}` : "" }),
  },
  {
    id: "pan",
    label: "PAN Card",
    group: "id",
    emoji: "🪪",
    style: "ocean",
    fields: [
      f("number", "PAN", { mask: "upper", primary: true, placeholder: "ABCDE1234F" }),
      f("holder", "Name"),
      f("father", "Father's name"),
      f("dob", "Date of birth", { type: "date" }),
    ],
    face: (v) => ({ title: "Permanent Account Number", tag: "Income Tax Department", number: v.number, name: v.holder, right: v.dob ? fmtDate(v.dob) : "" }),
  },
  {
    id: "dl",
    label: "Driving Licence",
    group: "id",
    emoji: "🚗",
    style: "violet",
    fields: [
      f("number", "Licence number", { mask: "upper", primary: true }),
      f("holder", "Name"),
      f("dob", "Date of birth", { type: "date" }),
      f("classes", "Vehicle classes", { placeholder: "LMV, MCWG" }),
      f("issued", "Issued on", { type: "date" }),
      f("expiry", "Valid till", { type: "date", expiry: true }),
      f("authority", "Issuing RTO"),
    ],
    face: (v) => ({ title: "Driving Licence", tag: v.classes, number: v.number, name: v.holder, right: v.expiry ? `Till ${fmtDate(v.expiry)}` : "" }),
  },
  {
    id: "passport",
    label: "Passport",
    group: "id",
    emoji: "🛂",
    style: "forest",
    fields: [
      f("number", "Passport number", { mask: "upper", primary: true }),
      f("holder", "Name"),
      f("nationality", "Nationality", { placeholder: "Indian" }),
      f("dob", "Date of birth", { type: "date" }),
      f("place", "Place of issue"),
      f("issued", "Issued on", { type: "date" }),
      f("expiry", "Expires on", { type: "date", expiry: true }),
      f("file", "File number", { secret: true }),
    ],
    face: (v) => ({ title: "Passport", tag: v.nationality || "Republic of India", number: v.number, name: v.holder, right: v.expiry ? `Exp ${fmtDate(v.expiry)}` : "" }),
  },
  {
    id: "voter",
    label: "Voter ID",
    group: "id",
    emoji: "🗳️",
    style: "saffron",
    fields: [f("number", "EPIC number", { mask: "upper", primary: true }), f("holder", "Name"), f("father", "Father / husband"), f("constituency", "Constituency"), f("part", "Part / serial no.")],
    face: (v) => ({ title: "Election Commission of India", tag: "Voter ID", number: v.number, name: v.holder, right: v.constituency }),
  },
  {
    id: "rc",
    label: "Vehicle RC",
    group: "id",
    emoji: "🏍️",
    style: "midnight",
    fields: [
      f("number", "Registration no.", { mask: "upper", primary: true, placeholder: "GJ 01 AB 1234" }),
      f("model", "Make / model"),
      f("holder", "Owner"),
      f("chassis", "Chassis no.", { secret: true }),
      f("engine", "Engine no.", { secret: true }),
      f("insurer", "Insurance"),
      f("expiry", "Insurance till", { type: "date", expiry: true }),
      f("puc", "PUC till", { type: "date", expiry: true }),
    ],
    face: (v) => ({ title: v.model || "Vehicle", tag: "Registration", number: v.number, name: v.holder, right: v.expiry ? `Ins. ${fmtDate(v.expiry)}` : "" }),
  },
  {
    id: "insurance",
    label: "Insurance",
    group: "id",
    emoji: "🛡️",
    style: "emerald",
    fields: [
      f("insurer", "Insurer"),
      f("plan", "Plan"),
      f("number", "Policy number", { primary: true }),
      f("holder", "Insured"),
      f("sum", "Sum insured", { inputMode: "decimal" }),
      f("premium", "Premium", { inputMode: "decimal" }),
      f("expiry", "Renews on", { type: "date", expiry: true }),
      f("helpline", "Claims helpline", { inputMode: "tel" }),
    ],
    face: (v) => ({ title: v.insurer || "Insurance", tag: v.plan, number: v.number, name: v.holder, right: v.expiry ? `Renew ${fmtDate(v.expiry)}` : "" }),
  },
  {
    id: "loyalty",
    label: "Loyalty / Store",
    group: "pass",
    emoji: "🏷️",
    style: "rose",
    barcode: true,
    fields: [f("store", "Store", { placeholder: "DMart, Reliance…" }), f("number", "Member number", { primary: true }), f("holder", "Name"), f("points", "Points"), f("expiry", "Expires", { type: "date", expiry: true })],
    face: (v) => ({ title: v.store || "Loyalty card", tag: v.points ? `${v.points} pts` : "", number: v.number, name: v.holder }),
  },
  {
    id: "membership",
    label: "Membership",
    group: "pass",
    emoji: "🎫",
    style: "gold",
    barcode: true,
    fields: [f("org", "Club / gym / library"), f("number", "Member ID", { primary: true }), f("holder", "Name"), f("plan", "Plan"), f("expiry", "Valid till", { type: "date", expiry: true })],
    face: (v) => ({ title: v.org || "Membership", tag: v.plan, number: v.number, name: v.holder, right: v.expiry ? `Till ${fmtDate(v.expiry)}` : "" }),
  },
  {
    id: "ticket",
    label: "Ticket / Pass",
    group: "pass",
    emoji: "🎟️",
    style: "violet",
    barcode: true,
    fields: [f("event", "Event / journey"), f("date", "Date", { type: "datetime-local" }), f("venue", "From / venue"), f("to", "To"), f("seat", "Seat / coach"), f("number", "PNR / booking ID", { primary: true })],
    face: (v) => ({ title: v.event || "Ticket", tag: v.date ? new Date(v.date).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "", number: v.number, name: [v.venue, v.to].filter(Boolean).join(" → "), right: v.seat }),
  },
  {
    id: "other",
    label: "Other",
    group: "other",
    emoji: "🗂️",
    style: "graphite",
    barcode: true,
    fields: [f("title", "Title"), f("number", "Number / ID", { primary: true }), f("holder", "Name"), f("expiry", "Expires", { type: "date", expiry: true })],
    face: (v) => ({ title: v.title || "Card", number: v.number, name: v.holder, right: v.expiry ? fmtDate(v.expiry) : "" }),
  },
];
export const typeOf = (id) => CARD_TYPES.find((t) => t.id === id) || CARD_TYPES.at(-1);

export const GROUPS = [
  ["all", "All"],
  ["payment", "Cards"],
  ["id", "IDs"],
  ["pass", "Passes"],
  ["other", "Other"],
];

export function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(String(iso).length === 10 ? iso + "T00:00:00" : iso);
  if (isNaN(d)) return iso;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function network(num) {
  const d = String(num || "").replace(/\D/g, "");
  if (/^4/.test(d)) return "VISA";
  if (/^(5[1-5]|2(2[2-9]|[3-6]\d|7[01]|720))/.test(d)) return "Mastercard";
  if (/^3[47]/.test(d)) return "AMEX";
  if (/^(60|65|81|82|508|353|356)/.test(d)) return "RuPay";
  if (/^(36|30|38)/.test(d)) return "Diners";
  return "";
}

export function luhnOk(num) {
  const d = String(num || "").replace(/\D/g, "");
  if (d.length < 12) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

export function formatNumber(num, mask) {
  const s = String(num || "");
  if (mask === "card") {
    const d = s.replace(/\D/g, "");
    return /^3[47]/.test(d) ? d.replace(/^(\d{4})(\d{0,6})(\d{0,5}).*/, (_, a, b, c) => [a, b, c].filter(Boolean).join(" ")) : d.replace(/(\d{4})(?=\d)/g, "$1 ");
  }
  if (mask === "aadhaar") return s.replace(/\D/g, "").replace(/(\d{4})(?=\d)/g, "$1 ");
  if (mask === "upper") return s.toUpperCase();
  return s;
}

export function maskedNumber(num, mask) {
  const s = formatNumber(num, mask);
  if (!s) return "";
  if (mask === "card" || mask === "aadhaar") return "•••• " + s.replace(/\s/g, "").slice(-4);
  return s;
}

// Expiry as a date: "MM/YY" for bank cards, ISO dates for everything else.
export function expiryDate(card) {
  const t = typeOf(card.kind);
  const dates = [];
  for (const fd of t.fields) {
    if (!fd.expiry) continue;
    const v = card.values?.[fd.key];
    if (!v) continue;
    const m = String(v).match(/^(\d{1,2})\s*\/\s*(\d{2,4})$/);
    if (m) {
      const y = Number(m[2].length === 2 ? "20" + m[2] : m[2]);
      dates.push({ label: fd.label, date: new Date(y, Number(m[1]), 0) });
    } else if (!isNaN(new Date(v))) dates.push({ label: fd.label, date: new Date(v) });
  }
  return dates.sort((a, b) => a.date - b.date)[0] || null;
}

export function expiringSoon(cards, days = 60) {
  const now = Date.now();
  return cards
    .map((c) => ({ card: c, exp: expiryDate(c) }))
    .filter(({ exp }) => exp && exp.date - now < days * 864e5)
    .sort((a, b) => a.exp.date - b.exp.date);
}

export function daysLeft(date) {
  return Math.ceil((date - Date.now()) / 864e5);
}
