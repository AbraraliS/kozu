// Kozu AI reliability: plain errors, retry with backoff for passing trouble, and a small job queue for
// background work (sorting entries) that is saved in the vault and picks up again after unlock.
// Pure (no network, no storage), so it is tested.

export type AiErrorKind = "timeout" | "offline" | "busy" | "server" | "auth" | "model" | "cancelled" | "other";

export class AiError extends Error {
  kind: AiErrorKind;
  status?: number;
  constructor(kind: AiErrorKind, message: string, status?: number) {
    super(message);
    // Callers already treat "AbortError" as "stopped on purpose": keep that name for a cancel.
    this.name = kind === "cancelled" ? "AbortError" : "AiError";
    this.kind = kind;
    this.status = status;
  }
  /** Worth trying again later by itself: the server was slow, busy or out of reach. */
  get transient() {
    return this.kind === "timeout" || this.kind === "offline" || this.kind === "busy" || this.kind === "server";
  }
}

/** HTTP answers that usually pass: rate limits, a tunnel or server restarting, Cloudflare timeouts (52x). */
export const transientStatus = (s: number) => s === 408 || s === 425 || s === 429 || (s >= 500 && s <= 504) || (s >= 520 && s <= 530);

export function kindOfStatus(s: number): AiErrorKind {
  if (s === 401 || s === 403) return "auth";
  if (s === 404) return "model";
  if (s === 429) return "busy";
  if (s === 408 || s === 524) return "timeout";
  if (transientStatus(s)) return "server";
  return "other";
}

/** Any thrown thing as an AiError: fetch's "Network request failed" means offline, an abort means cancelled. */
export function toAiError(e: unknown): AiError {
  if (e instanceof AiError) return e;
  const msg = String((e as any)?.message || e || "");
  if ((e as any)?.name === "AbortError" || /abort/i.test(msg)) return new AiError("cancelled", "Stopped.");
  if (/network|failed to fetch|unable to resolve|ENOTFOUND|ECONNREFUSED|ECONNRESET|socket|timed? ?out/i.test(msg))
    return /timed? ?out/i.test(msg) ? new AiError("timeout", "Kozu AI took too long to answer. Try again in a minute.") : new AiError("offline", "Could not reach Kozu AI. Check the internet or that the server is on.");
  return new AiError("other", msg || "Kozu AI could not answer.");
}

/** Wait before try `n` (1 = first retry): doubles each time, capped, with up to 20% jitter so retries spread out. */
export function backoffMs(n: number, base = 1000, cap = 30 * 60_000, rand = Math.random) {
  const raw = Math.min(cap, base * 2 ** Math.max(0, n - 1));
  return Math.round(raw * (0.8 + 0.2 * rand()));
}

/** Run `fn`; on a passing error try again (up to `tries` in all), waiting longer each time. Stops at once when
 *  the signal aborts or the error is not worth retrying (bad key, missing model). */
export async function withRetry<T>(fn: (attempt: number) => Promise<T>, o: { tries?: number; base?: number; signal?: AbortSignal; sleep?: (ms: number) => Promise<void>; canRetry?: () => boolean } = {}): Promise<T> {
  const tries = o.tries ?? 3;
  const sleep = o.sleep || ((ms: number) => new Promise<void>((ok) => setTimeout(ok, ms)));
  for (let n = 1; ; n++) {
    try {
      return await fn(n);
    } catch (e) {
      const err = toAiError(e);
      if (o.signal?.aborted) throw new AiError("cancelled", "Stopped.");
      if (n >= tries || !err.transient || (o.canRetry && !o.canRetry())) throw err;
      await sleep(backoffMs(n, o.base ?? 1500, 20_000));
      if (o.signal?.aborted) throw new AiError("cancelled", "Stopped.");
    }
  }
}

// ---------- Background job queue ----------

/** Sort these entries into categories. One job holds the entries waiting; it is tried until done. */
export type AiJob = { id: string; kind: "tidy"; ids: string[]; tries: number; at: number; nextAt: number; error?: string };
export type AiQueue = {
  jobs: AiJob[];
  /** Entries Kozu AI already looked at and left alone (unsure): not sent again. Newest 500. */
  skip?: string[];
  /** Last time a job ran, and how it went. */
  last?: { at: number; ok: boolean; error?: string; done?: number };
};

