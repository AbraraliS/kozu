// Credit card bills: what each card owes, by when, and what is still to pay. Pure, tested.
// Rules it keeps: an amount is never guessed; the UPI ID a bill is paid to comes only from the owner's own card, never
// from a message or a statement; the bank and the last 4 digits decide the card; and when it is not clear whether a
// payment was told twice, it counts once, because one too few only shows more to pay and one too many hides a bill.
// The payment rules and UPI ID forms follow CardDocket (MIT, Copyright (c) 2026 krtk.dev; see THIRD-PARTY-LICENSES.md).
// Money here is whole paise. Bills stay on this phone like the cards they belong to (lib/vault staysOnPhone).
import { luhnOk } from "./cards";
import type { Line } from "./cardbill";
import { addDays, type Txn } from "./money";

// ---------- Banks ----------
/** needs: what the card's UPI ID is made of. "" = the bank has published none we know of: the bill is paid in its own
 *  app, or to a UPI ID the owner types. told: the bank sends a message when a payment reaches the card. */
type Bank = { name: string; card: RegExp; sender: RegExp; needs: "mobile" | "number" | ""; app?: string };
export const BANKS = {
  hdfc: { name: "HDFC Bank", card: /\bhdfc\b/i, sender: /^HDFC/, needs: "", app: "PayZapp or HDFC MyCards" },
  icici: { name: "ICICI Bank", card: /\bicici\b/i, sender: /^ICICI/, needs: "mobile", app: "iMobile" },
  axis: { name: "Axis Bank", card: /\baxis\b/i, sender: /^AXIS/, needs: "mobile", app: "Axis Mobile" },
  idfc: { name: "IDFC FIRST Bank", card: /\bidfc\b/i, sender: /^IDFC/, needs: "number", app: "the IDFC FIRST app" },
  sbi: { name: "SBI Card", card: /\bsbi\b|state bank of india/i, sender: /^SBI(?:CRD|CAR|CC)/, needs: "", app: "the SBI Card app" },
  kotak: { name: "Kotak", card: /\bkotak\b/i, sender: /^KOTAK/, needs: "" },
  indus: { name: "IndusInd Bank", card: /\bindus ?ind\b/i, sender: /^INDUS/, needs: "" },
  yes: { name: "YES BANK", card: /\byes ?bank\b/i, sender: /^YES/, needs: "" },
  rbl: { name: "RBL Bank", card: /\brbl\b/i, sender: /^RBL/, needs: "" },
  au: { name: "AU Bank", card: /\bau (?:small|bank)|\baubank\b/i, sender: /^AUBANK|^AUSFB/, needs: "" },
  bob: { name: "BOBCARD", card: /\bbob ?card\b|bank of baroda/i, sender: /^BOBC/, needs: "" },
  federal: { name: "Federal Bank", card: /\bfederal\b/i, sender: /^FED/, needs: "" },
  hsbc: { name: "HSBC", card: /\bhsbc\b/i, sender: /^HSBC/, needs: "" },
  sc: { name: "Standard Chartered", card: /standard chartered/i, sender: /^SCB|^STANCH/, needs: "" },
  amex: { name: "American Express", card: /\bamex\b|american express/i, sender: /^AMEX/, needs: "" },
} satisfies Record<string, Bank>;
export type BankId = keyof typeof BANKS;
export const bankOf = (id: string): Bank => (BANKS as Record<string, Bank>)[id] || { name: "Card", card: /$^/, sender: /$^/, needs: "" };
export const bankIn = (text: string): BankId | undefined => (Object.keys(BANKS) as BankId[]).find((k) => BANKS[k].card.test(text));

// ---------- Records ----------
/** One payment made from Kozu, or marked by hand. `to`: the UPI ID, masked. */
export type Pay = { id: string; a: number; at: string; how: "upi" | "other"; s: "started" | "paid" | "failed"; to?: string };
/** A payment the bank told about. */
export type Heard = { id: string; a: number; d: string };
export type Bill = {
  id: string; bank: BankId; last4: string; day: string; due?: string; total: number; min?: number; prev?: number;
  /** Where it came from: the statement itself, the bank's message, or typed. */ from: "pdf" | "sms" | "typed";
  proved?: boolean; rounded?: number; product?: string; lines?: Line[]; pays?: Pay[]; heard?: Heard[]; createdAt?: number;
};
export type BillCard = Record<string, any> & { id: string };
export const billKey = (b: Pick<Bill, "bank" | "last4">) => `${b.bank}-${b.last4}`;

