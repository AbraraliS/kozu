// Which categories show as chips. Built-in ones can be hidden (settings.hiddenCats, "expense:Food");
// hidden ones still read entries and keep old ones, they only leave the picker. "Other" never hides.
import type { Cat, TxnKind } from "./money";

export const catKey = (kind: TxnKind, name: string) => `${kind === "income" ? "income" : "expense"}:${name}`;

/** The chips to show: everything except hidden built-ins; the chosen one always stays. */
export function visibleCats(cats: Cat[], hidden: string[] | undefined, kind: TxnKind, value?: string): Cat[] {
  if (!hidden?.length) return cats;
  const off = new Set(hidden);
  return cats.filter(([name]) => name === "Other" || name === value || !off.has(catKey(kind, name)));
}

/** Hide or show one category; returns the new list. */
export function toggleHidden(hidden: string[] | undefined, key: string): string[] {
  const list = hidden || [];
  return list.includes(key) ? list.filter((k) => k !== key) : [...list, key];
}

/** Most used first: entries of this kind in the last `days` days (before `now`), ties keep the built-in order.
 *  "Other" always goes last. */
export function rankCats(cats: Cat[], txns: { kind: string; category?: string; date: string }[], kind: TxnKind, now = new Date(), days = 90): Cat[] {
  const since = new Date(now.getTime() - days * 86400_000).toISOString().slice(0, 10);
  const k = kind === "income" ? "income" : "expense";
  const n = new Map<string, number>();
  for (const t of txns) if (t.kind === k && t.category && t.date >= since) n.set(t.category, (n.get(t.category) || 0) + 1);
  return cats.map((c, i) => ({ c, i, n: c[0] === "Other" ? -1 : n.get(c[0]) || 0 })).sort((a, b) => b.n - a.n || a.i - b.i).map((x) => x.c);
}