export const EMPTY_QUEUE: AiQueue = { jobs: [] };
/** A job that keeps failing is dropped after this many tries (its entries come back on the next check). */
export const MAX_TRIES = 6;
/** New entries wait a little before being sent, so a burst of typing goes as one request. */
export const SETTLE_MS = 90_000;
const MAX_IDS = 200;

/** Add entries that need sorting (ones already queued or skipped are left out). Returns the same queue when
 *  nothing changed, so the caller can skip saving. */
export function enqueueTidy(q: AiQueue, ids: string[], now: number, settle = SETTLE_MS): AiQueue {
  const queued = new Set(q.jobs.flatMap((j) => j.ids));
  const skip = new Set(q.skip || []);
  const fresh = ids.filter((id) => !queued.has(id) && !skip.has(id));
  if (!fresh.length) return q;
  const job = q.jobs.find((j) => j.kind === "tidy");
  if (job) {
    const merged = { ...job, ids: [...job.ids, ...fresh].slice(-MAX_IDS) };
    return { ...q, jobs: q.jobs.map((j) => (j === job ? merged : j)) };
  }
  return { ...q, jobs: [...q.jobs, { id: `tidy-${now}`, kind: "tidy", ids: fresh.slice(-MAX_IDS), tries: 0, at: now, nextAt: now + settle }] };
}

/** Drop entries that no longer need sorting (sorted by hand, deleted), and jobs left empty. */
export function pruneQueue(q: AiQueue, stillNeeded: (id: string) => boolean): AiQueue {
  let changed = false;
  const jobs = q.jobs.map((j) => {
    const ids = j.ids.filter(stillNeeded);
    if (ids.length !== j.ids.length) changed = true;
    return ids.length === j.ids.length ? j : { ...j, ids };
  }).filter((j) => j.ids.length > 0);
  return changed || jobs.length !== q.jobs.length ? { ...q, jobs } : q;
}

/** The job to run now, if any. */
export const dueJob = (q: AiQueue, now: number) => q.jobs.find((j) => j.ids.length && j.nextAt <= now);

/** A job ran: the entries it sent are off the list; those it left alone are remembered as skipped. */
export function jobDone(q: AiQueue, jobId: string, sent: string[], sorted: string[], now: number): AiQueue {
  const s = new Set(sent);
  const left = sent.filter((id) => !sorted.includes(id));
  const jobs = q.jobs.map((j) => (j.id === jobId ? { ...j, ids: j.ids.filter((id) => !s.has(id)), tries: 0, error: undefined, nextAt: now } : j)).filter((j) => j.ids.length);
  return { jobs, skip: [...(q.skip || []), ...left].slice(-500), last: { at: now, ok: true, done: sorted.length } };
}

/** A job failed: try again later (longer each time); a bad key or missing model waits an hour; drop after MAX_TRIES. */
export function jobFailed(q: AiQueue, jobId: string, err: { message: string; transient: boolean; kind?: AiErrorKind }, now: number, rand = Math.random): AiQueue {
  if (err.kind === "cancelled") return q; // stopped by lock or leaving: runs again after unlock, no penalty
  const jobs = q.jobs.flatMap((j) => {
    if (j.id !== jobId) return [j];
    const tries = j.tries + 1;
    if (tries >= MAX_TRIES) return [];
    const wait = err.transient ? backoffMs(tries, 60_000, 30 * 60_000, rand) : 60 * 60_000;
    return [{ ...j, tries, error: err.message, nextAt: now + wait }];
  });
  return { ...q, jobs, last: { at: now, ok: false, error: err.message } };
}

/** Move every job to now ("Try now" in settings). */
export const runNow = (q: AiQueue, now: number): AiQueue => ({ ...q, jobs: q.jobs.map((j) => ({ ...j, nextAt: now })) });

/** For the settings screen: how many entries wait, when the next try is, and the last problem. */
export function queueStatus(q: AiQueue | undefined) {
  const jobs = q?.jobs || [];
  const waiting = jobs.reduce((s, j) => s + j.ids.length, 0);
  const next = jobs.length ? Math.min(...jobs.map((j) => j.nextAt)) : undefined;
  const error = jobs.find((j) => j.error)?.error || (q?.last && !q.last.ok ? q.last.error : undefined);
  return { waiting, next, error, last: q?.last };
}
