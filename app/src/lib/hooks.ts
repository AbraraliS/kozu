import type { Recurring } from "./recurring";
import type { Holding } from "./invest";
import { memoLast } from "./lru";
import { ipoDay, type Ipo } from "./ipo";
// Reading and changing vault data from screens.
import { useMemo } from "react";
import { Account, BALANCE_FIX, Txn, balances, byTime, CashCount, categoriesFor, cleanCatName, knownCat, setCustomCategories, type CustomCat, type TxnKind } from "./money";
import type { Proposal } from "./parse";
import { addMoment, diaryBlocks, diaryText, tagsFor } from "./diary";
import { useVault, SETTINGS_ID, Rec } from "./vault";
import { setHomeCurrency } from "./currency";
import { useLook } from "./appearance";
import { DEFAULT_MODEL, healed, type AiConfig } from "./ai";

/** Lock after 5 minutes away unless the owner picks another time. */
export const DEFAULT_LOCK_MIN = 5;
export type Settings = {
  id: string;
  voiceLang: string;
  /** Home currency (ISO 4217); every total shows in it. Missing means INR. */
  currency?: string;
  /** Home units per 1 unit of a foreign currency, for pages kept in their own currency. */
  rates?: Record<string, number>;
  ratesAt?: number;
  aiProvider?: import("./aiproviders").ProviderId;
  aiUrl?: string;
  aiToken?: string;
  aiModel?: string;
  aiVisionModel?: string;
  /** Keys kept per provider so switching back does not lose one. Stored inside the encrypted vault. */
  aiKeys?: Record<string, string>;
  /** Last model used with each provider, for the quick switch in Ask. */
  aiModels?: Record<string, string>;
  /** A second model per provider for quick jobs (choosing what to look up, sorting entries); missing = the main one. */
  aiFast?: Record<string, string>;
  /** The provider's own model list from the last key check, so the quick switch offers models it really has. */
  aiLive?: Record<string, string[]>;
  aiUrls?: Record<string, string>;
  /** Let Kozu AI tidy uncategorised entries by itself while the app is open. */
  aiAuto?: boolean;
  /** Background Kozu AI work waiting (sorting entries), kept so it picks up again after unlock (lib/aiqueue). */
  aiQueue?: import("./aiqueue").AiQueue;
  /** The person's own rules: "if the note has X, set category Y" (lib/rules). */
  rules?: import("./rules").Rule[];
  /** Think longer before answering in Ask (slower, better). */
  aiThink?: boolean;
  /** Short facts Kozu AI keeps in mind in every chat; the owner saved each one. */
  aiMemory?: string[];
  /** What was searched last, newest first. */ searches?: string[];
  /** Demats I apply for IPOs from (lib/ipo). */
  demats?: import("./ipo").Demat[];
  /** How notes look unless a note has its own style; sorting and view of the list. */
  noteStyle?: import("./notelook").NoteStyle;
  noteSort?: import("./notes").NoteSort;
  noteView?: "grid" | "list";
  /** Background photos added for notes (encrypted photo ids), offered again on other notes. */
  noteBgs?: string[];
  categories?: CustomCat[];
  /** Built-in categories hidden from the picker ("expense:Food"); entries keep them (lib/catlist). */
  hiddenCats?: string[];
  /** Wallet cards in the order set by hold and move, front first (lib/order). */
  cardOrder?: string[];
  spendingPlans?: Record<string, Record<string, number>>;
  /** Money left in a budget category moves into the next month. */
  budgetRollover?: boolean;
  /** Savings goals (lib/goals). */
  goals?: import("./goals").Goal[];
  placeOrder?: string[];
  smsOn?: boolean;
  /** The first-run welcome (consent, permissions, Kozu AI) was shown. */
  onboarded?: boolean;
  /** Notify when a bank SMS arrives while Kozu is closed (native receiver, on the phone only). */
  smsAlerts?: boolean;
  smsSince?: number;
  /** Payment apps whose notifications Kozu may read (package names); empty = off. */
  noticeApps?: string[];
  autoLockMin?: number;
  /** Minutes one fingerprint/PIN check covers secrets (0 = 30 seconds). */
  verifyGraceMin?: number;
  blockScreenshots?: boolean;
  name?: string;
  /** Nightly "close the book" reminder; on unless turned off. */
  remindClose?: boolean;
  closeAt?: string;
  remindExpiry?: boolean;
  /** Card bills: three days before, the day before and on the day. On unless turned off. */
  remindBills?: boolean;
  /** Cards whose bills are not shown ("icici-1111"): a closed or replaced card (lib/bills). */
  billHidden?: string[];
  /** Evening "Write today?" diary reminder, off by default; time as "HH:mm" (default 21:30). */
  diaryRemind?: boolean;
  diaryAt?: string;
  /** The style of the whole app: "auto" = liquid glass (blur where the phone can do it fast), "off" = classic. */
  glass?: "auto" | "off";
  /** Bank messages already added or skipped (newest 600), so a message never comes back for review. */
  smsDone?: string[];
  /** Vibration on taps and results; on unless turned off. */
  haptics?: boolean;
  /** The "Fill passwords in apps" card on Passwords was closed with Not now (the switch stays in Settings › Auto-fill). */
};
export type Card = Rec & { cardType: string; style?: string; photos?: string[]; barcode?: { value: string; format: string } } & Record<string, any>;
export type Note = Rec & {
  title: string; blocks: Block[]; color?: string; pinned?: boolean; labels?: string[]; archived?: boolean; folder?: string;
  style?: import("./notelook").NoteStyle;
  /** Cover picture (encrypted photo id) and a small emoji shown beside the title. */
  cover?: string; emoji?: string;
  /** Asks for the fingerprint to open; never shown in lists, search, the web app or to the AI. */
  locked?: boolean;
  /** Own template: offered under New note instead of being listed. */
  tpl?: boolean;
  /** Reminder time (ms). */
  remindAt?: number;
};
export type { Block } from "./notes";
import type { Block } from "./notes";
export type Diary = Rec & import("./diary").DiaryRec & { date: string };
export type Pending = Rec & { source: "sms" | "scan"; proposal: Proposal; raw: string; smsId?: string; at: number; /** Other messages about the same payment. */ also?: string[]; /** An entry written by hand that looks like this one. */ maybe?: string };

