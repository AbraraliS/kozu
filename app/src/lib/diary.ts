// The Diary: one page per day (docs/plans/diary.md). Your own words (blocks, like a note), timed moments added from
// Home or the page, an optional mood and tags. "The day in Kozu" is worked out from existing records by date and is
// never copied into the diary record. Pure and tested (tests/diary.test.ts).
import { hasIndic, toLatin } from "./indic";
import type { Block } from "./notes";
import { readBlocks } from "./notes";
import { BALANCE_FIX, type Txn } from "./money";

export type MomentSource = "written" | "voice" | "scan" | "sms";
export type Moment = { id: string; at: string; text: string; source?: MomentSource };
export type DiaryRec = {
  id?: string;
  date: string;
  /** Plain-text copy of blocks and moments, so an older Kozu (and the web app) still shows the day. */
  text?: string;
  blocks?: Block[];
  moments?: Moment[];
  /** 1 (low) to 5 (great); optional. */
  mood?: number;
  /** People and places named that day (khata page ids). */
  tags?: string[];
  createdAt?: number;
  updatedAt?: number;
};

export const MOODS = ["Low", "Meh", "Okay", "Good", "Great"] as const;

const two = (n: number) => String(n).padStart(2, "0");
export const clock = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`;
export const ymd = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
let seq = 0;
const momentId = (now: number) => `m${now.toString(36)}${(seq++ % 1296).toString(36)}`;

/** The editor content: stored blocks, or an old record's text as paragraphs. Moment lines are not repeated. */
export function diaryBlocks(d?: Partial<DiaryRec> | null): Block[] {
  if (!d) return [];
  if (Array.isArray(d.blocks)) return readBlocks(d.blocks);
  const lines = String(d.text || "").split("\n").map((l) => l.trim()).filter(Boolean);
  return lines.map((text) => ({ k: "t", text }));
}

/** The plain-text mirror written beside the blocks. */
export function diaryText(blocks: Block[], moments: Moment[] = []) {
  const words = blocks.filter((b) => b.k !== "p" && b.k !== "hr" && b.text.trim()).map((b) => (b.k === "c" ? `${b.done ? "[x]" : "[ ]"} ${b.text}` : b.text));
  const times = sortMoments(moments).map((m) => `${m.at} · ${m.text}`);
  return [...words, ...times].join("\n");
}

export const sortMoments = (m: Moment[] = []) => [...m].sort((a, b) => a.at.localeCompare(b.at));

/** A record ready to store: blocks and text kept in step. An old text-only record becomes blocks here. */
export function withBlocks(d: DiaryRec, blocks: Block[]): DiaryRec {
  return { ...d, blocks, text: diaryText(blocks, d.moments) };
}

/** Add a timed line to a day (from Home, a scan or the day's quick-add). */
export function addMoment(d: DiaryRec | null | undefined, date: string, text: string, at: Date, source: MomentSource = "written"): DiaryRec {
  const base: DiaryRec = d ? { ...d } : { date };
  if (!d?.blocks) base.blocks = diaryBlocks(d);
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return base;
  const moments = [...(base.moments || []), { id: momentId(at.getTime()), at: clock(at), text: clean, source }];
  return { ...base, moments, text: diaryText(base.blocks!, moments) };
}

export function editMoment(d: DiaryRec, id: string, text: string): DiaryRec {
  const clean = text.replace(/\s+/g, " ").trim();
  const moments = clean ? (d.moments || []).map((m) => (m.id === id ? { ...m, text: clean } : m)) : (d.moments || []).filter((m) => m.id !== id);
  return { ...d, moments, text: diaryText(diaryBlocks(d), moments) };
}

/** Words of a Home entry that were not money: one moment, on the entry's own date ("kal petrol 500" goes to yesterday). */
export function homeMoment(words: string[], entryDates: string[], fallbackDay: string) {
  const text = words.map((w) => w.trim()).filter(Boolean).join(". ");
  const dates = [...new Set(entryDates.filter(Boolean))];
  return { text, date: dates.length === 1 ? dates[0] : fallbackDay };
}

/** Has the person written anything for this day? */
export const hasWriting = (d?: Partial<DiaryRec> | null) =>
  !!d && (diaryBlocks(d).some((b) => b.text.trim() || b.k === "p") || !!d.moments?.length || !!d.mood);

/** "The day in Kozu": money, counts, notes, scans and wallet adds for a date. Never card numbers: names only. */
export function dayInKozu(date: string, data: { txn?: Record<string, any>; note?: Record<string, any>; count?: Record<string, any>; card?: Record<string, any> }) {
  const entries = (Object.values(data.txn || {}) as Txn[]).filter((t) => t.date === date).sort((a, b) => (a.time || "").localeCompare(b.time || ""));
  const real = entries.filter((t) => t.category !== BALANCE_FIX);
  const sum = (k: Txn["kind"]) => real.filter((t) => t.kind === k).reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const onDay = (ms?: number) => !!ms && ymd(new Date(ms)) === date;
  const notes = (Object.values(data.note || {}) as any[]).filter((n) => onDay(n.updatedAt) || onDay(n.createdAt)).map((n) => ({ id: n.id as string, title: (n.title as string) || "Untitled", made: onDay(n.createdAt) }));
  const counts = (Object.values(data.count || {}) as any[]).filter((c) => c.date === date).map((c) => ({ id: c.id as string, total: Number(c.total) || 0 }));
  const cards = (Object.values(data.card || {}) as any[]).filter((c) => onDay(c.createdAt) && c.cardType !== "login").map((c) => ({ id: c.id as string, name: String(c.bank || c.title || c.store || c.holder || "Wallet item") }));
  const photos = entries.filter((t) => t.photoId).map((t) => t.photoId as string);
  return { entries, spent: sum("expense"), earned: sum("income"), moved: sum("transfer"), notes, counts, cards, photos };
}

/** The same date last month and last year, when written. */
export function onThisDay(date: string, diaries: DiaryRec[]) {
  const [y, m, d] = date.split("-").map(Number);
  const back = (yy: number, mm: number) => {
    const dt = new Date(yy, mm - 1, d);
    return dt.getDate() === d ? ymd(dt) : null; // 31st in a 30-day month: none
  };
  const want = [["A month ago", m === 1 ? back(y - 1, 12) : back(y, m - 1)], ["A year ago", back(y - 1, m)]] as const;
  const byDate = new Map(diaries.map((x) => [x.date, x]));
  return want.flatMap(([label, day]) => (day && hasWriting(byDate.get(day)) ? [{ label, date: day, rec: byDate.get(day)! }] : []));
}

/** Days of a month ("2026-12") that have writing, moments or a mood: dots on the calendar. */
export function writtenDays(diaries: DiaryRec[], month: string) {
  return new Set(diaries.filter((d) => d.date.startsWith(month) && hasWriting(d)).map((d) => d.date));
}

/** Search all days: words in the text or moments, a mood, or a person/place tag. Newest first. */
export function searchDiary(diaries: DiaryRec[], q: string, f: { mood?: number; tag?: string } = {}) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return diaries
    .filter((d) => hasWriting(d))
    .filter((d) => (f.mood ? d.mood === f.mood : true))
    .filter((d) => (f.tag ? (d.tags || []).includes(f.tag) : true))
    .filter((d) => {
      if (!words.length) return true;
      const hay = `${diaryText(diaryBlocks(d), d.moments)}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** People and places named in the day's words (offline: names and aliases of khata pages). */
