import type { Account, CustomCat, Txn } from "@app/money";
import { KINDS, toCsv } from "@app/money";
import { applyRules, type Rule } from "@app/rules";
import { diaryText, diaryBlocks, searchDiary, tagsFor, type DiaryRec } from "@app/diary";
import { matches, readBlocks } from "@app/notes";
import type { Proposal } from "@app/parse";
import { pageCurrency, isCurrency } from "@app/currency";
import { ofType, recordOf, SETTINGS_ID, type Data, type Rec } from "./records";

export type EntryFields = Omit<Txn, "id" | "createdAt" | "rev">;
export type PageFields = Omit<Account, "id" | "createdAt" | "last4">;
export type SettingsFields = {
  categories?: CustomCat[];
  hiddenCats?: string[];
  rules?: Rule[];
  spendingPlans?: Record<string, Record<string, number>>;
  budgetRollover?: boolean;
};
export type Settings = Rec & SettingsFields & { currency?: string; rates?: Record<string, number> };
export const settingsOf = (data: Data) => ofType<Settings>(data, "settings").find((rec) => rec.id === SETTINGS_ID);
export const validDay = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;

export function entryFields(draft: EntryFields, accounts: Account[]): EntryFields {
  const { kind, amount, date, time, note, category, source, splits, toAmount } = draft;
  if (!["expense", "income", "transfer"].includes(kind) || !Number.isFinite(amount) || amount <= 0 || !validDay(date)
    || (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) throw new Error("Check the amount, date and time.");
  const from = kind === "income" ? undefined : draft.from;
  const to = kind === "expense" ? undefined : draft.to;
  const origin = accounts.find((a) => a.id === from);
  const destination = accounts.find((a) => a.id === to);
  if ((kind !== "income" && !origin) || (kind !== "expense" && !destination) || (from && from === to))
    throw new Error("Choose the entry's pages.");
  const cross = kind === "transfer" && pageCurrency(origin) !== pageCurrency(destination);
  if (cross && !(Number.isFinite(toAmount) && toAmount! > 0)) throw new Error("Enter the amount received.");
  const parts = splits?.map(({ acct, category, amount, note }) => ({ acct: acct || undefined, category: acct ? undefined : category?.trim() || undefined, amount, note: note?.trim() }));
  const home = kind === "income" ? to : from;
  if (parts?.length && (cross || parts.some((part) => !Number.isFinite(part.amount) || part.amount <= 0 ||
    (part.acct ? part.acct === home || !accounts.some((a) => a.id === part.acct) : kind === "transfer")) ||
    parts.reduce((sum, part) => sum + part.amount, 0) > amount + 0.000001)) throw new Error("Check split pages and amounts.");
  return { kind, amount, date, time: time || undefined, note: note?.trim() || "", source: source || "manual",
    category: kind === "transfer" ? undefined : category?.trim() || undefined, from, to,
    splits: parts?.length ? parts : undefined, toAmount: cross ? toAmount : undefined };
}

export function pageFields(fields: PageFields): PageFields {
  const { kind, opening, openingDate, currency, color, archived, aliases } = fields;
  const name = fields.name.trim();
  if (!name || !KINDS.some((k) => k.id === kind) || (opening != null && !Number.isFinite(opening)) ||
    (openingDate && !validDay(openingDate)) || (currency && !isCurrency(currency))) throw new Error("Check the page details.");
  return { name, kind, opening: opening ?? 0, openingDate: openingDate || undefined, currency: currency || undefined,
    color: /^#[\da-f]{6}$/i.test(color || "") ? color : undefined, archived: !!archived, aliases: aliases?.trim() };
}

export function diaryFields(input: DiaryRec, accounts: Account[]) {
  if (!validDay(input.date)) throw new Error("Choose a day.");
  const blocks = diaryBlocks(input);
  const moments = input.moments?.map(({ id, at, text, source }) => ({ id, at, text, source }));
  const text = diaryText(blocks, moments);
  return { date: input.date, blocks, moments, text, mood: input.mood || undefined, tags: tagsFor(text, accounts) };
}

/** Prepare a review's new pages and entries together before changing the session. */
export function newEntries(data: Data, proposals: (EntryFields & Partial<Proposal>)[], useRules: boolean, now = Date.now()): Rec[] {
  const accounts = ofType<Account>(data, "account");
  const pages: Rec[] = [];
  const resolve = (ref: string | undefined, kind: Account["kind"]) => {
    if (!ref?.startsWith("new:")) return ref;
    const name = ref.slice(4).trim();
    const existing = accounts.find((a) => a.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing.id;
    const page = recordOf("account", undefined, pageFields({ name, kind, opening: 0 }), now);
    pages.push(page);
    accounts.push(page as unknown as Account);
    return page.id;
  };
  const entries = proposals.map((p) => {
    if (p.action) throw new Error("Open the entry or page to make this change.");
    const next = useRules ? applyRules(settingsOf(data)?.rules, p, { accounts }).entry : p;
    return recordOf("txn", undefined, entryFields({ ...next,
      from: resolve(next.from, next.newKind || "person"), to: resolve(next.to, next.newKind || "person") }, accounts), now);
  });
  return [...pages, ...entries];
}

export type SearchHit = { id: string; type: "account" | "txn" | "note" | "diary"; title: string; detail?: string; date?: string };
export function searchRecords(data: Data, query: string): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const terms = q.split(/\s+/);
  const matchesWords = (...fields: unknown[]) => terms.every((word) => fields.join(" ").toLowerCase().includes(word));
  const accounts = ofType(data, "account");
  const names = new Map(accounts.map((a) => [a.id, a.name]));
  return [
    ...ofType(data, "txn").filter((t) => matchesWords(t.note, t.category, t.date, t.amount, names.get(t.from), names.get(t.to),
      ...(t.splits || []).flatMap((s: any) => [s.note, s.category, names.get(s.acct)])))
      .map((t): SearchHit => ({ id: t.id, type: "txn", title: t.note || t.category || "Entry", detail: t.date, date: t.date })),
    ...accounts.filter((a) => matchesWords(a.name, a.aliases, a.kind))
      .map((a): SearchHit => ({ id: a.id, type: "account", title: a.name, detail: a.kind })),
    ...ofType(data, "note").filter((n) => matches({ title: String(n.title || ""), blocks: readBlocks(n.blocks), labels: n.labels }, q))
      .map((n): SearchHit => ({ id: n.id, type: "note", title: n.title || "Untitled" })),
    ...searchDiary(ofType<DiaryRec & { id: string }>(data, "diary"), q)
      .map((d): SearchHit => ({ id: d.id!, type: "diary", title: d.date, date: d.date })),
  ];
}

export const entriesCsv = (data: Data) => toCsv(ofType<Account>(data, "account"), ofType<Txn>(data, "txn"));
