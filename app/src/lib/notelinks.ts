// Which other notes belong with this one: worked out on the phone (pure, tested), so no other note is sent anywhere.
import { linksIn, type Block } from "./notes";

type N = { id: string; title: string; blocks: Block[]; archived?: boolean; locked?: boolean; tpl?: boolean; labels?: string[] };
const COMMON = new Set("the and for with this that from have was were are you your not but all can will has had our his her its what when then they them there here into about note notes hai hain nahi aur kya tha thi the ka ki ke ko se me mein".split(" "));
const words = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{M}\p{N}]{3,}/gu) || []).filter((w) => !COMMON.has(w) && !/^\d+$/.test(w)));
const textOf = (n: Pick<N, "title" | "blocks">) => `${n.title} ${n.blocks.filter((b) => b.k !== "p").map((b) => b.text).join(" ")}`;

/** Titles worth linking, best first: named in the text, or sharing words that few other notes use. */
export function suggestLinks(note: Pick<N, "title" | "blocks" | "labels"> & { id?: string }, all: N[], max = 6): string[] {
  const have = new Set([...linksIn(note.blocks), note.title].map((s) => s.trim().toLowerCase()));
  const others = all.filter((n) => n.id !== note.id && !n.archived && !n.locked && !n.tpl && n.title?.trim() && !/[[\]]/.test(n.title) && !have.has(n.title.trim().toLowerCase()));
  const text = ` ${textOf(note).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")} `;
  const mine = words(text);
  if (!mine.size) return [];
  const sets = others.map((n) => words(textOf(n)));
  const seen = new Map<string, number>();
  for (const s of sets) for (const w of s) seen.set(w, (seen.get(w) || 0) + 1);
  const scored = others.map((n, i) => {
    let score = 0, shared = 0;
    for (const w of mine) if (sets[i].has(w)) { shared++; score += Math.log(1 + others.length / seen.get(w)!); }
    const name = n.title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
    const named = name.length > 2 && text.includes(` ${name} `);
    score = score / Math.sqrt(8 + sets[i].size) + (named ? 5 : 0) + (n.labels || []).filter((l) => note.labels?.includes(l)).length * 0.5;
    return { title: n.title.trim(), score, ok: named || shared >= 2 };
  });
  return [...new Set(scored.filter((x) => x.ok).sort((a, b) => b.score - a.score).map((x) => x.title))].slice(0, max);
}