const values = <T>(o: Record<string, Rec>) => Object.values(o) as unknown as T[];

// Worked out once per change and shared by every screen that asks (Today, Khata, Search, the entry sheet...).
const sortedAccounts = memoLast((acc: Record<string, Rec>) => values<Account & Rec>(acc).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)));
const sortedTxns = memoLast((t: Record<string, Rec>) => values<Txn & Rec>(t).sort(byTime));
const allBalances = memoLast((accounts: (Account & Rec)[], txns: (Txn & Rec)[]) => ({ accounts, txns, bal: balances(accounts, txns) }));
export function useAccounts() {
  const acc = useVault((s) => s.data.account);
  return sortedAccounts(acc);
}
export function useTxns() {
  const t = useVault((s) => s.data.txn);
  return sortedTxns(t);
}
export function useBalances() {
  const accounts = useAccounts();
  const txns = useTxns();
  return allBalances(accounts, txns);
}
export function useCards() {
  const c = useVault((s) => s.data.card);
  return useMemo(() => values<Card>(c).sort((a, b) => (b.usedAt || b.createdAt || 0) - (a.usedAt || a.createdAt || 0)), [c]);
}
export function useNotes() {
  const n = useVault((s) => s.data.note);
  return useMemo(() => values<Note>(n).filter((x) => !x.tpl).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt), [n]);
}
/** The person's own templates. */
export function useNoteTemplates() {
  const n = useVault((s) => s.data.note);
  return useMemo(() => values<Note>(n).filter((x) => x.tpl).sort((a, b) => (a.title || "").localeCompare(b.title || "")), [n]);
}
/** Every diary day, newest first. */
export function useDiaries() {
  const d = useVault((s) => s.data.diary);
  return useMemo(() => values<Diary>(d).sort((a, b) => b.date.localeCompare(a.date)), [d]);
}
const diaryOf = (date: string) => (Object.values(useVault.getState().data.diary) as Diary[]).find((x) => x.date === date) || null;
/** Store a diary day; people and places named in it are tagged (offline, by page names). */
export async function saveDiary(rec: import("./diary").DiaryRec) {
  const pages = (Object.values(useVault.getState().data.account) as unknown as Account[]).filter((a) => !a.archived && a.kind !== "cash");
  const text = diaryText(diaryBlocks(rec), rec.moments);
  const cur = diaryOf(rec.date);
  return useVault.getState().put("diary", { ...(cur || {}), ...rec, id: cur?.id || rec.id, text, tags: tagsFor(text, pages) } as any);
}
/** A timed line on a day's diary page (from Home, a scan, "Diary only", or the page's quick add). */
export async function saveMoment(date: string, text: string, source: import("./diary").MomentSource = "written", at = new Date()) {
  return saveDiary(addMoment(diaryOf(date), date, text, at, source));
}
export function useDiary(date: string) {
  const d = useVault((s) => s.data.diary);
  return useMemo(() => values<Diary>(d).find((x) => x.date === date) || null, [d, date]);
}
export function useCounts() {
  const c = useVault((s) => s.data.count);
  return useMemo(() => values<CashCount & Rec>(c).sort((a, b) => b.date.localeCompare(a.date)), [c]);
}
export function useRecurring() {
  const r = useVault((s) => s.data.recurring);
  return useMemo(() => values<Recurring & Rec>(r), [r]);
}
export function useHoldings() {
  const h = useVault((s) => s.data.holding);
  return useMemo(() => values<Holding & Rec>(h).sort((a, b) => a.name.localeCompare(b.name)), [h]);
}
/** IPOs, newest first (lib/ipo). */
export function useIpos() {
  const h = useVault((s) => s.data.ipo);
  return useMemo(() => values<Ipo & Rec>(h).sort((a, b) => ipoDay(b).localeCompare(ipoDay(a)) || b.createdAt - a.createdAt), [h]);
}
export function usePending() {
  const p = useVault((s) => s.data.pending);
  return useMemo(() => values<Pending>(p).sort((a, b) => b.at - a.at), [p]);
}
export function useSettings(): Settings {
  const s = useVault((st) => st.data.settings[SETTINGS_ID]) as any;
  return s || { id: SETTINGS_ID, voiceLang: "en-IN" };
}
// The person's own categories live in settings; keep the money model's list in step with them.
let lastCats: unknown;
useVault.subscribe((st) => {
  const c = (st.data.settings[SETTINGS_ID] as any)?.categories;
  if (c !== lastCats) { lastCats = c; setCustomCategories(c || []); }
  // Home currency and rates, read by every amount on screen (lib/currency).
  const cs = st.data.settings[SETTINGS_ID] as any;
  setHomeCurrency(cs?.currency, cs?.rates);
  // Glass or classic, for every screen (lib/appearance). While locked there are no settings: the last choice stays.
  if (cs) useLook.getState().setGlass(cs.glass !== "off");
});
export function useCategories(kind: TxnKind) {
  // Re-render when they change; the list itself is cheap (about 20 items), so read it fresh every time.
  const c = useVault((st) => (st.data.settings[SETTINGS_ID] as any)?.categories);
  if (c !== lastCats) { lastCats = c; setCustomCategories(c || []); }
  return categoriesFor(kind);
}
/** Save new categories (any not known yet). Used by the + New chip and when Kozu AI names a new one. */
export async function addCategories(list: CustomCat[]) {
  const cur: CustomCat[] = ((useVault.getState().data.settings[SETTINGS_ID] as any)?.categories || []).slice();
  let changed = false;
  for (const c of list) {
    const name = cleanCatName(c.name);
    if (!name || name.toLowerCase() === "other" || knownCat(c.kind, name)) continue;
    cur.push({ ...c, name });
    setCustomCategories(cur); // so the next one in this batch sees it
    changed = true;
  }
  if (changed) await saveSettings({ categories: cur } as any);
}
export async function removeCategory(kind: TxnKind, name: string) {
  const cur: CustomCat[] = (useVault.getState().data.settings[SETTINGS_ID] as any)?.categories || [];
  await saveSettings({ categories: cur.filter((c) => !(c.kind === kind && c.name === name)) } as any);
}
export const saveSettings = (patch: Partial<Settings>) => {
  const cur = useVault.getState().data.settings[SETTINGS_ID] || { id: SETTINGS_ID };
  return useVault.getState().put("settings", { ...cur, ...patch, id: SETTINGS_ID });
};
// A retired model replaced during a chat is saved, so the next question goes straight to the new one.
healed.save = (model, forPhotos) => {
  const s = useVault.getState().data.settings[SETTINGS_ID] || {};
  saveSettings(forPhotos ? { aiVisionModel: model } : { aiModel: model, aiModels: { ...((s as any).aiModels || {}), [(s as any).aiProvider]: model } });
};
/** `job` "fast": small background steps may use their own model. */
export function aiConfig(s: Settings, job?: "fast"): AiConfig | null {
  const provider = s.aiProvider || (s.aiUrl ? "ollama" : undefined);
  if (!provider) return null;
  const needsUrl = provider === "ollama" || provider === "custom";
  if (needsUrl && !s.aiUrl) return null;
  if (!needsUrl && !s.aiToken) return null;
  return { provider, url: needsUrl ? s.aiUrl || "" : "", token: s.aiToken || "", model: (job && (s.aiFast || {})[provider]) || s.aiModel || (provider === "ollama" ? DEFAULT_MODEL : ""), visionModel: s.aiVisionModel || undefined };
}

