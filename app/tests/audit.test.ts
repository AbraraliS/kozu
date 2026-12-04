import { describe, expect, it } from "vitest";
import { auditLog, withRevision } from "../src/lib/audit";

describe("audit trail", () => {
  it("keeps the old values when something that matters changes", () => {
    const prev = { id: "a", kind: "expense", amount: 500, from: "cash", date: "2026-12-01", category: "Fuel", updatedAt: 1 };
    const r = withRevision(prev, { ...prev, amount: 600 }, 100)!;
    expect(r).toEqual([{ at: 100, kind: "expense", amount: 500, from: "cash", date: "2026-12-01", category: "Fuel" }]);
    expect(withRevision(prev, { ...prev, updatedAt: 5 }, 200)).toBeUndefined(); // nothing changed
  });
  it("caps the history at 20 versions", () => {
    let t: any = { id: "a", kind: "expense", amount: 1, date: "2026-12-01" };
    for (let i = 2; i <= 30; i++) { const next = { ...t, amount: i }; next.rev = withRevision(t, next, i); t = next; }
    expect(t.rev.length).toBe(20);
    expect(t.rev[19].amount).toBe(29);
  });
  it("lists added, edited and deleted, newest first", () => {
    const t = { id: "a", kind: "expense", amount: 600, createdAt: 10, updatedAt: 50, rev: [{ at: 50, amount: 500 }] };
    const log = auditLog([t], [{ of: "txn", deletedAt: 90, rec: { id: "b", amount: 70 } }], (x) => `₹${x.amount}`);
    expect(log.map((e) => e.what)).toEqual(["deleted", "edited", "added"]);
    expect(log[1]).toMatchObject({ amount: 600, before: 500 });
    expect(log[2]).toMatchObject({ amount: 500 });
  });
});
