// Background work while the vault is open (nothing runs while Kozu is closed: the vault is locked then).
// - Automation, no AI: repeats marked "auto" are booked on their day when Kozu is sure, and the person's rules
//   sort old entries that have no category.
// - "Tidy by itself": entries with no category go into a small job queue saved in the vault. A job runs when it
//   is due, with a timeout; a failure waits longer each time (lib/aiqueue) and the queue picks up after unlock.
// - Locking the vault stops every Kozu AI request at once; leaving the app stops the background job.
import { useEffect } from "react";
import { AppState } from "react-native";
import { cancelAi, chatRetry, extractJson } from "./ai";
import { tidyBatch } from "./aitidy";
import { dueJob, EMPTY_QUEUE, enqueueTidy, jobDone, jobFailed, pruneQueue, runNow, toAiError, type AiQueue } from "./aiqueue";
import { addCategories, aiConfig, saveProposals, saveSettings, type Settings } from "./hooks";
import { today, type Account, type Txn } from "./money";
import { autoPostable, dueRecurring, type Recurring } from "./recurring";
import { categoriseByRules } from "./rules";
import { SETTINGS_ID, useVault } from "./vault";
import { toast } from "../ui/toast";

const kicks = new Set<() => void>();
/** Run the background queue now ("Try now" in Kozu AI settings). */
export async function kickAi() {
  const s = current();
  if (s?.aiQueue?.jobs.length && useVault.getState().status === "open") await saveSettings({ aiQueue: runNow(s.aiQueue, Date.now()) });
  kicks.forEach((k) => k());
}

const current = () => useVault.getState().data.settings[SETTINGS_ID] as unknown as Settings | undefined;
const isOpen = () => useVault.getState().status === "open";
const active = () => AppState.currentState === "active" && isOpen();
const queueOf = (): AiQueue => current()?.aiQueue || EMPTY_QUEUE;
/** Entries Kozu AI can sort: spending or income with words and no category. */
const needsTidy = (t?: Txn) => !!t && t.kind !== "transfer" && !t.category && !!(t.note || "").trim();

/** Save only entries nobody changed meanwhile and that still have no category. */
async function saveCategories(changes: { id: string; category: string }[], seen: Record<string, unknown>) {
  const eligible = () => changes.filter(({ id }) => {
    const now = useVault.getState().data.txn[id] as unknown as Txn | undefined;
    return now && now === seen[id] && !now.category;
  });
  const first = eligible();
  if (!first.length || !isOpen()) return [];
  await addCategories(first.map(({ id, category }) => ({ name: category, kind: (seen[id] as Txn).kind as "expense" | "income" })));
  if (!isOpen()) return [];
  const rows = eligible().map(({ id, category }) => ({ ...(seen[id] as object), category }));
  if (rows.length) await useVault.getState().putMany("txn", rows as any);
  return rows.map((r: any) => r.id as string);
}

/** Book due repeats marked "auto" (only the sure ones; the rest wait on Today). Returns how many were booked. */
async function autoPost() {
  const data = useVault.getState().data;
  const list = Object.values(data.recurring || {}) as unknown as Recurring[];
  if (!list.some((r) => r.auto)) return 0;
  const accounts = Object.values(data.account || {}) as unknown as Account[];
  const day = today();
  let n = 0;
  for (const { r, date } of autoPostable(dueRecurring(list, day), accounts, day)) {
    if (!active()) break;
    // Read it again: an earlier date of the same repeat was just booked, or the person booked it by hand.
    const fresh = useVault.getState().data.recurring[r.id] as unknown as Recurring | undefined;
    if (!fresh || fresh.paused || !fresh.auto || (fresh.last && fresh.last >= date)) continue;
    await saveProposals([{ kind: fresh.kind, amount: fresh.amount, from: fresh.from, to: fresh.to, category: fresh.category, note: fresh.note, date, confidence: "high", text: "" }], "manual");
    await useVault.getState().put("recurring", { ...fresh, last: date } as any);
    n++;
  }
  return n;
}

