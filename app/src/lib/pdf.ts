// A small PDF reader for bank statements: opens the file with its password and gives the text back in lines, on the phone.
// It draws nothing, runs nothing from the file (no scripts, links, forms or attachments) and never goes online. Parts it
// does not know are left out, and lib/cardbill then proves the bill by adding it up. The way letters become lines
// follows pdfplumber (MIT), because CardDocket's bank layouts were written against its text.
// Opening a locked file is in lib/crypto (pdfKey, pdfOpen). Pure, tested in tests/pdf.test.ts.
import { Inflate } from "pako";
import { pdfKey, pdfOpen, type PdfCipher, type PdfLock } from "./crypto";

export type PdfProblem = "locked" | "broken" | "big" | "empty";
export class PdfError extends Error {
  code: PdfProblem;
  constructor(code: PdfProblem, message: string) { super(message); this.code = code; }
}
export const MAX_PDF = 15_000_000;
const MAX_OUT = 60_000_000, MAX_PAGES = 60, MAX_GLYPHS = 200_000;

class Name { n: string; constructor(n: string) { this.n = n; } }
class Ref { num: number; gen: number; constructor(num: number, gen: number) { this.num = num; this.gen = gen; } }
class Op { op: string; constructor(op: string) { this.op = op; } }
class Stream { dict: Dict; raw: Uint8Array; num: number; gen: number; constructor(dict: Dict, raw: Uint8Array, num: number, gen: number) { this.dict = dict; this.raw = raw; this.num = num; this.gen = gen; } }
type Dict = Map<string, Obj>;
type Obj = null | boolean | number | Name | Ref | Op | Uint8Array | Obj[] | Dict | Stream;

// ---------- Reading the file's own notation ----------
const SPACE = new Uint8Array(256), DELIM = new Uint8Array(256);
for (const c of [0, 9, 10, 12, 13, 32]) SPACE[c] = 1;
for (const c of "()<>[]{}/%") DELIM[c.charCodeAt(0)] = 1;
const latin = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; };
const hexVal = (c: number) => (c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1);
const END = new Op("");

class Lexer {
  b: Uint8Array; p: number;
  constructor(b: Uint8Array, p = 0) { this.b = b; this.p = p; }
  skip() {
    const { b } = this;
    for (;;) {
      while (this.p < b.length && SPACE[b[this.p]]) this.p++;
      if (b[this.p] !== 37) return;
      while (this.p < b.length && b[this.p] !== 10 && b[this.p] !== 13) this.p++;
    }
  }
  word() { const from = this.p; while (this.p < this.b.length && !SPACE[this.b[this.p]] && !DELIM[this.b[this.p]]) this.p++; return latin(this.b.subarray(from, this.p)); }
  /** The next value; an operator or keyword comes back as Op. `refs` reads "12 0 R" as a reference. */
  next(refs = true, depth = 0): Obj {
    this.skip();
    const { b } = this, c = b[this.p];
    if (this.p >= b.length) return END;
    if (depth > 60) throw new PdfError("broken", "Too deep");
    if (c === 47) { this.p++; return new Name(this.word().replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))); }
    if (c === 40) return this.text();
    if (c === 60 && b[this.p + 1] === 60) {
      this.p += 2;
      const d: Dict = new Map();
      for (;;) {
        this.skip();
        if (this.p >= b.length) return d;
        if (b[this.p] === 62) { this.p += b[this.p + 1] === 62 ? 2 : 1; return d; }
        const k = this.next(refs, depth + 1);
        if (!(k instanceof Name)) { if (k instanceof Op && !k.op) return d; continue; }
        this.skip();
        if (b[this.p] === 62) { d.set(k.n, null); continue; }
        d.set(k.n, this.next(refs, depth + 1));
      }
    }
    if (c === 60) {
      this.p++;
      const out: number[] = [];
      let hi = -1;
      while (this.p < b.length && b[this.p] !== 62) { const v = hexVal(b[this.p++]); if (v < 0) continue; if (hi < 0) hi = v; else { out.push(hi * 16 + v); hi = -1; } }
      if (hi >= 0) out.push(hi * 16);
      this.p++;
      return Uint8Array.from(out);
    }
    if (c === 91) {
      this.p++;
      const a: Obj[] = [];
      for (;;) {
        this.skip();
        if (this.p >= b.length) return a;
        if (b[this.p] === 93) { this.p++; return a; }
        const v = this.next(refs, depth + 1);
        if (v === END) return a;
        a.push(v);
      }
    }
    if (DELIM[c]) { this.p++; return new Op(String.fromCharCode(c)); }
    const w = this.word();
    if (/^[+-]*\d*\.?\d*(?:-\d*)?$/.test(w) && /\d/.test(w)) {
      const n = Number(w) || parseFloat(w.replace(/^[+-]*(?=[+-])/, "")) || 0;
      if (refs && /^\d+$/.test(w)) {
        const back = this.p;
        this.skip();
        const g = this.word();
        if (/^\d{1,5}$/.test(g)) { this.skip(); if (b[this.p] === 82 && (this.p + 1 >= b.length || SPACE[b[this.p + 1]] || DELIM[b[this.p + 1]])) { this.p++; return new Ref(n, Number(g)); } }
        this.p = back;
      }
      return n;
    }
    return w === "true" ? true : w === "false" ? false : w === "null" ? null : new Op(w);
  }
  private text() {
    const { b } = this, out: number[] = [];
    let deep = 1;
    this.p++;
    while (this.p < b.length) {
      let c = b[this.p++];
      if (c === 40) deep++;
      else if (c === 41) { if (!--deep) break; }
      else if (c === 92) {
        c = b[this.p++];
        if (c >= 48 && c <= 55) { let v = c - 48; for (let i = 0; i < 2 && b[this.p] >= 48 && b[this.p] <= 55; i++) v = v * 8 + b[this.p++] - 48; out.push(v & 255); continue; }
        if (c === 13) { if (b[this.p] === 10) this.p++; continue; }
        if (c === 10) continue;
        const at = "nrtbf".indexOf(String.fromCharCode(c));
        out.push(at >= 0 ? [10, 13, 9, 8, 12][at] : c);
        continue;
      }
      out.push(c);
    }
    return Uint8Array.from(out);
  }
}

