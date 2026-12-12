// The web notes editor: Tiptap (MIT) over Kozu's own flat block format. Loaded only when a note opens (React.lazy
// in Notes.tsx), so sign-in stays small. One `kblock` node per text block keeps the block's kind and fields as
// attributes; photos, tables, dividers and unknown kinds are `katom`s carried unchanged (lib/noteAdapter.ts).
// No marks in the schema: pasted formatting is dropped, which is exactly what the block format can hold.
import { Editor, InputRule, Node, mergeAttributes } from "@tiptap/core";
import HardBreak from "@tiptap/extension-hard-break";
import Text from "@tiptap/extension-text";
import { Placeholder, UndoRedo } from "@tiptap/extensions";
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { useEffect, useRef } from "react";
import { MAX_IND, canIndent, nextKind, shortcut, type Block, type BlockKind } from "@app/notes";
import { parseTable } from "@app/noteai";
import { blocksToDoc, docToBlocks } from "../lib/noteAdapter";

export type EditorApi = { setKind(k: BlockKind): void; focus(): void };

const Doc = Node.create({ name: "doc", topNode: true, content: "(kblock|katom)+" });

const attr = (name: string, kind: "str" | "num" | "bool") => ({
  default: null,
  parseHTML: (el: HTMLElement) => {
    const v = el.getAttribute(`data-${name}`);
    if (v == null) return null;
    return kind === "num" ? Number(v) : kind === "bool" ? v === "1" : v;
  },
  renderHTML: (a: Record<string, any>) => (a[name] == null ? {} : { [`data-${name}`]: kind === "bool" ? (a[name] ? "1" : "0") : String(a[name]) }),
});

/** The block at the cursor: node, position. */
function blockAt(state: EditorState) {
  const $from = state.selection.$from;
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d);
    if (n.type.name === "kblock") return { node: n, pos: $from.before(d), depth: d, atStart: $from.parentOffset === 0 && d === $from.depth };
  }
  return null;
}

