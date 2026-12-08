// Hand-made order for lists the owner arranges by hold and move (places, wallet cards).
// Pure: screens keep a list of ids in settings and use these to sort and move.

/** Sort items by a saved id order. Items not in it keep their own order: after the ordered ones,
 *  or before them with newFirst (a card just added shows in front). */
export function sortByOrder<T extends { id: string }>(items: T[], order: string[] = [], newFirst = false): T[] {
  const pos = new Map(order.map((id, i) => [id, i]));
  const known = items.filter((x) => pos.has(x.id)).sort((a, b) => pos.get(a.id)! - pos.get(b.id)!);
  const rest = items.filter((x) => !pos.has(x.id));
  return newFirst ? [...rest, ...known] : [...known, ...rest];
}

/** Move one id to where another sits, in a full list of ids. Unknown ids leave the list as it is. */
export function moveId(ids: string[], from: string, to: string): string[] {
  const a = ids.indexOf(from);
  const b = ids.indexOf(to);
  if (a < 0 || b < 0 || a === b) return ids;
  const out = ids.slice();
  out.splice(b, 0, ...out.splice(a, 1));
  return out;
}

/** Which slot a vertical drag ends in: start index plus whole rows moved, kept inside the list. */
export function slotFromDrag(index: number, dy: number, rowH: number, count: number): number {
  if (count <= 0 || rowH <= 0) return index;
  return Math.max(0, Math.min(count - 1, index + Math.round(dy / rowH)));
}

/** Save a new order for some of the items (the visible ones) without losing where the others were.
 *  `all` is every item id in its current shown order; `from`/`to` are ids among them. */
export function reorder(all: string[], order: string[] = [], from: string, to: string): string[] {
  const moved = moveId(all, from, to);
  const seen = new Set(moved);
  // Ids saved before but not on screen now (an archived page, another folder) keep a place at the end.
  return [...moved, ...order.filter((id) => !seen.has(id))];
}
