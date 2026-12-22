// The page the Android app shows in a WebView for writing: title, labels, the editor (core.ts), links to other notes
// and the drawing page (draw.ts). Bundled into one self-contained file by app/scripts/editor.mjs. It has no network
// access (see the Content-Security-Policy there); everything goes through messages to the app, which keeps the vault.
import { mountEditor, type EditorApi } from "./core";
import { inkOnPhoto, openDraw } from "./draw";
import { readInk } from "./ink";
import type { FromPage, ToPage } from "@app/pagebridge";
import type { Block } from "@app/notes";

const bridge = (window as any).ReactNativeWebView as { postMessage(s: string): void } | undefined;
const post = (m: FromPage) => bridge?.postMessage(JSON.stringify(m));
const $ = (id: string) => document.getElementById(id)!;
const title = $("title") as HTMLTextAreaElement;
const bg = $("bg"), cover = $("cover"), emoji = $("emoji");
cover.addEventListener("click", () => post({ t: "cover" }));
emoji.addEventListener("click", () => post({ t: "cover" }));
const meta = $("meta"), foot = $("foot"), paper = $("paper"), scroll = $("scroll");
const files = new Map<string, string | null>();
const asked = new Set<string>();
let titles: string[] = [];
let api: EditorApi | null = null;
let drawing: { close: () => void } | null = null;

const grow = () => { title.style.height = "0"; title.style.height = `${title.scrollHeight}px`; };
title.addEventListener("input", () => { title.value = title.value.replace(/\n/g, " "); grow(); post({ t: "title", title: title.value }); });
title.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); api?.focus("start"); } });
// The empty space under the last line is part of the page: a tap there writes on.
paper.addEventListener("click", (e) => {
  if (e.target !== paper || !api) return;
  const last = api.blocks().at(-1);
  if (last && (last.k !== "t" || last.text)) api.insert({ k: "t", text: "" });
  api.focus("end");
});
window.addEventListener("resize", () => { const s = getSelection(); if (s?.rangeCount && document.activeElement?.closest(".kz-doc")) { const r = s.getRangeAt(0).getBoundingClientRect(); if (r.bottom > innerHeight - 24) scroll.scrollBy(0, r.bottom - innerHeight + 60); } });

const chip = (label: string, run: () => void, plain = false) => {
  const b = document.createElement(plain ? "span" : "button");
  b.className = plain ? "faint" : "chip";
  b.textContent = label;
  if (!plain) b.addEventListener("click", run);
  return b;
};

let wanted: { id?: string; draw: boolean } | null = null;
async function draw(id: string | undefined, raw: unknown) {
  if (drawing) return;
  (document.activeElement as HTMLElement | null)?.blur();
  let ink = readInk(raw);
  const url = id ? files.get(id) : undefined;
  if (!ink && url) ink = await inkOnPhoto(url).catch(() => null);
  // One id for the whole visit: the app makes it with the first save, later saves replace the same picture.
  const key = id || `new-${Date.now()}`;
  // Nothing behind the drawing may take the focus: the first save puts the picture in the note, and the keyboard would
  // open over the page and cut off the stroke being drawn.
  $("scroll").inert = true;
  post({ t: "drawing", open: true });
  drawing = await openDraw({
    ink,
    onSave: (jpeg, next) => post({ t: "drawn", key, id, jpeg, ink: next }),
    onClose: () => { drawing = null; $("scroll").inert = false; post({ t: "drawing", open: false }); },
  });
}

function receive(m: ToPage) {
  switch (m.t) {
    case "open": {
      api?.destroy();
      const host = $("editor");
      host.textContent = "";
      titles = m.titles || [];
      title.hidden = m.title == null;
      title.value = m.title || "";
      grow();
      api = mountEditor(host, {
        blocks: m.blocks as Block[],
        placeholder: m.placeholder,
        titles: () => titles,
        file: (id) => {
          if (files.has(id)) return files.get(id);
          if (!asked.has(id)) { asked.add(id); post({ t: "file", id }); }
          return undefined;
        },
        onChange: (blocks) => post({ t: "blocks", blocks }),
        onState: (state) => post({ t: "state", state }),
        onLink: (x) => post({ t: "link", title: x }),
        onView: (id) => post({ t: "view", id }),
        onDraw: (id) => { wanted = { id, draw: true }; post({ t: "ink", id: id! }); },
        extras: (["Photo", "Drawing", "Voice note"] as const).map((label) => ({ id: label, label, icon: { Photo: "photo", Drawing: "draw", "Voice note": "mic" }[label], run: () => (label === "Drawing" ? void draw(undefined, null) : post({ t: "extra", what: label === "Photo" ? "photo" : "voice" })) })),
      });
      if (m.focus === "title") title.focus(); else if (m.focus) api.focus(m.focus);
      return;
    }
    case "theme":
      for (const [k, v] of Object.entries(m.vars)) document.documentElement.style.setProperty(k, v);
      document.documentElement.style.colorScheme = m.dark ? "dark" : "light";
      document.documentElement.style.setProperty("--pad-b", `${m.bottom}px`);
      if (m.photo !== undefined) bg.style.backgroundImage = m.photo?.startsWith("data:image/") ? `url("${m.photo}")` : "";
      grow();
      return;
    case "around":
      if (m.titles) titles = m.titles;
      emoji.textContent = m.emoji || "";
      emoji.hidden = !m.emoji;
      if (m.cover !== undefined) { cover.hidden = !m.cover?.startsWith("data:image/"); cover.style.backgroundImage = cover.hidden ? "" : `url("${m.cover}")`; }
      meta.replaceChildren(...m.labels.map((l) => chip(l, () => post({ t: "labels" }))), ...(m.info ? [chip(m.info, () => {}, true)] : []));
      foot.replaceChildren(...m.links.flatMap((g) => { const h = document.createElement("div"); h.className = "faint"; h.textContent = g.name; const r = document.createElement("div"); r.className = "chips"; r.append(...g.items.map((x) => chip(x.label, () => post({ t: "go", id: x.id, title: x.title })))); return [h, r]; }));
      return;
    case "title": title.value = m.title; grow(); return;
    case "file": files.set(m.id, m.url); api?.file(m.id, m.url); return;
    case "ink": if (wanted?.id === m.id) { wanted = null; void draw(m.id, m.ink); } return;
    case "draw": void draw(undefined, null); return;
    case "closeDraw": drawing?.close(); return;
    case "cmd": {
      if (!api) return;
      const [name, ...args] = m.cmd as [keyof EditorApi, ...any[]];
      if (name === "blur") (document.activeElement as HTMLElement | null)?.blur(); // the title too
      const r = (api[name] as (...a: any[]) => unknown)(...args);
      if (name === "find") post({ t: "found", n: r as number });
      return;
    }
  }
}
(window as any).kozu = receive;
post({ t: "ready" });
