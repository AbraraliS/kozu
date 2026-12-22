// Kozu's flat note blocks (app/src/lib/notes.ts) <-> the web editor's document (Tiptap / ProseMirror JSON).
// Every text block is one `kblock` node with the block's own fields as attributes; photos, tables, dividers and any
// kind this version does not know are `katom` nodes that carry the whole block unchanged. Pure, so it is tested
// (tests/noteAdapter.test.ts): a note that is opened and saved without edits comes back the same.
import { markRuns, runsToMarks, type Block, type MarkCode } from "@app/notes";

export const TEXT_KINDS = new Set(["t", "h", "c", "b", "n", "q", "co", "cd", "tg"]);
const KNOWN = new Set(["k", "text", "done", "lv", "ind", "fold", "lang", "m", "mn"]);
/** Editor mark name for each stored code. */
export const MARKS: Record<MarkCode, string> = { b: "bold", i: "italic", u: "underline", s: "strike", h: "highlight" };
const CODE = Object.fromEntries(Object.entries(MARKS).map(([c, n]) => [n, c])) as Record<string, MarkCode>;

export type PMNode = { type: string; attrs?: Record<string, any>; content?: PMNode[]; text?: string; marks?: { type: string }[] };

const inline = (b: Block): PMNode[] => {
  const out: PMNode[] = [];
  for (const r of markRuns(b)) r.s.split("\n").forEach((part, i) => {
    const marks = r.marks.length ? { marks: r.marks.map((c) => ({ type: MARKS[c] })) } : {};
    if (i) out.push({ type: "hardBreak", ...marks });
    if (part) out.push({ type: "text", text: part, ...marks });
  });
  return out;
};

export function blocksToDoc(blocks: Block[]): PMNode {
  const list = blocks.length ? blocks : [{ k: "t", text: "" } as Block];
  return {
    type: "doc",
    content: list.map((b) => {
      if (!TEXT_KINDS.has(b.k) || b.au) return { type: "katom", attrs: { block: JSON.stringify(b) } };
      const extra: Record<string, unknown> = {};
      for (const [key, v] of Object.entries(b)) if (!KNOWN.has(key)) extra[key] = v;
      const node: PMNode = {
        type: "kblock",
        attrs: { k: b.k, done: b.done ?? null, lv: b.lv ?? null, ind: b.ind ?? null, fold: b.fold ?? null, lang: b.lang ?? null, extra: Object.keys(extra).length ? JSON.stringify(extra) : null },
      };
      const c = inline(b);
      if (c.length) node.content = c;
      return node;
    }),
  };
}

export function docToBlocks(doc: PMNode): Block[] {
  const out: Block[] = [];
  for (const n of doc.content || []) {
    if (n.type === "katom") {
      try { out.push(JSON.parse(n.attrs?.block)); } catch {}
      continue;
    }
    if (n.type !== "kblock") continue;
    const a = n.attrs || {};
    const text = (n.content || []).map((c) => (c.type === "hardBreak" ? "\n" : c.text || "")).join("");
    let extra: Record<string, unknown> = {};
    if (a.extra) try { extra = JSON.parse(a.extra); } catch {}
    const b: any = { ...extra, k: TEXT_KINDS.has(a.k) ? a.k : "t", text };
    for (const key of ["done", "lv", "ind", "fold", "lang"]) if (a[key] != null) b[key] = a[key];
    const m = b.k === "cd" ? [] : runsToMarks((n.content || []).map((c) => ({ s: c.type === "hardBreak" ? "\n" : c.text || "", marks: (c.marks || []).map((x) => CODE[x.type]).filter(Boolean) })));
    if (m.length) { b.m = m; b.mn = text.length; }
    out.push(b);
  }
  return out;
}