export function tagsFor(text: string, pages: { id: string; name: string; aliases?: string }[]) {
  const both = hasIndic(text) ? `${text} ${toLatin(text, pages.map((p) => p.name))}` : text;
  const t = ` ${both.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  return pages.filter((p) => [p.name, ...String(p.aliases || "").split(",")].map((n) => n.trim().toLowerCase()).filter((n) => n.length >= 3).some((n) => t.includes(` ${n} `))).map((p) => p.id);
}

/** A day or a month as Markdown, for the share sheet. */
export function diaryMarkdown(days: DiaryRec[]) {
  return [...days].sort((a, b) => a.date.localeCompare(b.date)).filter(hasWriting).map((d) => {
    const head = `## ${d.date}${d.mood ? ` · ${MOODS[d.mood - 1]}` : ""}`;
    const body = diaryBlocks(d).filter((b) => b.k !== "p").map((b) => (b.k === "h" ? `### ${b.text}` : b.k === "c" ? `- [${b.done ? "x" : " "}] ${b.text}` : b.k === "b" ? `- ${b.text}` : b.text));
    const times = sortMoments(d.moments).map((m) => `- ${m.at} ${m.text}`);
    return [head, ...body, ...(times.length ? ["", ...times] : [])].join("\n");
  }).join("\n\n");
}

export type DayItem =
  | { kind: "moment"; at: string; moment: Moment }
  | { kind: "txn"; at: string; txn: Txn }
  | { kind: "note" | "count" | "card"; at: string; id: string; text: string; total?: number };
/** Everything of a day in one list, by the clock; what has no time comes last. */
export function dayTimeline(moments: Moment[] | undefined, k: Pick<ReturnType<typeof dayInKozu>, "entries" | "notes" | "counts" | "cards">): DayItem[] {
  const items: DayItem[] = [
    ...(moments || []).map((m) => ({ kind: "moment" as const, at: m.at, moment: m })),
    ...k.entries.map((t) => ({ kind: "txn" as const, at: t.time || "", txn: t })),
    ...k.counts.map((c) => ({ kind: "count" as const, at: "", id: c.id, text: "Cash counted", total: c.total })),
    ...k.notes.map((n) => ({ kind: "note" as const, at: "", id: n.id, text: n.title })),
    ...k.cards.map((c) => ({ kind: "card" as const, at: "", id: c.id, text: c.name })),
  ];
  return items.sort((a, b) => (a.at || "99").localeCompare(b.at || "99"));
}
