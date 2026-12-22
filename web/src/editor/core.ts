// The notes editor, used by the web app and (inside a WebView, see phone.ts) by the Android app: one continuous page
// built on Tiptap (MIT) over Kozu's own flat block format. One `kblock` node per line keeps the line's kind and fields
// as attributes; photos, drawings, voice notes, tables, dividers and unknown kinds are `katom`s that carry their block
// (lib/noteAdapter.ts). No framework here, so the same code runs in both places.
import { Editor, InputRule, Mark, Node, markInputRule, mergeAttributes } from "@tiptap/core";
import HardBreak from "@tiptap/extension-hard-break";
import Text from "@tiptap/extension-text";
import { Placeholder, UndoRedo } from "@tiptap/extensions";
import { redoDepth, undoDepth } from "@tiptap/pm/history";
import { Fragment, Slice, type Node as PMNodeT } from "@tiptap/pm/model";
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { MARK_CODES, MAX_IND, blocksToMarkdown, canIndent, fromMarkdown, nextBlock, shortcut, type Block, type BlockKind, type MarkCode } from "@app/notes";
import type { PageState as EditorState2 } from "@app/pagebridge";
import { parseTable, tableToMd } from "@app/noteai";
import { MENU_ICONS } from "./icons";
import { MARKS, blocksToDoc, docToBlocks } from "../lib/noteAdapter";

export type { PageState as EditorState2 } from "@app/pagebridge";
export type EditorHost = {
  blocks: Block[];
  placeholder?: string;
  label?: string;
  /** Titles offered after "[[". */
  titles?: () => string[];
  /** A photo or voice note as a data: address. Undefined = not here yet; call api.file(id, url) when it is. */
  file: (id: string) => string | null | undefined;
  onChange: (b: Block[]) => void;
  onState?: (s: EditorState2) => void;
  /** A [[link]] was tapped. */
  onLink?: (title: string) => void;
  /** Open the drawing page: on an existing picture, or a new one when id is missing. */
  onDraw?: (id?: string) => void;
  /** Show a picture large. */
  onView?: (id: string) => void;
  /** Extra "/" choices the host can do (photo, voice note). */
  extras?: { id: string; label: string; icon?: string; run: () => void }[];
};
export type EditorApi = {
  setKind(k: BlockKind, lv?: 2 | 3): void;
  mark(c: MarkCode): void;
  indent(by: 1 | -1): void;
  move(by: 1 | -1): void;
  insert(b: Block): void;
  undo(): void;
  redo(): void;
  focus(where?: "start" | "end"): void;
  blur(): void;
  /** Replace everything (or lines from..to) as one step that Undo takes back. */
  replace(b: Block[], range?: [number, number]): void;
  /** Replace just what is selected: words inside one line, or the lines it covers. */
  replaceSel(b: Block[]): void;
  /** Mark every match and go to match n; returns how many there are. */
  find(q: string, n?: number): number;
  file(id: string, url: string | null): void;
  blocks(): Block[];
  destroy(): void;
};

const Doc = Node.create({ name: "doc", topNode: true, content: "(kblock|katom)+" });
const HIDDEN = new PluginKey<DecorationSet>("kozuBlocks");
const FIND = new PluginKey<{ q: string; at: number; set: DecorationSet; hits: { from: number; to: number }[] }>("kozuFind");
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
/** A small Phosphor icon, drawn as DOM so the page needs no font or picture. */
function glyph(name: string) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 256 256");
  s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", MENU_ICONS[name] || "");
  s.append(p);
  return s;
}
const button = (cls: string, text: string, label: string, run: (e: MouseEvent) => void) => {
  const b = el("button", cls, text);
  b.type = "button";
  b.setAttribute("aria-label", label);
  b.addEventListener("mousedown", (e) => e.preventDefault()); // the caret and the keyboard stay where they are
  b.addEventListener("click", run);
  return b;
};

const attr = (name: string, kind: "str" | "num" | "bool") => ({
  default: null,
  parseHTML: (e: HTMLElement) => {
    const v = e.getAttribute(`data-${name}`);
    if (v == null) return null;
    return kind === "num" ? Number(v) : kind === "bool" ? v === "1" : v;
  },
  renderHTML: (a: Record<string, any>) => (a[name] == null ? {} : { [`data-${name}`]: kind === "bool" ? (a[name] ? "1" : "0") : String(a[name]) }),
});

/** The line at the cursor: node, position. */
function blockAt(state: EditorState) {
  const $from = state.selection.$from;
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d);
    if (n.type.name === "kblock") return { node: n, pos: $from.before(d), depth: d, atStart: $from.parentOffset === 0 && d === $from.depth };
  }
  return null;
}
/** Every line the selection touches. */
function picked(state: EditorState) {
  const { from, to, empty } = state.selection;
  const out: { node: PMNodeT; pos: number }[] = [];
  state.doc.forEach((node, pos) => {
    const end = pos + node.nodeSize;
    // A selection that only reaches the very start of the next line does not include that line.
    if (empty ? from >= pos && from < end : from < end && to > pos + 1) out.push({ node, pos });
  });
  return out;
}
const level = (n: PMNodeT) => (n.type.name === "kblock" ? n.attrs.ind || 0 : 0);
/** Lines i..end-1 travel together: a line and everything nested under it. */
function subtree(doc: PMNodeT, i: number) {
  const top = level(doc.child(i));
  let end = i + 1;
  if (doc.child(i).type.name === "kblock") while (end < doc.childCount && doc.child(end).type.name === "kblock" && level(doc.child(end)) > top) end++;
  return end;
}
const posOf = (doc: PMNodeT, i: number) => { let p = 0; for (let j = 0; j < i; j++) p += doc.child(j).nodeSize; return p; };

