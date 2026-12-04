// A small Markdown reader for AI replies: headings, bullet and numbered lists, code blocks, quotes,
// and inline bold, italic and code. Enough for chat answers; pure so it is tested.
export type Inline = { text: string; b?: boolean; i?: boolean; code?: boolean };
export type MdBlock =
  | { k: "h"; level: number; parts: Inline[] }
  | { k: "p"; parts: Inline[] }
  | { k: "li"; ordered: boolean; n: number; depth: number; parts: Inline[] }
  | { k: "code"; lang: string; text: string }
  | { k: "quote"; parts: Inline[] }
  | { k: "hr" };

export function inline(s: string): Inline[] {
  const out: Inline[] = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ text: s.slice(last, m.index) });
    const t = m[0];
    if (t.startsWith("`")) out.push({ text: t.slice(1, -1), code: true });
    else if (t.startsWith("**") || t.startsWith("__")) out.push({ text: t.slice(2, -2), b: true });
    else out.push({ text: t.slice(1, -1), i: true });
    last = m.index + t.length;
  }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out.length ? out : [{ text: "" }];
}

export function parseMd(src: string): MdBlock[] {
  const lines = src.replace(/\r/g, "").split("\n");
  const out: MdBlock[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) { out.push({ k: "p", parts: inline(para.join(" ")) }); para = []; } };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const fence = /^\s*```(\w*)/.exec(l);
    if (fence) {
      flush();
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i++]);
      out.push({ k: "code", lang: fence[1] || "", text: body.join("\n") });
      continue;
    }
    if (!l.trim()) { flush(); continue; }
    const h = /^(#{1,4})\s+(.*)$/.exec(l);
    if (h) { flush(); out.push({ k: "h", level: h[1].length, parts: inline(h[2]) }); continue; }
    if (/^\s*([-*_])\1{2,}\s*$/.test(l)) { flush(); out.push({ k: "hr" }); continue; }
    const li = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/.exec(l);
    if (li) {
      flush();
      const ordered = /\d/.test(li[2]);
      out.push({ k: "li", ordered, n: ordered ? parseInt(li[2], 10) : 0, depth: Math.min(2, Math.floor(li[1].length / 2)), parts: inline(li[3]) });
      continue;
    }
    const q = /^>\s?(.*)$/.exec(l);
    if (q) { flush(); out.push({ k: "quote", parts: inline(q[1]) }); continue; }
    para.push(l.trim());
  }
  flush();
  return out;
}

/** Plain text (for copying or saving as a note). */
export const plain = (src: string) => src.replace(/\*\*|__|`/g, "").replace(/^#{1,4}\s+/gm, "");
