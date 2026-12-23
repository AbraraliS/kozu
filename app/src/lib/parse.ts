// Offline diary parser: plain words (English, Hinglish, Gujarati in Latin letters) -> khata entries.
// Hindi and Gujarati script is written out in Latin letters first (lib/indic).
// "Aaj shop pe 25,000 cash sale. 5000 SBI me jama kiya. Rahul ne 2000 wapas diye. Petrol 450 GPay se.
//  Akbar ko 1500 udhar diye." gives five entries without any AI. Anything it cannot read with
// confidence is returned in `unsure`, so the app can ask the AI or the user.

import { isStory } from "./aiplan";
import { Account, categoriesFor, Kind, Txn, TxnKind, Cat, isParty, today, nowTime } from "./money";
import { dateIn } from "./when";
import { currencyTokenSource, homeCurrency } from "./currency";
import { hasIndic, toLatin } from "./indic";
import { type Action, amountsIn, findTarget, isBalanceStatement, isDelete, isFix, knownPlace, newAndOld } from "./intent";

export type Proposal = {
  kind: TxnKind;
  amount: number;
  from?: string;
  to?: string;
  category?: string;
  note: string;
  date: string;
  time?: string;
  /** A person to create (named in the text, not yet a page). Used as from/to = "new:<name>". */
  newParty?: string;
  confidence: "high" | "low";
  text: string;
  /** Not a new movement: set a place's balance, fix an entry, or remove one. */
  action?: Action;
  /** The entry a fix or delete is about. */
  target?: string;
  /** Its amount before the fix. */
  was?: number;
  /** Kind for a new page named in from/to as "new:<name>" (default: person). */
  newKind?: Kind;
  /** For action "repeat": how often and on which day (date = first time). */
  every?: "month" | "week";
  repeatDay?: number;
};

const NUM_WORDS: Record<string, number> = {
  hazar: 1e3, hazaar: 1e3, hajar: 1e3, hajaar: 1e3, thousand: 1e3, k: 1e3,
  lakh: 1e5, lac: 1e5, lakhs: 1e5, l: 1e5, crore: 1e7, cr: 1e7, karod: 1e7,
  so: 100, sau: 100, hundred: 100,
};

// Currency words and signs around an amount: rupees always, plus $ € £ ¥..., common codes and the home currency.
let curRe: { home: string; re: RegExp } | null = null;
function currencyRe() {
  const h = homeCurrency();
  if (curRe?.home !== h) curRe = { home: h, re: new RegExp(currencyTokenSource(h), "gi") };
  return curRe.re;
}
let amountRe: { home: string; src: string } | null = null;
function amountSource() {
  const h = homeCurrency();
  if (amountRe?.home !== h) {
    const cur = String.raw`₹|rs\.?|inr|rupees?|${currencyTokenSource(h)}`;
    amountRe = { home: h, src: String.raw`(?:${cur})?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(k|l|lakhs?|lac|cr|crore|karod|hazaa?r|hajaa?r|thousand|so|sau|hundred)?\b(?:\s*(?:rs\b|rupees?\b|\/-|${currencyTokenSource(h)}))?` };
  }
  return amountRe.src;
}

export function parseAmount(text: string): { value: number; raw: string; index: number } | null {
  const s = String(text).replace(/(\d)(rs|inr|rupees?)\b/gi, "$1 $2");
  const re = new RegExp(amountSource(), "gi");
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const digits = m[1].replace(/,/g, "");
    const after = s.slice(m.index + m[0].length);
    const before = s.slice(0, m.index);
    // Skip things that are clearly not money: dates (12/05), times (10:30), card endings (xx1234), phone numbers.
    if (/^[/:.-]\d/.test(after) || /[/:]$/.test(before.trim()) || /(?:xx|x{2,}|\*{2,}|ending|a\/c|ac)\s*$/i.test(before)) continue;
    if (digits.length >= 10 && !m[2]) continue;
    let v = Number(digits);
    const unit = (m[2] || "").toLowerCase();
    if (unit) v *= NUM_WORDS[unit.replace(/aa/g, "a").replace(/s$/, "")] || NUM_WORDS[unit] || 1;
    if (!(v > 0)) continue;
    return { value: Math.round(v * 100) / 100, raw: m[0], index: m.index };
  }
  return null;
}

