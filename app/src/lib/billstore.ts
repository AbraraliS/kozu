// Card bills in the vault: reading a statement file, the bank's messages, paying and marking paid. The rules are in
// lib/bills, lib/cardbill and lib/billsms (pure, tested); this only fetches, saves and undoes.
import { useMemo } from "react";
import { listSms } from "../../modules/kosh-sms";
import { bankIn, bankOf, billKey, cardOf, checkPay, isCredit, last4Of, placeBill, settle, standings, type BankId, type Bill, type Pay } from "./bills";
import { planCardSms } from "./billsms";
import { glance, passwords, readSheet, visible, type Read } from "./cardbill";
import { useAccounts, useCards, useSettings, useTxns, type Card, type Settings } from "./hooks";
import { today } from "./money";
import { openPdf, type PdfFile } from "./pdf";
import { getStore, newRecId, SETTINGS_ID, useVault } from "./vault";

const vault = () => useVault.getState();
const allBills = () => Object.values(vault().data.bill) as unknown as Bill[];
const allCards = () => Object.values(vault().data.card) as unknown as Card[];

/** Every card with a bill, what is due first on top. */
export function useBills() {
  const bills = useVault((s) => s.data.bill), cards = useCards(), txns = useTxns(), hidden = useSettings().billHidden, day = today();
  return useMemo(() => standings(Object.values(bills) as unknown as Bill[], cards, txns, day, hidden), [bills, cards, txns, day, hidden]);
}
/** The Khata page a card counts in, when it has one. */
export function useCardPage(card?: Card) {
  const accounts = useAccounts();
  return card?.accountId ? accounts.find((a) => a.id === card.accountId && !a.archived) : undefined;
}

// ---------- A statement file ----------
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));
/** Tries the passwords that opened this owner's statements before, then those banks make from the names, birth dates
 *  and card numbers already in the Wallet. All of it stays on the phone. Returns the one that fits. */
export async function tryPasswords(pdf: PdfFile): Promise<string | null> {
  if (!pdf.locked) return "";
  const cards = Object.values(vault().data.card) as Record<string, any>[];
  const known = cards.map((c) => c.billPassword).filter((x): x is string => typeof x === "string" && !!x);
  const names = [...cards.map((c) => c.holder), (vault().data.settings[SETTINGS_ID] as any)?.name].filter((x): x is string => typeof x === "string" && !!x.trim());
  const births = cards.map((c) => c.dob).filter((x): x is string => typeof x === "string");
  let at = Date.now();
  for (const p of new Set([...known, ...passwords([...new Set(names)], births, cards.filter((c) => c.cardType === "payment").map(last4Of))])) {
    if (pdf.unlock(p)) return p;
    if (Date.now() - at > 24) { await breathe(); at = Date.now(); if (vault().status !== "open") return null; } // the screen stays alive
  }
  return null;
}
export type Opened = { read: Read } | { read: null; seen: ReturnType<typeof glance> & { bank?: BankId } };
/** What the open statement says. Without a known layout: the few facts its labels give, to check by hand. */
export async function readOpen(pdf: PdfFile): Promise<Opened> {
  await breathe();
  const text = pdf.lines(visible).join("\n"), read = readSheet(text);
  return read ? { read } : { read: null, seen: { ...glance(text), bank: bankIn(text) } };
}
export const openStatement = (bytes: Uint8Array) => openPdf(bytes);

type Saved = { key: string; bill: Bill; newCard: boolean; undo: () => Promise<void> };
/** Files a bill under its card. `quiet`: found by itself (mail), so a card hidden from the bills stays hidden. A card that is not in the Wallet yet is added with its last 4 digits. */
export async function saveBill(next: Omit<Bill, "id">, password?: string, quiet?: boolean): Promise<Saved> {
  const key = billKey(next), placed: Omit<Bill, "id"> & { id?: string } = placeBill(next, allBills()) ?? next;
  const before = placed.id ? (vault().data.bill[placed.id] as unknown as Bill) : undefined;
  let rec = (await vault().put("bill", placed as any)) as unknown as Bill;
  const done = settle(rec);
  if (done) rec = (await vault().put("bill", done as any)) as unknown as Bill;
  let card = cardOf(key, allCards()), made: string | undefined;
  const was = card && { ...card };
  if (!card) { card = (await vault().put("card", { cardType: "payment", variant: "Credit", bank: bankOf(next.bank).name, number: next.last4, ...(next.product ? { product: next.product } : {}), usedAt: Date.now() } as any)) as unknown as Card; made = card.id; }
  else if (next.product && !card.product) card = (await vault().put("card", { ...card, product: next.product } as any)) as unknown as Card;
  if (password && card.billPassword !== password) card = (await vault().put("card", { ...card, billPassword: password } as any)) as unknown as Card;
  const hidden = ((vault().data.settings[SETTINGS_ID] as unknown as Settings)?.billHidden || []);
  if (hidden.includes(key) && !made && !quiet) await vault().put("settings", { ...vault().data.settings[SETTINGS_ID], billHidden: hidden.filter((k) => k !== key) } as any);
  await lookBack(rec.day);
  return { key, bill: rec, newCard: !!made, undo: async () => {
    if (before) await vault().put("bill", before as any); else await vault().remove("bill", rec.id, { forever: true });
    if (made) await vault().remove("card", made, { forever: true }); else if (was && ((password && was.billPassword !== password) || (next.product && !was.product))) await vault().put("card", was as any);
  } };
}
export const billFrom = (r: Read): Omit<Bill, "id"> => ({ bank: r.issuer, last4: r.last4, day: r.day, due: r.due, total: r.total, min: r.min, prev: r.prev, from: "pdf", proved: r.proved, rounded: r.rounded, ...(r.product ? { product: r.product } : {}), lines: r.lines });

