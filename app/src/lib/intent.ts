// What the owner means beyond "money moved": stating a balance ("SBI me 20,000 hai"), fixing an entry
// ("petrol 600 tha, 500 nahi") or removing one ("petrol wali entry hatao"). Offline, before the AI.
// Each becomes a Proposal with an `action`, shown on the review screen like any other entry.
import { toLatin } from "./indic";
import { Account, Kind, Txn, isParty } from "./money";

export type Action = "balance" | "fix" | "delete" | "repeat";

// Banks and wallets people name without having a page yet: a balance for one creates the page.
const KNOWN_PLACES: [RegExp, string, Kind][] = [
  [/\b(sbi|state bank)\b/i, "SBI", "bank"],
  [/\bhdfc\b(?!\s*(credit\s*)?card)/i, "HDFC", "bank"],
  [/\bicici\b(?!\s*(credit\s*)?card)/i, "ICICI", "bank"],
  [/\baxis\b(?!\s*(credit\s*)?card)/i, "Axis", "bank"],
  [/\bkotak\b/i, "Kotak", "bank"],
  [/\b(bob|bank of baroda|baroda)\b/i, "Bank of Baroda", "bank"],
  [/\b(pnb|punjab national)\b/i, "PNB", "bank"],
  [/\bcanara\b/i, "Canara", "bank"],
  [/\b(union bank)\b/i, "Union Bank", "bank"],
  [/\b(boi|bank of india)\b/i, "Bank of India", "bank"],
  [/\bidfc\b/i, "IDFC First", "bank"],
  [/\b(yes bank)\b/i, "Yes Bank", "bank"],
  [/\bindusind\b/i, "IndusInd", "bank"],
  [/\bfederal\b/i, "Federal Bank", "bank"],
  [/\b(au bank|au small)\b/i, "AU Bank", "bank"],
  [/\b(post office|ippb)\b/i, "Post Office", "bank"],
  [/\b(dena|sahakari|co-?op(erative)? bank|nagrik)\b/i, "Co-op Bank", "bank"],
  [/\bpaytm\b/i, "Paytm", "wallet"],
  [/\b(phone ?pe)\b/i, "PhonePe", "wallet"],
  [/\b(gpay|google ?pay)\b/i, "GPay", "wallet"],
  [/\b(cash|rokda|rokad|nakad|nagad|in hand|haath me|hath me|galla|purse)\b/i, "Cash", "cash"],
];

/** "hai / che / balance / bacha / left": a statement of what a place holds, not a movement. */
export const BALANCE_WORD = /\b(hai|he|h|hain|che|chhe|6e|balance|bal|bacha|bache|bachi|baki|baaki|left|remaining|available|avl|padya|pade|pada|rahe|rahi|raha|rakhya|is|has|now|abhi|have|total)\b/i;
const MOVE_WORD = /\b(got|received|credited|earned|mila|mile|aaya|aavya|aavyu|gave|paid|pay|sent|diya|diye|aapya|bharya|spent|kharch|kharcha|bought|kharida|sale|sold|deposit|jama|withdr|nikala|upadya|atm|lent|udhar|borrow|transfer|refund)\w*/i;
const FIX_WORD = /\b(galat|galti|wrong|mistake|correct(ion)?|actually|asal ?me|sach ?me|instead|change|badlo|badal|sudhar|sudharo|update|edit|nahi tha|not)\b/i;
const DELETE_WORD = /\b(delete|hatao|hata do|hatado|remove|cancel|kadhi nakh|kadhi nakho|mita do|mitao|undo|ignore)\b/i;
const NOT_WORD = /\b(nahi|nai|nahin|not|na|nathi)\b/i;
const WAS_WORD = /\b(tha|thi|the|hatu|hati|was|is|che|chhe|hai)\b/i;

export function knownPlace(text: string, accounts: Account[]) {
  for (const [re, name, kind] of KNOWN_PLACES) {
    if (!re.test(text)) continue;
    const page = accounts.find((a) => !a.archived && !isParty(a) && (toLatin(a.name).toLowerCase() === name.toLowerCase() || (kind === "cash" && a.kind === "cash")));
    return { page, name, kind };
  }
  return null;
}

