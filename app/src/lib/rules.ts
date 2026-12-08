// Rules (like Actual Budget's): "if the note, party or SMS sender contains X (and the amount is in a range),
// then set the category, the page or the note". The person writes them once; Kozu applies them to every new
// entry (offline reader, Kozu AI, bank SMS) before the review screen, and to old entries with no category.
// Pure, so it is tested.
import { isParty, knownCat, type Account, type Txn, type TxnKind } from "./money";
import type { Proposal } from "./parse";

export type RuleField = "note" | "party" | "sender" | "any";
export type Rule = {
  id: string;
  /** Words to look for (case ignored). Several words split by "," mean any of them. */
  contains: string;
  field: RuleField;
  /** Only for this kind of entry (default: spending and income). */
  kind?: "expense" | "income";
  min?: number;
  max?: number;
  /** Then: */
  category?: string;
  /** A page id: a place (paid from / received into) or a person/business (becomes money given or got). */
  page?: string;
  note?: string;
  off?: boolean;
};

/** What a rule looks at besides the entry itself. */
export type RuleCtx = { accounts: Account[]; sender?: string };

type Movable = Pick<Proposal, "kind" | "amount" | "from" | "to" | "category"> & { note?: string; text?: string };

const words = (s: string) => s.split(",").map((w) => w.trim().toLowerCase()).filter(Boolean);

function partyName(e: Movable, accounts: Account[]) {
  const ids = [e.from, e.to].filter(Boolean) as string[];
  const names = ids.map((id) => (id.startsWith("new:") ? id.slice(4) : accounts.find((a) => a.id === id && isParty(a))?.name || ""));
  return names.filter(Boolean).join(" ");
}

/** Does this rule fit this entry? */
export function matches(rule: Rule, e: Movable, ctx: RuleCtx) {
  if (rule.off) return false;
  const w = words(rule.contains);
  if (!w.length) return false;
  if (rule.kind && e.kind !== rule.kind && !(e.kind === "transfer" && rule.page)) return false;
  if (!rule.kind && e.kind === "transfer" && !rule.page) return false;
  if (rule.min != null && e.amount < rule.min) return false;
  if (rule.max != null && e.amount > rule.max) return false;
  const note = `${e.note || ""} ${e.text || ""}`.toLowerCase();
  const party = partyName(e, ctx.accounts).toLowerCase();
  const sender = (ctx.sender || "").toLowerCase();
  const hay = rule.field === "note" ? note : rule.field === "party" ? `${party} ${e.note || ""}`.toLowerCase() : rule.field === "sender" ? sender : `${note} ${party} ${sender}`;
  return w.some((x) => hay.includes(x));
}

/** Apply the "then" part of a rule to one entry. */
function apply<T extends Movable>(rule: Rule, e: T, accounts: Account[]): T {
  let out: T = { ...e };
  if (rule.page) {
    const page = accounts.find((a) => a.id === rule.page && !a.archived);
    if (page && isParty(page)) {
      // Paid to a person or shop page: money given (or got) instead of spending, so their page keeps the balance.
      if (out.kind === "expense") out = { ...out, kind: "transfer" as TxnKind, to: page.id, category: undefined };
      else if (out.kind === "income") out = { ...out, kind: "transfer" as TxnKind, from: page.id, category: undefined };
      else if (out.kind === "transfer") {
        const fromParty = accounts.some((a) => a.id === out.from && isParty(a));
        out = fromParty ? { ...out, from: page.id } : { ...out, to: page.id };
      }
    } else if (page) {
      if (out.kind === "expense") out = { ...out, from: page.id };
      else if (out.kind === "income") out = { ...out, to: page.id };
    }
  }
  if (rule.category && (out.kind === "expense" || out.kind === "income")) out = { ...out, category: knownCat(out.kind, rule.category) || rule.category };
  if (rule.note?.trim()) out = { ...out, note: rule.note.trim() };
  return out;
}

/** Every rule that fits is applied in list order (a later rule can refine an earlier one). */
export function applyRules<T extends Movable>(rules: Rule[] | undefined, e: T, ctx: RuleCtx): { entry: T; used: string[] } {
  let entry = e;
  const used: string[] = [];
  for (const r of rules || []) {
    if (!matches(r, entry, ctx)) continue;
    entry = apply(r, entry, ctx.accounts);
    used.push(r.id);
  }
  return { entry, used };
}

/** Rules on a list of proposals; fixes, removals and balances are left as they are. */
export function applyRulesAll<T extends Movable & { action?: unknown }>(rules: Rule[] | undefined, list: T[], ctx: RuleCtx): T[] {
  if (!rules?.length) return list;
  return list.map((p) => (p.action ? p : applyRules(rules, p, ctx).entry));
}

/** Old entries with no category that a rule can sort: only the category is set (never page or amount). */
export function categoriseByRules(rules: Rule[] | undefined, txns: Txn[], accounts: Account[]) {
  const out: { id: string; category: string }[] = [];
  if (!rules?.length) return out;
  const catRules = rules.filter((r) => r.category && !r.page);
  for (const t of txns) {
    if (t.category || (t.kind !== "expense" && t.kind !== "income")) continue;
    const { entry } = applyRules(catRules, t, { accounts });
    if (entry.category) out.push({ id: t.id, category: entry.category });
  }
  return out;
}

/** One short line for the Rules list: "Swiggy → Food". */
export function describeRule(r: Rule, accounts: Account[]) {
  const then = [r.category, r.page ? accounts.find((a) => a.id === r.page)?.name : "", r.note ? `"${r.note}"` : ""].filter(Boolean).join(", ");
  const range = r.min != null && r.max != null ? ` ${r.min}–${r.max}` : r.min != null ? ` ≥${r.min}` : r.max != null ? ` ≤${r.max}` : "";
  return `${r.contains}${range} → ${then || "nothing"}`;
}

/** Tidy a rule from the edit form; undefined when it would never do anything. */
export function cleanRule(r: Partial<Rule> & { id: string }): Rule | undefined {
  const contains = (r.contains || "").trim().slice(0, 80);
  const num = (v: unknown) => (v === "" || v == null || !Number.isFinite(Number(v)) ? undefined : Math.max(0, Number(v)));
  const out: Rule = { id: r.id, contains, field: r.field || "any" };
  if (r.kind) out.kind = r.kind;
  const min = num(r.min);
  const max = num(r.max);
  if (min != null) out.min = min;
  if (max != null) out.max = max;
  if (min != null && max != null && min > max) { out.min = max; out.max = min; }
  if (r.category?.trim()) out.category = r.category.trim();
  if (r.page) out.page = r.page;
  if (r.note?.trim()) out.note = r.note.trim().slice(0, 80);
  if (r.off) out.off = true;
  if (!words(contains).length || (!out.category && !out.page && !out.note)) return undefined;
  return out;
}
