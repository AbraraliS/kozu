// "Tidy by itself": while Kozu is open and idle, Kozu AI puts a category on entries that have none.
// Only the amount, the words of the entry and the page name go to the AI (never card or ID numbers).
// The vault is locked whenever Kozu is closed, so this runs only while the app is open.
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, type Account, type Txn } from "./money";

const BATCH = 40;

/** Entries worth sorting: spending or income with no category yet. */
export function untidy(txns: Txn[]) {
  return txns.filter((t) => t.kind !== "transfer" && !t.category && (t.note || "").trim()).slice(-BATCH);
}

export function tidyPrompt(list: Txn[], accounts: Account[]) {
  const name = (id?: string) => accounts.find((a) => a.id === id)?.name || "";
  const lines = list.map((t, i) => `r${i + 1}: ${t.kind} ₹${t.amount} "${(t.note || "").slice(0, 80)}" ${t.kind === "expense" ? "to " + name(t.to) : "from " + name(t.from)}`.trim());
  return {
    system: `You sort money entries from an Indian diary into categories. Spending categories: ${EXPENSE_CATEGORIES.map((c) => c[0]).join(", ")}. Income categories: ${INCOME_CATEGORIES.map((c) => c[0]).join(", ")}. Use only these names. If unsure, leave it out. Reply JSON only: {"r1":"Food","r2":"Salary"}`,
    user: lines.join("\n"),
  };
}

/** Maps the AI reply back to entries, keeping only valid category names of the right kind. */
export function readTidy(reply: Record<string, unknown> | null, list: Txn[]) {
  const out: { id: string; category: string }[] = [];
  if (!reply) return out;
  const exp = new Set(EXPENSE_CATEGORIES.map((c) => c[0]));
  const inc = new Set(INCOME_CATEGORIES.map((c) => c[0]));
  list.forEach((t, i) => {
    const c = reply[`r${i + 1}`];
    if (typeof c !== "string") return;
    if ((t.kind === "expense" && exp.has(c)) || (t.kind === "income" && inc.has(c))) out.push({ id: t.id, category: c });
  });
  return out;
}

/** One pass. `ask` sends the system and user text to Kozu AI (JSON mode) and returns the parsed reply. */
export async function tidyOnce(ask: (system: string, user: string) => Promise<Record<string, unknown> | null>, txns: Txn[], accounts: Account[], save: (changes: { id: string; category: string }[]) => Promise<void>) {
  const list = untidy(txns);
  if (!list.length) return 0;
  const p = tidyPrompt(list, accounts);
  const changes = readTidy(await ask(p.system, p.user), list);
  if (changes.length) await save(changes);
  return changes.length;
}
