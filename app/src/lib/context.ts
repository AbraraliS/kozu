// What the AI may see for a question: balances, recent entries and notes. Wallet items are listed by
// name and expiry only; numbers, CVVs, PINs and photos are never included.
import { Account, Txn, balances, totals, whoseMoney, periodSummary, monthKey, today } from "./money";
import type { Card, Note } from "./hooks";
import { typeOf, expiries, isSecretType } from "./cards";
import { holdingValue, type Holding } from "./invest";
import { formatMoney, homeCurrency, moneyNote, txnCurrency } from "./currency";

const r = (n: number) => formatMoney(Math.round(n));

/** `small` is for a slow own server: fewer entries and notes so the first word comes in seconds. */
export function buildContext(accounts: Account[], txns: Txn[], notes: Note[], cards: Card[], small = false, holdings: Holding[] = []) {
  const bal = balances(accounts, txns);
  const t = totals(accounts, bal);
  const w = whoseMoney(accounts, bal);
  const name = Object.fromEntries(accounts.map((a) => [a.id, a.name]));
  const m = periodSummary(txns, monthKey(today()));
  const open = holdings.filter((h) => !h.closed);
  const invested = open.reduce((s, h) => s + holdingValue(h, today()), 0);
  const lines = [
    `Today: ${today()}`,
    moneyNote(),
    `In hand (cash+bank+UPI): ${r(t.inHand)}; investments (FD, stocks, gold...) ${r(invested)}; mine after others' money and dues, with investments: ${r(t.mine + invested)}; card/loan dues ${r(t.dues)}; others owe me ${r(t.owedToMe)}; I owe or hold for others ${r(t.iOwe)}.`,
    ...(open.length ? [`Investments: ${open.slice(0, small ? 8 : 30).map((h) => `${h.name}${h.where ? " at " + h.where : ""} ${r(holdingValue(h, today()))}${h.maturity ? " matures " + h.maturity : ""}`).join("; ")}`] : []),
    `Whose money in hand: mine ${r(w.mine)}${w.others.map((o) => `, ${o.account.name} ${r(o.amount)}`).join("")}.`,
    `Pages: ${accounts.filter((a) => !a.archived).map((a) => `${a.name} [${a.kind}] ${a.currency && a.currency !== homeCurrency() ? formatMoney(Math.round(bal[a.id] || 0), a.currency) : r(bal[a.id] || 0)}`).join("; ")}`,
    `This month: in ${r(m.income)}, spent ${r(m.expense)}; top spending ${m.byCat.slice(0, 6).map(([c, v]) => `${c} ${r(v)}`).join(", ")}.`,
    `Recent entries (newest first):`,
    ...txns.slice(0, small ? 20 : 80).map((x) => `${x.date} ${x.kind} ${formatMoney(Math.round(x.amount), txnCurrency(x, accounts))} ${x.from ? "from " + name[x.from] : ""} ${x.to ? "to " + name[x.to] : ""} ${x.category || ""} ${x.note || ""}`.replace(/\s+/g, " ")),
    `Notes:`,
    ...notes.filter((n) => !n.archived).slice(0, small ? 6 : 25).map((n) => `- ${n.title}: ${n.blocks.filter((b) => b.k !== "p").map((b) => (b.k === "c" ? `[${b.done ? "x" : " "}] ` : "") + b.text).join(" / ").slice(0, small ? 120 : 300)}`),
    `Wallet (names and expiry only): ${cards.filter((c) => !isSecretType(c.cardType)).map((c) => `${typeOf(c.cardType).label}${c.bank || c.title || c.store ? " " + (c.bank || c.title || c.store) : ""}${expiries(c)[0] ? ` expires in ${expiries(c)[0].days} days` : ""}`).join("; ")}`,
  ];
  return lines.join("\n");
}
