// "Tidy by itself": while Kozu is open and idle, Kozu AI puts a category on entries that have none.
// Only the amount, the words of the entry and the page name go to the AI (never card or ID numbers).
// The vault is locked whenever Kozu is closed, so this runs only while the app is open.
import { categoriesFor, cleanCatName, knownCat, type Account, type Txn } from "./money";
import { redact } from "./redact";
import { formatMoney, txnCurrency } from "./currency";

const BATCH = 40;

/** Entries worth sorting: spending or income with no category yet. */
export function untidy(txns: Txn[]) {
  return txns.filter((t) => t.kind !== "transfer" && !t.category && (t.note || "").trim()).slice(-BATCH);
}

export function tidyPrompt(list: Txn[], accounts: Account[]) {
  const name = (id?: string) => accounts.find((a) => a.id === id)?.name || "";
  const lines = list.map((t, i) => `r${i + 1}: ${t.kind} ${formatMoney(t.amount, txnCurrency(t, accounts))} "${redact(t.note || "").slice(0, 80)}" ${t.kind === "expense" ? "to " + name(t.to) : "from " + name(t.from)}`.trim());
  return {
    system: `You sort money entries from a personal money diary (English, Hindi, Gujarati or Hinglish) into categories. Spending categories: ${categoriesFor("expense").map((c) => c[0]).join(", ")}. Income categories: ${categoriesFor("income").map((c) => c[0]).join(", ")}. Use these names. Only when none fits and the entry clearly belongs to a kind of its own, give a short new name (1-2 words, Title Case, like "Pet Care"), never "Other". If unsure, leave it out. Reply JSON only: {"r1":"Food","r2":"Salary"}`,
    user: lines.join("\n"),
  };
}

/** Maps the AI reply back to entries, keeping only valid category names of the right kind. */
export function readTidy(reply: Record<string, unknown> | null, list: Txn[]) {
  const out: { id: string; category: string }[] = [];
  if (!reply) return out;
  list.forEach((t, i) => {
    const c = reply[`r${i + 1}`];
    if (typeof c !== "string" || (t.kind !== "expense" && t.kind !== "income")) return;
    // A known name (any case) as written in the app; otherwise a new category Kozu AI made (saved on apply).
    // An income name on a spend (or the other way round) is a mistake, not a new category.
    if (!knownCat(t.kind, c) && knownCat(t.kind === "expense" ? "income" : "expense", c)) return;
    const name = knownCat(t.kind, c) || cleanCatName(c);
    if (name && name.toLowerCase() !== "other") out.push({ id: t.id, category: name });
  });
  return out;
}

/** One batch from `txns` (the entries of a queued job): returns what was sent and what Kozu AI sorted, so the
 *  queue can take them off its list. The caller saves the changes. */
export async function tidyBatch(ask: (system: string, user: string) => Promise<Record<string, unknown> | null>, txns: Txn[], accounts: Account[]) {
  const list = untidy(txns);
  if (!list.length) return { sent: [] as string[], changes: [] as { id: string; category: string }[] };
  const p = tidyPrompt(list, accounts);
  return { sent: list.map((t) => t.id), changes: readTidy(await ask(p.system, p.user), list) };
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
