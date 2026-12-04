// Statements an accountant would ask for, from the same postings as everything else (lib/postings):
// profit & loss for a period, and a balance sheet on a date. Pure and tested; the Reports screen draws them.
import { balances, BALANCE_FIX, isLiquid, kindOf, type Account, type Txn } from "./money";
import { incomeParts, spendParts } from "./postings";

const r2 = (n: number) => Math.round(n * 100) / 100;
const sorted = (m: Map<string, number>) => [...m].filter(([, v]) => v).sort((a, b) => b[1] - a[1]).map(([name, amount]) => ({ name, amount: r2(amount) }));

/** Income and spending by category between two dates (inclusive). Balance fixes are left out. */
export function profitLoss(txns: Txn[], from?: string, to?: string) {
  const inc = new Map<string, number>();
  const exp = new Map<string, number>();
  for (const t of txns) {
    if ((from && t.date < from) || (to && t.date > to) || t.category === BALANCE_FIX) continue;
    if (t.kind === "income") for (const p of incomeParts(t)) inc.set(p.category, (inc.get(p.category) || 0) + p.amount);
    if (t.kind === "expense") for (const p of spendParts(t)) exp.set(p.category, (exp.get(p.category) || 0) + p.amount);
  }
  const income = sorted(inc);
  const expense = sorted(exp);
  const ti = r2(income.reduce((s, x) => s + x.amount, 0));
  const te = r2(expense.reduce((s, x) => s + x.amount, 0));
  return { income, expense, totalIncome: ti, totalExpense: te, net: r2(ti - te) };
}

export type Line = { id: string; name: string; amount: number };
/** What you have and what you owe on a date: money, investments, dues to you; cards, loans, dues to others. */
/** Investments (FD, stocks, gold...) come from the Investments screen: pass them as lines with today's value. */
export function balanceSheet(accounts: Account[], txns: Txn[], on?: string, investments: Line[] = []) {
  const bal = balances(accounts, txns, on);
  const money: Line[] = [], invest: Line[] = [], owedToMe: Line[] = [], cards: Line[] = [], iOwe: Line[] = [], overdrawn: Line[] = [];
  for (const a of accounts) {
    const v = r2(bal[a.id] || 0);
    if (!v) continue;
    const k = kindOf(a.kind);
    const line = { id: a.id, name: a.name, amount: Math.abs(v) };
    if (k.party) (v > 0 ? owedToMe : iOwe).push(line);
    else if (k.liability) (v < 0 ? cards : money).push(line);
    else if (isLiquid(a)) (v >= 0 ? money : overdrawn).push(line); // below zero: more went out than was written in
    else (v >= 0 ? invest : overdrawn).push(line);
  }
  for (const h of investments) if (h.amount > 0) invest.push({ ...h, amount: r2(h.amount) });
  const sum = (l: Line[]) => r2(l.reduce((s, x) => s + x.amount, 0));
  const assets = r2(sum(money) + sum(invest) + sum(owedToMe));
  const liabilities = r2(sum(cards) + sum(iOwe) + sum(overdrawn));
  return { money, invest, owedToMe, cards, iOwe, overdrawn, assets, liabilities, netWorth: r2(assets - liabilities) };
}
