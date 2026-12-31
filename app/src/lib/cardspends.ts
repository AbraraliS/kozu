// The lines of every card bill as one list: a clean shop name, a category (the owner's own rules first) and the card.
// Pure, tested.
import { isPayment, twice, type Bill, type BankId } from "./bills";
import { applyRules, type Rule } from "./rules";
import { isFee, shopCategory, shopName } from "./shops";

export type Spend = { id: string; i: number; day: string; name: string; a: number; cat?: string; pay: boolean; again: boolean; bill: string; bank: BankId; last4: string };
/** The owner's rules ("Swiggy → Food") decide before Kozu's own list. */
export function categoryOf(raw: string, name: string, a: number, rules?: Rule[]) {
  const own = applyRules((rules || []).filter((r) => r.category && !r.page), { kind: a < 0 ? "income" : "expense", amount: Math.abs(a) / 100, note: name, text: raw, category: undefined }, { accounts: [] }).entry.category;
  return own || (isFee(raw) ? "Fees & tax" : shopCategory(raw));
}
export function linesOf(b: Bill, rules?: Rule[]): Spend[] {
  const lines = b.lines || [], again = twice(lines, isFee);
  return lines.map((l, i) => { const pay = isPayment(l, b), name = pay ? "Payment" : shopName(l[1]); return { id: `${b.id}:${i}`, i, day: l[0], name, a: l[2], cat: pay ? undefined : categoryOf(l[1], name, l[2], rules), pay, again: again.has(i), bill: b.id, bank: b.bank, last4: b.last4 }; });
}
/** What went on the cards, newest first; refunds stay, payments of the bill do not. */
export const allSpends = (bills: Bill[], rules?: Rule[]) => bills.flatMap((b) => linesOf(b, rules)).filter((s) => !s.pay).sort((x, y) => (x.day < y.day ? 1 : x.day > y.day ? -1 : y.i - x.i));
/** Every word typed must be in the name, the category, the card's bank or digits, or be the amount. */
export function findSpends(list: Spend[], q: string) {
  const words = q.toLowerCase().replace(/[₹,]/g, "").split(/\s+/).filter(Boolean);
  return words.length ? list.filter((s) => { const hay = `${s.name} ${s.cat || ""} ${s.bank} ${s.last4}`.toLowerCase(), amt = (Math.abs(s.a) / 100).toFixed(2); return words.every((w) => hay.includes(w) || (/^\d/.test(w) && amt.startsWith(w))); }) : list;
}
export const totalOf = (list: Spend[]) => list.reduce((n, s) => n + s.a, 0);
/** The same card bills month by month: how this one compares with the ones before. */
export function trend(bills: Bill[], n = 6) {
  return [...bills].sort((a, b) => (a.day < b.day ? -1 : 1)).slice(-n).map((b) => ({ id: b.id, day: b.day, a: Math.max(0, b.total) }));
}
/** A shop that charges about the same each month: a subscription or an instalment. Three months in a row, within 10%. */
export function repeating(list: Spend[]) {
  const by = new Map<string, Spend[]>();
  for (const s of list) if (s.a > 0 && s.cat !== "Fees & tax") by.set(s.name, [...(by.get(s.name) || []), s]);
  const out: { name: string; a: number; day: string; cat?: string }[] = [];
  for (const [name, l] of by) {
    const months = new Map<string, Spend[]>();
    for (const s of l) months.set(s.day.slice(0, 7), [...(months.get(s.day.slice(0, 7)) || []), s]);
    const keys = [...months.keys()].sort().reverse().slice(0, 3), next = (k: string) => { const [y, m] = k.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; };
    if (keys.length < 3 || next(keys[0]) !== keys[1] || next(keys[1]) !== keys[2] || keys.some((k) => months.get(k)!.length !== 1)) continue;
    const three = keys.map((k) => months.get(k)![0]), top = Math.max(...three.map((s) => s.a)), low = Math.min(...three.map((s) => s.a));
    if (top - low <= top * 0.1) out.push({ name, a: three[0].a, day: three[0].day, cat: three[0].cat });
  }
  return out.sort((x, y) => y.a - x.a);
}
