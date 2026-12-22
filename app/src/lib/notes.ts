// Note logic, kept pure so it is tested: typing shortcuts, block structure (indent, fold, move), Markdown in and
// out, links between notes, find, undo history, templates, search, labels and sorting.
//
// NOTE RECORD FORMAT (synced; the web app reads it too). A note is
//   { title: string, blocks: Block[], folder?: string, labels?: string[], color?: string, pinned?: boolean, archived?: boolean }
// and each block is { k: kind, text: string, ...optional fields }. Old records use only the first six kinds;
// every field added later is optional, so old notes read unchanged. Readers should show an unknown kind as text.
//   k "t"   text line (one line per block; pasted text may hold "\n")
//   k "h"   heading; lv?: 2 | 3 (missing = level 1)
//   k "c"   checklist item; done?: boolean
//   k "b"   bulleted item
//   k "n"   numbered item (the number is worked out from neighbours, see numbering())
//   k "q"   quote line
//   k "cd"  code block; text holds every line; lang?: string
//   k "hr"  divider; text is ""
//   k "co"  callout (a highlighted box); text may hold "\n"
//   k "tg"  toggle: a line that can fold away the blocks under it (those with a bigger ind); fold?: true = closed
//   k "p"   photo; text is the encrypted photo's id
//   k "tb"  table; text is a Markdown table ("| a | b |" rows)
// Optional on any block: ind?: 1..4 nesting level (missing = 0). Children of a toggle or list item are the blocks
// right after it with a bigger ind. Links to other notes are written inside text as [[Note title]].
//   m?: [from, to, "b"|"i"|"u"|"s"|"h"][] bold, italic, underline, strike, highlight over the plain text. `mn` is the
//       text length they were made for: an older app edits text and leaves them behind, so a mismatch drops them.
//   on "p": w?: 25..100 width in percent; ink?: true = made or drawn on in Kozu. The picture is a normal photo (older
//       apps show it); the pen strokes sit in the same encrypted photo record, so it can be edited again.
//       ocr?: words read from a scanned page or photo, on the phone, so search finds it.
//   on "t": au?: id of an encrypted voice note (same storage as photos), sec?: its length. Older apps show the text.

export type MarkCode = "b" | "i" | "u" | "s" | "h";
export type Mark = [from: number, to: number, code: MarkCode];
export const MARK_CODES: MarkCode[] = ["b", "i", "u", "s", "h"];
export type BlockKind = "t" | "h" | "c" | "b" | "n" | "q" | "cd" | "hr" | "co" | "tg" | "p" | "tb";
export type Block = { k: BlockKind; text: string; done?: boolean; lv?: 2 | 3; ind?: number; fold?: boolean; lang?: string; m?: Mark[]; mn?: number; w?: number; ink?: boolean; au?: string; sec?: number; ocr?: string };
export type NoteLike = { id?: string; title: string; blocks: Block[]; labels?: string[]; folder?: string; locked?: boolean; archived?: boolean; pinned?: boolean; updatedAt?: number; createdAt?: number };

export const MAX_IND = 4;
const ind = (b?: Block) => (b ? Math.max(0, Math.min(MAX_IND, b.ind || 0)) : 0);
const INDENTABLE = new Set<BlockKind>(["t", "c", "b", "n", "q", "co", "tg"]);
export const canIndent = (b?: Block) => !!b && INDENTABLE.has(b.k);
/** Blocks that hold no editable text line. */
export const isMedia = (b: Block) => b.k === "p" || b.k === "hr" || b.k === "tb";
const isList = (b: Block) => b.k === "c" || b.k === "b" || b.k === "n" || b.k === "tg";

/** A line cut where its formatting changes. Marks that no longer fit the text are ignored. */
export function markRuns(b: Block): { s: string; marks: MarkCode[] }[] {
  const text = b.text || "";
  if (!text) return [];
  const ms = Array.isArray(b.m) && b.mn === text.length && b.k !== "cd"
    ? b.m.filter((x) => Array.isArray(x) && x[0] >= 0 && x[1] <= text.length && x[0] < x[1] && MARK_CODES.includes(x[2])) : [];
  if (!ms.length) return [{ s: text, marks: [] }];
  const cuts = [...new Set([0, text.length, ...ms.flatMap((x) => [x[0], x[1]])])].sort((a, z) => a - z);
  return cuts.slice(0, -1).map((from, i) => ({ s: text.slice(from, cuts[i + 1]), marks: MARK_CODES.filter((c) => ms.some((x) => x[2] === c && x[0] <= from && x[1] > from)) }));
}
/** The other way: runs of text back into marks, touching runs joined, in a fixed order. */
export function runsToMarks(runs: { s: string; marks: MarkCode[] }[]): Mark[] {
  const out: Mark[] = [];
  let at = 0;
  for (const r of runs) {
    const to = at + r.s.length;
    if (r.s) for (const c of r.marks) {
      const last = out.filter((x) => x[2] === c).pop();
      if (last && last[1] === at) last[1] = to;
      else out.push([at, to, c]);
    }
    at = to;
  }
  return out.sort((a, z) => a[0] - z[0] || a[1] - z[1] || MARK_CODES.indexOf(a[2]) - MARK_CODES.indexOf(z[2]));
}
/** Every encrypted file a note uses: photos, drawings and voice notes. */
export const filesIn = (blocks: Block[] = []) => blocks.flatMap((b) => (b.k === "p" && b.text ? [b.text] : b.au ? [b.au] : []));
/** Nothing written, drawn or recorded yet. */
export const isBlank = (blocks: Block[]) => blocks.every((b) => !isMedia(b) && !b.au && !b.text.trim());

