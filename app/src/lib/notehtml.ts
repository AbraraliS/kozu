// A note as one printable page (PDF): formatting, lists, tables, photos and drawings. Pure, so it is tested. Every
// piece of the note is escaped; pictures are only data: addresses from the vault.
import { parseTable } from "./noteai";
import { MARK_CODES, markRuns, numbering, type Block, type MarkCode } from "./notes";

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const TAG: Record<MarkCode, string> = { b: "b", i: "i", u: "u", s: "s", h: "mark" };
const rich = (b: Block) => markRuns(b).map((r) => {
  const on = MARK_CODES.filter((c) => r.marks.includes(c));
  return on.map((c) => `<${TAG[c]}>`).join("") + esc(r.s).replace(/\n/g, "<br>") + [...on].reverse().map((c) => `</${TAG[c]}>`).join("");
}).join("");

export function noteHtml(n: { title: string; blocks: Block[] }, pictures: Record<string, string | null | undefined>, note = "") {
  const nums = numbering(n.blocks);
  const body = n.blocks.map((b, i) => {
    const pad = b.ind ? ` style="margin-left:${Math.min(4, b.ind) * 22}px"` : "";
    const row = (mark: string, cls = "") => `<div class="r ${cls}"${pad}><span>${mark}</span><p>${rich(b)}</p></div>`;
    if (b.au) return `<div class="r"${pad}><span>♪</span><p>${esc(b.text || "Voice note")}</p></div>`;
    switch (b.k) {
      case "h": return `<h${(b.lv || 1) + 1}>${rich(b)}</h${(b.lv || 1) + 1}>`;
      case "c": return row(b.done ? "☑" : "☐", b.done ? "done" : "");
      case "b": return row("•");
      case "n": return row(`${nums[i]}.`);
      case "tg": return row("▾");
      case "q": return `<blockquote${pad}>${rich(b)}</blockquote>`;
      case "co": return `<div class="co"${pad}>${rich(b)}</div>`;
      case "cd": return `<pre>${esc(b.text)}</pre>`;
      case "hr": return "<hr>";
      case "tb": return `<table>${parseTable(b.text).map((r, k) => `<tr>${r.map((c) => (k ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`)).join("")}</tr>`).join("")}</table>`;
      case "p": { const u = pictures[b.text]; return u && /^data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+$/.test(u) ? `<img src="${u}" style="width:${Math.max(25, Math.min(100, b.w || 100))}%">` : ""; }
      default: return b.text ? `<p${pad}>${rich(b)}</p>` : "<p>&nbsp;</p>";
    }
  }).join("\n");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(n.title || "Note")}</title><style>
@page{margin:18mm 16mm}body{font:14px/1.55 Roboto,"Noto Sans Devanagari","Noto Sans Gujarati",sans-serif;color:#1d1d1f}
h1{font-size:26px;margin:0 0 14px}h2{font-size:21px}h3{font-size:18px}h4{font-size:15px}h2,h3,h4{margin:16px 0 6px;break-after:avoid}p{margin:4px 0;overflow-wrap:anywhere}
.r{display:flex;gap:8px;margin:3px 0}.r>span{min-width:18px;text-align:center}.r>p{margin:0;flex:1}.done>p{color:#777;text-decoration:line-through}
blockquote{margin:6px 0;padding:2px 0 2px 12px;border-left:3px solid #3291ff;color:#555}.co,pre{margin:8px 0;padding:10px 12px;border-radius:10px;background:#f2f3f5;white-space:pre-wrap}
table{border-collapse:collapse;margin:8px 0}td,th{border:1px solid #ccc;padding:6px 9px;text-align:left}th{background:#f2f3f5}img{display:block;margin:8px 0;border-radius:8px;break-inside:avoid}mark{background:#ffe58a}footer{margin-top:24px;color:#888;font-size:11px}
</style></head><body>${n.title ? `<h1>${esc(n.title)}</h1>` : ""}${body}${note ? `<footer>${esc(note)}</footer>` : ""}</body></html>`;
}