/** Save confirmed proposals: creates any new person pages first, then the entries. */
export async function saveProposals(list: Proposal[], source: Txn["source"]) {
  return (await applyProposals(list, source)).saved;
}

export { BALANCE_FIX };

/**
 * Apply everything the review screen confirmed, in the order a person means it:
 * new entries first, then fixes and removals, then "SBI has 20,000" balances (so a balance
 * written after "petrol 500 cash se" is what is left after the petrol). Returns an undo.
 */
export async function applyProposals(list: Proposal[], source: Txn["source"]) {
  const v = () => useVault.getState();
  const undo: (() => Promise<unknown>)[] = [];
  const created = new Map<string, string>();
  const kinds = new Map(list.flatMap((p) => [p.from, p.to].filter((r) => r?.startsWith("new:")).map((r) => [r!.slice(4).trim().toLowerCase(), p.newKind || "person"] as const)));
  const resolve = async (ref?: string, opening = 0) => {
    if (!ref?.startsWith("new:")) return ref;
    const name = ref.slice(4).trim();
    const existing = Object.values(v().data.account).find((a) => a.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing.id;
    if (!created.has(name.toLowerCase())) {
      const a = await v().put("account", { name, kind: kinds.get(name.toLowerCase()) || "person", opening });
      created.set(name.toLowerCase(), a.id);
      undo.push(() => v().remove("account", a.id, { forever: true }));
    }
    return created.get(name.toLowerCase());
  };
  const moves = list.filter((p) => !p.action);
  // A category Kozu AI named that is not in the list yet becomes one of the person's own.
  await addCategories(moves.filter((p) => (p.kind === "expense" || p.kind === "income") && p.category && !knownCat(p.kind, p.category)).map((p) => ({ name: p.category!, kind: p.kind as "expense" | "income" })));
  const txns: Partial<Txn & Rec>[] = [];
  for (const p of moves) {
    txns.push({
      kind: p.kind,
      amount: p.amount,
      from: p.kind === "income" ? undefined : await resolve(p.from),
      to: p.kind === "expense" ? undefined : await resolve(p.to),
      category: p.kind === "transfer" ? undefined : knownCat(p.kind, p.category) || p.category,
      note: p.note,
      date: p.date,
      time: p.time,
      source,
      ...((p as any).ref ? { ref: (p as any).ref } : {}),
      ...((p as any).smsId ? { smsId: (p as any).smsId } : {}),
      ...((p as any).payee ? { payee: (p as any).payee } : {}),
      ...((p as any).also?.length ? { also: (p as any).also } : {}),
      ...((p as any).splits?.length ? { splits: (p as any).splits } : {}),
    } as any);
  }
  const saved = (await v().putMany("txn", txns as any)) as unknown as Txn[];
  for (const s of saved) undo.push(() => v().remove("txn", s.id, { forever: true }));

  // Fixes and removals of existing entries.
  for (const p of list.filter((x) => x.action === "fix" || x.action === "delete")) {
    const old = p.target ? (v().data.txn[p.target] as unknown as Txn | undefined) : undefined;
    if (!old) continue;
    const copy = { ...old };
    if (p.action === "delete") await v().remove("txn", old.id);
    else await v().put("txn", { ...old, amount: p.amount, note: p.note || old.note, category: p.category ?? old.category, from: (await resolve(p.from)) ?? old.from, to: (await resolve(p.to)) ?? old.to } as any);
    undo.push(() => v().put("txn", copy as any));
  }

  // "Give him 5,000 every month": a repeat that waits on Today when due (never booked silently).
  for (const p of list.filter((x) => x.action === "repeat")) {
    const r = await v().put("recurring", { kind: p.kind, amount: p.amount, from: p.kind === "income" ? undefined : await resolve(p.from), to: p.kind === "expense" ? undefined : await resolve(p.to),
      category: p.category, note: p.note, every: p.every || "month", day: p.repeatDay ?? Number(p.date.slice(8)), start: p.date } as any);
    undo.push(() => v().remove("recurring", r.id, { forever: true }));
  }

  // "SBI has 20,000": a page with no entries just gets that opening balance; otherwise the
  // difference is booked as a balance fix dated today, so history stays as it was.
  for (const p of list.filter((x) => x.action === "balance")) {
    const isNew = p.to?.startsWith("new:") && !Object.values(v().data.account).some((a) => a.name.toLowerCase() === p.to!.slice(4).trim().toLowerCase());
    const id = await resolve(p.to, p.amount);
    if (!id || isNew) continue;
    const accounts = Object.values(v().data.account) as unknown as Account[];
    const all = Object.values(v().data.txn) as unknown as Txn[];
    const acc = accounts.find((a) => a.id === id);
    if (!acc) continue;
    const used = all.some((t) => t.from === id || t.to === id);
    if (!used) {
      const before = { ...acc };
      await v().put("account", { ...acc, opening: p.amount } as any);
      undo.push(() => v().put("account", before as any));
      continue;
    }
    const diff = Math.round((p.amount - (balances(accounts, all)[id] || 0)) * 100) / 100;
    if (!diff) continue;
    const party = acc.kind === "person" || acc.kind === "business";
    const fix = await v().put("txn", (diff > 0
      ? { kind: party ? "transfer" : "income", amount: diff, to: id, category: party ? undefined : BALANCE_FIX, note: "Balance set", date: p.date, time: p.time, source }
      : { kind: party ? "transfer" : "expense", amount: -diff, from: id, category: party ? undefined : BALANCE_FIX, note: "Balance set", date: p.date, time: p.time, source }) as any);
    saved.push(fix as unknown as Txn);
    undo.push(() => v().remove("txn", fix.id, { forever: true }));
  }
  return { saved, undo: async () => { for (const u of undo.reverse()) await u(); } };
}

export function accountName(accounts: Account[], id?: string) {
  if (!id) return "";
  if (id.startsWith("new:")) return id.slice(4);
  return accounts.find((a) => a.id === id)?.name || "Unknown";
}