const digits = (c: Record<string, any>) => String(c.number || "").replace(/\D/g, "");
export const last4Of = (c: Record<string, any>) => digits(c).slice(-4);
export const isCredit = (c: Record<string, any>) => c.cardType === "payment" && (!c.variant || c.variant === "Credit");
/** The key a wallet card's bills are filed under, when it is a credit card of a bank Kozu knows. */
export function keyOfCard(c: Record<string, any>) {
  const bank = isCredit(c) ? bankIn(String(c.bank || "")) : undefined, last4 = last4Of(c);
  return bank && last4.length === 4 ? `${bank}-${last4}` : undefined;
}
export const cardOf = <C extends Record<string, any>>(key: string, cards: C[]) => cards.find((c) => keyOfCard(c) === key);

/** Bills of each card, newest first. */
export function byCard(bills: Bill[]) {
  const m = new Map<string, Bill[]>();
  for (const b of bills) { const k = billKey(b), l = m.get(k); if (l) l.push(b); else m.set(k, [b]); }
  for (const l of m.values()) l.sort((a, b) => b.day.localeCompare(a.day) || (b.createdAt || 0) - (a.createdAt || 0));
  return m;
}
const gap = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400_000;
const RANK = { sms: 0, typed: 1, pdf: 2 };
/** The same bill told again (the bank's message, a reminder, then the statement): one record, the better source wins,
 *  and what was paid on it stays. null = nothing new. */
export function placeBill(next: Omit<Bill, "id">, have: Bill[]): (Omit<Bill, "id"> & { id?: string }) | null {
  const old = have.find((b) => billKey(b) === billKey(next) && ((!!b.due && b.due === next.due) || gap(b.day, next.day) <= 5));
  if (!old) return next;
  // A second message, or a message after the statement itself, adds nothing.
  if (RANK[next.from] < RANK[old.from] || (next.from === "sms" && old.from === "sms")) return null;
  return { ...next, id: old.id, createdAt: old.createdAt, pays: old.pays, heard: old.heard, product: next.product || old.product };
}

// ---------- What is left ----------
const PAYMENT = /payment|pymt|\bbbps\b|\bbppy\b|autopay|auto debit|netbanking|tele transfer|\bneft\b|\bimps\b/i;
/** A money-in line that is the owner's own bill payment; any other is a refund or cashback. */
export const isPayment = (l: Line, b: Pick<Bill, "prev">) => l[2] < 0 && (PAYMENT.test(l[1]) || (!!b.prev && Math.abs(l[2] + b.prev) <= 50));
const sum = (l: { a: number }[]) => l.reduce((n, x) => n + x.a, 0);
/** Payments since the bill. Around closing day dates alone cannot tell, so one already printed on the bill is left out. */
function sinceBill<X extends { a: number; d: string }>(b: Bill, list: X[], until?: string): X[] {
  const printed = (b.lines || []).filter((l) => isPayment(l, b)).map((l) => ({ a: -l[2], d: l[0] }));
  return list.filter((x) => {
    if (until && x.d > until) return false;
    if (x.d > b.day) return true;
    if (!b.lines || x.d < addDays(b.day, -3)) return false;
    const at = printed.findIndex((p) => p.a === x.a && gap(p.d, x.d) <= 3);
    if (at >= 0) printed.splice(at, 1);
    return at < 0;
  });
}
/** The bank can write about one payment more than once: the same amount on the same day counts once. */
function distinct(l: Heard[]) {
  const once = (x: Heard[]) => x.filter((h, i) => x.findIndex((y) => y.a === h.a && y.d === h.d) === i);
  // Three places can write about one payment: the bank by SMS, the bank by mail ("m:"), and CRED's receipt ("c:"), and the
  // days they name can differ a little. Each later one first looks for its twin among those before it.
  const from = (h: Heard) => (h.id.startsWith("m:") ? 1 : h.id.startsWith("c:") ? 2 : 0), gap = (x: Heard, y: Heard) => Math.abs(Date.parse(x.d) - Date.parse(y.d)) / 86400_000;
  let out = once(l.filter((h) => from(h) === 0));
  for (const [k, days] of [[1, 2], [2, 3]] as const) {
    const free = [...out];
    for (const m of once(l.filter((h) => from(h) === k))) {
      const twin = free.filter((s) => s.a === m.a && gap(s, m) <= days).sort((x, y) => gap(x, m) - gap(y, m))[0];
      if (twin) free.splice(free.indexOf(twin), 1); else out = [...out, m];
    }
  }
  return out;
}
const toPaise = (n: number) => Math.round((Number(n) || 0) * 100);
/** Money moved to the card's own page in Khata after the bill. */
export const bookedTo = (page: string | undefined, txns: Pick<Txn, "id" | "kind" | "to" | "amount" | "toAmount" | "date">[]): Heard[] =>
  page ? txns.filter((t) => t.kind === "transfer" && t.to === page).map((t) => ({ id: t.id, a: toPaise(t.toAmount || t.amount), d: t.date })) : [];