// ---------- Streams ----------
function inflate(data: Uint8Array, budget: { left: number }) {
  const parts: Uint8Array[] = [];
  let size = 0;
  const z = new Inflate({ chunkSize: 65536 });
  // Counted as it comes, so a small file cannot blow up in memory.
  (z as any).onData = (c: Uint8Array) => { size += c.length; if (size > budget.left) throw new PdfError("big", "Too big"); parts.push(c); };
  (z as any).onEnd = () => {};
  try { z.push(data, true); } catch (e) { if (e instanceof PdfError) throw e; }
  budget.left -= size;
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
function predictor(data: Uint8Array, parms: (k: string, d: number) => number) {
  const kind = parms("Predictor", 1);
  if (kind < 2) return data;
  const colors = parms("Colors", 1), bits = parms("BitsPerComponent", 8), cols = parms("Columns", 1);
  const bpp = Math.max(1, (colors * bits) >> 3), row = Math.ceil((colors * bits * cols) / 8);
  if (!(row > 0) || row > 1_000_000) return data;
  if (kind === 2) { const o = data.slice(); if (bits === 8) for (let r = 0; r + row <= o.length; r += row) for (let i = bpp; i < row; i++) o[r + i] += o[r + i - bpp]; return o; }
  const rows = Math.ceil(data.length / (row + 1)), out = new Uint8Array(rows * row);
  for (let r = 0; r < rows; r++) {
    const f = data[r * (row + 1)], src = r * (row + 1) + 1, at = r * row;
    for (let i = 0; i < row && src + i < data.length; i++) {
      const a = i >= bpp ? out[at + i - bpp] : 0, b = r ? out[at + i - row] : 0, c = r && i >= bpp ? out[at + i - row - bpp] : 0;
      let add = 0;
      if (f === 1) add = a; else if (f === 2) add = b; else if (f === 3) add = (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[at + i] = data[src + i] + add;
    }
  }
  return out;
}
function lzw(d: Uint8Array, early: number, max: number) {
  const out: number[] = [];
  let table: number[][] = [], size = 9, buf = 0, have = 0, last: number[] | null = null;
  const reset = () => { table = Array.from({ length: 258 }, (_, i) => (i < 256 ? [i] : [])); size = 9; last = null; };
  reset();
  for (const byte of d) {
    buf = ((buf << 8) | byte) >>> 0; have += 8;
    if (have < size) continue;
    have -= size;
    const code: number = (buf >>> have) & ((1 << size) - 1);
    buf &= (1 << have) - 1;
    if (code === 256) { reset(); continue; }
    if (code === 257) break;
    const hit: number[] | undefined = table[code], entry: number[] | null = hit || (last ? [...(last as number[]), (last as number[])[0]] : null);
    if (!entry) break;
    for (const x of entry) out.push(x);
    if (out.length > max) throw new PdfError("big", "Too big");
    if (last && table.length < 4096) table.push([...(last as number[]), entry[0]]);
    last = entry;
    size = table.length + early >= 2048 ? 12 : table.length + early >= 1024 ? 11 : table.length + early >= 512 ? 10 : 9;
  }
  return Uint8Array.from(out);
}
function ascii85(d: Uint8Array) {
  const out: number[] = [];
  let g: number[] = [];
  const flush = (n: number) => { let v = 0; for (let i = 0; i < 5; i++) v = v * 85 + (g[i] ?? 84); for (let i = 0; i < n; i++) out.push(Math.floor(v / 256 ** (3 - i)) & 255); g = []; };
  for (const c of d) { if (c === 126) break; if (c === 122 && !g.length) { out.push(0, 0, 0, 0); continue; } if (c < 33 || c > 117) continue; g.push(c - 33); if (g.length === 5) flush(4); }
  if (g.length > 1) flush(g.length - 1);
  return Uint8Array.from(out);
}

// ---------- The file ----------
type Spot = { at: number } | { inside: number; index: number };
class Doc {
  b: Uint8Array; key: Uint8Array | null = null; trailer: Dict = new Map();
  private spots = new Map<number, Spot>(); private cache = new Map<number, Obj>(); private busy = new Set<number>();
  private packs = new Map<number, Map<number, Obj>>();
  private streams: PdfCipher = "none"; private strings: PdfCipher = "none";
  budget = { left: MAX_OUT };
  constructor(b: Uint8Array) {
    this.b = b;
    try { this.tables(); if (!(this.get(this.trailer.get("Root")) instanceof Map)) throw 0; } catch (e) { if (e instanceof PdfError && e.code === "big") throw e; this.rebuild(); }
  }
  get(o: Obj | undefined): Obj {
    for (let i = 0; o instanceof Ref; i++) { if (i > 20) return null; o = this.object(o.num); }
    return o === undefined ? null : o;
  }
  dict(o: Obj | undefined): Dict { const v = this.get(o); return v instanceof Map ? v : v instanceof Stream ? v.dict : new Map(); }
  num(o: Obj | undefined, d: number) { const v = this.get(o); return typeof v === "number" ? v : d; }
  name(o: Obj | undefined) { const v = this.get(o); return v instanceof Name ? v.n : ""; }
  list(o: Obj | undefined): Obj[] { const v = this.get(o); return Array.isArray(v) ? v : []; }

  private object(num: number): Obj {
    if (this.cache.has(num)) return this.cache.get(num)!;
    const s = this.spots.get(num);
    if (!s || this.busy.has(num)) return null;
    this.busy.add(num);
    let v: Obj = null;
    try { v = "at" in s ? this.readAt(s.at, num) : this.pack(s.inside).get(num) ?? null; } catch (e) { if (e instanceof PdfError && e.code === "big") throw e; } finally { this.busy.delete(num); }
    this.cache.set(num, v);
    return v;
  }
  private readAt(at: number, want?: number): Obj {
    const lx = new Lexer(this.b, at);
    const num = lx.next(false), gen = lx.next(false), kw = lx.next(false);
    if (typeof num !== "number" || typeof gen !== "number" || !(kw instanceof Op) || kw.op !== "obj" || (want != null && num !== want)) throw new PdfError("broken", "Not where it should be");
    const v = lx.next();
    if (!(v instanceof Map)) return this.opened(v, num, gen);
    const save = lx.p;
    const after = lx.next(false);
    if (!(after instanceof Op) || after.op !== "stream") { lx.p = save; return this.opened(v, num, gen); }
    let p = lx.p;
    if (this.b[p] === 13) p++;
    if (this.b[p] === 10) p++;
    const length = this.num(v.get("Length"), -1);
    let end = p + length;
    const endsHere = (i: number) => { const l = new Lexer(this.b, i); l.skip(); return latin(this.b.subarray(l.p, l.p + 9)) === "endstream"; };
    if (length < 0 || end > this.b.length || !endsHere(end)) { end = find(this.b, "endstream", p); if (end < 0) end = this.b.length; else if (this.b[end - 1] === 10) end -= this.b[end - 2] === 13 ? 2 : 1; }
    return new Stream(this.opened(v, num, gen) as Dict, this.b.subarray(p, end), num, gen);
  }
  /** Strings inside a locked file are locked one by one. */
  private opened(v: Obj, num: number, gen: number, depth = 0): Obj {
    if (!this.key || this.strings === "none" || depth > 60) return v;
    if (v instanceof Uint8Array) return pdfOpen(this.key, this.strings, num, gen, v);
    if (Array.isArray(v)) return v.map((x) => this.opened(x, num, gen, depth + 1));
    if (v instanceof Map) return new Map([...v].map(([k, x]) => [k, this.opened(x, num, gen, depth + 1)]));
    return v;
  }
  private pack(num: number) {
    let m = this.packs.get(num);
    if (m) return m;
    m = new Map();
    this.packs.set(num, m);
    const s = this.object(num);
    if (!(s instanceof Stream)) return m;
    const d = this.data(s), n = this.num(s.dict.get("N"), 0), first = this.num(s.dict.get("First"), 0), lx = new Lexer(d);
    const heads: [number, number][] = [];
    for (let i = 0; i < Math.min(n, 100_000); i++) { const a = lx.next(false), o = lx.next(false); if (typeof a !== "number" || typeof o !== "number") break; heads.push([a, o]); }
    for (const [a, o] of heads) m.set(a, new Lexer(d, first + o).next());
    return m;
  }
  data(s: Stream): Uint8Array {
    let d = s.raw;
    const type = this.name(s.dict.get("Type"));
    const filters = (Array.isArray(this.get(s.dict.get("Filter"))) ? this.list(s.dict.get("Filter")) : [s.dict.get("Filter") ?? null]).map((f) => this.name(f)).filter(Boolean);
    const parms = Array.isArray(this.get(s.dict.get("DecodeParms"))) ? this.list(s.dict.get("DecodeParms")) : [s.dict.get("DecodeParms") ?? null];
    if (this.key && type !== "XRef" && !(filters[0] === "Crypt" && (this.name(this.dict(parms[0]).get("Name")) || "Identity") === "Identity")) d = pdfOpen(this.key, this.streams, s.num, s.gen, d);
    filters.forEach((f, i) => {
      const pd = this.dict(parms[i]), pn = (k: string, dflt: number) => this.num(pd.get(k), dflt);
      if (f === "FlateDecode" || f === "Fl") d = predictor(inflate(d, this.budget), pn);
      else if (f === "LZWDecode" || f === "LZW") d = predictor(lzw(d, pn("EarlyChange", 1), this.budget.left), pn);
      else if (f === "ASCII85Decode" || f === "A85") d = ascii85(d);
      else if (f === "ASCIIHexDecode" || f === "AHx") d = new Lexer(Uint8Array.from([60, ...d, 62])).next() as Uint8Array;
      else if (f !== "Crypt") throw new PdfError("broken", "Unknown packing");
    });
    return d;
  }

  private tables() {
    const tail = latin(this.b.subarray(Math.max(0, this.b.length - 2048)));
    const at = [...tail.matchAll(/startxref\s+(\d+)/g)].pop();
    if (!at) throw new PdfError("broken", "No table");
    // Some files carry a few bytes before %PDF, and count from there.
    const head = Math.max(0, find(this.b.subarray(0, 1024), "%PDF-", 0));
    const seen = new Set<number>(), todo = [Number(at[1])];
    while (todo.length) {
      const p = todo.shift()! + head;
      if (seen.has(p) || seen.size > 200) continue;
      seen.add(p);
      const lx = new Lexer(this.b, p);
      lx.skip();
      let d: Dict;
      if (latin(this.b.subarray(lx.p, lx.p + 4)) === "xref") {
        lx.p += 4;
        for (;;) {
          const a = lx.next(false);
          if (a instanceof Op) { if (a.op !== "trailer") throw new PdfError("broken", "Table"); break; }
          const n = lx.next(false);
          if (typeof a !== "number" || typeof n !== "number" || n > 1_000_000) throw new PdfError("broken", "Table");
          for (let i = 0; i < n; i++) { const off = lx.next(false), g = lx.next(false), k = lx.next(false); if (!(k instanceof Op) || typeof off !== "number" || typeof g !== "number") throw new PdfError("broken", "Table"); if (k.op === "n" && !this.spots.has(a + i)) this.spots.set(a + i, { at: off + head }); }
        }
        const t = lx.next();
        if (!(t instanceof Map)) throw new PdfError("broken", "Table");
        d = t;
        const x = d.get("XRefStm");
        if (typeof x === "number") todo.unshift(x);
      } else {
        const s = this.readAt(p);
        if (!(s instanceof Stream)) throw new PdfError("broken", "Table");
        d = s.dict;
        this.rows(s);
      }
      for (const [k, v] of d) if (!this.trailer.has(k)) this.trailer.set(k, v);
      const prev = d.get("Prev");
      if (typeof prev === "number") todo.push(prev);
    }
  }
  private rows(s: Stream) {
    const d = this.data(s), w = this.list(s.dict.get("W")).map((x) => this.num(x, 0)), size = this.num(s.dict.get("Size"), 0);
    if (w.length < 3 || w.some((x) => x < 0 || x > 8)) throw new PdfError("broken", "Table");
    const index = s.dict.has("Index") ? this.list(s.dict.get("Index")).map((x) => this.num(x, 0)) : [0, size];
    const step = w[0] + w[1] + w[2];
    let p = 0;
    for (let i = 0; i + 1 < index.length; i += 2) for (let n = 0; n < index[i + 1] && p + step <= d.length; n++, p += step) {
      const f = (from: number, len: number) => { let v = 0; for (let k = 0; k < len; k++) v = v * 256 + d[from + k]; return v; };
      const kind = w[0] ? f(p, w[0]) : 1, a = f(p + w[0], w[1]), c = f(p + w[0] + w[1], w[2]), num = index[i] + n;
      if (this.spots.has(num)) continue;
      if (kind === 1) this.spots.set(num, { at: a }); else if (kind === 2) this.spots.set(num, { inside: a, index: c });
    }
  }
  /** The table is missing or wrong: find every object by looking for it. */
  private rebuild() {
    this.spots.clear(); this.cache.clear(); this.packs.clear(); this.trailer = new Map();
    const { b } = this;
    for (let p = find(b, "obj", 0); p >= 0; p = find(b, "obj", p + 3)) {
      if (b[p - 1] === 100) continue; // endobj
      let i = p - 1;
      while (i > 0 && SPACE[b[i]]) i--;
      const g = i; while (i >= 0 && b[i] >= 48 && b[i] <= 57) i--;
      if (i === g || !SPACE[b[i]]) continue;
      while (i > 0 && SPACE[b[i]]) i--;
      const n = i; while (i >= 0 && b[i] >= 48 && b[i] <= 57) i--;
      if (i === n) continue;
      this.spots.set(Number(latin(b.subarray(i + 1, n + 1))), { at: i + 1 });
    }
    for (let p = find(b, "trailer", 0); p >= 0; p = find(b, "trailer", p + 7)) { const t = new Lexer(b, p + 7).next(); if (t instanceof Map) for (const [k, v] of t) this.trailer.set(k, v); }
    for (const [num] of [...this.spots]) {
      const v = this.object(num), type = this.name(this.dict(v).get("Type"));
      if (type === "XRef") for (const k of ["Root", "Encrypt", "ID"]) if (!this.trailer.has(k) && this.dict(v).has(k)) this.trailer.set(k, this.dict(v).get(k)!);
      if (type === "Catalog" && !this.trailer.has("Root")) this.trailer.set("Root", new Ref(num, 0));
    }
    this.again = true;
  }
  /** After a rebuild the packed objects are listed once the key is known. */
  private again = false;
  private unpackAll() {
    for (const [num, s] of [...this.spots]) if ("at" in s) { const v = this.object(num); if (v instanceof Stream && this.name(v.dict.get("Type")) === "ObjStm") { let i = 0; try { for (const [n] of this.pack(num)) if (!this.spots.has(n)) this.spots.set(n, { inside: num, index: i++ }); } catch (e) { if (e instanceof PdfError && e.code === "big") throw e; } } }
    if (!(this.get(this.trailer.get("Root")) instanceof Map)) for (const [num] of this.spots) if (this.name(this.dict(this.object(num)).get("Type")) === "Catalog") this.trailer.set("Root", new Ref(num, 0));
  }

  lock(): PdfLock | null {
    const e = this.get(this.trailer.get("Encrypt"));
    if (!(e instanceof Map)) return null;
    const bytes = (k: string) => { const v = this.get(e.get(k)); return v instanceof Uint8Array ? v : new Uint8Array(0); };
    const v = this.num(e.get("V"), 0), id = this.get(this.list(this.trailer.get("ID"))[0]);
    if (this.name(e.get("Filter")) !== "Standard" || ![1, 2, 4, 5].includes(v)) throw new PdfError("broken", "Unknown lock");
    let len = this.num(e.get("Length"), 40);
    if (v >= 4) {
      const cf = this.dict(e.get("CF"));
      const how = (k: string): PdfCipher => {
        const n = this.name(e.get(k)) || "Identity", f = this.dict(cf.get(n)), m = this.name(f.get("CFM"));
        if (n === "Identity" || m === "None") return "none";
        if (m === "AESV2") { len = 128; return "aes128"; }
        if (m === "AESV3") return "aes256";
        const l = this.num(f.get("Length"), 16); len = l > 32 ? l : l * 8;
        return "rc4";
      };
      this.lockedAs = [how("StmF"), how("StrF")];
    } else { if (v === 1) len = 40; this.lockedAs = ["rc4", "rc4"]; }
    return { v, r: this.num(e.get("R"), 2), o: bytes("O"), u: bytes("U"), oe: bytes("OE"), ue: bytes("UE"), p: this.num(e.get("P"), 0) | 0, bytes: Math.max(5, Math.min(16, len >> 3)), id: id instanceof Uint8Array ? id : new Uint8Array(0), meta: this.get(e.get("EncryptMetadata")) !== false };
  }
  private lockedAs: [PdfCipher, PdfCipher] = ["none", "none"];
  open(key: Uint8Array | null) {
    if (key) { const enc = this.trailer.get("Encrypt"); if (enc instanceof Ref) this.spots.delete(enc.num); this.key = key; [this.streams, this.strings] = this.lockedAs; this.cache.clear(); this.packs.clear(); }
    if (this.again) this.unpackAll();
  }
  pages() {
    const out: { page: Dict; res: Dict; box: number[]; turn: number }[] = [];
    const seen = new Set<Dict>();
    const walk = (o: Obj | undefined, res: Dict, box: number[], turn: number, depth: number) => {
      const d = this.get(o);
      if (!(d instanceof Map) || seen.has(d) || depth > 40 || out.length >= MAX_PAGES) return;
      seen.add(d);
      if (d.has("Resources")) res = this.dict(d.get("Resources"));
      if (d.has("MediaBox")) { const b = this.list(d.get("MediaBox")).map((x) => this.num(x, 0)); if (b.length === 4) box = b; }
      turn = this.num(d.get("Rotate"), turn);
      if (d.has("Kids")) for (const k of this.list(d.get("Kids"))) walk(k, res, box, turn, depth + 1);
      else out.push({ page: d, res, box, turn });
    };
    walk(this.dict(this.trailer.get("Root")).get("Pages"), new Map(), [0, 0, 612, 792], 0, 0);
    return out;
  }
}
function find(b: Uint8Array, word: string, from: number) {
  const w = Array.from(word, (c) => c.charCodeAt(0));
  outer: for (let i = b.indexOf(w[0], from); i >= 0; i = b.indexOf(w[0], i + 1)) { for (let k = 1; k < w.length; k++) if (b[i + k] !== w[k]) continue outer; return i; }
  return -1;
}

// ---------- Letters ----------
// Names of the marks statements use; letters are their own name, and "uni20B9" says what it is.
const GLYPHS: Record<string, string> = Object.fromEntries(("space: |exclam:!|quotedbl:\"|numbersign:#|dollar:$|percent:%|ampersand:&|quotesingle:'|parenleft:(|parenright:)|asterisk:*|plus:+|comma:,|hyphen:-|minus:-|period:.|slash:/|zero:0|one:1|two:2|three:3|four:4|five:5|six:6|seven:7|eight:8|nine:9|colon::|semicolon:;|less:<|equal:=|greater:>|question:?|at:@|bracketleft:[|backslash:\\|bracketright:]|asciicircum:^|underscore:_|grave:`|braceleft:{|braceright:}|asciitilde:~|" +
  "quoteleft:\u2018|quoteright:\u2019|quotedblleft:\u201c|quotedblright:\u201d|bullet:\u2022|endash:\u2013|emdash:\u2014|ellipsis:\u2026|rupee:\u20b9|Euro:\u20ac|sterling:\u00a3|yen:\u00a5|cent:\u00a2|section:\u00a7|copyright:\u00a9|registered:\u00ae|trademark:\u2122|degree:\u00b0|multiply:\u00d7|divide:\u00f7|periodcentered:\u00b7|fi:fi|fl:fl|ff:ff|ffi:ffi|ffl:ffl|nbspace:\u00a0|eacute:\u00e9").split("|").map((x) => { const i = x.indexOf(":", 1); return [x.slice(0, i), x.slice(i + 1)]; }));
const glyph = (n: string): string | undefined => {
  const base = n.split(".")[0];
  if (GLYPHS[base] != null) return GLYPHS[base];
  if (/^[A-Za-z]$/.test(base)) return base;
  const u = base.match(/^uni([0-9A-Fa-f]{4})/) || base.match(/^u([0-9A-Fa-f]{4,6})$/);
  return u ? String.fromCodePoint(Math.min(0x10ffff, parseInt(u[1], 16))) : undefined;
};
const HIGH = "\u20ac\0\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\0\u017d\0\0\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\0\u017e\u0178";
const winAnsi = (c: number) => (c >= 128 && c < 160 ? (HIGH[c - 128] === "\0" ? undefined : HIGH[c - 128]) : c >= 32 ? String.fromCharCode(c) : undefined);
const STANDARD: Record<number, string> = { 39: "\u2019", 96: "\u2018", 161: "\u00a1", 162: "\u00a2", 163: "\u00a3", 165: "\u00a5", 167: "\u00a7", 169: "'", 170: "\u201c", 174: "fi", 175: "fl", 177: "\u2013", 180: "\u00b7", 183: "\u2022", 185: "\u201d", 188: "\u2026", 208: "\u2014" };
const standard = (c: number) => STANDARD[c] ?? (c >= 32 && c < 127 ? String.fromCharCode(c) : undefined);
// Widths of the fonts every reader has, for files that leave them out (characters 32 to 126, thousandths of the size).
const pack = (s: string) => s.split(" ").flatMap((x) => { const [n, r] = x.split("*").map(Number); return Array(r || 1).fill(n) as number[]; });
const HELV = pack("278*2 355 556*2 889 667 191 333*2 389 584 278 333 278*2 556*10 278*2 584*3 556 1015 667*2 722*2 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667*2 611 278*3 469 556 333 556*2 500 556*2 278 556*2 222*2 500 222 833 556*4 333 500 278 556 500 722 500*3 334 260 334 584");
const HELVB = pack("278 333 474 556*2 889 722 238 333*2 389 584 278 333 278*2 556*10 333*2 584*3 611 975 722*4 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667*2 611 333 278 333 584 556 333 556 611 556 611 556 333 611*2 278*2 556 278 889 611*4 389 556 333 611 556 778 556*2 500 389 280 389 584");
const TIMES = pack("250 333 408 500*2 833 778 180 333*2 500 564 250 333 250 278 500*10 278*2 564*3 444 921 722 667*2 722 611 556 722*2 333 389 722 611 889 722*2 556 722 667 556 611 722*2 944 722*2 611 333 278 333 469 500 333 444 500 444 500 444 333 500*2 278*2 500 278 778 500*4 333 389 278 500*2 722 500*2 444 480 200 480 541");
const TIMESB = pack("250 333 555 500*2 1000 833 278 333*2 500 570 250 333 250 278 500*10 333*2 570*3 500 930 722 667 722*2 667 611 778*2 389 500 778 667 944 722 778 611 778 722 556 667 722*2 1000 722*2 667 333 278 333 581 500 333 500 556 444 556 444 333 500 556 278 333 556 278 833 556 500 556*2 444 389 333 556 500 722 500*2 444 394 220 394 520");
function builtIn(name: string): { w: number[]; descent: number } | null {
  const n = name.replace(/^[A-Z]{6}\+/, "");
  if (/^(Helvetica|Arial)([-,]?(Bold|Oblique|BoldOblique|Italic|BoldItalic|Regular)|MT|-BoldMT|-ItalicMT)?$/.test(n)) return { w: /Bold/.test(n) ? HELVB : HELV, descent: -207 };
  if (/^Times(NewRoman|New Roman)?(PS)?(MT)?([-,]?(Roman|Bold|Italic|BoldItalic)(MT)?)?$/.test(n)) return { w: /Bold/.test(n) ? TIMESB : TIMES, descent: -217 };
  if (/^Courier/.test(n)) return { w: Array(95).fill(600), descent: -194 };
  return null;
}

type Font = { name: string; wide: boolean; up: number; descent: number; text: (code: number) => string; width: (code: number) => number; codes: (s: Uint8Array) => number[] };
const utf16 = (b: Uint8Array) => { let s = ""; for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b[i] * 256 + b[i + 1]); return b.length === 1 ? String.fromCharCode(b[0]) : s; };
const code = (b: Uint8Array) => b.reduce((n, x) => n * 256 + x, 0);
/** A ToUnicode table: which character each code stands for. */
function toUnicode(d: Uint8Array) {
  const m = new Map<number, string>(), lx = new Lexer(d);
  let bag: Obj[] = [];
  for (let i = 0; i < 500_000; i++) {
    const o = lx.next(false);
    if (o === END) break;
    if (!(o instanceof Op)) { bag.push(o); continue; }
    if (/^begin/.test(o.op)) { bag = []; continue; }
    if (o.op === "endbfchar") for (let k = 0; k + 1 < bag.length; k += 2) { const a = bag[k], b = bag[k + 1]; if (a instanceof Uint8Array) m.set(code(a), b instanceof Uint8Array ? utf16(b) : b instanceof Name ? glyph(b.n) ?? "" : ""); }
    if (o.op === "endbfrange") for (let k = 0; k + 2 < bag.length; k += 3) {
      const a = bag[k], z = bag[k + 1], to = bag[k + 2];
      if (!(a instanceof Uint8Array) || !(z instanceof Uint8Array)) continue;
      const from = code(a), last = Math.min(code(z), from + 65535);
      if (Array.isArray(to)) to.forEach((x, n) => { if (x instanceof Uint8Array && from + n <= last) m.set(from + n, utf16(x)); });
      else if (to instanceof Uint8Array) { const s = utf16(to), head = s.slice(0, -1), end = s.charCodeAt(s.length - 1); for (let c = from; c <= last; c++) m.set(c, head + String.fromCharCode(end + c - from)); }
    }
    bag = [];
  }
  return m;
}

function loadFont(doc: Doc, f: Dict): Font {
  const sub = doc.name(f.get("Subtype")), tu = doc.get(f.get("ToUnicode"));
  const map = tu instanceof Stream ? toUnicode(doc.data(tu)) : null;
  const base = doc.name(f.get("BaseFont")) || "unknown";
  if (sub === "Type0") {
    const kid = doc.dict(doc.list(f.get("DescendantFonts"))[0]), fd = doc.dict(kid.get("FontDescriptor")), dw = doc.num(kid.get("DW"), 1000), w = new Map<number, number>();
    const a = doc.list(kid.get("W"));
    for (let i = 0; i < a.length;) {
      const c = doc.num(a[i], 0), x = doc.get(a[i + 1]);
      if (Array.isArray(x)) { x.forEach((v, n) => w.set(c + n, doc.num(v, dw))); i += 2; }
      else { const z = Math.min(doc.num(x, 0), c + 65535), v = doc.num(a[i + 2], dw); for (let n = c; n <= z; n++) w.set(n, v); i += 3; }
    }
    return { name: doc.name(fd.get("FontName")) || base, wide: true, up: 0.001, descent: -Math.abs(doc.num(fd.get("Descent"), 0)), text: (c) => map?.get(c) ?? `(cid:${c})`, width: (c) => w.get(c) ?? dw,
      codes: (s) => { const out: number[] = []; for (let i = 0; i + 1 < s.length; i += 2) out.push(s[i] * 256 + s[i + 1]); return out; } };
  }
  const fd = doc.dict(f.get("FontDescriptor")), enc = doc.get(f.get("Encoding")), own = new Map<number, string | undefined>();
  let table = sub === "TrueType" ? winAnsi : standard;
  const pick = (n: string) => { if (n === "WinAnsiEncoding" || n === "MacRomanEncoding" || n === "PDFDocEncoding") table = winAnsi; else if (n === "StandardEncoding") table = standard; };
  if (enc instanceof Name) pick(enc.n);
  else if (enc instanceof Map) {
    pick(doc.name(enc.get("BaseEncoding")));
    let c = 0;
    for (const x of doc.list(enc.get("Differences"))) { const v = doc.get(x); if (typeof v === "number") c = v; else if (v instanceof Name) own.set(c++, glyph(v.n)); }
  }
  const first = doc.num(f.get("FirstChar"), 0), widths = f.has("Widths") ? doc.list(f.get("Widths")).map((x) => doc.num(x, 0)) : null;
  const std = widths ? null : builtIn(base), missing = doc.num(fd.get("MissingWidth"), 0);
  // A Type3 font counts in its own units.
  const fm = doc.list(f.get("FontMatrix")).map((x) => doc.num(x, 0)), up = sub === "Type3" && fm[0] ? Math.abs(fm[0]) : 0.001;
  return { name: doc.name(fd.get("FontName")) || base, wide: false, up, descent: std ? std.descent : -Math.abs(doc.num(fd.get("Descent"), sub === "Type3" ? doc.num(doc.list(f.get("FontBBox"))[1], 0) : 0)),
    text: (c) => map?.get(c) ?? (own.has(c) ? own.get(c) : table(c)) ?? `(cid:${c})`, width: (c) => (widths ? widths[c - first] ?? missing : std?.w[c - 32] ?? missing), codes: (s) => Array.from(s) };
}

// ---------- A page's text ----------
export type Glyph = { text: string; x0: number; x1: number; top: number; bottom: number; font: string; size: number };
type M = [number, number, number, number, number, number];
const mul = (m: M, n: M): M => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];