const KBlock = Node.create({
  name: "kblock",
  content: "(text|hardBreak)*",
  marks: "",
  defining: true,
  addAttributes() {
    return { k: { default: "t", parseHTML: (el: HTMLElement) => el.getAttribute("data-k") || "t", renderHTML: (a: any) => ({ "data-k": a.k }) }, done: attr("done", "bool"), lv: attr("lv", "num"), ind: attr("ind", "num"), fold: attr("fold", "bool"), lang: attr("lang", "str"), extra: attr("extra", "str") };
  },
  parseHTML() {
    return [
      { tag: "div[data-k]" },
      { tag: "h1", attrs: { k: "h" } },
      { tag: "h2", attrs: { k: "h", lv: 2 } },
      { tag: "h3", attrs: { k: "h", lv: 3 } },
      { tag: "li", getAttrs: (el) => ({ k: (el as HTMLElement).closest("ol") ? "n" : "b" }) },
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
      const dom = document.createElement("div");
      const gutter = document.createElement("span");
      gutter.contentEditable = "false";
      gutter.className = "kb-g";
      const body = document.createElement("div");
      body.className = "kb-t";
      dom.append(gutter, body);
      let cur = node;
      const paint = (n: typeof node, decos: readonly any[]) => {
        cur = n;
        const a = n.attrs;
        const num = decos.find((d: any) => d.spec?.num)?.spec.num;
        const hidden = decos.some((d: any) => d.spec?.hidden);
        // classList, not className: ProseMirror adds its own decoration classes (is-empty) to this element.
        for (const c of [...dom.classList]) if (/^(k-|lv\d)|^done$/.test(c)) dom.classList.remove(c);
        dom.classList.add("kb", `k-${a.k}`, ...(a.done ? ["done"] : []), ...(a.lv ? [`lv${a.lv}`] : []));
        dom.dataset.k = a.k;
        dom.style.setProperty("--kb-indent", a.ind ? `${a.ind * 24}px` : "0px");
        dom.hidden = hidden;
        gutter.textContent = "";
        if (a.k === "c") {
          const hit = document.createElement("label");
          hit.className = "kb-check";
          const box = document.createElement("input");
          box.type = "checkbox";
          box.checked = !!a.done;
          box.setAttribute("aria-label", "Done");
          hit.addEventListener("mousedown", (e) => e.preventDefault());
          box.addEventListener("click", () => {
            const pos = typeof getPos === "function" ? getPos() : undefined;
            if (pos == null) return;
            const focused = document.activeElement === box;
            editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...cur.attrs, done: !cur.attrs.done }));
            if (focused) gutter.querySelector("input")?.focus({ preventScroll: true });
          });
          hit.append(box);
          gutter.append(hit);
        } else if (a.k === "b") gutter.textContent = "•";
        else if (a.k === "n") gutter.textContent = `${num || 1}.`;
        else if (a.k === "tg") {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "kb-fold";
          b.textContent = a.fold ? "▸" : "▾";
          b.setAttribute("aria-label", a.fold ? "Open" : "Fold");
          b.addEventListener("mousedown", (e) => e.preventDefault());
          b.addEventListener("click", () => {
            const pos = typeof getPos === "function" ? getPos() : undefined;
            if (pos == null) return;
            editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...cur.attrs, fold: cur.attrs.fold ? null : true }));
          });
          gutter.append(b);
        }
        gutter.hidden = !gutter.childNodes.length;
      };
      paint(node, decorations as any);
      return {
        dom,
        contentDOM: body,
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
        const { k } = b.node.attrs;
        const text = b.node.textContent;
        if (k === "cd") return editor.commands.setHardBreak();
        if ((k === "c" || k === "b" || k === "n" || k === "tg") && !text.trim()) {
          return editor.commands.command(({ tr }) => { tr.setNodeMarkup(b.pos, undefined, { ...b.node.attrs, k: "t", done: null }); return true; });
        }
        return editor.commands.command(({ tr, state }) => {
          const nk = nextKind({ k, text } as Block);
          tr.deleteSelection();
          tr.split(tr.mapping.map(state.selection.from), 1, [{ type: state.schema.nodes.kblock, attrs: { k: nk, done: nk === "c" ? false : null, ind: b.node.attrs.ind } }]);
          return true;
        });
      },
      Backspace: ({ editor }) => {
        const b = blockAt(editor.state);
        if (!b || !b.atStart || !editor.state.selection.empty) return false;
        if (b.node.attrs.k !== "t") return editor.commands.command(({ tr }) => { tr.setNodeMarkup(b.pos, undefined, { ...b.node.attrs, k: "t", done: null, lv: null }); return true; });
        if (b.node.attrs.ind) return editor.commands.command(({ tr }) => { tr.setNodeMarkup(b.pos, undefined, { ...b.node.attrs, ind: b.node.attrs.ind - 1 || null }); return true; });
        return false;
      },
      Tab: ({ editor }) => indent(editor, 1),
      "Shift-Tab": ({ editor }) => indent(editor, -1),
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
        handler: ({ state, range }) => {
          const b = blockAt(state);
          if (!b || b.node.attrs.k !== "t" || b.node.textContent !== "---") return null;
          const { tr } = state;
          const hr = state.schema.nodes.katom.create({ block: JSON.stringify({ k: "hr", text: "" }) });
          tr.replaceWith(b.pos, b.pos + b.node.nodeSize, [hr, state.schema.nodes.kblock.create()]);
          tr.setSelection(TextSelection.create(tr.doc, b.pos + hr.nodeSize + 1));
          void range;
        },
      }),
    ];
  },
  addProseMirrorPlugins() {
    // Numbers for numbered lines and hiding what a folded toggle holds: computed over the flat list, like the app.
    return [
      new Plugin({
        key: new PluginKey("kozuBlocks"),
        props: {
          decorations(state) {
            const decos: Decoration[] = [];
            const counts: number[] = [];
            let foldAt: number | null = null;
            state.doc.forEach((n, pos) => {
              const d = n.type.name === "kblock" ? n.attrs.ind || 0 : 0;
              if (foldAt != null && d > foldAt && n.type.name === "kblock") { decos.push(Decoration.node(pos, pos + n.nodeSize, {}, { hidden: true })); return; }
              foldAt = null;
              if (n.type.name === "kblock" && n.attrs.k === "n") {
                counts.length = d + 1;
                counts[d] = (counts[d] || 0) + 1;
                decos.push(Decoration.node(pos, pos + n.nodeSize, {}, { num: counts[d] }));
              } else counts.length = Math.min(counts.length, d);
              if (n.type.name === "kblock" && n.attrs.k === "tg" && n.attrs.fold) foldAt = d;
            });
            return DecorationSet.create(state.doc, decos);
          },
        },
      }),
    ];
  },
});

