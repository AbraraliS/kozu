// What the assistant may know about you: money summaries, entries and notes. Card numbers, IDs,
// PINs and other secrets are never included.
import { useVault } from "./vault.js";
import { balances, totals, periodSummary, monthKey, today, sortByDate, kindOf } from "./money.js";
import { typeOf, expiryDate } from "./cards.js";

const r = (n) => Math.round(Number(n) || 0);

export function buildContext() {
  const { account, txn, note, card } = useVault.getState().data;
  const accounts = Object.values(account).filter((a) => !a.archived);
  const txns = Object.values(txn).sort(sortByDate);
  const bal = balances(accounts, txns);
  const tot = totals(accounts, bal);
  const month = monthKey(today());
  const sum = periodSummary(txns, month);
  const name = Object.fromEntries(accounts.map((a) => [a.id, a.name]));

  const lines = [];
  lines.push(`Today is ${today()}. Amounts are in Indian rupees.`);
  lines.push(`Net worth ₹${r(tot.net)} (assets ₹${r(tot.assets)}, debts ₹${r(tot.debts)}, others owe ₹${r(tot.owedToMe)}, you owe people ₹${r(tot.iOwe)}).`);
  lines.push("Accounts:");
  for (const a of accounts) lines.push(`- ${a.name} (${kindOf(a.kind).label}${a.group ? ", " + a.group : ""}${a.holder ? ", held by " + a.holder : ""}): ₹${r(bal[a.id])}`);
  lines.push(`This month: in ₹${r(sum.income)}, out ₹${r(sum.expense)}. Top spending: ${sum.byCat.slice(0, 6).map(([c, v]) => `${c} ₹${r(v)}`).join(", ") || "none"}.`);
  lines.push("Recent entries (newest first):");
  for (const t of txns.slice(0, 60)) {
    const where = t.kind === "transfer" ? `${name[t.from] || "?"} -> ${name[t.to] || "?"}` : t.kind === "income" ? `into ${name[t.to] || "?"}` : `from ${name[t.from] || "?"}`;
    lines.push(`- ${t.date} ${t.kind} ₹${r(t.amount)} ${t.category || ""} ${where}${t.note ? ` "${t.note}"` : ""}`);
  }
  const notes = Object.values(note).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 25);
  if (notes.length) {
    lines.push("Notes (newest first, shortened):");
    for (const n of notes) lines.push(`- ${n.title || "Untitled"}: ${(n.text || "").replace(/\s+/g, " ").slice(0, 300)}`);
  }
  const cards = Object.values(card);
  if (cards.length) {
    lines.push("Wallet (names and expiry only):");
    for (const c of cards) {
      const t = typeOf(c.kind);
      const exp = expiryDate(c);
      lines.push(`- ${t.label}: ${t.face(c.values || {}).title}${exp ? `, ${exp.label.toLowerCase()} ${exp.date.toISOString().slice(0, 10)}` : ""}`);
    }
  }
  return lines.join("\n");
}

export const SYSTEM_PROMPT = `You are Kosh, a private assistant inside the user's personal wallet and money app.
Answer only from the data below. If something is not in the data, say so plainly. Never invent numbers.
Be brief and warm. Use ₹ and Indian number style (1,20,000). Short bullet points when listing.
You cannot change data yourself; if the user wants to add something, tell them to type it like "450 petrol from HDFC" or "note: call the bank".`;