function pageGlyphs(doc: Doc, pg: ReturnType<Doc["pages"]>[number]): Glyph[] {
  const [bx0, by0, bx1, by1] = [Math.min(pg.box[0], pg.box[2]), Math.min(pg.box[1], pg.box[3]), Math.max(pg.box[0], pg.box[2]), Math.max(pg.box[1], pg.box[3])];
  const turn = ((pg.turn % 360) + 360) % 360, w = bx1 - bx0, h = by1 - by0, H = turn === 90 || turn === 270 ? w : h;
  const base: M = turn === 90 ? [0, -1, 1, 0, -by0, bx1] : turn === 180 ? [-1, 0, 0, -1, bx1, by1] : turn === 270 ? [0, 1, -1, 0, by1, -bx0] : [1, 0, 0, 1, -bx0, -by0];
  const out: Glyph[] = [], fonts = new Map<Obj, Font>();
  let forms = 0;
  const run = (data: Uint8Array, res: Dict, ctm0: M, depth: number) => {
    const lx = new Lexer(data), saved: any[] = [];
    let s = { ctm: ctm0, font: null as Font | null, size: 0, cs: 0, ws: 0, tz: 1, lead: 0, rise: 0 };
    let tm: M = [1, 0, 0, 1, 0, 0], lm: M = tm, a: Obj[] = [];
    const n = (i: number) => { const v = a[i]; return typeof v === "number" ? v : 0; };
    const nl = (x: number, y: number) => { lm = mul([1, 0, 0, 1, x, y], lm); tm = lm; };
    const show = (str: Obj | undefined) => {
      const f = s.font;
      if (!(str instanceof Uint8Array) || !f) return;
      for (const c of f.codes(str)) {
        const adv = f.width(c) * f.up * s.size * s.tz, m = mul(tm, s.ctm);
        // Letters lying on their side (margin notes) are left out: they would only break up the lines.
        if (m[0] * m[3] * s.tz > 0 && m[1] * m[2] <= 0 && Math.abs(m[1]) <= Math.abs(m[0])) {
          const lo = f.descent * f.up * s.size + s.rise, hi = lo + s.size;
          const xs = [0, adv].flatMap((x) => [lo, hi].map((y) => m[0] * x + m[2] * y + m[4])), ys = [0, adv].flatMap((x) => [lo, hi].map((y) => m[1] * x + m[3] * y + m[5]));
          const top = H - Math.max(...ys), bottom = H - Math.min(...ys);
          out.push({ text: f.text(c), x0: Math.min(...xs), x1: Math.max(...xs), top, bottom, font: f.name, size: bottom - top });
          if (out.length > MAX_GLYPHS) throw new PdfError("big", "Too big");
        }
        tm = mul([1, 0, 0, 1, adv + (s.cs + (c === 32 && !f.wide ? s.ws : 0)) * s.tz, 0], tm);
      }
    };
    for (;;) {
      const o = lx.next(false);
      if (o === END) break;
      if (!(o instanceof Op)) { a.push(o); if (a.length > 2000) a.shift(); continue; }
      switch (o.op) {
        case "q": if (saved.length < 500) saved.push({ ...s }); break;
        case "Q": s = saved.pop() || s; break;
        case "cm": s.ctm = mul([n(0), n(1), n(2), n(3), n(4), n(5)], s.ctm); break;
        case "BT": tm = lm = [1, 0, 0, 1, 0, 0]; break;
        case "Tf": {
          const ref = a[0] instanceof Name ? doc.dict(res.get("Font")).get(a[0].n) : undefined, fd = doc.get(ref);
          s.size = n(1); s.font = null;
          if (fd instanceof Map) { let f = fonts.get(fd); if (!f) { try { f = loadFont(doc, fd); } catch (e) { if (e instanceof PdfError && e.code === "big") throw e; } if (f) fonts.set(fd, f); } s.font = f || null; }
          break;
        }
        case "Tc": s.cs = n(0); break;
        case "Tw": s.ws = n(0); break;
        case "Tz": s.tz = n(0) / 100; break;
        case "TL": s.lead = n(0); break;
        case "Ts": s.rise = n(0); break;
        case "Td": nl(n(0), n(1)); break;
        case "TD": s.lead = -n(1); nl(n(0), n(1)); break;
        case "Tm": lm = tm = [n(0), n(1), n(2), n(3), n(4), n(5)]; break;
        case "T*": nl(0, -s.lead); break;
        case "Tj": show(a[a.length - 1]); break;
        case "'": nl(0, -s.lead); show(a[a.length - 1]); break;
        case '"': s.ws = n(0); s.cs = n(1); nl(0, -s.lead); show(a[2]); break;
        case "TJ": { const list = a[a.length - 1]; if (Array.isArray(list)) for (const x of list) { if (typeof x === "number") tm = mul([1, 0, 0, 1, (-x / 1000) * s.size * s.tz, 0], tm); else show(x); } break; }
        case "Do": {
          const x = a[0] instanceof Name ? doc.get(doc.dict(res.get("XObject")).get(a[0].n)) : null;
          if (!(x instanceof Stream) || doc.name(x.dict.get("Subtype")) !== "Form" || depth > 12 || ++forms > 2000) break;
          const mt = doc.list(x.dict.get("Matrix")).map((v) => doc.num(v, 0));
          run(doc.data(x), x.dict.has("Resources") ? doc.dict(x.dict.get("Resources")) : res, mt.length === 6 ? mul(mt as M, s.ctm) : s.ctm, depth + 1);
          break;
        }
        case "BI": { // a small picture written into the page: skip to its end
          for (let p = find(data, "EI", lx.p); ; p = find(data, "EI", p + 2)) { if (p < 0) { lx.p = data.length; break; } if (SPACE[data[p - 1]] && (p + 2 >= data.length || SPACE[data[p + 2]])) { lx.p = p + 2; break; } }
          break;
        }
      }
      a = [];
    }
  };
  const c = doc.get(pg.page.get("Contents")), parts = (Array.isArray(c) ? c.map((x) => doc.get(x)) : [c]).filter((x): x is Stream => x instanceof Stream).map((x) => doc.data(x));
  const all = new Uint8Array(parts.reduce((k, p) => k + p.length + 1, 0));
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; all[at++] = 32; }
  run(all, pg.res, base, 0);
  return out;
}

