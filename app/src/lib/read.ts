// One place that turns written or spoken words into proposals: the offline reader first, then the
// AI for anything it could not read (or when the words clearly talk about money it missed).
import { parseDiaryAi } from "./ai";
import { isStory } from "./aiplan";
import { aiConfig, type Settings } from "./hooks";
import { Account, Txn, addDays } from "./money";
import { parseDiary } from "./parse";
import { useVault } from "./vault";

/** Entries from the last two weeks around `day`: what "petrol 600 tha" or "chai wali hatao" can refer to. */
export function recentTxns(day: string, days = 14) {
  const from = addDays(day, -days);
  return (Object.values(useVault.getState().data.txn) as unknown as Txn[]).filter((t) => t.date >= from && t.date <= day);
}

export async function readWords(text: string, accounts: Account[], day: string, settings: Settings, onAiError?: (e: Error) => void) {
  const recent = recentTxns(day);
  const r = parseDiary(text, accounts, day, recent);
  const ai = aiConfig(settings);
  const missed = r.words.some((w) => /\d/.test(w)); // a number the reader could not place
  if (!ai || !(isStory(text) || r.unsure.length || missed || (!r.entries.length && /\d/.test(text)))) return r;
  try {
    const entries = await parseDiaryAi(ai, text, accounts, day, recent);
    if (entries.length) return { ...r, entries, unsure: [], words: r.words.filter((w) => !/\d/.test(w)) };
  } catch (e: any) {
    onAiError?.(e);
  }
  return r;
}
