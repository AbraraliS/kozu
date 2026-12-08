// One place that turns written or spoken words into proposals: the offline reader first, then the
// AI for anything it could not read (or when the words clearly talk about money it missed).
import { parseDiaryAi } from "./ai";
import { isStory } from "./aiplan";
import { aiConfig, type Settings } from "./hooks";
import { Account, Txn, addDays } from "./money";
import { parseDiary, type Proposal } from "./parse";
import { applyRulesAll } from "./rules";
import { useVault } from "./vault";
import { useDraft } from "./draft";

/** Entries from the last two weeks around `day`: what "petrol 600 tha" or "chai wali hatao" can refer to. */
export function recentTxns(day: string, days = 14) {
  const from = addDays(day, -days);
  return (Object.values(useVault.getState().data.txn) as unknown as Txn[]).filter((t) => t.date >= from && t.date <= day);
}

/** `useAi`: true asks Kozu AI even for a short line, false never does, undefined lets Kozu decide (long or unclear). */
export async function readWords(text: string, accounts: Account[], day: string, settings: Settings, onAiError?: (e: Error) => void, useAi?: boolean) {
  const recent = recentTxns(day);
  // The person's own rules (lib/rules) run on every reading, offline or Kozu AI, before the review screen.
  const ruled = (list: Proposal[]) => applyRulesAll(settings.rules, list, { accounts });
  const raw = parseDiary(text, accounts, day, recent);
  const r = { ...raw, entries: ruled(raw.entries) };
  const ai = aiConfig(settings);
  const missed = r.words.some((w) => /\d/.test(w)); // a number the reader could not place
  const wanted = useAi ?? (isStory(text) || r.unsure.length > 0 || missed || (!r.entries.length && /\d/.test(text)));
  if (!ai || !wanted) return r;
  let failed = "";
  const asked = parseDiaryAi(ai, text, accounts, day, recent)
    .then((entries) => (entries.length ? ruled(entries) : null))
    .catch((e: any) => {
      failed = String(e?.message || "no answer");
      // The quick reader already has entries: the review screen says it quietly instead of an error.
      if (!r.entries.length) onAiError?.(e);
      return null;
    });
  const quietNote = () => (failed ? `Kozu AI could not help this time (${failed.replace(/\.$/, "")}). The quick reading below is ready to check.` : undefined);
  // The quick reader found something: show it now, and let Kozu AI improve it in place when it answers.
  if (r.entries.length && !r.story) {
    const early = await Promise.race([asked, new Promise<"slow">((ok) => setTimeout(() => ok("slow"), 1800))]);
    if (early === "slow") {
      asked.then((entries) => {
        const d = useDraft.getState();
        if (d.text === text) d.set(entries ? { proposals: entries, words: r.words.filter((w) => !/\d/.test(w)), refining: false } : { refining: false, aiNote: quietNote() });
      });
      return { ...r, refining: true };
    }
    return early ? { ...r, entries: early, unsure: [], words: r.words.filter((w) => !/\d/.test(w)) } : r;
  }
  if (r.story) {
    // The quick reading shows at once (each entry to check); Kozu AI's reading is offered beside it, not forced.
    if (!r.entries.length) {
      const entries = await asked;
      return entries ? { ...r, entries, unsure: [], words: r.words.filter((w) => !/\d/.test(w)) } : r;
    }
    asked.then((entries) => {
      const d = useDraft.getState();
      if (d.text === text) d.set({ aiAlt: entries || undefined, refining: false, aiNote: entries ? undefined : quietNote() });
    });
    return { ...r, refining: true };
  }
  const entries = await asked;
  return entries ? { ...r, entries, unsure: [], words: r.words.filter((w) => !/\d/.test(w)) } : r;
}