// Generic words for kinds of place, matched when no page is named exactly.
const PLACE_WORDS: Record<string, RegExp> = {
  cash: /\b(cash|rokda|rokad|rokdi|nakad|nakit|nagad|haath|hath|gallo|galla|purse|wallet cash)\b/i,
  wallet: /\b(upi|gpay|g pay|google ?pay|phone ?pe|phonepe|paytm|bhim|amazon ?pay|cred)\b/i,
  bank: /\b(bank|account|a\/c|khatu|khata me|neft|imps|rtgs|cheque|check)\b/i,
  card: /\b(credit ?card|card)\b/i,
};

type Mention = { account?: Account; newName?: string; index: number; end: number; role?: "from" | "to" | "subject" };


function namesOf(a: Account) {
  const list = [a.name, ...(a.aliases || "").split(",")].map((s) => toLatin(s.trim()).toLowerCase()).filter(Boolean);
  if (a.last4) list.push(a.last4);
  return list;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function findMentions(clause: string, accounts: Account[]): Mention[] {
  const lower = clause.toLowerCase();
  const found: Mention[] = [];
  const live = accounts.filter((a) => !a.archived);
  // 1. Pages named exactly (longest names first so "HDFC Credit Card" beats "HDFC").
  const named = live.flatMap((a) => namesOf(a).map((n) => ({ a, n }))).sort((x, y) => y.n.length - x.n.length);
  const taken: [number, number][] = [];
  const free = (i: number, j: number) => !taken.some(([a, b]) => i < b && j > a);
  for (const { a, n } of named) {
    if (n.length < 2) continue;
    const re = new RegExp(`(^|[^a-z0-9])(${escapeRe(n)})(?=$|[^a-z0-9])`, "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(lower))) {
      const i = m.index + m[1].length;
      const j = i + m[2].length;
      if (!free(i, j)) continue;
      taken.push([i, j]);
      found.push({ account: a, index: i, end: j });
    }
  }
  // 2. Generic place words -> first page of that kind (prefer the one named like the word).
  for (const [kind, re] of Object.entries(PLACE_WORDS)) {
    const g = new RegExp(re.source, "gi");
    let m: RegExpExecArray | null;
    while ((m = g.exec(lower))) {
      const i = m.index;
      const j = i + m[0].length;
      if (!free(i, j)) continue;
      const word = m[0].replace(/\s+/g, "");
      const pick =
        live.find((a) => a.kind === kind && a.name.toLowerCase().replace(/\s+/g, "").includes(word)) ||
        live.find((a) => a.kind === kind);
      if (!pick) continue;
      taken.push([i, j]);
      found.push({ account: pick, index: i, end: j });
    }
  }
  // 3. Unknown names next to "ko / ne / se / thi / to / from / gave / lent": likely a person.
  const nameRe = /\b([A-Z][a-z]{2,}(?:\s[A-Z][a-z]{2,})?)\s+(?:ko|ne|se|thi|bhai|bhaiya|ben|kaka|mama)\b|\b(?:to|from|lent|gave|paid|borrowed from)\s+([A-Z][a-z]{2,})\b/g;
  let m: RegExpExecArray | null;
  while ((m = nameRe.exec(clause))) {
    const name = m[1] || m[2];
    const i = clause.indexOf(name, m.index);
    const j = i + name.length;
    if (!free(i, j) || STOP.has(name.toLowerCase())) continue;
    taken.push([i, j]);
    found.push({ newName: name, index: i, end: j });
  }
  // 4. Family words: "my papa gave me", "for my brother", "mummy ko". A page with that name wins (step 1).
  const famRe = /\b(papa|pappa|pitaji|dad|daddy|father|mummy|mumm?y|mom|mother|maa|ammi|abbu|bhai|bhaiya|brother|sister|didi|behen|ben|chacha|kaka|mama|mami|uncle|aunty|nana|nani|dada|dadi|wife|husband)\b/gi;
  while ((m = famRe.exec(clause))) {
    const i = m.index;
    const j = i + m[0].length;
    if (!free(i, j)) continue;
    // "brother shop" / "bhai ni dukan" is still the brother: his page holds what I spend for him.
    const word = m[0].toLowerCase();
    const name = word === "dad" || word === "daddy" || word === "father" || word === "pappa" || word === "pitaji" ? "Papa"
      : word === "mom" || word === "mother" || word === "mumy" ? "Mummy" : word === "brother" ? "Brother" : word === "sister" ? "Sister" : word[0].toUpperCase() + word.slice(1);
    const page = live.find((a) => isParty(a) && a.name.toLowerCase() === name.toLowerCase());
    taken.push([i, j]);
    found.push(page ? { account: page, index: i, end: j } : { newName: name, index: i, end: j });
  }
  found.sort((a, b) => a.index - b.index);
  // Roles from the words around each mention.
  for (const f of found) {
    const after = lower.slice(f.end, f.end + 16);
    const before = lower.slice(Math.max(0, f.index - 14), f.index);
    if (/^\s*(se|thi|mathi|ma thi|maathi|mein se|me se|nu|walo)\b/.test(after) || /\b(from|via|using|by|with|out of)\s*$/.test(before)) f.role = "from";
    else if (/^\s*(me|ma|mein|maa|ko|na khata|account me|khate)\b/.test(after) || /\b(to|into|in|for)\s*$/.test(before)) f.role = "to";
    else if (/^\s*ne\b/.test(after) || /^\s*(gave|sent|paid|transferred|returned)\s+(me|us)\b/.test(after)) f.role = "subject";
  }
  return found;
}

const STOP = new Set(["aaj", "kal", "today", "yesterday", "petrol", "diesel", "cash", "bank", "salary", "shop", "sale", "the", "and", "for", "paid", "got"]);

const RX = {
  get: /\b(got|get|received|receive|recd|credited|earned|mila|mile|mili|milya|liya|liye|lidha|lidhi|aaya|aaye|aayi|aavya|aavyu|aavi|kamaya|kamai|collected|vasul|vasool|ugharani|wapas mile|returned to me|paid me|gave me)\b/i,
  give: /\b(gave|give|given|paid|pay|sent|send|transfer(?:red)?|diya|diye|di|de diye|dedi|aapya|apya|aapi|apyu|aapyu|bhara|bharya|bhari|chukvya|chukaya|bheja|bheje|moklya)\b/i,
  spend: /\b(spent|spend|bought|buy|purchase[d]?|kharch|kharcha|kharche|kharchya|kharida|kharidi|kharidyu|lidhu|lia|bill|bills)\b/i,
  sale: /\b(sale|sales|sold|becha|bechi|beche|vechyu|vechi|vechan|galla|counter)\b/i,
  deposit: /\b(deposit(?:ed)?|jama|jma|bharyu bank|put in bank)\b/i,
  withdraw: /\b(withdr[ae]w(?:n|al)?|nikala|nikale|nikali|upadya|upad|atm)\b/i,
  lend: /\b(lent|lend|loan diya|udhar diya|udhar diye|udhaar diye|udhar aapya|udhar|udhaar|ushina)\b/i,
  borrow: /\b(borrowed|borrow|udhar liya|udhar liye|udhar lidha|loan liya|took loan)\b/i,
  back: /\b(wapas|vapas|pacha|paachha|returned|return|back)\b/i,
  hindiGave: /\b(diya|diye|di|de diye|dedi|bheja|bheje)\b/i,
  gujaratiGave: /\b(aapya|apya|aapi|apyu|aapyu|moklya)\b/i,
};

function guessCategory(list: Cat[], text: string) {
  const t = ` ${text.toLowerCase()} `;
  for (const [name, , , kw] of list) if (kw.some((w) => new RegExp(`[^a-z]${escapeRe(w)}`).test(t))) return name;
  return list[list.length - 1][0];
}

const FILLER = /\b(aaj|aj|today|kal|yesterday|subah|sham|raat|morning|evening|kiya|kiye|kari|karyu|karya|kar|hua|hui|thi|tha|che|chhe|hatu|hati|ka|ki|ke|na|ni|nu|no|pe|par|upar|ne|ko|se|thi|me|ma|mein|from|to|into|in|via|using|with|by|for|rs|rupees?|inr|got|received|spent|paid|gave|sent|diye|diya|di|mila|mile|aavya|aapya|wapas|vapas)\b/gi;

function cleanNote(clause: string, amountRaw: string, mentions: Mention[]) {
  let s = clause;
  for (const m of [...mentions].sort((a, b) => b.index - a.index)) s = s.slice(0, m.index) + " " + s.slice(m.end);
  s = s.replace(amountRaw, " ").replace(currencyRe(), " ").replace(FILLER, " ").replace(/[₹$€£¥,.;:!]+/g, " ").replace(/\s+/g, " ").trim();
  // Story words that say nothing on a card ("On I transferred my", "She", "My"): drop them, and drop the verb
  // of a plain move, so the card falls back to a clear label (Received, Paid, Into Kotak...).
  s = s.replace(/\b(on|also|again|then|now|i|me|my|mine|he|she|they|him|her|it|its|the|a|an|so|said|and|ill|i'll|we|us|our|rs)\b/gi, " ")
    .replace(/\b(transferred|transfer|moved|ordered|order|sent|send)\b/gi, (w) => (/order/i.test(w) ? w : " "))
    .replace(/\b\d[\d,.]*\s*(rs|inr|rupees?|k|l)?\b|\b(bank|udhaa?r|loan)\b/gi, " ")
    .replace(/\s+/g, " ").trim();
  if (s.length < 3) return "";
  return s[0].toUpperCase() + s.slice(1);
}

export function splitClauses(text: string) {
  return String(text || "")
    .replace(/(\d),(?=\d)/g, "$1") // 25,000 -> 25000
    .split(/\n+|[.;!?]+(?=\s|$)|,\s+(?=\D)|\s+(?:and then|and|aur|ane|then|phir|pachi|pachhi|also|plus)\s+/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 1);
}

export type ParseDefaults = { cash?: string; upi?: string; bank?: string; date?: string };

export function defaultsFrom(accounts: Account[]): ParseDefaults {
  const live = accounts.filter((a) => !a.archived);
  return {
    cash: live.find((a) => a.kind === "cash")?.id,
    upi: live.find((a) => a.kind === "wallet")?.id,
    bank: live.find((a) => a.kind === "bank")?.id,
  };
}

const REPEAT = /\b(every|each|har)\s+(month|mahine|mahina|mahino|week|hafte|hafta|athvadiye)\b|\bmonthly\b|\bweekly\b/i;
const PRONOUN_GIVER = /\b(he|she|they|usne|unhone|ene|emne|teo)\b/i;

export function parseClause(clause: string, accounts: Account[], d: ParseDefaults & { lastParty?: Mention } = defaultsFrom(accounts)): Proposal | null {
  const amt = parseAmount(clause);
  if (!amt) return null;
  const lower = clause.toLowerCase();
  const mentions = findMentions(clause, accounts);
  // "he sent me 2409", "give me 5k each month": no name here, so the person named last in the story.
  if (d.lastParty && !mentions.some((m) => (m.account && isParty(m.account)) || m.newName) && (PRONOUN_GIVER.test(lower) || REPEAT.test(lower) || /\b(give|pay)\s+me\b/.test(lower)))
    mentions.push({ ...d.lastParty, index: 0, end: 0, role: PRONOUN_GIVER.test(lower) && /\b(gave|sent|paid|returned|transferred)\s+me\b/.test(lower) ? "subject" : "to" });
  const party = mentions.find((m) => (m.account && isParty(m.account)) || m.newName);
  const places = mentions.filter((m) => m.account && !isParty(m.account));
  const placeFrom = places.find((m) => m.role === "from") || null;
  const placeTo = places.find((m) => m.role === "to") || null;
  const anyPlace = places[0] || null;
  const date = d.date || today();
  const base = { amount: amt.value, date, time: date === today() ? nowTime() : undefined, note: cleanNote(clause, amt.raw, mentions), text: clause };
  const pid = (m?: Mention | null) => (m ? m.account?.id || `new:${m.newName}` : undefined);
  const newParty = party?.newName;
  // An online order with no place named is paid by UPI.
  const fallback = /\b(flipkart|amazon|meesho|myntra|ajio|swiggy|zomato|blinkit|zepto|online)\b/i.test(clause) ? d.upi || d.cash || d.bank : d.cash || d.upi || d.bank;

  const has = (k: keyof typeof RX) => RX[k].test(lower);
  const verbGet = has("get") || has("sale");
  const verbGive = has("give");
  const verbSpend = has("spend");

  // Deposit / withdraw between my own places.
  if (has("deposit") && !party) {
    const to = placeTo || places.find((p) => p.account!.kind === "bank") || null;
    const from = placeFrom || places.find((p) => p !== to) || null;
    return { ...base, kind: "transfer", from: from?.account?.id || d.cash, to: to?.account?.id || d.bank, note: base.note || "Deposit", confidence: "high" };
  }
  if (has("withdraw") && !party) {
    const from = placeFrom || places.find((p) => p.account!.kind === "bank") || null;
    const to = placeTo || places.find((p) => p !== from) || null;
    return { ...base, kind: "transfer", from: from?.account?.id || d.bank, to: to?.account?.id || d.cash, note: base.note || "Withdrawal", confidence: "high" };
  }

  // "transferred 15k to my bank IDFC": a bank with no page yet gets a new one; the money leaves cash.
  if (!party && (verbGive || has("deposit")) && /\b(to|into|in)\s+(my\s+)?(bank|account|a\/c)\b|\bbank\b/i.test(lower)) {
    // A known bank (SBI, IDFC...) or any name right after "my bank" / before "bank": "to my bank Saraswat".
    const named = clause.match(/\b(?:to|into|in)\s+(?:my\s+)?bank\s+([A-Za-z][A-Za-z]{1,20})\b/i)?.[1] || clause.match(/\b([A-Za-z][A-Za-z]{1,20})\s+bank\b/i)?.[1];
    const other = named && !/^(my|the|a|to|in|into|own|same|your|his|her|our|of|from|and|again)$/i.test(named) ? named[0].toUpperCase() + named.slice(1).toLowerCase() : "";
    const k = knownPlace(clause, accounts) || (other ? { page: accounts.find((x) => !x.archived && x.kind === "bank" && x.name.toLowerCase() === other.toLowerCase()), name: other, kind: "bank" as const } : null);
    if (k && k.kind === "bank" && k.page && k.page.id !== anyPlace?.account?.id) {
      return { ...base, kind: "transfer", from: placeFrom?.account?.id || d.cash, to: k.page.id, note: base.note && base.note.toLowerCase() !== k.page.name.toLowerCase() ? base.note : `Into ${k.page.name}`, confidence: "high" };
    }
    if (k && k.kind === "bank" && !k.page) {
      const from = placeFrom?.account?.id || (anyPlace && anyPlace.account!.kind !== "bank" ? anyPlace.account!.id : d.cash);
      return { ...base, kind: "transfer", from, to: `new:${k.name}`, newKind: "bank", note: base.note && base.note.toLowerCase() !== k.name.toLowerCase() ? base.note : `Into ${k.name}`, confidence: "high" };
    }
  }

  // Two places, one each side: a move between my own pages.
  if (!party && places.length >= 2) {
    const from = placeFrom || places.find((p) => p.role !== "to")!;
    const to = placeTo && placeTo !== from ? placeTo : places.find((p) => p !== from)!;
    return { ...base, kind: "transfer", from: from.account!.id, to: to.account!.id, confidence: "high" };
  }

  if (party && REPEAT.test(lower)) {
    // A promise: "give me 5k each month" (said by the person whose money I hold) -> pay them monthly from my place.
    const myPlace = anyPlace?.account?.id || fallback;
    const day = Number((d.date || today()).slice(8, 10)) || 1;
    const weekly = /\b(week|hafte|hafta|athvadiye|weekly)\b/i.test(lower);
    return { ...base, kind: "transfer", from: myPlace, to: pid(party), newParty, action: "repeat", every: weekly ? "week" : "month", repeatDay: weekly ? new Date(d.date || today()).getDay() : day, note: base.note || "Every month", confidence: "low" } as Proposal;
  }

  if (party) {
    const myPlace = anyPlace?.account?.id || fallback;
    // Who is the money moving towards?
    let towardsMe: boolean;
    if (has("borrow")) towardsMe = true;
    else if (has("lend")) towardsMe = false;
    else if (party.role === "subject" && (RX.hindiGave.test(lower) || /\b(gave|sent|paid|transferred|returned)\s+(me|us)\b/.test(lower))) towardsMe = true; // "Rahul ne diye", "papa gave me"
    else if (party.role === "subject" && RX.gujaratiGave.test(lower)) towardsMe = false; // "Rahul ne aapya" (Gujarati: gave to Rahul)
    else if (party.role === "from" || /\b(from)\b/.test(lower.slice(Math.max(0, party.index - 6), party.index))) towardsMe = true;
    else if (party.role === "to") towardsMe = false;
    else if (verbGet) towardsMe = true;
    else if (verbGive) towardsMe = false;
    else if (has("back")) towardsMe = true;
    else towardsMe = false;
    // A sale at the shop: shop money comes into my hands.
    const businessSale = party.account?.kind === "business" && has("sale");
    if (businessSale) towardsMe = true;
    const note = base.note || (businessSale ? "Sale" : towardsMe ? (has("back") ? "Returned" : "Received") : has("lend") ? "Lent" : "Paid");
    return towardsMe
      ? { ...base, note, kind: "transfer", from: pid(party), to: myPlace, newParty, confidence: myPlace ? "high" : "low" }
      : { ...base, note, kind: "transfer", from: myPlace, to: pid(party), newParty, confidence: myPlace ? "high" : "low" };
  }

  const incomeCat = guessCategory(categoriesFor("income"), lower);
  const expenseCat = guessCategory(categoriesFor("expense"), lower);
  const isIncome = (verbGet && !verbSpend) || (incomeCat !== "Other" && !verbSpend && expenseCat === "Other");
  if (isIncome) {
    const to = placeTo?.account?.id || anyPlace?.account?.id || fallback;
    return { ...base, kind: "income", to, category: incomeCat, confidence: to ? "high" : "low" };
  }
  const from = placeFrom?.account?.id || anyPlace?.account?.id || fallback;
  const sure = verbSpend || verbGive || expenseCat !== "Other";
  return { ...base, kind: "expense", from, category: expenseCat, confidence: sure && from ? "high" : "low" };
}

/** Balance, fix or delete, if that is what the clause means. */
export function parseIntent(clause: string, accounts: Account[], d: ParseDefaults, recent: Txn[], balanceMode: boolean): Proposal | null {
  const date = d.date || today();
  const base = { date, time: date === today() ? nowTime() : undefined, confidence: "high" as const, text: clause };
  const fromTxn = (t: Txn) => ({ kind: t.kind, from: t.from, to: t.to, category: t.category, note: t.note || t.category || "", date: t.date, time: t.time });

  if (recent.length && isDelete(clause)) {
    const t = findTarget(clause, recent, accounts, amountsIn(clause)[0]?.value);
    if (t) return { ...base, ...fromTxn(t), amount: t.amount, action: "delete", target: t.id, text: clause };
  }
  if (recent.length && isFix(clause)) {
    const no = newAndOld(clause);
    const t = no && findTarget(clause, recent, accounts, no.old);
    if (no && t && no.value !== t.amount) return { ...base, ...fromTxn(t), amount: no.value, was: t.amount, action: "fix", target: t.id, text: clause };
  }
  if (balanceMode || isBalanceStatement(clause)) {
    const amt = parseAmount(clause);
    if (!amt) return null;
    const mentions = findMentions(clause, accounts);
    const party = mentions.find((m) => m.account && isParty(m.account));
    if (party?.account) {
      // "Rahul pe 2000 baki" = he owes me (+); "Rahul ko 2000 dene hai" = I owe him (-).
      const iOwe = /\b(dene|dena|deva|aapva|aapvana|owe him|owe her|i owe|chukane)\b/i.test(clause);
      return { ...base, kind: "transfer", amount: iOwe ? -amt.value : amt.value, to: party.account.id, note: "Balance", action: "balance" };
    }
    const place = mentions.find((m) => m.account && !isParty(m.account))?.account;
    if (place) return { ...base, kind: "income", amount: amt.value, to: place.id, note: "Balance", action: "balance" };
    const k = knownPlace(clause, accounts);
    if (k?.page) return { ...base, kind: "income", amount: amt.value, to: k.page.id, note: "Balance", action: "balance" };
    if (k) return { ...base, kind: "income", amount: amt.value, to: `new:${k.name}`, newKind: k.kind, note: "Balance", action: "balance" };
  }
  return null;
}

// Also " - " and a comma before a new date ("..., also on 4/12 ..."), so each part of a story keeps its own day.
const SENTENCES = /\n+|[।॥]+|[.;!?]+(?=\s|$)|\s+[-–—]\s+|,\s+(?=(?:also\s+|and\s+|then\s+|aur\s+|phir\s+)?(?:on\s+)?\d{1,2}\s*\/\s*\d{1,2}\b)/i;

/** Whole diary text -> entries. Clauses without an amount are kept as plain diary text.
 *  `recent` (the last days' entries) lets "petrol 600 tha" fix an entry instead of adding one. */
export function parseDiary(text: string, accounts: Account[], date?: string, recent: Txn[] = []) {
  const d = { ...defaultsFrom(accounts), date };
  const entries: Proposal[] = [];
  const unsure: string[] = [];
  const words: string[] = [];
  const names = accounts.filter((a) => !a.archived).flatMap((a) => [a.name, ...(a.aliases || "").split(",")]);
  let carried: string | undefined;
  let lastParty: Mention | undefined;
  for (const written of String(text || "").split(SENTENCES)) {
    // Words that stay in the diary stay in the script they were written in.
    const script = hasIndic(written);
    const raw = script ? toLatin(written, names) : written;
    const keep = (s: string) => { if (!script) words.push(s); else if (words[words.length - 1] !== written.trim()) words.push(written.trim()); };
    // "Kal petrol 500 aur chai 50": a date word puts the whole sentence on that day.
    const when = dateIn(raw, date || today());
    const sentence = when.text;
    if (when.date) carried = when.date;
    const dd = carried ? { ...d, date: carried } : d;
    // "SBI me 20,000 aur cash 3,500 hai": the "hai" at the end makes every part a balance.
    const balanceMode = isBalanceStatement(sentence) && splitClauses(sentence).length > 1;
    // "someone gave 1 lakh to my papa": money between other people, not mine. It stays as diary words.
    if (/^\W*(?:on\s+)?(someone|somebody|koi|kisi ne|he|she|they|uncle|aunty)\b/i.test(sentence.replace(/^\W*one\b/i, "")) && !/\b(i|me|maine|mujhe|mane|hum|mera|mere|my (?:bank|cash|account|wallet))\b/i.test(sentence)) {
      const named = findMentions(sentence, accounts).find((m) => (m.account && isParty(m.account)) || m.newName);
      if (named) lastParty = named;
      keep(sentence.trim());
      continue;
    }
    for (const clause of splitClauses(sentence)) {
      const p = parseIntent(clause, accounts, dd, recent, balanceMode) || parseClause(clause, accounts, { ...dd, lastParty });
      const named = findMentions(clause, accounts).find((m) => (m.account && isParty(m.account)) || m.newName);
      if (named) lastParty = named;
      if (!p) keep(clause);
      else if (p.kind === "transfer" && p.from && p.from === p.to) {
        entries.push({ ...p, confidence: "low" });
        unsure.push(clause);
      } else if (p.confidence === "low") {
        entries.push(p);
        unsure.push(clause);
      } else entries.push(p);
    }
  }
  if (isStory(text)) return { entries: entries.map((e) => ({ ...e, confidence: "low" as const })), unsure: entries.length ? [text] : unsure, words, story: true };
  return { entries, unsure, words, story: false };
}