// ---------- Typing ----------

/**
 * Markdown-style shortcuts typed at the start of a text line: "# " "## " "### " headings, "- " or "* " bullet,
 * "1. " numbered, "[] " todo, "[x] " done, "> " quote, "! " callout, "+ " toggle, "```" code, "---" divider.
 */
export function shortcut(text: string): Partial<Block> | null {
  let m: RegExpExecArray | null;
  if ((m = /^(#{1,3})\s(.*)$/s.exec(text))) return m[1].length > 1 ? { k: "h", lv: m[1].length as 2 | 3, text: m[2] } : { k: "h", text: m[2] };
  if ((m = /^\[([ xX]?)\]\s(.*)$/s.exec(text))) return m[1].toLowerCase() === "x" ? { k: "c", text: m[2], done: true } : { k: "c", text: m[2], done: false };
  if ((m = /^[-*•]\s(.*)$/s.exec(text))) return { k: "b", text: m[1] };
  if ((m = /^1[.)]\s(.*)$/s.exec(text))) return { k: "n", text: m[1] };
  if ((m = /^>\s(.*)$/s.exec(text))) return { k: "q", text: m[1] };
  if ((m = /^!\s(.*)$/s.exec(text))) return { k: "co", text: m[1] };
  if ((m = /^\+\s(.*)$/s.exec(text))) return { k: "tg", text: m[1] };
  if (text === "```") return { k: "cd", text: "" };
  if (/^(---|___|\*\*\*)$/.test(text)) return { k: "hr", text: "" };
  return null;
}

/** Enter at the end of a list item continues the list; Enter on an empty item ends it. */
export function nextKind(b: Block): BlockKind {
  if ((b.k === "c" || b.k === "b" || b.k === "n") && b.text.trim()) return b.k;
  return "t";
}

/** The block Enter starts after b. Lists continue at the same level; an open toggle starts its first child. */
export function nextBlock(b: Block): Block {
  const k = nextKind(b);
  const level = b.k === "tg" && !b.fold && b.text.trim() ? ind(b) + 1 : b.k === "h" || b.k === "hr" ? 0 : ind(b);
  const out: Block = { k, text: "" };
  if (level) out.ind = Math.min(MAX_IND, level);
  return out;
}

/** Enter on an empty list item, quote or callout: step out a level first, then back to plain text. */
export function emptyEnter(b: Block): Partial<Block> | null {
  if (b.text.trim() || b.k === "t" || b.k === "cd" || isMedia(b)) return null;
  if (isList(b) && ind(b) > 0) return { ind: ind(b) - 1 };
  return { k: "t", done: undefined };
}

/** What Backspace does on an empty line (or at the very start of a line). */
export function backspace(b: Block): "outdent" | "plain" | "merge" {
  if (ind(b) > 0 && canIndent(b)) return "outdent";
  if (b.k !== "t" && !isMedia(b)) return "plain";
  return "merge";
}

/** A single typed line break: where the line splits. Null when the change was anything else (paste, delete). */
export function splitEnter(prev: string, next: string): { before: string; after: string } | null {
  if (next.length !== prev.length + 1) return null;
  let p = 0;
  while (p < prev.length && prev[p] === next[p]) p++;
  if (next[p] !== "\n" || next.slice(p + 1) !== prev.slice(p)) return null;
  return { before: next.slice(0, p), after: next.slice(p + 1) };
}

/** Enter in line i, which now reads `before` | `after`. At the start of a list item an empty item opens above it;
 *  on a closed toggle the new line lands after its hidden lines, not inside them. */
export function enterAt(blocks: Block[], i: number, before: string, after: string): { blocks: Block[]; focus: number; caret: number } {
  const b = blocks[i];
  if (isList(b) && !before && after) {
    const above: Block = { ...b, text: "" };
    if (b.k === "c") above.done = false;
    delete above.fold;
    return { blocks: [...blocks.slice(0, i), above, { ...b, text: after }, ...blocks.slice(i + 1)], focus: i + 1, caret: 0 };
  }
  const at = b.k === "tg" && b.fold ? subtreeEnd(blocks, i) : i + 1;
  const cur = { ...b, text: before };
  const next = { ...nextBlock(cur), text: after };
  return { blocks: [...blocks.slice(0, i), cur, ...blocks.slice(i + 1, at), next, ...blocks.slice(at)], focus: at, caret: 0 };
}

/** Stable ids for a list of lines after an edit, so only the lines that changed are drawn again. Unchanged lines
 *  keep theirs (also when moved); an edited line keeps the id of the line it replaced. */
export function keepIds(prev: Block[], ids: number[], next: Block[], make: () => number): number[] {
  if (prev === next) return ids;
  const was = new Map(prev.map((b, i) => [b, ids[i]]));
  const out: (number | undefined)[] = next.map((b) => { const id = was.get(b); was.delete(b); return id; });
  const used = new Set(out);
  // What is left over was edited in place: pair it with the old line at the same distance from its neighbour.
  return out.map((id, i) => {
    if (id !== undefined) return id;
    const above = i ? ids.indexOf(out[i - 1]!) + 1 : 0;
    const old = ids[above];
    out[i] = old !== undefined && !used.has(old) ? old : make();
    used.add(out[i]);
    return out[i]!;
  });
}

/** Backspace at the very start of line i: join it to the line above. Returns the new blocks and where the cursor
 *  goes (end of the old text of the line above), or null when there is nothing to join to. A divider above is
 *  removed instead; a photo or table above is never deleted this way. */
export function mergeUp(blocks: Block[], i: number): { blocks: Block[]; focus: number; caret: number } | null {
  if (i <= 0 || !blocks[i]) return null;
  const prev = blocks[i - 1];
  if (prev.k === "hr") return { blocks: [...blocks.slice(0, i - 1), ...blocks.slice(i)], focus: i - 1, caret: 0 };
  if (isMedia(prev)) return blocks[i].text ? null : { blocks: [...blocks.slice(0, i), ...blocks.slice(i + 1)], focus: i - 1, caret: -1 };
  const joined: Block = { ...prev, text: prev.text + blocks[i].text };
  return { blocks: [...blocks.slice(0, i - 1), joined, ...blocks.slice(i + 1)], focus: i - 1, caret: prev.text.length };
}

/** Text pasted with line breaks into line i becomes one block per line (shortcuts read on each). The first
 *  pasted line keeps the kind of the line it was pasted into when it is plain text. Null when the paste is one line. */
export function pasteLines(blocks: Block[], i: number, text: string): Block[] | null {
  const cur = blocks[i];
  if (!cur || cur.k === "cd" || !text.includes("\n")) return null;
  const parsed = fromMarkdown(normaliseMarks(text));
  if (parsed.length < 2) return null;
  const first = parsed[0].k === "t" && cur.k !== "t" ? { ...cur, text: parsed[0].text } : parsed[0];
  const level = ind(cur);
  const rest = parsed.slice(1).map((b) => (level && INDENTABLE.has(b.k) ? { ...b, ind: Math.min(MAX_IND, ind(b) + level) } : b));
  return [...blocks.slice(0, i), first, ...rest, ...blocks.slice(i + 1)];
}

/** Lines picked in "Select lines": remove them (at least one empty line stays). */
export function removeLines(blocks: Block[], picked: number[]): Block[] {
  const drop = new Set(picked);
  const left = blocks.filter((_, j) => !drop.has(j));
  return left.length ? left : [{ k: "t", text: "" }];
}

/** Turn every picked line into one kind; media lines stay as they are. */
export function turnLines(blocks: Block[], picked: number[], k: BlockKind, lv?: 2 | 3): Block[] {
  const on = new Set(picked);
  return blocks.map((b, j) => {
    if (!on.has(j) || isMedia(b)) return b;
    const next: Block = { ...b, k, done: k === "c" ? !!b.done : undefined };
    if (k === "h") { next.lv = lv; delete next.ind; } else delete next.lv;
    if (!INDENTABLE.has(k)) delete next.ind;
    return next;
  });
}

/** "[] " (Kozu's own to-do shortcut, shown on the diary page) reads like Markdown's "[ ] ". */
export const normaliseMarks = (text: string) => text.replace(/^(\s*(?:[-*+•]\s+)?)\[\](\s)/gm, "$1[ ]$2");

const LIST_LINE = /^(\s*)((?:[-*•])|(?:\[[ xX]?\])|(?:\d+[.)]))\s(.*)$/;
/** Plain-text lists (the diary page): a single Enter after a list line starts the next item with the same mark
 *  (numbers count up, a ticked box starts empty); Enter on an empty item removes its mark and ends the list.
 *  Returns the new text and where the cursor goes, or null when the change was not such an Enter. */
export function continueList(prev: string, next: string): { text: string; caret: number } | null {
  const cut = splitEnter(prev, next);
  if (!cut) return null;
  const lineStart = cut.before.lastIndexOf("\n") + 1;
  const line = cut.before.slice(lineStart);
  const m = LIST_LINE.exec(line);
  if (!m) return null;
  const [, pad, mark, body] = m;
  if (!body.trim()) {
    // Empty item: end the list (drop the mark, no new line).
    const text = cut.before.slice(0, lineStart) + cut.after;
    return { text, caret: lineStart };
  }
  const nextMark = /^\d+/.test(mark) ? `${Number(mark.match(/^\d+/)![0]) + 1}${mark.slice(-1)}` : mark.startsWith("[") ? "[ ]" : mark;
  const head = `${cut.before}\n${pad}${nextMark} `;
  return { text: head + cut.after, caret: head.length };
}

/** Tick or untick the to-do on line n of plain text ("[ ] x" <-> "[x] x"; "[] x" counts as open). */
export function toggleTodoLine(text: string, n: number): string {
  const lines = text.split("\n");
  const l = lines[n];
  if (l === undefined) return text;
  const m = /^(\s*(?:[-*+•]\s+)?)\[( |x|X)?\](\s)/.exec(l);
  if (!m) return text;
  const done = (m[2] || " ").toLowerCase() === "x";
  lines[n] = m[1] + (done ? "[ ]" : "[x]") + m[3] + l.slice(m[0].length);
  return lines.join("\n");
}

// ---------- Structure ----------

/** Index just after b's children (the following blocks with a bigger ind). */
export function subtreeEnd(blocks: Block[], i: number) {
  const base = ind(blocks[i]);
  let j = i + 1;
  while (j < blocks.length && ind(blocks[j]) > base) j++;
  return j;
}

const withInd = (b: Block, n: number): Block => {
  const out = { ...b };
  if (n > 0) out.ind = Math.min(MAX_IND, n);
  else delete out.ind;
  return out;
};

/** Indent (+1) or outdent (-1) a block together with its children. One level deeper than the line above at most. */
export function indent(blocks: Block[], i: number, delta: number): Block[] {
  const b = blocks[i];
  if (!canIndent(b)) return blocks;
  const cur = ind(b);
  const max = i === 0 ? 0 : Math.min(MAX_IND, ind(blocks[i - 1]) + (isMedia(blocks[i - 1]) ? 0 : 1));
  const to = Math.max(0, Math.min(max, cur + delta));
  if (to === cur) return blocks;
  const end = subtreeEnd(blocks, i);
  const shift = to - cur;
  return blocks.map((x, j) => (j >= i && j < end ? withInd(x, ind(x) + shift) : x));
}

/** Move block `from` (with its children) so it lands before the block now at `to` (0..length). */
export function moveBlock<T extends Block>(blocks: T[], from: number, to: number): { blocks: T[]; at: number } {
  const end = subtreeEnd(blocks, from);
  if (from < 0 || from >= blocks.length || (to >= from && to <= end)) return { blocks, at: from };
  const chunk = blocks.slice(from, end);
  const rest = [...blocks.slice(0, from), ...blocks.slice(end)];
  const at = to > from ? to - chunk.length : to;
  // Keep the nesting valid: at most one level under the new line above.
  const max = at === 0 ? 0 : ind(rest[at - 1]) + 1;
  const shift = Math.min(0, max - ind(chunk[0]));
  const moved = shift ? chunk.map((x) => withInd(x, ind(x) + shift) as T) : chunk;
  return { blocks: [...rest.slice(0, at), ...moved, ...rest.slice(at)], at };
}

/** Move a line one step up or down, jumping over a neighbour's children. */
export function moveBy<T extends Block>(blocks: T[], i: number, dir: -1 | 1) {
  if (dir < 0) {
    if (i <= 0) return { blocks, at: i };
    // land before the previous block at the same or a smaller level
    let j = i - 1;
    while (j > 0 && ind(blocks[j]) > ind(blocks[i])) j--;
    return moveBlock(blocks, i, j);
  }
  const end = subtreeEnd(blocks, i);
  if (end >= blocks.length) return { blocks, at: i };
  return moveBlock(blocks, i, subtreeEnd(blocks, end));
}

/** Where a dragged row lands: rows are `heights` tall, the row at `from` was dragged by dy. */
export function dropIndex(heights: number[], from: number, dy: number) {
  let at = from;
  let left = dy;
  if (dy > 0) {
    while (at + 1 < heights.length && left > heights[at + 1] / 2) { left -= heights[at + 1]; at++; }
  } else {
    while (at - 1 >= 0 && -left > heights[at - 1] / 2) { left += heights[at - 1]; at--; }
  }
  return at;
}

/** Indices that show: children of a closed toggle are hidden. */
export function visibleIndices(blocks: Block[]) {
  const out: number[] = [];
  for (let i = 0; i < blocks.length; i++) {
    out.push(i);
    if (blocks[i].k === "tg" && blocks[i].fold) i = subtreeEnd(blocks, i) - 1;
  }
  return out;
}

/** The number each numbered item shows (0 for other blocks). Any other block at the same level restarts the count. */
export function numbering(blocks: Block[]) {
  const counts: number[] = [];
  return blocks.map((b) => {
    const d = ind(b);
    if (b.k !== "n") { counts.length = Math.min(counts.length, d); return 0; }
    counts.length = Math.min(counts.length, d + 1);
    counts[d] = (counts[d] || 0) + 1;
    return counts[d];
  });
}

/** Stored form: no editor-only fields (names starting "_"), no default values. Unknown fields are kept. */
export function cleanBlocks(blocks: Block[]): Block[] {
  return blocks.map((b) => {
    const out: any = {};
    for (const [key, v] of Object.entries(b)) if (!key.startsWith("_") && v !== undefined) out[key] = v;
    if (!out.ind) delete out.ind;
    if (!out.fold) delete out.fold;
    if (!out.lang) delete out.lang;
    if (out.done === false) delete out.done;
    if (out.lv !== 2 && out.lv !== 3) delete out.lv;
    if (typeof out.text !== "string") out.text = out.text == null ? "" : String(out.text);
    return out as Block;
  });
}

/** Whatever came from storage or sync, as blocks the editor can show. */
export function readBlocks(raw: unknown): Block[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((b) => b && typeof b === "object").map((b: any) => ({ ...b, k: typeof b.k === "string" ? b.k : "t", text: typeof b.text === "string" ? b.text : "" }));
}

export function progress(blocks: Block[]) {
  const todo = blocks.filter((b) => b.k === "c");
  return { done: todo.filter((b) => b.done).length, total: todo.length };
}

const texts = (n: NoteLike) => n.blocks.filter((b) => b.k !== "p").map((b) => b.text);

export const words = (n: NoteLike) => [n.title, ...texts(n)].join(" ").split(/\s+/).filter(Boolean).length;

export function matches(n: NoteLike, q: string) {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  // A locked note is found by its title only.
  const hay = [n.title, n.folder || "", ...(n.labels || []), ...(n.locked ? [] : [...texts(n), ...n.blocks.map((b) => b.ocr || "")])].join("\n").toLowerCase();
  return s.split(/\s+/).every((w) => hay.includes(w));
}

export function allFolders(notes: NoteLike[]) {
  return [...new Set(notes.filter((n) => !n.archived && n.folder?.trim()).map((n) => n.folder!.trim()))].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

export function allLabels(notes: NoteLike[]) {
  const count = new Map<string, number>();
  for (const n of notes) if (!n.archived) for (const l of n.labels || []) count.set(l, (count.get(l) || 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([l]) => l);
}

/** Readable plain text (photos are left out: they stay encrypted). */
export function toText(n: NoteLike) {
  const nums = numbering(n.blocks);
  const lines = n.blocks.filter((b) => b.k !== "p").map((b) => {
    const pad = "  ".repeat(ind(b));
    const i = n.blocks.indexOf(b);
    return pad + (b.k === "h" ? `# ${b.text}` : b.k === "b" ? `• ${b.text}` : b.k === "c" ? `${b.done ? "☑" : "☐"} ${b.text}`
      : b.k === "n" ? `${nums[i]}. ${b.text}` : b.k === "q" ? `“${b.text}”` : b.k === "hr" ? "———" : b.k === "tg" ? `▸ ${b.text}` : b.text);
  });
  return [n.title, ...lines].filter((l) => l.trim()).join("\n");
}

export type NoteSort = "edited" | "created" | "title";

/** Pinned first, then by the chosen order (newest edit by default); archived only when asked for. */
export function sortNotes<T extends NoteLike>(notes: T[], archived = false, by: NoteSort = "edited") {
  const cmp = (a: T, b: T) =>
    by === "title" ? (!a.title.trim() ? 1 : 0) - (!b.title.trim() ? 1 : 0) || a.title.localeCompare(b.title, undefined, { sensitivity: "base" })
      : by === "created" ? (b.createdAt || 0) - (a.createdAt || 0)
      : (b.updatedAt || 0) - (a.updatedAt || 0);
  return notes.filter((n) => !!n.archived === archived).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || cmp(a, b));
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

// ---------- Markdown ----------

const isRow = (l: string) => /^\s*\|.*\|\s*$/.test(l);
const isRule = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const LOOKS_MD = /^(#{1,6}\s|[-*+•]\s|\d+[.)]\s|>|```|(---|\*\*\*|___)\s*$|\[[ xX]?\]\s|!\s|[▸▾☐☑]\s|\||!\[|\\)/;

/** Blocks as Markdown. Photos only as a kozu-photo: reference when asked (they stay encrypted). */
const MD: Record<MarkCode, [string, string]> = { b: ["**", "**"], i: ["_", "_"], u: ["<u>", "</u>"], s: ["~~", "~~"], h: ["==", "=="] };
const formatted = (b: Block) => markRuns(b).map((r) => {
  const [, a, mid, z] = /^(\s*)([\s\S]*?)(\s*)$/.exec(r.s)!;
  return mid ? a + r.marks.map((c) => MD[c][0]).join("") + mid + [...r.marks].reverse().map((c) => MD[c][1]).join("") + z : r.s;
}).join("");

export function blocksToMarkdown(input: Block[], opts: { photos?: boolean; marks?: boolean } = {}) {
  const blocks = opts.marks ? input.map((b) => (b.m ? { ...b, text: formatted(b) } : b)) : input;
  const nums = numbering(blocks);
  const out: string[] = [];
  blocks.forEach((b, i) => {
    const pad = "  ".repeat(ind(b));
    const lines = (b.text || "").split("\n");
    switch (b.k) {
      case "h": out.push(`${"#".repeat(b.lv || 1)} ${b.text}`); break;
      case "b": out.push(`${pad}- ${b.text}`); break;
      case "n": out.push(`${pad}${nums[i]}. ${b.text}`); break;
      case "c": out.push(`${pad}- [${b.done ? "x" : " "}] ${b.text}`); break;
      case "q": out.push(...lines.map((l) => `${pad}> ${l}`)); break;
      case "co": out.push(`${pad}> [!NOTE] ${lines[0]}`, ...lines.slice(1).map((l) => `${pad}> ${l}`)); break;
      case "tg": out.push(`${pad}${b.fold ? "▸" : "▾"} ${b.text}`); break;
      case "cd": out.push(`${pad}\`\`\`${b.lang || ""}`, ...(b.text ? lines.map((l) => pad + l) : []), `${pad}\`\`\``); break;
      case "hr": out.push(`${pad}---`); break;
      case "tb": out.push(...lines.map((l) => pad + l)); break;
      case "p": if (opts.photos) out.push(`![photo](kozu-photo:${b.text})`); break;
      default: out.push(...lines.map((l) => pad + (LOOKS_MD.test(l) ? "\\" : "") + l));
    }
  });
  return out.join("\n");
}

/** A whole note as Markdown, for sharing. */
export function noteToMarkdown(n: Pick<NoteLike, "title" | "blocks">, opts: { photos?: boolean } = {}) {
  const body = blocksToMarkdown(n.blocks, { marks: true, ...opts }).replace(/^\n+|\n+$/g, "");
  return [n.title.trim() ? `# ${n.title.trim()}` : "", body].filter(Boolean).join("\n\n");
}

/** Markdown back into blocks (the inverse of blocksToMarkdown; also reads common Markdown and old shared text). */
export function fromMarkdown(md: string): Block[] {
  const lines = md.replace(/\r/g, "").split("\n");
  const out: Block[] = [];
  const add = (b: Block, level: number) => {
    if (level && INDENTABLE.has(b.k)) b.ind = Math.min(MAX_IND, level);
    out.push(b);
  };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].replace(/\t/g, "    ");
    const spaces = /^ */.exec(raw)![0].length;
    const level = Math.floor(spaces / 2);
    const s = raw.slice(spaces);
    let m: RegExpMatchArray | null;
    if ((m = s.match(/^```\s*([\w+#.-]*)\s*$/))) {
      const body: string[] = [];
      while (i + 1 < lines.length && lines[i + 1].trim() !== "```") body.push(lines[++i].replace(/\t/g, "    "));
      i++;
      const b: Block = { k: "cd", text: body.map((l) => (l.slice(0, spaces).trim() ? l : l.slice(spaces))).join("\n") };
      if (m[1]) b.lang = m[1];
      if (level) b.ind = Math.min(MAX_IND, level);
      out.push(b);
      continue;
    }
    if (isRow(s)) {
      const rows = [s.trim()];
      while (i + 1 < lines.length && (isRow(lines[i + 1]) || isRule(lines[i + 1]))) rows.push(lines[++i].trim());
      out.push({ k: "tb", text: rows.join("\n") });
      continue;
    }
    if (!s.trim()) { out.push({ k: "t", text: "" }); continue; }
    if (s.startsWith("\\")) { add({ k: "t", text: s.slice(1) }, level); continue; }
    if ((m = s.match(/^(#{1,6})\s+(.*)$/))) { const lv = Math.min(3, m[1].length); out.push(lv > 1 ? { k: "h", lv: lv as 2 | 3, text: m[2].trim() } : { k: "h", text: m[2].trim() }); continue; }
    if (/^(---|\*\*\*|___)\s*$/.test(s)) { out.push({ k: "hr", text: "" }); continue; }
    if ((m = s.match(/^(?:[-*+•]\s+)?\[( |x|X)\]\s?(.*)$/))) { add(m[1] === " " ? { k: "c", text: m[2] } : { k: "c", text: m[2], done: true }, level); continue; }
    if ((m = s.match(/^([☐☑])\s(.*)$/))) { add(m[1] === "☑" ? { k: "c", text: m[2], done: true } : { k: "c", text: m[2] }, level); continue; }
    if ((m = s.match(/^[-*+•]\s+(.*)$/))) { add({ k: "b", text: m[1] }, level); continue; }
    if ((m = s.match(/^\d+[.)]\s+(.*)$/))) { add({ k: "n", text: m[1] }, level); continue; }
    if ((m = s.match(/^>\s?\[!\w+\][+-]?\s?(.*)$/))) {
      const body = [m[1]];
      while (i + 1 < lines.length && /^\s*>/.test(lines[i + 1]) && !/^\s*>\s?\[!/.test(lines[i + 1])) body.push(lines[++i].replace(/^\s*>\s?/, ""));
      add({ k: "co", text: body.join("\n") }, level);
      continue;
    }
    if ((m = s.match(/^>\s?(.*)$/))) { add({ k: "q", text: m[1] }, level); continue; }
    if ((m = s.match(/^([▸▾])\s(.*)$/))) { add(m[1] === "▸" ? { k: "tg", text: m[2], fold: true } : { k: "tg", text: m[2] }, level); continue; }
    if ((m = s.match(/^!\[[^\]]*\]\(kozu-photo:([^)\s]+)\)$/))) { out.push({ k: "p", text: m[1] }); continue; }
    add({ k: "t", text: s }, level);
  }
  while (out.length && out[0].k === "t" && !out[0].text) out.shift();
  while (out.length && out[out.length - 1].k === "t" && !out[out.length - 1].text) out.pop();
  return out;
}

// ---------- Links between notes ----------

const LINK = /\[\[([^[\]\n]+?)\]\]/g;
const key = (s: string) => s.trim().toLowerCase();

/** Titles this note links to with [[Title]], once each. */
export function linksIn(blocks: Block[]) {
  const seen = new Map<string, string>();
  for (const b of blocks) {
    if (b.k === "p" || b.k === "cd") continue;
    for (const m of b.text.matchAll(LINK)) if (m[1].trim() && !seen.has(key(m[1]))) seen.set(key(m[1]), m[1].trim());
  }
  return [...seen.values()];
}

/** The note a [[title]] points to: same title (any case), not archived first, newest first. */
export function findNote<T extends NoteLike>(notes: T[], title: string): T | undefined {
  const k = key(title);
  if (!k) return undefined;
  return notes.filter((n) => key(n.title) === k).sort((a, b) => Number(!!a.archived) - Number(!!b.archived) || (b.updatedAt || 0) - (a.updatedAt || 0))[0];
}

/** Notes that link to this one. */
export function backlinks<T extends NoteLike>(notes: T[], target: Pick<NoteLike, "id" | "title">): T[] {
  const k = key(target.title);
  if (!k) return [];
  return notes.filter((n) => !n.archived && !n.locked && (!target.id || n.id !== target.id) && linksIn(n.blocks).some((t) => key(t) === k));
}

/** While typing "[[par" at the end of a line: the part typed so far, else null. */
export function linkQuery(text: string): string | null {
  const m = /\[\[([^[\]\n]{0,60})$/.exec(text);
  return m ? m[1] : null;
}

/** Finish the "[[par" at the end of a line with a note's title. */
export function completeLink(text: string, title: string) {
  return text.replace(/\[\[([^[\]\n]{0,60})$/, `[[${title.replace(/[[\]\n]/g, "")}]]`);
}

export type Segment = { s: string; link?: string; hit?: boolean };

/** A line cut into plain text, [[links]] and (when finding) the parts that match q. */
export function segments(text: string, q = ""): Segment[] {
  const parts: Segment[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK)) {
    if (m.index! > last) parts.push({ s: text.slice(last, m.index) });
    parts.push({ s: m[1], link: m[1].trim() });
    last = m.index! + m[0].length;
  }
  if (last < text.length) parts.push({ s: text.slice(last) });
  const needle = q.trim().toLowerCase();
  if (!needle) return parts;
  const out: Segment[] = [];
  for (const p of parts) {
    const low = p.s.toLowerCase();
    let at = 0;
    for (let f = low.indexOf(needle); f >= 0; f = low.indexOf(needle, f + needle.length)) {
      if (f > at) out.push({ ...p, s: p.s.slice(at, f) });
      out.push({ ...p, s: p.s.slice(f, f + needle.length), hit: true });
      at = f + needle.length;
    }
    if (at < p.s.length) out.push({ ...p, s: p.s.slice(at) });
  }
  return out;
}

/** Every place q appears in the note's lines (photos left out). */
export function findInNote(blocks: Block[], q: string) {
  const needle = q.trim().toLowerCase();
  const hits: { i: number; start: number }[] = [];
  if (!needle) return hits;
  blocks.forEach((b, i) => {
    if (b.k === "p") return;
    const low = b.text.toLowerCase();
    for (let f = low.indexOf(needle); f >= 0; f = low.indexOf(needle, f + needle.length)) hits.push({ i, start: f });
  });
  return hits;
}

// ---------- Undo history ----------

export type Snap = { title: string; blocks: Block[] };
export type History = { past: Snap[]; future: Snap[]; at: number; tag: string };
export const HISTORY_MAX = 100;
export const emptyHistory = (): History => ({ past: [], future: [], at: 0, tag: "" });

/** Typing in one line (or the title) is one step; anything else (new line, move, kind change) is its own step. */
export function changeTag(prev: Snap, next: Snap) {
  if (prev.title !== next.title && prev.blocks === next.blocks) return "type:title";
  if (prev.blocks.length !== next.blocks.length) return "edit";
  let changed = -1;
  for (let i = 0; i < next.blocks.length; i++) {
    const a = prev.blocks[i];
    const b = next.blocks[i];
    if (a === b) continue;
    if (changed >= 0 || a.k !== b.k || a.done !== b.done || a.ind !== b.ind || a.fold !== b.fold || a.lv !== b.lv) return "edit";
    changed = i;
  }
  return changed >= 0 ? `type:${changed}` : "edit";
}

/** Remember `prev` before a change. Quick typing in the same line joins the last step. Keeps HISTORY_MAX steps. */
export function record(h: History, prev: Snap, now: number, tag = "edit"): History {
  if (tag.startsWith("type") && tag === h.tag && now - h.at < 1200 && h.past.length) return { ...h, at: now, future: [] };
  const past = [...h.past, prev];
  if (past.length > HISTORY_MAX) past.splice(0, past.length - HISTORY_MAX);
  return { past, future: [], at: now, tag };
}

export function undo(h: History, cur: Snap): { h: History; snap: Snap } | null {
  if (!h.past.length) return null;
  const snap = h.past[h.past.length - 1];
  return { snap, h: { past: h.past.slice(0, -1), future: [cur, ...h.future].slice(0, HISTORY_MAX), at: 0, tag: "" } };
}

export function redo(h: History, cur: Snap): { h: History; snap: Snap } | null {
  if (!h.future.length) return null;
  const [snap, ...future] = h.future;
  return { snap, h: { past: [...h.past, cur].slice(-HISTORY_MAX), future, at: 0, tag: "" } };
}

// ---------- Slash menu and templates ----------

export type SlashItem = { id: string; label: string; glyph: string; block?: Partial<Block>; words?: string };
export const SLASH: SlashItem[] = [
  { id: "t", label: "Text", glyph: "T", block: { k: "t" }, words: "plain paragraph" },
  { id: "h1", label: "Heading 1", glyph: "H1", block: { k: "h", lv: undefined }, words: "title big" },
  { id: "h2", label: "Heading 2", glyph: "H2", block: { k: "h", lv: 2 } },
  { id: "h3", label: "Heading 3", glyph: "H3", block: { k: "h", lv: 3 } },
  { id: "c", label: "Checklist", glyph: "☐", block: { k: "c", done: false }, words: "todo task" },
  { id: "b", label: "Bullets", glyph: "•", block: { k: "b" }, words: "list unordered" },
  { id: "n", label: "Numbered", glyph: "1.", block: { k: "n" }, words: "list ordered" },
  { id: "q", label: "Quote", glyph: "“", block: { k: "q" } },
  { id: "co", label: "Callout", glyph: "!", block: { k: "co" }, words: "note box info" },
  { id: "tg", label: "Toggle", glyph: "▸", block: { k: "tg" }, words: "fold collapse" },
  { id: "cd", label: "Code", glyph: "</>", block: { k: "cd" } },
  { id: "hr", label: "Divider", glyph: "—", block: { k: "hr" }, words: "line rule separator" },
  { id: "tb", label: "Table", glyph: "▦", block: { k: "tb" }, words: "grid" },
  { id: "link", label: "Link to note", glyph: "[[", words: "page mention" },
  { id: "photo", label: "Photo", glyph: "◫", words: "image picture" },
];

/** "/hea" typed on an empty line: the search after the slash, else null. */
export function slashQuery(text: string): string | null {
  const m = /^\/([\p{L}\d ]{0,20})$/u.exec(text);
  return m ? m[1].toLowerCase() : null;
}

export function slashItems(q: string) {
  const s = q.trim().toLowerCase();
  if (!s) return SLASH;
  return SLASH.filter((x) => `${x.label} ${x.words || ""} ${x.id}`.toLowerCase().split(/\s+/).some((w) => w.startsWith(s)) || x.label.toLowerCase().includes(s));
}

/** A Markdown or text file as a note: the first "# " line (or the file name) is the title. */
export function importNote(file: string, text: string): { title: string; blocks: Block[] } {
  const body = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/^---\n[\s\S]*?\n---\n/, "").trim();
  const head = body.match(/^# +(.+)(\n|$)/);
  const blocks = fromMarkdown(head ? body.slice(head[0].length).trim() : body);
  return { title: (head ? head[1] : file.replace(/\.[a-z0-9]{1,8}$/i, "")).trim().slice(0, 200), blocks: blocks.length ? blocks : [{ k: "t", text: "" }] };
}

export const TEMPLATES = [
  { id: "blank", label: "Blank", icon: "file" },
  { id: "check", label: "Checklist", icon: "checklist" },
  { id: "meeting", label: "Meeting", icon: "people" },
  { id: "journal", label: "Journal", icon: "diary" },
  { id: "shop", label: "Shopping", icon: "cart" },
  { id: "week", label: "Week plan", icon: "calendar" },
  { id: "trip", label: "Trip", icon: "travel" },
  { id: "recipe", label: "Recipe", icon: "cook" },
  { id: "study", label: "Study notes", icon: "school" },
  { id: "habits", label: "Habits", icon: "target" },
] as const;
export type TemplateId = (typeof TEMPLATES)[number]["id"];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** A new note from a template. */
export function fromTemplate(id: string, now = new Date()): { title: string; blocks: Block[] } {
  const day = `${now.getDate()} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`;
  switch (id) {
    case "check": return { title: "", blocks: [{ k: "c", text: "" }] };
    case "meeting": return { title: "Meeting", blocks: [
      { k: "t", text: day }, { k: "h", lv: 2, text: "People" }, { k: "b", text: "" },
      { k: "h", lv: 2, text: "Notes" }, { k: "b", text: "" }, { k: "h", lv: 2, text: "Next steps" }, { k: "c", text: "" },
    ] };
    case "journal": return { title: `${DAYS[now.getDay()]}, ${now.getDate()} ${MONTHS[now.getMonth()]}`, blocks: [
      { k: "h", lv: 2, text: "Grateful for" }, { k: "b", text: "" }, { k: "h", lv: 2, text: "Today" }, { k: "t", text: "" },
      { k: "h", lv: 2, text: "Tomorrow" }, { k: "c", text: "" },
    ] };
    case "week": return { title: "Week plan", blocks: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].flatMap((d): Block[] => [{ k: "h", lv: 2, text: d }, { k: "c", text: "" }]) };
    case "trip": return { title: "Trip", blocks: [
      { k: "tb", text: "| Day | Place | Stay |\n| --- | --- | --- |\n|  |  |  |" }, { k: "h", lv: 2, text: "Book" }, { k: "c", text: "Tickets" }, { k: "c", text: "Stay" },
      { k: "h", lv: 2, text: "Pack" }, { k: "c", text: "ID" }, { k: "c", text: "Charger" }, { k: "c", text: "Medicine" }, { k: "h", lv: 2, text: "Costs" }, { k: "tb", text: "| What | Amount |\n| --- | --- |\n|  |  |" },
    ] };
    case "recipe": return { title: "Recipe", blocks: [
      { k: "co", text: "Serves 4 · 30 minutes" }, { k: "h", lv: 2, text: "Ingredients" }, { k: "c", text: "" }, { k: "h", lv: 2, text: "Steps" }, { k: "n", text: "" },
    ] };
    case "study": return { title: "Study notes", blocks: [
      { k: "t", text: day }, { k: "h", lv: 2, text: "Main ideas" }, { k: "b", text: "" }, { k: "h", lv: 2, text: "Questions" }, { k: "tg", text: "" }, { k: "h", lv: 2, text: "Summary" }, { k: "t", text: "" },
    ] };
    case "habits": return { title: "Habits", blocks: [{ k: "tb", text: "| Habit | M | T | W | T | F | S | S |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n|  |  |  |  |  |  |  |  |\n|  |  |  |  |  |  |  |  |" }] };
    case "shop": return { title: "Shopping", blocks: [{ k: "c", text: "" }] };
    default: return { title: "", blocks: [{ k: "t", text: "" }] };
  }
}
