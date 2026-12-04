// Note logic, kept pure so it is tested: typing shortcuts, search, labels, sharing as text.
export type BlockKind = "t" | "h" | "c" | "b" | "p" | "tb";
/** t text · h heading · c checklist item · b bullet · p photo (text holds the photo id). */
export type Block = { k: BlockKind; text: string; done?: boolean };
export type NoteLike = { title: string; blocks: Block[]; labels?: string[]; archived?: boolean; pinned?: boolean; updatedAt?: number };

/** Markdown-style shortcuts typed at the start of a block: "# " heading, "- " or "* " bullet, "[] " todo, "[x] " done. */
export function shortcut(text: string): Partial<Block> | null {
  const m = /^(#{1,3}|[-*•]|\[ ?\]|\[x\])\s(.*)$/is.exec(text);
  if (!m) return null;
  const tag = m[1].toLowerCase();
  if (tag.startsWith("#")) return { k: "h", text: m[2] };
  if (tag === "[x]") return { k: "c", text: m[2], done: true };
  if (tag.startsWith("[")) return { k: "c", text: m[2], done: false };
  return { k: "b", text: m[2] };
}

/** Enter at the end of a list item continues the list; Enter on an empty item ends it. */
export function nextKind(b: Block): BlockKind {
  if ((b.k === "c" || b.k === "b") && b.text.trim()) return b.k;
  return "t";
}

export function progress(blocks: Block[]) {
  const todo = blocks.filter((b) => b.k === "c");
  return { done: todo.filter((b) => b.done).length, total: todo.length };
}

export const words = (n: NoteLike) =>
  [n.title, ...n.blocks.filter((b) => b.k !== "p").map((b) => b.text)].join(" ").split(/\s+/).filter(Boolean).length;

export function matches(n: NoteLike, q: string) {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  const hay = [n.title, ...(n.labels || []), ...n.blocks.filter((b) => b.k !== "p").map((b) => b.text)].join("\n").toLowerCase();
  return s.split(/\s+/).every((w) => hay.includes(w));
}

export function allLabels(notes: NoteLike[]) {
  const count = new Map<string, number>();
  for (const n of notes) if (!n.archived) for (const l of n.labels || []) count.set(l, (count.get(l) || 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([l]) => l);
}

/** Readable plain text for sharing (photos are left out: they stay encrypted). */
export function toText(n: NoteLike) {
  const lines = n.blocks.filter((b) => b.k !== "p").map((b) =>
    b.k === "h" ? `# ${b.text}` : b.k === "b" ? `• ${b.text}` : b.k === "c" ? `${b.done ? "☑" : "☐"} ${b.text}` : b.text);
  return [n.title, ...lines].filter((l) => l.trim()).join("\n");
}

/** Pinned first, then newest; archived only when asked for. */
export function sortNotes<T extends NoteLike>(notes: T[], archived = false) {
  return notes.filter((n) => !!n.archived === archived).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || (b.updatedAt || 0) - (a.updatedAt || 0));
}

/** Two columns for a staggered grid: each note goes to the shorter column (by a rough height). */
export function masonry<T extends NoteLike>(notes: T[]) {
  const cols: [T[], T[]] = [[], []];
  const h = [0, 0];
  for (const n of notes) {
    const size = 2 + Math.min(n.blocks.length, 6) + (n.blocks.some((b) => b.k === "p") ? 4 : 0) + Math.ceil((n.title || "").length / 18);
    const c = h[0] <= h[1] ? 0 : 1;
    cols[c].push(n);
    h[c] += size;
  }
  return cols;
}
