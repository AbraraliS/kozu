// AI writing tools for notes (pure, tested): prompts, and Markdown <-> note blocks, tables included.
import type { Block } from "./notes";

export type NoteTool = { id: string; label: string; icon: string; ask: string; group: "fix" | "shape" | "make" | "lang" };

export const NOTE_TOOLS: NoteTool[] = [
  { id: "proof", label: "Proofread", icon: "checkCircle", group: "fix", ask: "Fix spelling, grammar and punctuation only. Keep the words, meaning, language and layout." },
  { id: "clear", label: "Make it clearer", icon: "edit", group: "fix", ask: "Rewrite so it reads clearly and simply. Keep every fact and the language." },
  { id: "friendly", label: "Friendly", icon: "heart", group: "fix", ask: "Rewrite in a warm, friendly tone. Keep every fact and the language." },
  { id: "pro", label: "Professional", icon: "badge", group: "fix", ask: "Rewrite in a polite, professional tone. Keep every fact and the language." },
  { id: "short", label: "Shorter", icon: "out", group: "fix", ask: "Make it about half as long. Keep the important facts, numbers and names." },
  { id: "long", label: "Longer", icon: "in", group: "fix", ask: "Expand it with useful detail and smoother sentences. Do not invent facts, numbers or names." },
  { id: "format", label: "Format nicely", icon: "heading", group: "shape", ask: "Organise it with short headings, bullet points and to-dos where they fit. Keep all the content and the language." },
  { id: "table", label: "Make a table", icon: "count", group: "shape", ask: "Put the information into one or more Markdown tables with clear column names (amounts in their own column). Keep text that does not fit a table as short lines." },
  { id: "points", label: "Key points", icon: "bullets", group: "shape", ask: "Write the key points as a short bullet list. Same language." },
  { id: "todo", label: "Checklist", icon: "checklist", group: "shape", ask: "Turn it into a checklist of clear to-dos (- [ ] item). Same language." },
  { id: "sum", label: "Summary", icon: "ask", group: "make", ask: "Write a 2-4 line summary under the heading '# Summary', then the original note unchanged." },
  { id: "more", label: "Continue writing", icon: "send", group: "make", ask: "Keep the note as it is and continue it naturally with a few more lines in the same style and language." },
  { id: "title", label: "Suggest a title", icon: "tag", group: "make", ask: "Reply with only a short title (max 6 words) for this note, nothing else." },
  { id: "labels", label: "Suggest labels", icon: "tag", group: "make", ask: "Reply with only 1 to 4 short labels for this note, separated by commas, in lower case, nothing else." },
  { id: "en", label: "English", icon: "globe", group: "lang", ask: "Translate it to simple English. Keep the layout." },
  { id: "hi", label: "Hindi", icon: "globe", group: "lang", ask: "Translate it to simple Hindi (Devanagari). Keep the layout, names and numbers." },
  { id: "gu", label: "Gujarati", icon: "globe", group: "lang", ask: "Translate it to simple Gujarati script. Keep the layout, names and numbers." },
];

/** Words read from the note's scans, for "Tidy the scan". */
export const scanText = (blocks: Block[]) => blocks.map((b) => (b.k === "p" ? b.ocr?.trim() || "" : "")).filter(Boolean).join("\n\n");
export const TIDY_SCAN = "This text was read from a scanned page and has reading mistakes and broken lines. Write it as a clean note: fix obvious misreadings, join broken lines, keep every number, name and date exactly, and add headings, bullets or a table only where the page had them.";
export const TIDY_VOICE = "This was spoken aloud. Write it as a clean note: drop filler words and repeats, fix sentences, make to-dos of things to do. Keep every fact, number and name, and the language and script that was spoken.";
export function readLabels(s: string) {
  return [...new Set(s.split(/[,\n]/).map((x) => x.replace(/^[\s#*•-]+|[\s"'.]+$/g, "").trim().toLowerCase()).filter((x) => x && x.length <= 24))].slice(0, 4);
}

export const NOTE_SYSTEM =
  "You edit personal notes. Reply with ONLY the edited note in Markdown: '# ' for headings, '- ' for bullets, " +
  "'- [ ] ' for to-dos, '- [x] ' for done to-dos, '| a | b |' tables with a '|---|---|' line under the header. " +
  "No preamble, no explanation, no code fences.";

export function toolPrompt(ask: string, md: string) {
  return `${ask}\n\nNote:\n${md}`;
}

/** Note blocks as Markdown for the AI (photos left out). */
export function blocksToMd(blocks: Block[], title = "") {
  const out: string[] = title ? [`# ${title}`] : [];
  for (const b of blocks) {
    if (b.k === "p") continue;
    if (b.k === "h") out.push(`# ${b.text}`);
    else if (b.k === "b") out.push(`- ${b.text}`);
    else if (b.k === "c") out.push(`- [${b.done ? "x" : " "}] ${b.text}`);
    else out.push(b.text);
  }
  return out.join("\n");
}

const isRow = (l: string) => /^\s*\|.*\|\s*$/.test(l);
const isRule = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);

/** A Markdown table's cells, without the |---| line. */
export function parseTable(text: string): string[][] {
  return text
    .split("\n")
    .filter((l) => isRow(l) && !isRule(l))
    .map((l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim().replace(/\*\*/g, "")));
}

/** The AI's Markdown back into note blocks; tables become one "tb" block each. */
export function mdToBlocks(md: string): Block[] {
  const lines = md.replace(/^```[a-z]*\n?|```$/gm, "").replace(/\r/g, "").split("\n");
  const out: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (isRow(l)) {
      const rows = [l];
      while (i + 1 < lines.length && (isRow(lines[i + 1]) || isRule(lines[i + 1]))) rows.push(lines[++i]);
      out.push({ k: "tb", text: rows.join("\n") });
      continue;
    }
    const s = l.trim();
    if (!s) continue;
    let m: RegExpMatchArray | null;
    if ((m = s.match(/^#{1,6}\s+(.*)$/))) out.push({ k: "h", text: strip(m[1]) });
    else if ((m = s.match(/^[-*]\s+\[( |x|X)\]\s+(.*)$/))) out.push({ k: "c", text: strip(m[2]), done: m[1].toLowerCase() === "x" });
    else if ((m = s.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/))) out.push({ k: "b", text: strip(m[1]) });
    else out.push({ k: "t", text: strip(s) });
  }
  return out;
}
const strip = (s: string) => s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/__(.+?)__/g, "$1").trim();

/** A table back to Markdown after a cell was edited. */
export function tableToMd(rows: string[][]) {
  if (!rows.length) return "";
  const n = Math.max(...rows.map((r) => r.length));
  const line = (r: string[]) => `| ${Array.from({ length: n }, (_, i) => (r[i] || "").replace(/\|/g, "/")).join(" | ")} |`;
  return [line(rows[0]), `|${" --- |".repeat(n)}`, ...rows.slice(1).map(line)].join("\n");
}
