// Earlier versions of a note, kept on this phone only (never synced). A copy is kept when a note is opened and then
// changed, at most one every ten minutes; the newest 20, and never more than about half a megabyte per note. Pure.
import type { Block } from "./notes";
export type Version = { at: number; title: string; blocks: Block[] };
export type NoteVersions = { id?: string; note: string; list: Version[] };
export const KEEP = 20;
const GAP = 10 * 60_000;
const MAX = 500_000;
const same = (a: Pick<Version, "title" | "blocks">, b: Pick<Version, "title" | "blocks">) => a.title === b.title && JSON.stringify(a.blocks) === JSON.stringify(b.blocks);

/** The list after keeping `was` (how the note looked before this edit), or null when there is nothing to keep. */
export function keepVersion(list: Version[] = [], was: Version, next: Pick<Version, "title" | "blocks">, now: number, force = false): Version[] | null {
  if (same(was, next) || (!was.title.trim() && !was.blocks.some((b) => b.text))) return null;
  if (list[0] && same(list[0], was)) return null;
  if (!force && list[0] && now - list[0].at < GAP) return null;
  const out: Version[] = [];
  let size = 0;
  for (const v of [{ at: was.at || now, title: was.title, blocks: was.blocks }, ...list].slice(0, KEEP)) {
    size += JSON.stringify(v).length;
    if (out.length && size > MAX) break;
    out.push(v);
  }
  return out;
}