/** Three places can know about a payment: Kozu's own pay button, the bank's messages, and Khata. They describe the same
 *  money, so the largest counts, never the sum. */
export function paidOn(b: Bill, booked: Heard[] = [], until?: string) {
  return Math.max(sum((b.pays || []).filter((p) => p.s === "paid")), sum(distinct(sinceBill(b, b.heard || [], until))), sum(sinceBill(b, booked, until)));
}
export const leftOn = (b: Bill, booked: Heard[] = []) => Math.max(0, b.total - paidOn(b, booked));
/** A payment sent to this UPI ID from here that the bank then confirmed: the ID reaches this card. */
export const provedVpa = (bills: Bill[], vpa: string) => bills.some((b) => (b.pays || []).some((p) => p.s === "paid" && p.to === vpa && (b.heard || []).some((h) => h.a === p.a && h.d >= p.at.slice(0, 10))));
export const openPay = (b: Bill) => (b.pays || []).find((p) => p.s === "started");
/** A bank message about the same amount, on or after the day it was started, settles a payment that was still open. */
export function settle(b: Bill): Bill | null {
  const p = openPay(b);
  return p && (b.heard || []).some((h) => h.a === p.a && h.d >= p.at.slice(0, 10)) ? { ...b, pays: b.pays!.map((x) => (x === p ? { ...x, s: "paid" } : x)) } : null;
}

export type Standing = { key: string; bank: BankId; last4: string; card?: BillCard; bill: Bill; past: Bill[]; left: number; days: number | null; open?: Pay };
/** Every card with a bill: what is due first on top, paid ones after. */
export function standings(bills: Bill[], cards: BillCard[], txns: Txn[], day: string, hidden: string[] = []): Standing[] {
  const out: Standing[] = [];
  for (const [key, list] of byCard(bills)) {
    if (hidden.includes(key)) continue;
    const card = cardOf(key, cards), [bill, ...past] = list;
    const left = leftOn(bill, bookedTo(card?.accountId, txns));
    out.push({ key, bank: bill.bank, last4: bill.last4, card, bill, past, left, days: bill.due ? Math.round((Date.parse(bill.due) - Date.parse(day)) / 86400_000) : null, open: openPay(bill) });
  }
  return out.sort((a, b) => Number(!a.left) - Number(!b.left) || (a.bill.due || "9999").localeCompare(b.bill.due || "9999"));
}
/** "Due in 5 days", "Due today", "2 days late". Paid bills say so. */
export function dueWords(s: Pick<Standing, "left" | "days">) {
  if (!s.left) return "Paid";
  const d = s.days;
  return d == null ? "To pay" : d === 0 ? "Due today" : d === 1 ? "Due tomorrow" : d > 1 ? `Due in ${d} days` : d === -1 ? "1 day late" : `${-d} days late`;
}

