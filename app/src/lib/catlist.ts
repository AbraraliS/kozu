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