// ---------- Letters into lines ----------
/** Groups in order of `key`: a gap wider than `tol` starts a new one. Inside a group the first order stays. */
function cluster<X>(list: X[], key: (x: X) => number, tol: number): X[][] {
  const at = list.map((x, i) => ({ x, i, k: key(x) })).sort((a, b) => a.k - b.k || a.i - b.i), out: { x: X; i: number }[][] = [];
  let last = NaN;
  for (const e of at) { if (out.length && e.k <= last + tol) out[out.length - 1].push(e); else out.push([e]); last = e.k; }
  return out.map((g) => g.sort((a, b) => a.i - b.i).map((e) => e.x));
}
/** The same letter printed twice on one spot (how some banks make bold) counts once. */
export function once(g: Glyph[]) {
  const seen = new Map<string, Glyph[]>();
  return g.filter((c) => { const k = `${c.text}|${c.font}|${c.size.toFixed(2)}`, had = seen.get(k); if (had?.some((d) => Math.abs(d.top - c.top) <= 1 && Math.abs(d.x0 - c.x0) <= 1)) return false; if (had) had.push(c); else seen.set(k, [c]); return true; });
}
export function linesFrom(glyphs: Glyph[]): string[] {
  const words: { text: string; top: number }[] = [];
  for (const row of cluster(glyphs, (c) => c.top, 3)) {
    let cur: Glyph[] = [];
    const flush = () => { if (cur.length) words.push({ text: cur.map((c) => c.text).join(""), top: Math.min(...cur.map((c) => c.top)) }); cur = []; };
    for (const c of row.map((x, i) => ({ x, i })).sort((a, b) => a.x.x0 - b.x.x0 || a.i - b.i).map((e) => e.x)) {
      if (!c.text.trim()) { flush(); continue; }
      const p = cur[cur.length - 1];
      if (p && (c.x0 < p.x0 || c.x0 > p.x1 + 3 || Math.abs(c.top - p.top) > 3)) flush();
      cur.push(c);
    }
    flush();
  }
  return cluster(words, (w) => w.top, 3).map((l) => l.map((w) => w.text).join(" "));
}

// ---------- What the app uses ----------
export type PdfFile = { locked: boolean; /** True when this password opens it. */ unlock(password: string): boolean; /** Every page's letters, once it is open. `see` may change them before they become lines. */ lines(see?: (g: Glyph[]) => Glyph[]): string[] };
export function openPdf(bytes: Uint8Array): PdfFile {
  if (bytes.length > MAX_PDF) throw new PdfError("big", "That file is too big.");
  if (find(bytes.subarray(0, 1024), "%PDF-", 0) < 0) throw new PdfError("broken", "That is not a PDF.");
  const doc = new Doc(bytes), lock = doc.lock();
  let open = !lock;
  if (!lock) doc.open(null);
  return {
    locked: !!lock,
    unlock(password) { if (open) return true; const k = pdfKey(lock!, password); if (k) { doc.open(k); open = true; } return open; },
    lines(see = (g) => g) {
      if (!open) throw new PdfError("locked", "This statement is locked.");
      const out = doc.pages().flatMap((p) => linesFrom(see(once(pageGlyphs(doc, p)))));
      if (!out.length) throw new PdfError("empty", "There is no text in that PDF.");
      return out;
    },
  };
}
