// What a drawing is made of, kept pure so it is tested. Points are whole numbers on a page 1000 wide, pressure 0..100,
// three numbers per point, so a page of handwriting stays small. Strokes are shaped by perfect-freehand (MIT).
import { getStroke } from "perfect-freehand";

export type Tool = "pen" | "marker" | "hi" | "er";
export type Paper = "plain" | "lines" | "grid" | "dots";
export type Stroke = { t: Tool; c: string; s: number; p: number[] };
/** `base`: the photo under the ink, when drawing on one. */
export type Ink = { v: 1; w: number; h: number; paper: Paper; strokes: Stroke[]; base?: string };

export const PAGE_W = 1000;
export const PAGE_H = 1400;
export const emptyInk = (h = PAGE_H): Ink => ({ v: 1, w: PAGE_W, h, paper: "plain", strokes: [] });

const TOOLS = new Set(["pen", "marker", "hi", "er"]);
/** A drawing from storage, or null when it is not one this version can open. */
export function readInk(raw: any): Ink | null {
  if (!raw || raw.v !== 1 || !(raw.w > 0) || !(raw.h > 0) || !Array.isArray(raw.strokes)) return null;
  return {
    v: 1, w: raw.w, h: raw.h, paper: ["lines", "grid", "dots"].includes(raw.paper) ? raw.paper : "plain",
    strokes: raw.strokes.filter((s: any) => s && TOOLS.has(s.t) && Array.isArray(s.p) && s.p.length >= 3 && s.p.every(Number.isFinite)),
    ...(typeof raw.base === "string" && raw.base.startsWith("data:image/") ? { base: raw.base } : {}),
  };
}

/** Drop points that add nothing: closer than `gap` to the last kept one (the end point always stays). */
export function thin(p: number[], gap = 2) {
  const out: number[] = [];
  for (let i = 0; i + 2 < p.length; i += 3) {
    const n = out.length;
    const last = i + 5 >= p.length;
    if (n && !last && Math.hypot(p[i] - out[n - 3], p[i + 1] - out[n - 2]) < gap) continue;
    out.push(Math.round(p[i]), Math.round(p[i + 1]), Math.round(p[i + 2]));
  }
  return out;
}

const n1 = (n: number) => Math.round(n * 10) / 10;
/** The outline of a stroke as an SVG path, ready for Path2D. */
export function strokePath(s: Stroke, done = true) {
  const pts: [number, number, number][] = [];
  for (let i = 0; i + 2 < s.p.length; i += 3) pts.push([s.p[i], s.p[i + 1], s.p[i + 2] / 100]);
  const pen = s.t === "pen";
  const o = getStroke(pts, { size: s.s, thinning: pen ? 0.55 : 0, smoothing: 0.6, streamline: s.t === "er" ? 0.2 : 0.45, simulatePressure: pen && pts.every((x) => x[2] === 0.5), last: done });
  if (!o.length) return "";
  let d = `M${n1(o[0][0])} ${n1(o[0][1])}Q`;
  for (let i = 0; i < o.length; i++) { const a = o[i], b = o[(i + 1) % o.length]; d += `${n1(a[0])} ${n1(a[1])} ${n1((a[0] + b[0]) / 2)} ${n1((a[1] + b[1]) / 2)} `; }
  return d + "Z";
}

/** How much of the page the picture keeps: down to the lowest ink, with a margin. A photo is always kept whole. */
export function usedHeight(ink: Ink) {
  if (ink.base) return ink.h;
  let low = 0;
  for (const s of ink.strokes) if (s.t !== "er") for (let i = 1; i < s.p.length; i += 3) low = Math.max(low, s.p[i] + s.s / 2);
  return Math.round(Math.max(ink.w * 0.3, Math.min(ink.h, low + 60)));
}
export const hasInk = (ink: Ink) => ink.strokes.some((s) => s.t !== "er");
