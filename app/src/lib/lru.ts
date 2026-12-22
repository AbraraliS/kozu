// Two small caches. Pure and tested.

/** Keeps the last result: the same inputs give back the same object, whoever asks. */
export function memoLast<A extends unknown[], R>(fn: (...a: A) => R): (...a: A) => R {
  let last: { args: A; value: R } | null = null;
  return (...args) => {
    if (!last || last.args.some((x, i) => x !== args[i])) last = { args, value: fn(...args) };
    return last.value;
  };
}

/** Text kept up to `max` characters in all; the one used longest ago goes first. */
export function lru(max: number) {
  const m = new Map<string, string>();
  let size = 0;
  const drop = (k: string) => { const v = m.get(k); if (v != null) { size -= v.length; m.delete(k); } };
  return {
    has: (k: string) => m.has(k),
    get(k: string) {
      const v = m.get(k);
      if (v != null) { m.delete(k); m.set(k, v); }
      return v;
    },
    set(k: string, v: string) {
      drop(k);
      m.set(k, v);
      size += v.length;
      for (const old of m.keys()) { if (size <= max || old === k) break; drop(old); }
    },
    delete: drop,
    clear() { m.clear(); size = 0; },
  };
}
