import { expect, it } from "vitest";
import { lru, memoLast } from "../src/lib/lru";
import { memoryStore } from "../src/lib/store";
import { ICONS, PATHS } from "../src/ui/icon-paths";

it("works things out once for the same inputs", () => {
  let n = 0;
  const f = memoLast((a: object, b: number) => ({ a, b, n: ++n }));
  const x = {};
  expect(f(x, 1)).toBe(f(x, 1));
  expect(f({}, 1).n).toBe(2);
});
it("forgets what was used longest ago, never the newest", () => {
  const c = lru(10);
  c.set("a", "12345"); c.set("b", "12345"); c.get("a"); c.set("c", "12345");
  expect([c.has("a"), c.has("b"), c.has("c")]).toEqual([true, false, true]);
  c.set("big", "x".repeat(50));
  expect([c.has("a"), c.has("big")]).toEqual([false, true]);
  c.clear();
  expect(c.has("big")).toBe(false);
});
it("unlocking reads no photos and no deleted rows", async () => {
  const s = memoryStore();
  const row = { updatedAt: 1, dirty: 0 as const, blob: "x" };
  await s.putMany([{ ...row, id: "r", deleted: 0 }, { ...row, id: "gone", deleted: 1 }, { ...row, id: "p_1", deleted: 0 }]);
  expect((await s.records()).map((r) => r.id)).toEqual(["r"]);
});
it("every icon has its shapes", () => {
  for (const [name, file] of Object.entries(ICONS)) for (const w of ["r", "f", "d"] as const) expect(PATHS[file]?.[w], `${name} ${w}`).toMatch(/^M/);
  for (const n of ["add", "card", "edit"] as const) expect(PATHS[ICONS[n]].b).toMatch(/^M/);
});
