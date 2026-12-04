import type { Recurring } from "./recurring";
// Reading and changing vault data from screens.
import { useMemo } from "react";
import { Account, Txn, balances, byTime, CashCount } from "./money";
import type { Proposal } from "./parse";
import { useVault, SETTINGS_ID, Rec } from "./vault";
import { DEFAULT_MODEL, type AiConfig } from "./ai";

export type Settings = {
  id: string;
  voiceLang: string;
  aiUrl?: string;
  aiToken?: string;
  aiModel?: string;
  smsOn?: boolean;
  smsSince?: number;
  autoLockMin?: number;
  blockScreenshots?: boolean;
  name?: string;
  /** Nightly "close the book" reminder; on unless turned off. */
  remindClose?: boolean;
  closeAt?: string;
  remindExpiry?: boolean;
};
export type Card = Rec & { cardType: string; style?: string; photos?: string[]; barcode?: { value: string; format: string } } & Record<string, any>;
export type Note = Rec & { title: string; blocks: Block[]; color?: string; pinned?: boolean };
export type Block = { k: "t" | "c"; text: string; done?: boolean };
export type Diary = Rec & { date: string; text: string };
export type Pending = Rec & { source: "sms" | "scan"; proposal: Proposal; raw: string; smsId?: string; at: number };

const values = <T>(o: Record<string, Rec>) => Object.values(o) as unknown as T[];

export function useAccounts() {
  const acc = useVault((s) => s.data.account);
  return useMemo(() => values<Account & Rec>(acc).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)), [acc]);
}
export function useTxns() {
  const t = useVault((s) => s.data.txn);
  return useMemo(() => values<Txn & Rec>(t).sort(byTime), [t]);
}
export function useBalances() {
  const accounts = useAccounts();
  const txns = useTxns();
  return useMemo(() => ({ accounts, txns, bal: balances(accounts, txns) }), [accounts, txns]);
}
export function useCards() {
  const c = useVault((s) => s.data.card);
  return useMemo(() => values<Card>(c).sort((a, b) => (b.usedAt || b.createdAt || 0) - (a.usedAt || a.createdAt || 0)), [c]);
}
export function useNotes() {
  const n = useVault((s) => s.data.note);
  return useMemo(() => values<Note>(n).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt), [n]);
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
export function usePending() {
  const p = useVault((s) => s.data.pending);
  return useMemo(() => values<Pending>(p).sort((a, b) => b.at - a.at), [p]);
}
export function useSettings(): Settings {
  const s = useVault((st) => st.data.settings[SETTINGS_ID]) as any;
  return s || { id: SETTINGS_ID, voiceLang: "en-IN" };
}
export const saveSettings = (patch: Partial<Settings>) => {
  const cur = useVault.getState().data.settings[SETTINGS_ID] || { id: SETTINGS_ID };
  return useVault.getState().put("settings", { ...cur, ...patch, id: SETTINGS_ID });
};
export function aiConfig(s: Settings): AiConfig | null {
  return s.aiUrl ? { url: s.aiUrl, token: s.aiToken || "", model: s.aiModel || DEFAULT_MODEL } : null;
}

/** Save confirmed proposals: creates any new person pages first, then the entries. */
export async function saveProposals(list: Proposal[], source: Txn["source"]) {
  const v = useVault.getState();
  const created = new Map<string, string>();
  const resolve = async (ref?: string) => {
    if (!ref?.startsWith("new:")) return ref;
    const name = ref.slice(4).trim();
    const existing = Object.values(v.data.account).find((a) => a.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing.id;
    if (!created.has(name.toLowerCase())) {
      const a = await useVault.getState().put("account", { name, kind: "person", opening: 0 });
      created.set(name.toLowerCase(), a.id);
    }
    return created.get(name.toLowerCase());
  };
  const txns: Partial<Txn & Rec>[] = [];
  for (const p of list) {
    txns.push({
      kind: p.kind,
      amount: p.amount,
      from: p.kind === "income" ? undefined : await resolve(p.from),
      to: p.kind === "expense" ? undefined : await resolve(p.to),
      category: p.kind === "transfer" ? undefined : p.category,
      note: p.note,
      date: p.date,
      time: p.time,
      source,
    } as any);
  }
  return useVault.getState().putMany("txn", txns as any);
}

export function accountName(accounts: Account[], id?: string) {
  if (!id) return "";
  if (id.startsWith("new:")) return id.slice(4);
  return accounts.find((a) => a.id === id)?.name || "Unknown";
}