/** Reminders at 10:00: three days before, the day before and the day itself. No amounts and no numbers in the text. */
export const billReminders = (list: Standing[], day: string) => list.filter((s) => s.left && s.bill.due).flatMap((s) =>
  [3, 1, 0].map((n) => ({ key: s.key, date: addDays(s.bill.due!, -n), title: `${bankOf(s.bank).name}: card bill due ${n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`}`, body: "Tap to see it." })).filter((r) => r.date >= day));

/** When the next bill should come: banks bill on the same day every month. `sure` is false once a month went by without
 *  one, as a bank skips a card that was not used. */
export function nextBill(days: string[], today: string): { day: string; sure: boolean } | null {
  if (!days.length) return null;
  const sorted = [...days].sort().reverse(), last = sorted[0];
  // 30 April can belong to a card that bills on the 31st.
  const want = addDays(last, 1).slice(8) === "01" ? Math.max(...sorted.slice(0, 4).map((d) => Number(d.slice(8)))) : Number(last.slice(8));
  const step = (d: string) => { const [y, m] = d.split("-").map(Number), size = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return new Date(Date.UTC(y, m, Math.min(want, size))).toISOString().slice(0, 10); };
  let n = step(last), sure = true;
  if (n < addDays(today, -7)) { sure = false; while (n < today) n = step(n); }
  return { day: n, sure };
}

// ---------- On the bill ----------
/** Lines printed twice: same day, shop and amount. Often two real buys, so it is only pointed out. */
export function twice(lines: Line[], fee: (t: string) => boolean): Set<number> {
  const seen = new Set<string>(), out = new Set<number>();
  lines.forEach((l, i) => { const k = `${l[0]}|${l[1].toLowerCase()}|${l[2]}`; if (l[2] > 0 && !fee(l[1]) && seen.has(k)) out.add(i); seen.add(k); });
  return out;
}
/** Spending on the bill by category, largest first; refunds come off their own category only when they name one. */
export function spentBy(b: Bill, categoryOf: (t: string) => string | undefined) {
  const m = new Map<string, number>();
  for (const l of b.lines || []) if (l[2] > 0) { const c = categoryOf(l[1]) || "Other"; m.set(c, (m.get(c) || 0) + l[2]); }
  return [...m].map(([name, a]) => ({ name, a })).sort((x, y) => y.a - x.a);
}

// ---------- Paying ----------
export const VPA = /^[A-Za-z0-9._-]{2,100}@[A-Za-z][A-Za-z0-9.-]{1,40}$/;
/** The card's UPI ID in the form its bank gives, or an error to show. */
export function cardVpa(bank: BankId, last4: string, how: { mobile?: string; number?: string; typed?: string }): string {
  if (how.typed) { const v = how.typed.trim(); if (!VPA.test(v)) throw new Error("That UPI ID does not look right."); return v; }
  const needs = bankOf(bank).needs;
  if (needs === "mobile") {
    const m = String(how.mobile || "").replace(/\D/g, "").replace(/^(?:0|91)(?=\d{10}$)/, "");
    if (!/^[6-9]\d{9}$/.test(m)) throw new Error("Type the 10-digit mobile number the bank has for this card.");
    return bank === "axis" ? `cc.91${m}${last4}@axisbank` : `ccpay.${m}${last4}@icici`;
  }
  if (needs === "number") {
    const n = String(how.number || "").replace(/\D/g, "");
    if (n.length !== 16 || !luhnOk(n)) throw new Error("The full card number is needed. Check it for a typo.");
    if (n.slice(-4) !== last4) throw new Error("That card number ends in other digits.");
    return `${n}.cc@idfcbank`;
  }
  throw new Error(`${bankOf(bank).name} has no UPI ID for cards that Kozu knows. Pay in the bank's app.`);
}
export const maskVpa = (v: string) => { const [u, h] = v.split("@"); return `${u.replace(/\d(?=\d{4})/g, "•")}@${h}`; };
/** The link that opens a UPI app with everything filled in; the owner checks the name there and types the PIN. */
export const upiLink = (vpa: string, name: string, a: number, note: string) =>
  `upi://pay?pa=${encodeURIComponent(vpa).replace(/%40/g, "@")}&pn=${encodeURIComponent(name)}&am=${Math.floor(a / 100)}.${String(a % 100).padStart(2, "0")}&cu=INR&tn=${encodeURIComponent(note)}`;
export function checkPay(b: Bill, a: number, left: number) {
  if (openPay(b)) throw new Error("Say first whether the last payment went through.");
  if (!left) throw new Error("Nothing is left to pay on this bill.");
  if (!Number.isInteger(a) || a < 100 || a > left) throw new Error("Type an amount from ₹1 up to what is left.");
}
/** "1,234.5" as typed -> paise, or null. */
export function typedPaise(s: string): number | null {
  const m = s.replace(/[₹,\s]/g, "").match(/^(\d{1,9})(?:\.(\d{1,2}))?$/);
  return m ? Number(m[1]) * 100 + Number(((m[2] || "") + "00").slice(0, 2)) : null;
}
