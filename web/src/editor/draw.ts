// The drawing page: pen, marker, highlighter, eraser, colours, sizes, paper, undo and redo. One finger (or a stylus)
// draws, two fingers move and zoom. Saves a moment after each stroke, so locking the phone keeps the drawing.
import { PAGE_H, PAGE_W, emptyInk, hasInk, strokePath, thin, usedHeight, type Ink, type Paper, type Stroke, type Tool } from "./ink";

export type DrawHost = {
  ink?: Ink | null;
  /** Called shortly after every change and once at the end. `jpeg` is a data: address of the finished picture. */
  onSave: (jpeg: string, ink: Ink) => void;
  onClose: () => void;
};
const COLOURS = ["#1D1D1F", "#D92D20", "#E8730C", "#F5C400", "#1E8E3E", "#1A73E8", "#7A3FF2", "#E0459B", "#8A5A2B", "#FFFFFF"];
const SIZES: Record<Tool, number[]> = { pen: [5, 9, 16], marker: [14, 28, 60], hi: [30, 48, 80], er: [24, 60, 130] };
const TOOLS: [Tool, string][] = [["pen", "Pen"], ["marker", "Brush"], ["hi", "Highlight"], ["er", "Erase"]];
const PAPERS: [Paper, string][] = [["plain", "Plain"], ["lines", "Lines"], ["grid", "Grid"], ["dots", "Dots"]];
const RES = 1.6; // canvas pixels per page unit: 1600 px wide, sharp when zoomed and still a small picture

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const btn = (text: string, label: string, run: () => void, cls = "") => { const b = el("button", cls, text); b.type = "button"; b.setAttribute("aria-label", label); b.addEventListener("click", run); return b; };

