// The audit trail for entries: what changed, when. Pure, so it is tested; vault.put calls withRevision.
const AUDITED = ["kind", "amount", "from", "to", "date", "category", "note", "splits"] as const;
/** The revision list after an edit: the old version appended when anything that matters changed. */
export function withRevision(prev: any, next: any, at: number) {
  const list = (prev.rev || []) as any[];
  const changed = AUDITED.some((k) => JSON.stringify(prev[k] ?? null) !== JSON.stringify(next[k] ?? null));
  if (!changed) return list.length ? list : undefined;
  const snap: any = { at }; // when it was edited; the fields are the values before the edit
  for (const k of AUDITED) if (prev[k] !== undefined) snap[k] = prev[k];
  return [...list, snap].slice(-20);
}

export type AuditEvent = { at: number; what: "added" | "edited" | "deleted"; id: string; title: string; amount: number; before?: number };

/** Every change to entries, newest first: added, each edit (from rev), deletions (from the recycle bin). */
export function auditLog(txns: any[], bin: any[], title: (t: any) => string): AuditEvent[] {
  const out: AuditEvent[] = [];
  for (const t of txns) {
    const revs: any[] = t.rev || [];
    const first = revs[0] || t;
    out.push({ at: t.createdAt || 0, what: "added", id: t.id, title: title({ ...t, ...first }), amount: first.amount });
    revs.forEach((r, i) => {
      const after = revs[i + 1] || t;
      out.push({ at: r.at, what: "edited", id: t.id, title: title({ ...t, ...after }), amount: after.amount, before: r.amount });
    });
  }
  for (const b of bin) if (b.of === "txn" && b.rec) out.push({ at: b.deletedAt || 0, what: "deleted", id: b.rec.id, title: title(b.rec), amount: b.rec.amount });
  return out.sort((a, b) => b.at - a.at);
}