/** Move lines i..end-1 so they start before the line now at `to`. */
function moveTo(state: EditorState, i: number, to: number): Transaction | null {
  const end = subtree(state.doc, i);
  if (to >= i && to <= end) return null;
  const from = posOf(state.doc, i), until = posOf(state.doc, end), target = posOf(state.doc, to);
  const piece = state.doc.slice(from, until);
  const offset = state.selection.from - from;
  const tr = state.tr.delete(from, until);
  const at = tr.mapping.map(target);
  tr.insert(at, piece.content);
  const inside = offset >= 0 && offset <= until - from;
  if (inside) tr.setSelection(Selection.near(tr.doc.resolve(Math.min(tr.doc.content.size, at + offset))));
  return tr;
}

const KBlock = Node.create({
  name: "kblock",
  content: "(text|hardBreak)*",
  marks: "_",
  defining: true,
  addAttributes() {
    return { k: { default: "t", parseHTML: (e: HTMLElement) => e.getAttribute("data-k") || "t", renderHTML: (a: any) => ({ "data-k": a.k }) }, done: attr("done", "bool"), lv: attr("lv", "num"), ind: attr("ind", "num"), fold: attr("fold", "bool"), lang: attr("lang", "str"), extra: attr("extra", "str") };
  },
  parseHTML() {
    return [
      { tag: "div[data-k]" },
      { tag: "h1", attrs: { k: "h" } },
      { tag: "h2", attrs: { k: "h", lv: 2 } },
      { tag: "h3", attrs: { k: "h", lv: 3 } },
      { tag: "li", getAttrs: (e) => ({ k: (e as HTMLElement).closest("ol") ? "n" : "b" }) },
      { tag: "blockquote", attrs: { k: "q" } },
      { tag: "pre", preserveWhitespace: "full", attrs: { k: "cd" } },
      { tag: "p" },
    ];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { class: "kb" }), 0];
  },
  addNodeView() {
    return ({ node, getPos, editor, decorations }) => {
      const dom = el("div");
      const gutter = el("span", "kb-g");
      gutter.contentEditable = "false";
      const body = el("div", "kb-t");
      // The text comes first and CSS puts the bullet before it: with the bullet first, Android and Chrome restart an
      // input method's word in an empty item and double its first letter (Hindi, Gujarati, swipe typing).
      dom.append(body, gutter);
      let cur = node;
      let was = "";
      const set = (patch: object) => {
        const pos = typeof getPos === "function" ? getPos() : undefined;
        if (pos != null) editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...cur.attrs, ...patch }));
      };
      const paint = (n: typeof node, decos: readonly any[]) => {
        cur = n;
        const a = n.attrs;
        const num = decos.find((d: any) => d.spec?.num)?.spec.num;
        dom.hidden = decos.some((d: any) => d.spec?.hidden);
        const key = JSON.stringify([a.k, a.done, a.lv, a.ind, a.fold, num]);
        if (key === was) return; // typing changes none of this
        was = key;
        // classList, not className: ProseMirror adds its own decoration classes (is-empty) to this element.
        for (const c of [...dom.classList]) if (/^(k-|lv\d)|^done$/.test(c)) dom.classList.remove(c);
        dom.classList.add("kb", `k-${a.k}`, ...(a.done ? ["done"] : []), ...(a.lv ? [`lv${a.lv}`] : []));
        dom.dataset.k = a.k;
        dom.style.setProperty("--kb-indent", a.ind ? `${a.ind * 24}px` : "0px");
        gutter.textContent = "";
        if (a.k === "c") {
          const hit = el("label", "kb-check");
          const box = el("input");
          box.type = "checkbox";
          box.checked = !!a.done;
          box.setAttribute("aria-label", "Done");
          hit.addEventListener("mousedown", (e) => e.preventDefault());
          box.addEventListener("click", () => {
            const focused = document.activeElement === box;
            set({ done: !cur.attrs.done });
            if (focused) gutter.querySelector("input")?.focus({ preventScroll: true });
          });
          hit.append(box);
          gutter.append(hit);
        } else if (a.k === "b") gutter.textContent = "•";
        else if (a.k === "n") gutter.textContent = `${num || 1}.`;
        else if (a.k === "tg") gutter.append(button("kb-fold", a.fold ? "▸" : "▾", a.fold ? "Open" : "Fold", () => set({ fold: cur.attrs.fold ? null : true })));
        gutter.hidden = !gutter.childNodes.length;
      };
      paint(node, decorations as any);
      return {
        dom,
        contentDOM: body,
        // The bullet and the classes are ours. A change to the line's own children is the browser's edit: never skip it.
        ignoreMutation: (m) => m.type !== "selection" && !body.contains(m.target) && !(m.type === "childList" && m.target === dom),
        update: (n, decos) => {
          if (n.type !== node.type) return false;
          paint(n, decos as any);
          return true;
        },
      };
    };
  },
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const b = blockAt(editor.state);
        if (!b) return false;
        const a = b.node.attrs;
        const text = b.node.textContent;
        if (a.k === "cd") {
          // A blank last line ends the code block, so there is always a way out of it.
          const { $from, empty } = editor.state.selection;
          if (empty && $from.parentOffset === b.node.content.size && b.node.lastChild?.type.name === "hardBreak") {
            return editor.commands.command(({ tr, state }) => {
              const end = $from.pos;
              tr.delete(end - 1, end);
              const after = tr.mapping.map(b.pos + b.node.nodeSize);
              tr.insert(after, state.schema.nodes.kblock.create());
              tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView();
              return true;
            });
          }
          return editor.commands.setHardBreak();
        }
        const list = a.k === "c" || a.k === "b" || a.k === "n" || a.k === "tg";
        if ((list || a.k === "q" || a.k === "co") && !b.node.content.size) {
          // An empty item steps out one level first, then turns back into plain text.
          return editor.commands.command(({ tr }) => { tr.setNodeMarkup(b.pos, undefined, list && a.ind ? { ...a, ind: a.ind - 1 || null } : { ...a, k: "t", done: null, fold: null }); return true; });
        }
        return editor.commands.command(({ tr, state }) => {
          tr.deleteSelection();
          const at = tr.selection.from;
          const $at = tr.doc.resolve(at);
          const here = $at.parent;
          const pos = $at.before();
          if (list && !$at.parentOffset && here.content.size) {
            // At the start of an item: a new empty item opens above it.
            tr.insert(pos, state.schema.nodes.kblock.create({ k: a.k, ind: a.ind, done: a.k === "c" ? false : null }));
            tr.setSelection(TextSelection.create(tr.doc, pos + 3)).scrollIntoView();
            return true;
          }
          const nb = nextBlock({ k: a.k, text: text || "x", ind: a.ind || undefined, fold: a.fold || undefined } as Block);
          const next = { k: nb.k, ind: nb.ind ?? null, done: nb.k === "c" ? false : null };
          if (a.k === "tg" && a.fold) {
            // A closed toggle: the new line goes after what it hides, never into it.
            const i = tr.doc.resolve(pos).index(0);
            const rest = here.content.cut($at.parentOffset);
            tr.delete(at, pos + 1 + here.content.size);
            const after = posOf(tr.doc, subtree(tr.doc, i));
            tr.insert(after, state.schema.nodes.kblock.create(next, rest));
            tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView();
            return true;
          }
          tr.split(at, 1, [{ type: state.schema.nodes.kblock, attrs: next }]).scrollIntoView();
          return true;
        });
      },
      Backspace: ({ editor }) => {
        const b = blockAt(editor.state);
        if (!b || !b.atStart || !editor.state.selection.empty) return false;
        const a = b.node.attrs;
        const set = (patch: object) => editor.commands.command(({ tr }) => { tr.setNodeMarkup(b.pos, undefined, { ...a, ...patch }); return true; });
        if (a.k !== "t") return set({ k: "t", done: null, lv: null, fold: null });
        if (a.ind) return set({ ind: a.ind - 1 || null });
        return false;
      },
      Tab: ({ editor }) => indent(editor, 1) || true,
      "Shift-Tab": ({ editor }) => indent(editor, -1) || true,
      "Alt-ArrowUp": ({ editor }) => moveLine(editor, -1),
      "Alt-ArrowDown": ({ editor }) => moveLine(editor, 1),
    };
  },
  addInputRules() {
    return [
      new InputRule({
        find: /^(#{1,3}|[-*]|1\.|\[[ xX]?\]|>|!|\+)\s$/,
        handler: ({ state, range, match }) => {
          const b = blockAt(state);
          // Any line but code: typing "1. " on a fresh checklist line turns it into a numbered one.
          if (!b || b.node.attrs.k === "cd") return null;
          const s = shortcut(`${match[1]} `);
          if (!s?.k) return null;
          state.tr.delete(range.from, range.to).setNodeMarkup(b.pos, undefined, { ...b.node.attrs, k: s.k, lv: s.lv ?? null, done: s.k === "c" ? !!s.done : null });
        },
      }),
      new InputRule({
        find: /^```$/,
        handler: ({ state, range }) => {
          const b = blockAt(state);
          if (!b || b.node.attrs.k !== "t") return null;
          state.tr.delete(range.from, range.to).setNodeMarkup(b.pos, undefined, { ...b.node.attrs, k: "cd" });
        },
      }),
      new InputRule({
        find: /^---$/,
        handler: ({ state }) => {
          const b = blockAt(state);
          if (!b || b.node.attrs.k !== "t" || b.node.textContent !== "---") return null;
          const { tr } = state;
          const hr = state.schema.nodes.katom.create({ block: JSON.stringify({ k: "hr", text: "" }) });
          tr.replaceWith(b.pos, b.pos + b.node.nodeSize, [hr, state.schema.nodes.kblock.create()]);
          tr.setSelection(TextSelection.create(tr.doc, b.pos + hr.nodeSize + 1));
        },
      }),
    ];
  },
  addProseMirrorPlugins() {
    // Numbers for numbered lines and hiding what a folded toggle holds: worked out over the flat list, like the app.
    const build = (doc: PMNodeT) => {
      const decos: Decoration[] = [];
      const counts: number[] = [];
      let foldAt: number | null = null;
      doc.forEach((n, pos) => {
        const text = n.type.name === "kblock";
        const d = level(n);
        if (foldAt != null && text && d > foldAt) { decos.push(Decoration.node(pos, pos + n.nodeSize, {}, { hidden: true })); return; }
        foldAt = null;
        if (text && n.attrs.k === "n") {
          counts.length = Math.min(counts.length, d + 1);
          counts[d] = (counts[d] || 0) + 1;
          decos.push(Decoration.node(pos, pos + n.nodeSize, {}, { num: counts[d] }));
        } else counts.length = Math.min(counts.length, d);
        if (text && n.attrs.k === "tg" && n.attrs.fold) foldAt = d;
        if (text && n.attrs.k !== "cd") for (const m of linksOf(n)) decos.push(Decoration.inline(pos + 1 + m.from, pos + 1 + m.to, { class: "kb-link" }));
      });
      return DecorationSet.create(doc, decos);
    };
    return [new Plugin({
      key: HIDDEN,
      state: { init: (_, s) => build(s.doc), apply: (tr, old) => (tr.docChanged ? build(tr.doc) : old) },
      props: { decorations: (s) => HIDDEN.getState(s) },
    })];
  },
});

/** Text of a line where every node keeps its size, so an index is also a position. */
const flat = (n: PMNodeT) => n.textBetween(0, n.content.size, undefined, "\n");
function linksOf(n: PMNodeT) {
  return [...flat(n).matchAll(/\[\[([^[\]\n]+?)\]\]/g)].map((m) => ({ from: m.index!, to: m.index! + m[0].length, title: m[1].trim() }));
}

function indent(editor: Editor, by: 1 | -1) {
  return editor.commands.command(({ tr, state }) => {
    let did = false;
    for (const { node, pos } of picked(state)) {
      if (node.type.name !== "kblock" || !canIndent({ k: node.attrs.k, text: "" } as Block)) continue;
      const next = Math.max(0, Math.min(MAX_IND, (node.attrs.ind || 0) + by));
      if (next === (node.attrs.ind || 0)) continue;
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, ind: next || null });
      did = true;
    }
    return did;
  });
}
function moveLine(editor: Editor, by: 1 | -1) {
  const { state } = editor;
  const i = state.selection.$from.index(0);
  const end = subtree(state.doc, i);
  let to: number;
  if (by > 0) { if (end >= state.doc.childCount) return false; to = subtree(state.doc, end); }
  else {
    if (!i) return false;
    to = i - 1;
    while (to > 0 && level(state.doc.child(to)) > level(state.doc.child(i))) to--;
  }
  const tr = moveTo(state, i, to);
  if (!tr) return false;
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

const HTML_TAG: Record<MarkCode, string[]> = { b: ["strong", "b"], i: ["em", "i"], u: ["u"], s: ["s", "del", "strike"], h: ["mark"] };
const TYPED: Partial<Record<MarkCode, RegExp[]>> = {
  b: [/(?:^|\s)(\*\*(?!\s)([^*]+)(?<!\s)\*\*)$/],
  i: [/(?:^|\s)(_(?!\s)([^_]+)(?<!\s)_)$/],
  s: [/(?:^|\s)(~~(?!\s)([^~]+)(?<!\s)~~)$/],
  h: [/(?:^|\s)(==(?!\s)([^=]+)(?<!\s)==)$/],
};
const KEYS: Record<MarkCode, string> = { b: "Mod-b", i: "Mod-i", u: "Mod-u", s: "Mod-Shift-s", h: "Mod-Shift-h" };
const marks = MARK_CODES.map((c) => Mark.create({
  name: MARKS[c],
  parseHTML: () => HTML_TAG[c].map((tag) => ({ tag })),
  renderHTML: () => [HTML_TAG[c][0], 0],
  addKeyboardShortcuts() { return { [KEYS[c]]: () => this.editor.commands.toggleMark(MARKS[c]) }; },
  addInputRules() { return (TYPED[c] || []).map((find) => markInputRule({ find, type: this.type })); },
}));

/** Photos, drawings, voice notes, tables, dividers. */
function makeAtom(host: EditorHost, files: Map<string, Set<() => void>>) {
  return Node.create({
    name: "katom",
    atom: true,
    selectable: true,
    draggable: false,
    addAttributes() {
      return { block: { default: "{}", parseHTML: (e: HTMLElement) => e.getAttribute("data-block") || "{}", renderHTML: (a: any) => ({ "data-block": a.block }) } };
    },
    parseHTML() {
      return [{ tag: "div[data-block]" }, { tag: "hr", getAttrs: () => ({ block: JSON.stringify({ k: "hr", text: "" }) }) }];
    },
    renderHTML({ HTMLAttributes }) {
      return ["div", mergeAttributes(HTMLAttributes, { class: "ka" })];
    },
    addNodeView() {
      return ({ node, getPos, editor }) => {
        const dom = el("div", "ka");
        dom.contentEditable = "false";
        let raw = node.attrs.block as string;
        const read = (): any => { try { return JSON.parse(raw) || {}; } catch { return {}; } };
        let b = read();
        const save = (patch: object) => {
          const pos = typeof getPos === "function" ? getPos() : undefined;
          if (pos == null) return;
          raw = JSON.stringify({ ...read(), ...patch });
          b = read();
          editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { block: raw }));
        };
        const remove = () => {
          const pos = typeof getPos === "function" ? getPos() : undefined;
          if (pos == null) return;
          const tr = editor.state.tr;
          if (tr.doc.childCount === 1) tr.replaceWith(pos, pos + 1, editor.schema.nodes.kblock.create());
          else tr.delete(pos, pos + 1);
          editor.view.dispatch(tr);
        };
        const id: string | undefined = b.k === "p" ? b.text : b.au;
        let table: ReturnType<typeof tableView> | undefined;
        let paint = () => {};
        if (b.k === "hr") dom.append(el("hr"));
        else if (b.k === "p") {
          dom.classList.add("ka-p");
          const frame = el("div", "ka-frame");
          const tools = el("div", "ka-tools");
          const grip = el("span", "ka-size");
          grip.setAttribute("aria-hidden", "true");
          const width = () => { frame.style.width = `${Math.max(25, Math.min(100, b.w || 100))}%`; };
          paint = () => {
            width();
            const url = host.file(b.text);
            frame.querySelector("img, .ka-wait")?.remove();
            if (url?.startsWith("data:image/")) { const img = el("img"); img.src = url; img.alt = b.ink ? "Drawing" : "Photo"; img.draggable = false; frame.prepend(img); }
            else frame.prepend(el("div", "ka-wait", url === null ? "This photo is only on the phone it was added on" : "Photo"));
          };
          if (host.onView) tools.append(button("", "View", "View large", () => host.onView!(b.text)));
          if (host.onDraw) tools.append(button("", "Draw", "Draw on this", () => host.onDraw!(b.text)));
          tools.append(
            button("", "Size", "Change size", () => { const w = b.w || 100; save({ w: w > 75 ? 75 : w > 50 ? 50 : w > 33 ? 33 : 100 }); width(); }),
            button("danger", "Delete", "Delete picture", remove));
          grip.addEventListener("pointerdown", (e) => {
            e.preventDefault(); e.stopPropagation();
            grip.setPointerCapture(e.pointerId);
            const full = dom.clientWidth, from = frame.offsetWidth, x = e.clientX;
            const move = (m: PointerEvent) => { b.w = Math.round(Math.max(25, Math.min(100, ((from + m.clientX - x) / full) * 100))); width(); };
            const up = () => { grip.removeEventListener("pointermove", move); save({ w: b.w >= 98 ? undefined : b.w }); };
            grip.addEventListener("pointermove", move);
            grip.addEventListener("pointerup", up, { once: true });
            grip.addEventListener("pointercancel", up, { once: true });
          });
          frame.append(tools, grip);
          dom.append(frame);
        } else if (b.au) {
          dom.classList.add("ka-au");
          paint = () => {
            dom.textContent = "";
            const url = host.file(b.au);
            dom.append(el("span", "ka-name", b.text || "Voice note"));
            if (url?.startsWith("data:audio/")) { const a = el("audio"); a.controls = true; a.preload = "metadata"; a.setAttribute("controlslist", "nodownload noplaybackrate"); a.src = url; dom.append(a); }
            else dom.append(el("span", "ka-wait", url === null ? "Only on the phone that recorded it" : "Opening"));
            dom.append(button("ka-x", "×", "Delete voice note", remove));
          };
        } else if (b.k === "tb") {
          dom.classList.add("ka-tb");
          table = tableView(b.text, (text) => save({ text }), remove);
          dom.append(table.dom);
        } else { dom.textContent = b.text || "Made in a newer Kozu"; dom.classList.add("ka-wait"); }
        paint();
        if (id) { if (!files.has(id)) files.set(id, new Set()); files.get(id)!.add(paint); }
        return {
          dom,
          stopEvent: (e) => { const t = e.target as HTMLElement; return !!t.closest?.("button, audio, .ka-size, td"); },
          ignoreMutation: () => true,
          update: (n) => {
            if (n.type !== node.type) return false;
            if (n.attrs.block === raw) return true; // our own change
            const before = b;
            raw = n.attrs.block;
            b = read();
            if (b.k !== before.k || (b.k === "p" ? b.text !== before.text : b.au !== before.au)) return false;
            if (table) table.show(b.text); else paint();
            return true;
          },
          destroy: () => { if (id) files.get(id)?.delete(paint); },
        };
      };
    },
  });
}

/** A table you can type in: cells, add and remove rows and columns. Stored as a Markdown table. */
function tableView(text: string, save: (md: string) => void, drop: () => void) {
  const dom = el("div");
  const wrap = el("div", "tb-wrap");
  const table = el("table", "tb");
  const tools = el("div", "tb-tools");
  let rows: string[][] = [];
  let at: [number, number] = [0, 0];
  const cell = (r: number, c: number) => table.rows[r]?.cells[c];
  const go = (r: number, c: number) => { const d = cell(r, c); if (d) { d.focus(); getSelection()?.selectAllChildren(d); getSelection()?.collapseToEnd(); } };
  const draw = () => {
    table.textContent = "";
    const width = Math.max(1, ...rows.map((r) => r.length));
    const body = table.createTBody();
    rows.forEach((r, i) => {
      const tr = body.insertRow();
      for (let j = 0; j < width; j++) {
        const td = tr.insertCell();
        td.contentEditable = "true";
        td.textContent = r[j] || "";
        td.setAttribute("aria-label", `Row ${i + 1}, column ${j + 1}`);
        td.addEventListener("focus", () => { at = [i, j]; dom.classList.add("on"); });
        td.addEventListener("blur", (e) => {
          // Going from a cell to the page: the page already has its caret on that line, so it would leave the
          // browser's caret in the cell and typing would go nowhere.
          const to = e.relatedTarget as HTMLElement | null;
          if (to && !dom.contains(to) && dom.contains(getSelection()?.anchorNode ?? null)) getSelection()?.removeAllRanges();
        });
        td.addEventListener("blur", () => setTimeout(() => { if (!dom.contains(document.activeElement)) dom.classList.remove("on"); }, 120));
        td.addEventListener("input", () => { r[j] = (td.textContent || "").replace(/\s*\n\s*/g, " "); save(tableToMd(rows)); });
        td.addEventListener("paste", (e) => { e.preventDefault(); e.stopPropagation(); document.execCommand("insertText", false, (e.clipboardData?.getData("text/plain") || "").replace(/\s*\n\s*/g, " ")); });
        td.addEventListener("keydown", (e) => {
          e.stopPropagation();
          if (e.isComposing) return;
          if (e.key === "Enter") { e.preventDefault(); if (i === rows.length - 1) act("row"); else go(i + 1, j); }
          else if (e.key === "Tab") { e.preventDefault(); const n = i * width + j + (e.shiftKey ? -1 : 1); if (n >= rows.length * width) act("row"); else if (n >= 0) go(Math.floor(n / width), n % width); }
        });
      }
    });
  };
  const act = (what: "row" | "col" | "-row" | "-col") => {
    const width = Math.max(1, ...rows.map((r) => r.length));
    rows = rows.map((r) => Array.from({ length: width }, (_, k) => r[k] || ""));
    let [r, c] = at;
    if (what === "row") { rows.splice(r + 1, 0, Array(width).fill("")); r++; c = 0; }
    else if (what === "col") { rows.forEach((x) => x.splice(c + 1, 0, "")); c++; }
    else if (what === "-row") { if (rows.length < 2) return drop(); rows.splice(r, 1); r = Math.max(0, r - 1); }
    else { if (width < 2) return drop(); rows.forEach((x) => x.splice(c, 1)); c = Math.max(0, c - 1); }
    draw();
    save(tableToMd(rows));
    go(r, c);
  };
  tools.append(button("", "+ Row", "Add a row", () => act("row")), button("", "+ Column", "Add a column", () => act("col")),
    button("", "− Row", "Remove this row", () => act("-row")), button("", "− Column", "Remove this column", () => act("-col")), button("danger", "Delete", "Delete table", drop));
  wrap.append(table);
  dom.append(wrap, tools);
  const show = (md: string) => { rows = parseTable(md); if (!rows.length) rows = [["", ""], ["", ""]]; draw(); };
  show(text);
  return { dom, show };
}

function findPlugin() {
  const build = (doc: PMNodeT, q: string, at: number) => {
    const hits: { from: number; to: number }[] = [];
    const s = q.trim().toLowerCase();
    if (s) doc.forEach((n, pos) => {
      if (n.type.name !== "kblock") return;
      const text = flat(n).toLowerCase();
      for (let i = text.indexOf(s); i >= 0; i = text.indexOf(s, i + s.length)) hits.push({ from: pos + 1 + i, to: pos + 1 + i + s.length });
    });
    const k = hits.length ? ((at % hits.length) + hits.length) % hits.length : 0;
    return { q, at: k, hits, set: DecorationSet.create(doc, hits.map((h, i) => Decoration.inline(h.from, h.to, { class: i === k ? "kb-hit on" : "kb-hit" }))) };
  };
  return new Plugin({
    key: FIND,
    state: {
      init: (_, s) => build(s.doc, "", 0),
      apply: (tr, old) => { const m = tr.getMeta(FIND); return m ? build(tr.doc, m.q, m.at) : tr.docChanged && old.q ? build(tr.doc, old.q, old.at) : old; },
    },
    props: { decorations: (s) => FIND.getState(s)?.set },
  });
}

type Choice = { label: string; icon?: string; run: () => void };
const SLASH: { label: string; icon: string; words: string; b?: Partial<Block>; atom?: Block }[] = [
  { label: "Text", icon: "text", words: "text plain", b: { k: "t" } },
  { label: "Heading", icon: "heading", words: "heading title h1", b: { k: "h" } },
  { label: "Small heading", icon: "heading2", words: "heading subheading h2", b: { k: "h", lv: 2 } },
  { label: "Checklist", icon: "checklist", words: "checklist todo task", b: { k: "c" } },
  { label: "Bullets", icon: "bullets", words: "bullets list", b: { k: "b" } },
  { label: "Numbers", icon: "numbers", words: "numbers numbered list", b: { k: "n" } },
  { label: "Toggle", icon: "toggle", words: "toggle fold", b: { k: "tg" } },
  { label: "Quote", icon: "quote", words: "quote", b: { k: "q" } },
  { label: "Callout", icon: "callout", words: "callout box note", b: { k: "co" } },
  { label: "Code", icon: "code", words: "code", b: { k: "cd" } },
  { label: "Table", icon: "table", words: "table grid", atom: { k: "tb", text: "|  |  |\n| --- | --- |\n|  |  |" } },
  { label: "Line", icon: "divider", words: "line divider", atom: { k: "hr", text: "" } },
];

export function mountEditor(element: HTMLElement, host: EditorHost): EditorApi {
  const files = new Map<string, Set<() => void>>();
  element.classList.add("kz-editor");
  const ed = new Editor({
    element,
    // No <style> tag at runtime: the CSP allows only our own stylesheet (base rules live in editor.css).
    injectCSS: false,
    extensions: [Doc, Text, HardBreak, KBlock, ...marks, makeAtom(host, files), UndoRedo, Placeholder.configure({ placeholder: host.placeholder || "Write…" })],
    content: blocksToDoc(host.blocks) as any,
    editorProps: {
      attributes: { class: "kz-doc", "aria-label": host.label || "Note", role: "textbox", "aria-multiline": "true", autocapitalize: "sentences" },
      handleDOMEvents: {
        // On Android ProseMirror leaves the Enter key to the browser and reads the result back. The browser splits the
        // text inside our line instead of making a new one, so the line break is done here, before it can.
        beforeinput: (view, e) => {
          const type = (e as InputEvent).inputType;
          if ((type !== "insertParagraph" && type !== "insertLineBreak") || !e.cancelable || !view.editable) return false;
          e.preventDefault();
          // What the keyboard was still writing goes in first, and the caret is read from where it is now.
          // lastKeyCode: ProseMirror would take a caret that moves right after Enter for a second Enter.
          (view as any).input.lastKeyCode = 0;
          (view as any).domObserver.forceFlush();
          (view as any).domObserver.flush();
          const key = new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, shiftKey: type === "insertLineBreak" });
          view.someProp("handleKeyDown", (f) => f(view, key) || undefined);
          return true;
        },
      },
      // Plain text that looks like Markdown (from another notes app) becomes real lines.
      handlePaste: (view, e) => {
        const text = e.clipboardData?.getData("text/plain") || "";
        if (e.clipboardData?.getData("text/html") || !text.includes("\n") || blockAt(view.state)?.node.attrs.k === "cd") return false;
        const nodes = (blocksToDoc(fromMarkdown(text)).content || []).map((n) => ed.schema.nodeFromJSON(n));
        view.dispatch(view.state.tr.replaceSelection(new Slice(Fragment.from(nodes), 1, nodes[nodes.length - 1].isAtom ? 0 : 1)).scrollIntoView());
        return true;
      },
      clipboardTextSerializer: (slice) => {
        const nodes: any[] = [];
        slice.content.forEach((n) => nodes.push(n.toJSON()));
        // A few words of one line copy as just those words; whole lines copy with their marks.
        return nodes.length === 1 && slice.openStart ? slice.content.textBetween(0, slice.content.size, "\n", "\n") : blocksToMarkdown(docToBlocks({ type: "doc", content: nodes }));
      },
      handleClickOn: (_v, _p, _n, _np, e) => {
        const t = (e.target as HTMLElement).closest?.(".kb-link");
        if (!t || !host.onLink) return false;
        const title = (t.textContent || "").replace(/^\[\[|\]\]$/g, "").trim();
        if (!title) return false;
        host.onLink(title);
        return true;
      },
    },
    onUpdate: ({ editor }) => host.onChange(docToBlocks(editor.getJSON() as any)),
    onTransaction: () => { report(); suggest(); place(); },
    onBlur: () => { setTimeout(() => { if (!ed.isDestroyed && !ed.isFocused) { menu.hidden = true; grip.hidden = true; } }, 120); },
    onFocus: () => { if (!getSelection()?.rangeCount) ed.view.focus(); place(); },
  });
  ed.registerPlugin(findPlugin());

  let last = "";
  function report() {
    if (!host.onState || ed.isDestroyed) return;
    const b = blockAt(ed.state) || picked(ed.state).find((x) => x.node.type.name === "kblock");
    const s: EditorState2 = { k: b?.node.attrs.k ?? null, lv: b?.node.attrs.lv || undefined, marks: MARK_CODES.filter((c) => ed.isActive(MARKS[c])), undo: undoDepth(ed.state) > 0, redo: redoDepth(ed.state) > 0, line: ed.state.selection.$from.index(0), ind: b?.node.attrs.ind || undefined };
    const { from, to, empty } = ed.state.selection;
    if (!empty && !(ed.state.selection instanceof NodeSelection)) s.sel = ed.state.doc.textBetween(from, to, "\n", "\n").slice(0, 8000) || undefined;
    const key = JSON.stringify(s);
    if (key !== last) { last = key; host.onState(s); }
  }

  // ---------- "/" and "[[" menu, at the caret ----------
  const menu = el("div", "kz-menu");
  menu.setAttribute("role", "listbox");
  menu.hidden = true;
  let choices: Choice[] = [];
  let on = 0;
  let closedAt = ""; // Escape keeps it closed for this word
  const take = (i: number) => { const c = choices[i]; menu.hidden = true; if (c) { c.run(); ed.commands.focus(); } };
  function suggest() {
    if (ed.isDestroyed || !menu.isConnected) return;
    const { selection } = ed.state;
    const b = blockAt(ed.state);
    choices = [];
    if (b && selection.empty && ed.isFocused && b.node.attrs.k !== "cd") {
      const at = selection.$from.parentOffset;
      const before = flat(b.node).slice(0, at);
      const link = /\[\[([^[\]\n]{0,60})$/.exec(before);
      const slash = /^\/([\p{L}\p{N} ]{0,20})$/u.exec(before);
      const from = selection.from;
      if (link) {
        const q = link[1].trim().toLowerCase();
        choices = (host.titles?.() || []).filter((x) => x.trim() && x.toLowerCase().includes(q)).slice(0, 6).map((title) => ({
          label: title,
          icon: "notes",
          run: () => ed.view.dispatch(ed.state.tr.insertText(`[[${title.replace(/[[\]\n]/g, "")}]] `, from - link[0].length, from)),
        }));
      } else if (slash) {
        const q = slash[1].trim().toLowerCase();
        const clear = () => ed.view.dispatch(ed.state.tr.delete(from - slash[0].length, from));
        choices = [
          ...SLASH.filter((x) => !q || x.words.split(" ").some((w) => w.startsWith(q))).map((x) => ({ label: x.label, icon: x.icon, run: () => { clear(); if (x.b) api.setKind(x.b.k!, x.b.lv); else api.insert({ ...x.atom! }); } })),
          ...(host.extras || []).filter((x) => !q || x.label.toLowerCase().startsWith(q)).map((x) => ({ label: x.label, icon: x.icon, run: () => { clear(); x.run(); } })),
        ];
      }
      const word = `${b.pos}:${link ? "[" : slash ? "/" : ""}`;
      if (!link && !slash) closedAt = "";
      if (closedAt === word) choices = [];
      menu.dataset.word = word;
    }
    on = Math.min(on, Math.max(0, choices.length - 1));
    menu.hidden = !choices.length;
    if (!choices.length) { on = 0; return; }
    menu.textContent = "";
    choices.forEach((c, i) => { const o = button(i === on ? "on" : "", c.label, c.label, () => take(i)); if (c.icon) o.prepend(glyph(c.icon)); o.setAttribute("role", "option"); o.setAttribute("aria-selected", String(i === on)); menu.append(o); });
    const at = ed.view.coordsAtPos(selection.from);
    const box = element.getBoundingClientRect();
    menu.style.left = `${Math.max(0, Math.min(at.left - box.left, box.width - menu.offsetWidth))}px`;
    const view = window.visualViewport?.height || innerHeight;
    const above = at.bottom + menu.offsetHeight + 12 > view && at.top > menu.offsetHeight;
    menu.style.top = `${(above ? at.top - menu.offsetHeight - 6 : at.bottom + 6) - box.top}px`;
  }
  const keys = (e: KeyboardEvent) => {
    if (menu.hidden || e.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") on = (on + (e.key === "ArrowDown" ? 1 : choices.length - 1)) % choices.length;
    else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); return take(on); }
    else if (e.key === "Escape") closedAt = menu.dataset.word || "";
    else return;
    e.preventDefault();
    e.stopPropagation();
    suggest();
  };
  element.addEventListener("keydown", keys, true);

  // ---------- Grip: drag a line (with what is nested under it) to a new place ----------
  const grip = button("kz-grip", "⠿", "Drag to move this line", () => {});
  grip.hidden = true;
  const drop = el("div", "kz-drop");
  drop.hidden = true;
  element.append(menu, grip, drop);
  const domAt = (i: number) => ed.view.nodeDOM(posOf(ed.state.doc, i)) as HTMLElement | null;
  function place() {
    if (ed.isDestroyed || !grip.isConnected || drag) return;
    const n = ed.isFocused || ed.state.selection instanceof NodeSelection ? domAt(Math.min(ed.state.selection.$from.index(0), ed.state.doc.childCount - 1)) : null;
    grip.hidden = !n || ed.state.doc.childCount < 2;
    if (n) grip.style.top = `${n.getBoundingClientRect().top - element.getBoundingClientRect().top}px`;
  }
  let drag: { i: number; to: number } | null = null;
  grip.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const i = ed.state.selection.$from.index(0);
    const end = subtree(ed.state.doc, i);
    drag = { i, to: i };
    grip.setPointerCapture(e.pointerId);
    for (let j = i; j < end; j++) domAt(j)?.classList.add("kz-moving");
    let y = e.clientY;
    const show = () => {
      if (!drag) return;
      const box = element.getBoundingClientRect();
      let to = 0, line = 0;
      for (let j = 0; j < ed.state.doc.childCount; j++) {
        const d = domAt(j);
        if (!d || d.hidden) continue;
        const r = d.getBoundingClientRect();
        if (y > r.top + r.height / 2) { to = j + 1; line = r.bottom; } else { if (!to) line = r.top; break; }
      }
      // Never into the hidden lines of a closed toggle: they travel with it.
      while (to < ed.state.doc.childCount && domAt(to)?.hidden) to++;
      drag.to = to;
      drop.hidden = to >= i && to <= end;
      drop.style.top = `${line - box.top}px`;
      grip.style.top = `${y - box.top - 20}px`;
    };
    const scroll = setInterval(() => {
      const h = window.visualViewport?.height || innerHeight;
      if (y < 90 || y > h - 90) { (element.closest(".kz-scroll") || document.scrollingElement)?.scrollBy(0, y < 90 ? -10 : 10); show(); }
    }, 16);
    const move = (m: PointerEvent) => { y = m.clientY; show(); };
    const up = (u: PointerEvent) => {
      clearInterval(scroll);
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("pointercancel", up);
      element.querySelectorAll(".kz-moving").forEach((x) => x.classList.remove("kz-moving"));
      drop.hidden = true;
      const d = drag;
      drag = null;
      const tr = d && u.type === "pointerup" ? moveTo(ed.state, d.i, d.to) : null;
      if (tr) ed.view.dispatch(tr); else place();
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", up);
  });
  const resized = new ResizeObserver(() => place());
  resized.observe(element);

  const api: EditorApi = {
    setKind(k, lv) {
      ed.chain().focus().command(({ tr, state }) => {
        const lines = picked(state).filter((x) => x.node.type.name === "kblock");
        // Tapping the kind the lines already have turns them back into plain text.
        const same = k !== "t" && lines.length > 0 && lines.every((x) => x.node.attrs.k === k && (k !== "h" || (x.node.attrs.lv || 1) === (lv || 1)));
        const next = same ? "t" : k;
        for (const { node, pos } of lines) tr.setNodeMarkup(pos, undefined, { ...node.attrs, k: next, done: next === "c" ? !!node.attrs.done : null, lv: next === "h" ? lv ?? null : null, fold: next === "tg" ? node.attrs.fold : null });
        return lines.length > 0;
      }).run();
    },
    mark: (c) => { ed.chain().focus().toggleMark(MARKS[c]).run(); },
    indent: (by) => { indent(ed, by); },
    move: (by) => { moveLine(ed, by); },
    insert(b) {
      ed.chain().focus().command(({ tr, state }) => {
        const node = state.schema.nodeFromJSON(blocksToDoc([b]).content![0]);
        const i = Math.min(state.selection.$from.index(0), state.doc.childCount - 1);
        const cur = state.doc.child(i);
        const empty = cur.type.name === "kblock" && !cur.content.size;
        const from = posOf(state.doc, i), end = posOf(state.doc, empty ? i + 1 : subtree(state.doc, i));
        // A line to write on always follows a picture or table.
        const more = node.isAtom && end >= state.doc.content.size ? [node, state.schema.nodes.kblock.create()] : [node];
        if (empty) tr.replaceWith(from, end, more); else tr.insert(end, more);
        tr.setSelection(Selection.near(tr.doc.resolve((empty ? from : end) + (node.isAtom ? node.nodeSize : 1)))).scrollIntoView();
        return true;
      }).run();
    },
    undo: () => { ed.commands.undo(); },
    redo: () => { ed.commands.redo(); },
    focus: (where = "end") => { ed.commands.focus(where); },
    blur: () => { ed.commands.blur(); },
    replace(b, range) {
      const nodes = (blocksToDoc(b).content || []).map((n) => ed.schema.nodeFromJSON(n));
      const { doc, tr } = ed.state;
      const [a, z] = range || [0, doc.childCount];
      ed.view.dispatch(tr.replaceWith(posOf(doc, a), posOf(doc, Math.min(z, doc.childCount)), nodes));
    },
    replaceSel(b) {
      const { state } = ed;
      const { $from, $to, from, to } = state.selection;
      if (b.length === 1 && $from.sameParent($to) && $from.parent.type.name === "kblock") {
        ed.view.dispatch(state.tr.insertText(b[0].text.replace(/\n/g, " "), from, to));
        return;
      }
      const lines = picked(state);
      if (!lines.length) return;
      const a = state.doc.resolve(lines[0].pos).index(0);
      api.replace(b, [a, a + lines.length]);
    },
    find(q, n = 0) {
      ed.view.dispatch(ed.state.tr.setMeta(FIND, { q, at: n }));
      let f = FIND.getState(ed.state)!;
      const hit = f.hits[f.at];
      if (hit) {
        // Open any closed toggle that hides the match.
        const i = ed.state.doc.resolve(hit.from).index(0);
        const tr = ed.state.tr;
        for (let j = 0; j < i; j++) { const x = ed.state.doc.child(j); if (x.attrs.k === "tg" && x.attrs.fold && subtree(ed.state.doc, j) > i) tr.setNodeMarkup(posOf(ed.state.doc, j), undefined, { ...x.attrs, fold: null }); }
        if (tr.docChanged) ed.view.dispatch(tr);
        f = FIND.getState(ed.state)!;
        element.querySelector(".kb-hit.on")?.scrollIntoView({ block: "center" });
      }
      return f.hits.length;
    },
    file: (id) => { files.get(id)?.forEach((paint) => paint()); },
    blocks: () => docToBlocks(ed.getJSON() as any),
    destroy: () => { resized.disconnect(); element.removeEventListener("keydown", keys, true); ed.destroy(); menu.remove(); grip.remove(); drop.remove(); },
  };
  report();
  return api;
}