// ---------- Bank messages ----------
// Where the messages were read up to, kept on this phone only (another phone has its own inbox).
const SINCE = "bill-since", FIRST = 45 * 86400_000;
/** A bill came from a file: read the messages since its day again, so a payment told before it was here is found. */
async function lookBack(day: string) {
  const at = new Date(`${day}T00:00:00`).getTime(), now = await getStore().getMeta<number>(SINCE);
  if (now && at < now) await getStore().setMeta(SINCE, at);
}
let busy: Promise<number> | null = null;
/** New bills and payments from the bank's messages. The caller has checked that reading SMS is on and allowed. */
export const checkBills = () => (busy ||= run().finally(() => { busy = null; }));
async function run() {
  if (vault().status !== "open") return 0;
  const from = (await getStore().getMeta<number>(SINCE)) || Date.now() - FIRST, list: Awaited<ReturnType<typeof listSms>> = [];
  for (let at = from, i = 0; i < 12; i++) {
    const page = await listSms(at, 500);
    list.push(...page);
    if (page.length < 500) break;
    at = Math.max(...page.map((m) => m.date));
  }
  if (vault().status !== "open") return 0;
  const seen = new Set<string>(), fresh = list.filter((m) => !seen.has(m._id) && !!seen.add(m._id));
  const changed = planCardSms(fresh, allBills(), allCards(), placeBill).map((b) => settle(b) || b);
  if (changed.length) await vault().putMany("bill", changed.map((b) => { const { id, ...rest } = b; return id ? b : rest; }) as any);
  if (fresh.length) await getStore().setMeta(SINCE, Math.max(from, ...fresh.map((m) => m.date + 1)));
  return changed.length;
}

// ---------- Paying ----------
const now = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19); };
const change = async (id: string, f: (b: Bill) => Bill) => { const b = vault().data.bill[id] as unknown as Bill | undefined; if (!b) throw new Error("That bill is gone."); return (await vault().put("bill", f(b) as any)) as unknown as Bill; };
/** Notes the attempt before the UPI app opens, so closing Kozu there loses nothing. */
export async function startPay(b: Bill, a: number, left: number, to: string) {
  const p: Pay = { id: newRecId(), a, at: now(), how: "upi", s: "started", to };
  await change(b.id, (x) => { checkPay(x, a, left); return { ...x, pays: [...(x.pays || []), p] }; });
  return p;
}
export const finishPay = (billId: string, payId: string, s: "paid" | "failed") => change(billId, (x) => ({ ...x, pays: (x.pays || []).map((p) => (p.id === payId && p.s === "started" ? { ...p, s } : p)) }));
/** Paid in another app, and no message says so. */
export async function paidElsewhere(b: Bill, a: number, left: number) {
  const id = newRecId();
  await change(b.id, (x) => { checkPay(x, a, left); return { ...x, pays: [...(x.pays || []), { id, a, at: now(), how: "other", s: "paid" }] }; });
  return () => change(b.id, (x) => ({ ...x, pays: (x.pays || []).filter((p) => p.id !== id) }));
}
/** The card's UPI ID, kept on the card, which never leaves the phone. The same mobile number is offered to the owner's
 *  other cards that need one. */
export const saveVpa = async (card: Card, vpa: string, mobile?: string) => { await vault().put("card", { ...card, billUpi: vpa, ...(mobile ? { billMobile: mobile } : {}) } as any); };
/** A mobile number already given for another of the owner's own cards. */
export const knownMobile = (card?: Card) => { const own = (c: any) => String(c?.owner || "").toLowerCase(); return allCards().filter((c) => isCredit(c) && own(c) === own(card)).map((c) => c.billMobile).find((m): m is string => typeof m === "string") || ""; };