export async function openDraw(host: DrawHost): Promise<{ close: () => void }> {
  const ink: Ink = host.ink ? { ...host.ink, strokes: [...host.ink.strokes] } : emptyInk();
  let photo: HTMLImageElement | null = null;
  if (ink.base) { photo = new Image(); photo.src = ink.base; await photo.decode().catch(() => { photo = null; }); }
  const undone: Stroke[] = [];
  let tool: Tool = "pen", colour = COLOURS[0];
  const size: Record<Tool, number> = { pen: 1, marker: 1, hi: 1, er: 1 };
  let dirty = false;

  const root = el("div", "dr");
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "Drawing");
  const view = el("div", "dr-view");
  const sheet = el("div", "dr-sheet");
  const [paper, page, live] = [el("canvas"), el("canvas"), el("canvas")];
  sheet.append(paper, page, live);
  view.append(sheet);

  const paths = new WeakMap<Stroke, Path2D>();
  const paint = (g: CanvasRenderingContext2D, s: Stroke, path = paths.get(s)) => {
    if (!path) paths.set(s, (path = new Path2D(strokePath(s))));
    g.globalCompositeOperation = s.t === "er" ? "destination-out" : "source-over";
    g.globalAlpha = s.t === "hi" ? 0.35 : 1;
    g.fillStyle = s.c;
    g.fill(path);
  };
  const ctx = (c: HTMLCanvasElement) => { const g = c.getContext("2d")!; g.setTransform(RES, 0, 0, RES, 0, 0); g.globalCompositeOperation = "source-over"; g.globalAlpha = 1; return g; };
  const drawPaper = () => {
    const g = ctx(paper);
    g.fillStyle = "#fff";
    g.fillRect(0, 0, ink.w, ink.h);
    if (photo) { g.drawImage(photo, 0, 0, ink.w, ink.h); return; }
    g.fillStyle = g.strokeStyle = "#C9D3E0";
    g.lineWidth = 1.2;
    const step = ink.paper === "lines" ? 60 : 40;
    if (ink.paper === "dots") for (let y = step; y < ink.h; y += step) for (let x = step; x < ink.w; x += step) { g.beginPath(); g.arc(x, y, 2, 0, 7); g.fill(); }
    if (ink.paper === "lines" || ink.paper === "grid") {
      g.beginPath();
      for (let y = step; y < ink.h; y += step) { g.moveTo(0, y); g.lineTo(ink.w, y); }
      if (ink.paper === "grid") for (let x = step; x < ink.w; x += step) { g.moveTo(x, 0); g.lineTo(x, ink.h); }
      g.stroke();
    }
  };
  const redraw = () => { const g = ctx(page); g.clearRect(0, 0, ink.w, ink.h); for (const s of ink.strokes) paint(g, s); };
  const size3 = () => {
    for (const c of [paper, page, live]) { c.width = ink.w * RES; c.height = ink.h * RES; }
    sheet.style.width = `${ink.w}px`;
    sheet.style.height = `${ink.h}px`;
    drawPaper();
    redraw();
  };

  // ---------- Saving ----------
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    clearTimeout(timer);
    if (!dirty) return;
    dirty = false;
    const out = el("canvas");
    out.width = ink.w * RES;
    out.height = Math.round(usedHeight(ink) * RES);
    const g = out.getContext("2d")!;
    g.drawImage(paper, 0, 0);
    g.drawImage(page, 0, 0);
    host.onSave(out.toDataURL("image/jpeg", 0.85), { ...ink, strokes: [...ink.strokes] });
  };
  const changed = () => { dirty = true; clearTimeout(timer); timer = setTimeout(save, 500); bar(); };

  // ---------- Moving and zooming ----------
  let z = 1, tx = 0, ty = 0;
  const fit = () => {
    const w = view.clientWidth, h = view.clientHeight;
    z = Math.max(z, Math.min(w / ink.w, h / ink.h) * 0.8);
    z = Math.min(z, 6);
    const pw = ink.w * z, ph = ink.h * z;
    // The page never leaves the screen: centred when smaller, edge to edge when larger.
    tx = pw <= w ? (w - pw) / 2 : Math.min(0, Math.max(w - pw, tx));
    ty = ph <= h ? Math.min(Math.max(0, ty), h - ph) : Math.min(0, Math.max(h - ph, ty));
    sheet.style.transform = `translate(${tx}px, ${ty}px) scale(${z})`;
  };

  const touches = new Map<number, { x: number; y: number }>();
  let cur: { s: Stroke; id: number } | null = null;
  let pinch: { d: number; x: number; y: number } | null = null;
  let penSeen = false; // once a stylus is used, a finger or palm no longer draws, it moves the page
  let frame = 0;
  const local = (e: PointerEvent) => { const r = view.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const add = (e: PointerEvent) => {
    const r = view.getBoundingClientRect();
    for (const m of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
      const pressure = m.pointerType === "pen" && m.pressure ? Math.max(5, Math.round(m.pressure * 100)) : 50;
      cur!.s.p.push((m.clientX - r.left - tx) / z, (m.clientY - r.top - ty) / z, pressure);
    }
  };
  const showLive = () => {
    frame = 0;
    if (!cur) return;
    const path = new Path2D(strokePath(cur.s, false));
    if (cur.s.t === "er") { paint(ctx(page), cur.s, path); return; }
    const g = ctx(live);
    g.clearRect(0, 0, ink.w, ink.h);
    paint(g, cur.s, path);
  };
  const cancel = () => {
    if (!cur) return;
    const er = cur.s.t === "er";
    cur = null;
    ctx(live).clearRect(0, 0, ink.w, ink.h);
    if (er) redraw();
  };
  const finish = () => {
    if (!cur) return;
    const s = { ...cur.s, p: thin(cur.s.p) };
    cur = null;
    ctx(live).clearRect(0, 0, ink.w, ink.h);
    if (!s.p.length || (s.t === "er" && !hasInk(ink))) return;
    ink.strokes.push(s);
    undone.length = 0;
    if (s.t === "er") redraw(); else paint(ctx(page), s);
    changed();
  };
  const mid = () => { const [a, b] = [...touches.values()]; return b ? { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : { d: 1, x: a.x, y: a.y }; };
  view.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    e.preventDefault();
    view.setPointerCapture(e.pointerId);
    if (e.pointerType === "pen") { penSeen = true; if (cur) cancel(); touches.clear(); pinch = null; }
    else if (cur && penSeen) return; // a palm resting while the stylus writes
    touches.set(e.pointerId, local(e));
    if (touches.size >= 2 || (penSeen && e.pointerType === "touch")) { cancel(); pinch = mid(); return; }
    cur = { id: e.pointerId, s: { t: tool, c: colour, s: SIZES[tool][size[tool]], p: [] } };
    add(e);
    if (!frame) frame = requestAnimationFrame(showLive);
  });
  view.addEventListener("pointermove", (e) => {
    if (!touches.has(e.pointerId)) return;
    if (cur?.id === e.pointerId) { add(e); if (!frame) frame = requestAnimationFrame(showLive); return; }
    touches.set(e.pointerId, local(e));
    if (!pinch) return;
    const m = mid();
    const k = Math.min(6, z * (m.d / pinch.d)) / z;
    tx = m.x - (pinch.x - tx) * k;
    ty = m.y - (pinch.y - ty) * k;
    z *= k;
    pinch = m;
    fit();
  });
  const up = (e: PointerEvent) => {
    if (!touches.delete(e.pointerId)) return;
    if (cur?.id === e.pointerId) { if (e.type === "pointerup") { add(e); finish(); } else cancel(); } // the last point is where the finger lifts
    pinch = touches.size && pinch ? mid() : null;
  };
  view.addEventListener("pointerup", up);
  view.addEventListener("pointercancel", up);
  view.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (e.ctrlKey) { const r = view.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, k = Math.min(6, z * Math.exp(-e.deltaY / 300)) / z; tx = x - (x - tx) * k; ty = y - (y - ty) * k; z *= k; }
    else { tx -= e.deltaX; ty -= e.deltaY; }
    fit();
  }, { passive: false });

  // ---------- Buttons ----------
  const undo = () => { const s = ink.strokes.pop(); if (s) { undone.push(s); redraw(); changed(); } };
  const redo = () => { const s = undone.pop(); if (s) { ink.strokes.push(s); redraw(); changed(); } };
  const close = () => { finish(); save(); window.removeEventListener("keydown", keys, true); resized.disconnect(); root.remove(); host.onClose(); };
  const keys = (e: KeyboardEvent) => {
    if (e.key === "Escape") close();
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { if (e.shiftKey) redo(); else undo(); }
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const top = el("div", "dr-top");
  const [bUndo, bRedo] = [btn("↶", "Undo", undo), btn("↷", "Redo", redo)];
  const bPaper = btn("Paper", "Change paper", () => { ink.paper = PAPERS[(PAPERS.findIndex((p) => p[0] === ink.paper) + 1) % PAPERS.length][0]; drawPaper(); if (hasInk(ink)) changed(); bar(); });
  const bMore = btn("+ Page", "Make the page longer", () => { ink.h = Math.min(PAGE_H * 4, ink.h + PAGE_H / 2); size3(); ty = -1e6; fit(); bar(); });
  const done = btn("Done", "Done", close, "primary");
  done.dataset.testid = "draw-done";
  top.append(bUndo, bRedo, el("span", "grow"), ...(photo ? [] : [bPaper, bMore]), done);
  const tools = el("div", "dr-tools");
  const dots = el("div", "dr-row");
  const colours = el("div", "dr-row");
  const kinds = el("div", "dr-row");
  const kindButtons = TOOLS.map(([k, label]) => btn(label, label, () => { tool = k; bar(); }));
  const colourButtons = COLOURS.map((c, i) => { const b = btn("", ["Black", "Red", "Orange", "Yellow", "Green", "Blue", "Purple", "Pink", "Brown", "White"][i], () => { colour = c; if (tool === "er") tool = "pen"; bar(); }, "dr-c"); b.style.setProperty("--c", c); return b; });
  const sizeButtons = [0, 1, 2].map((i) => { const b = btn("", ["Thin", "Medium", "Thick"][i], () => { size[tool] = i; bar(); }, "dr-s"); b.append(el("i")); return b; });
  kinds.append(...kindButtons);
  dots.append(...sizeButtons);
  colours.append(...colourButtons);
  const lower = el("div", "dr-row");
  lower.append(dots, el("span", "dr-gap"), colours);
  tools.append(kinds, lower);
  function bar() {
    TOOLS.forEach(([k], i) => kindButtons[i].setAttribute("aria-pressed", String(k === tool)));
    COLOURS.forEach((c, i) => colourButtons[i].setAttribute("aria-pressed", String(c === colour && tool !== "er")));
    sizeButtons.forEach((b, i) => { b.setAttribute("aria-pressed", String(size[tool] === i)); (b.firstChild as HTMLElement).style.width = `${[6, 11, 18][i]}px`; });
    bUndo.disabled = !ink.strokes.length;
    bRedo.disabled = !undone.length;
    bPaper.textContent = PAPERS.find((p) => p[0] === ink.paper)![1];
    bMore.disabled = ink.h >= PAGE_H * 4;
  }
  root.append(top, view, tools);
  document.body.append(root);
  size3();
  z = view.clientWidth / PAGE_W;
  fit();
  bar();
  const resized = new ResizeObserver(fit);
  resized.observe(view);
  window.addEventListener("keydown", keys, true);
  return { close };
}

/** A new drawing on top of a photo: the page takes the photo's shape. */
export async function inkOnPhoto(url: string): Promise<Ink> {
  const img = new Image();
  img.src = url;
  await img.decode();
  // Kept at page size, so the picture under the ink does not weigh more than it needs to.
  const c = el("canvas");
  c.width = Math.min(1600, img.naturalWidth);
  c.height = Math.round((c.width * img.naturalHeight) / img.naturalWidth);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return { ...emptyInk(Math.round((PAGE_W * img.naturalHeight) / img.naturalWidth)), base: c.toDataURL("image/jpeg", 0.85) };
}