function indent(editor: Editor, by: 1 | -1) {
  const b = blockAt(editor.state);
  if (!b) return false;
  const block = { k: b.node.attrs.k, text: "" } as Block;
  if (!canIndent(block)) return false;
  const current = b.node.attrs.ind || 0;
  const next = Math.max(0, Math.min(MAX_IND, current + by));
  if (next === current) return false;
  return editor.commands.command(({ tr }) => { tr.setNodeMarkup(b.pos, undefined, { ...b.node.attrs, ind: next || null }); return true; });
}

function makeAtom(photo: (id: string) => string | undefined) {
  return Node.create({
    name: "katom",
    atom: true,
    selectable: true,
    draggable: false,
    addAttributes() {
      return { block: { default: "{}", parseHTML: (el: HTMLElement) => el.getAttribute("data-block") || "{}", renderHTML: (a: any) => ({ "data-block": a.block }) } };
    },
    parseHTML() {
      return [{ tag: "div[data-block]" }, { tag: "hr", getAttrs: () => ({ block: JSON.stringify({ k: "hr", text: "" }) }) }];
    },
    renderHTML({ HTMLAttributes }) {
      return ["div", mergeAttributes(HTMLAttributes, { class: "ka" })];
    },
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement("div");
        dom.className = "ka";
        dom.contentEditable = "false";
        let b: any = {};
        try { b = JSON.parse(node.attrs.block); } catch {}
        if (b.k === "hr") dom.append(document.createElement("hr"));
        else if (b.k === "p") {
          const url = photo(b.text);
          if (url) { const img = document.createElement("img"); img.src = url; img.alt = ""; dom.append(img); }
          else { dom.textContent = "Photo"; dom.classList.add("faint", "small"); }
        } else if (b.k === "tb") {
          const table = document.createElement("table");
          table.className = "tb";
          const body = table.createTBody();
          for (const r of parseTable(b.text)) { const tr = body.insertRow(); for (const c of r) tr.insertCell().textContent = c; }
          const wrap = document.createElement("div");
          wrap.style.overflowX = "auto";
          wrap.append(table);
          dom.append(wrap);
        } else { dom.textContent = b.text || "Open on the phone to see this part"; dom.classList.add("faint", "small"); }
        return { dom };
      };
    },
  });
}

export default function BlockEditor({ blocks, onChange, onKind, photo, api }: { blocks: Block[]; onChange: (b: Block[]) => void; onKind: (k: BlockKind | null) => void; photo: (id: string) => string | undefined; api: { current: EditorApi | null } }) {
  const host = useRef<HTMLDivElement>(null);
  const cb = useRef({ onChange, onKind });
  cb.current = { onChange, onKind };
  useEffect(() => {
    const ed = new Editor({
      element: host.current!,
      // No <style> tag at runtime: the CSP allows only our own stylesheet (base rules live in styles.css).
      injectCSS: false,
      extensions: [Doc, Text, HardBreak, KBlock, makeAtom(photo), UndoRedo, Placeholder.configure({ placeholder: "Write…" })],
      content: blocksToDoc(blocks) as any,
      editorProps: { attributes: { class: "kz-doc", "aria-label": "Note", role: "textbox", "aria-multiline": "true" } },
      onUpdate: ({ editor }) => cb.current.onChange(docToBlocks(editor.getJSON() as any)),
      onSelectionUpdate: ({ editor }) => cb.current.onKind((blockAt(editor.state)?.node.attrs.k as BlockKind) ?? null),
    });
    api.current = {
      setKind: (k) => {
        const b = blockAt(ed.state);
        if (!b) return;
        ed.chain().focus().command(({ tr }) => { tr.setNodeMarkup(b.pos, undefined, { ...b.node.attrs, k, done: k === "c" ? !!b.node.attrs.done : null, lv: k === "h" ? b.node.attrs.lv : null }); return true; }).run();
        cb.current.onKind(k);
      },
      focus: () => ed.commands.focus("end"),
    };
    return () => { api.current = null; ed.destroy(); };
    // The editor owns the text once open; the note is re-opened (keyed) to load another.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <div ref={host} className="kz-editor" />;
}