/** The person's rules put a category on old entries that have none (no AI, no network). */
async function rulesPass() {
  const s = current();
  if (!s?.rules?.length) return 0;
  const data = useVault.getState().data;
  const txns = (Object.values(data.txn || {}) as unknown as Txn[]).filter((t) => !t.category);
  const changes = categoriseByRules(s.rules, txns, Object.values(data.account || {}) as unknown as Account[]);
  return changes.length ? (await saveCategories(changes, data.txn)).length : 0;
}

export function useAutoTidy(open: boolean, settings: Settings | undefined) {
  // Locked: stop every Kozu AI request at once (Ask, notes, reading, the background job).
  useEffect(() => {
    if (!open) cancelAi();
  }, [open]);

  // Automation without AI: shortly after unlock, then every 10 minutes.
  useEffect(() => {
    if (!open) return;
    let busy = false;
    const pass = async () => {
      if (busy || !active()) return;
      busy = true;
      try {
        const booked = await autoPost();
        if (booked) toast(booked === 1 ? "1 repeat added by itself" : `${booked} repeats added by themselves`);
        await rulesPass();
      } catch {
        // tried again next round
      } finally {
        busy = false;
      }
    };
    const first = setTimeout(pass, 4000);
    const every = setInterval(pass, 10 * 60_000);
    return () => { clearTimeout(first); clearInterval(every); };
  }, [open]);

  // "Tidy by itself": the job queue.
  const on = open && !!settings?.aiAuto && !!settings && !!aiConfig(settings);
  useEffect(() => {
    if (!on) return;
    let stop = false;
    let busy = false;
    let job: AbortController | null = null;
    const pass = () => requestIdleCallback(async () => {
      const s = current();
      const cfg = s && aiConfig(s, "fast");
      if (stop || busy || !active() || !cfg || !s?.aiAuto) return;
      busy = true;
      try {
        const data = useVault.getState().data;
        const txns = data.txn as unknown as Record<string, Txn>;
        const need = Object.values(txns).filter(needsTidy).map((t) => t.id);
        const before = queueOf();
        const q = enqueueTidy(pruneQueue(before, (id) => needsTidy(txns[id])), need, Date.now());
        if (q !== before) await saveSettings({ aiQueue: q });
        const next = dueJob(q, Date.now());
        if (!next || stop || !active()) return;
        job = new AbortController();
        const batch = next.ids.map((id) => txns[id]).filter(needsTidy);
        try {
          const { sent, changes } = await tidyBatch(
            async (system, user) => extractJson(await chatRetry(cfg, [{ role: "system", content: system }, { role: "user", content: user }], { json: true, maxTokens: 800, signal: job!.signal })),
            batch,
            Object.values(data.account || {}) as unknown as Account[],
          );
          if (!active()) return;
          const sorted = await saveCategories(changes, data.txn);
          if (isOpen()) await saveSettings({ aiQueue: jobDone(queueOf(), next.id, sent, sorted, Date.now()) });
        } catch (e) {
          const err = toAiError(e);
          if (isOpen()) await saveSettings({ aiQueue: jobFailed(queueOf(), next.id, err, Date.now()) });
        }
      } catch {
        // the vault locked while saving: the queue is read again after unlock
      } finally {
        job = null;
        busy = false;
      }
    });
    // Leaving the app stops the job (no penalty: it runs again after unlock).
    const sub = AppState.addEventListener("change", (st) => { if (st !== "active") job?.abort(); });
    const first = setTimeout(pass, 8000);
    const every = setInterval(pass, 60_000);
    kicks.add(pass);
    return () => { stop = true; job?.abort(); sub.remove(); kicks.delete(pass); clearTimeout(first); clearInterval(every); };
  }, [on, settings?.aiProvider, settings?.aiModel, settings?.aiToken, settings?.aiUrl, settings?.aiUrls, settings?.aiModels, settings?.aiKeys]);
}