export const isBalanceStatement = (clause: string) => BALANCE_WORD.test(clause) && !MOVE_WORD.test(clause);
/** A correction word, or two amounts where one is "nahi" or "X se Y": "600 tha, 500 nahi", "500 se 550 karo". */
export const isFix = (clause: string) => {
  if (DELETE_WORD.test(clause)) return false;
  if (FIX_WORD.test(clause)) return true;
  if (amountsIn(clause).length < 2) return false;
  return NOT_WORD.test(clause) || /\d\s*(se|thi|to)\s*(rs\.?\s*)?\d.*\b(kar|karo|kardo|kar do|karvu|karna|make)\b/i.test(unComma(clause));
};
export const isDelete = (clause: string) => DELETE_WORD.test(clause) && /\b(entry|wali|wala|walu|vali|valu|last|pichli|chhelli|kharcha|txn)\b|\d/i.test(clause);

/** Every amount in a clause with its position, so "600 tha 500 nahi" can tell new from old. */
export const unComma = (s: string) => s.replace(/(\d),(?=\d)/g, "$1");
export function amountsIn(text: string) {
  const clause = unComma(text);
  const out: { value: number; index: number; end: number }[] = [];
  const re = /(?:₹|rs\.?\s*)?(\d+(?:\.\d+)?)\s*(k|hazaa?r|hajaa?r|thousand|lakh|lac)?\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clause))) {
    let v = Number(m[1]);
    const u = (m[2] || "").toLowerCase();
    if (u === "k" || u.startsWith("haz") || u.startsWith("haj") || u === "thousand") v *= 1e3;
    if (u.startsWith("la")) v *= 1e5;
    if (v > 0) out.push({ value: v, index: m.index, end: m.index + m[0].length });
  }
  return out;
}

const WORD_SKIP = new Set(["entry", "wali", "wala", "walu", "vali", "valu", "galat", "galti", "wrong", "tha", "thi", "nahi", "not", "the", "was", "hatao", "delete", "remove", "last", "change", "update", "actually", "correct", "kar", "karo", "do", "hai", "che", "aaj", "today", "kal", "rs", "and", "aur", "ki", "ka", "ke", "me", "se"]);

/** Find the entry the owner is talking about: newest first, matching words in its note or category, or its amount. */
export function findTarget(clause: string, recent: Txn[], accounts: Account[], oldAmount?: number) {
  const words = clause.toLowerCase().replace(/[^a-zऀ-૿ ]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !WORD_SKIP.has(w));
  const nameOf = (id?: string) => accounts.find((a) => a.id === id)?.name.toLowerCase() || "";
  const score = (t: Txn) => {
    const hay = `${t.note || ""} ${t.category || ""} ${nameOf(t.from)} ${nameOf(t.to)}`.toLowerCase();
    let s = words.filter((w) => hay.includes(w)).length * 2;
    if (oldAmount && t.amount === oldAmount) s += 3;
    return s;
  };
  const list = [...recent].sort((a, b) => (b.date + (b.time || "") + (b.createdAt || 0)).localeCompare(a.date + (a.time || "") + (a.createdAt || 0)));
  let best: Txn | undefined;
  let bestScore = 0;
  for (const t of list) {
    const s = score(t);
    if (s > bestScore) [best, bestScore] = [t, s];
  }
  if (!best && /\b(last|pichli|chhelli|abhi wali|latest)\b/i.test(clause)) best = list[0];
  return best;
}

/** For a fix with two amounts: the one next to "nahi / not" is the old one, the other is new. */
export function newAndOld(text: string) {
  const clause = unComma(text);
  const a = amountsIn(clause);
  if (a.length === 1) return { value: a[0].value };
  if (a.length < 2) return null;
  // Only the words right next to a number count: "600 tha, 500 nahi" -> 500 is "nahi".
  const after = (x: { end: number }) => clause.slice(x.end, x.end + 12);
  const before = (x: { index: number }) => clause.slice(Math.max(0, x.index - 10), x.index);
  const notNext = (x: { index: number; end: number }) => new RegExp(`^\\s*(?:rs|rupees)?\\s*${NOT_WORD.source}`, "i").test(after(x)) || new RegExp(`${NOT_WORD.source}\\s*,?\\s*$`, "i").test(before(x));
  const fromNext = (x: { index: number; end: number }) => /^\s*(se|from|to|thi|ma\s*thi)\b/i.test(after(x)) || /\bfrom\s*$/i.test(before(x));
  const old = a.find(notNext) || a.find(fromNext) || null;
  if (old) return { value: a.find((x) => x !== old)!.value, old: old.value };
  // "600 tha" marks the new one; otherwise first is old and last is new.
  const was = a.find((x) => new RegExp(`^\\s*${WAS_WORD.source}`, "i").test(after(x)) || new RegExp(`${WAS_WORD.source}\\s*$`, "i").test(before(x)));
  if (was) return { value: was.value, old: a.find((x) => x !== was)!.value };
  return { value: a[a.length - 1].value, old: a[0].value };
}
