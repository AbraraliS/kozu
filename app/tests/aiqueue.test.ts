import { describe, expect, it } from "vitest";
import { AiError, backoffMs, dueJob, EMPTY_QUEUE, enqueueTidy, jobDone, jobFailed, kindOfStatus, MAX_TRIES, pruneQueue, queueStatus, runNow, toAiError, transientStatus, withRetry } from "../src/lib/aiqueue";
import { errorText } from "../src/lib/aiproviders";

const noSleep = async () => {};

describe("AI errors", () => {
  it("knows which answers pass by themselves", () => {
    for (const s of [429, 500, 502, 503, 504, 524, 530]) expect(transientStatus(s)).toBe(true);
    for (const s of [400, 401, 403, 404]) expect(transientStatus(s)).toBe(false);
    expect(kindOfStatus(401)).toBe("auth");
    expect(kindOfStatus(404)).toBe("model");
    expect(kindOfStatus(524)).toBe("timeout");
  });
  it("turns fetch failures into plain errors; a stop keeps the AbortError name", () => {
    expect(toAiError(new TypeError("Network request failed"))).toMatchObject({ kind: "offline", transient: true });
    const stop = toAiError(Object.assign(new Error("Aborted"), { name: "AbortError" }));
    expect(stop.kind).toBe("cancelled");
    expect(stop.name).toBe("AbortError");
    expect(new AiError("auth", "x").transient).toBe(false);
  });
  it("explains server and tunnel trouble", () => {
    expect(errorText(530, "")).toMatch(/tunnel/);
    expect(errorText(524, "")).toMatch(/too long/);
    expect(errorText(503, "")).toMatch(/starting/);
  });
});

describe("retry with backoff", () => {
  it("waits longer each time, within a cap", () => {
    expect(backoffMs(1, 1000, 60_000, () => 1)).toBe(1000);
    expect(backoffMs(3, 1000, 60_000, () => 1)).toBe(4000);
    expect(backoffMs(20, 1000, 60_000, () => 1)).toBe(60_000);
    expect(backoffMs(2, 1000, 60_000, () => 0)).toBe(1600);
  });
  it("retries passing errors, then succeeds", async () => {
    let n = 0;
    const r = await withRetry(async () => { if (++n < 3) throw new AiError("server", "502"); return "ok"; }, { tries: 3, sleep: noSleep });
    expect(r).toBe("ok");
    expect(n).toBe(3);
  });
  it("does not retry a bad key, or once the signal stops", async () => {
    let n = 0;
    await expect(withRetry(async () => { n++; throw new AiError("auth", "bad key"); }, { tries: 3, sleep: noSleep })).rejects.toThrow("bad key");
    expect(n).toBe(1);
    const c = new AbortController();
    let m = 0;
    await expect(withRetry(async () => { m++; c.abort(); throw new AiError("server", "x"); }, { tries: 3, signal: c.signal, sleep: noSleep })).rejects.toMatchObject({ kind: "cancelled" });
    expect(m).toBe(1);
  });
  it("stops retrying when the caller says so (a reply already shown)", async () => {
    let n = 0;
    await expect(withRetry(async () => { n++; throw new AiError("timeout", "slow"); }, { tries: 3, sleep: noSleep, canRetry: () => false })).rejects.toThrow("slow");
    expect(n).toBe(1);
  });
});

describe("job queue", () => {
  const now = 1_000_000;
  it("queues new entries once, after a short wait", () => {
    const q = enqueueTidy(EMPTY_QUEUE, ["a", "b"], now);
    expect(q.jobs).toHaveLength(1);
    expect(dueJob(q, now)).toBeUndefined();
    expect(dueJob(q, now + 90_000)?.ids).toEqual(["a", "b"]);
    const same = enqueueTidy(q, ["a"], now);
    expect(same).toBe(q);
    expect(enqueueTidy(q, ["c"], now).jobs[0].ids).toEqual(["a", "b", "c"]);
  });
  it("removes what was done and remembers what Kozu AI left alone", () => {
    const q = enqueueTidy(EMPTY_QUEUE, ["a", "b", "c"], now);
    const after = jobDone(q, q.jobs[0].id, ["a", "b"], ["a"], now + 1);
    expect(after.jobs[0].ids).toEqual(["c"]);
    expect(after.skip).toEqual(["b"]);
    expect(enqueueTidy(after, ["b"], now)).toBe(after);
    expect(jobDone(after, after.jobs[0].id, ["c"], ["c"], now).jobs).toEqual([]);
  });
  it("backs off on failure, waits an hour for a bad key, drops after many tries, ignores a cancel", () => {
    let q = enqueueTidy(EMPTY_QUEUE, ["a"], now, 0);
    const id = q.jobs[0].id;
    q = jobFailed(q, id, { message: "busy", transient: true }, now, () => 1);
    expect(q.jobs[0]).toMatchObject({ tries: 1, error: "busy", nextAt: now + 60_000 });
    expect(queueStatus(q)).toMatchObject({ waiting: 1, error: "busy" });
    const key = jobFailed(q, id, { message: "bad key", transient: false }, now);
    expect(key.jobs[0].nextAt).toBe(now + 3_600_000);
    expect(jobFailed(q, id, { message: "x", transient: true, kind: "cancelled" }, now)).toBe(q);
    for (let i = 1; i < MAX_TRIES; i++) q = jobFailed(q, id, { message: "busy", transient: true }, now);
    expect(q.jobs).toEqual([]);
    expect(runNow(enqueueTidy(EMPTY_QUEUE, ["z"], now), 5).jobs[0].nextAt).toBe(5);
  });
  it("prunes entries sorted meanwhile", () => {
    const q = enqueueTidy(EMPTY_QUEUE, ["a", "b"], now);
    expect(pruneQueue(q, () => true)).toBe(q);
    expect(pruneQueue(q, (id) => id === "b").jobs[0].ids).toEqual(["b"]);
    expect(pruneQueue(q, () => false).jobs).toEqual([]);
  });
});
