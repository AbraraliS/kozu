// Saving IPOs: the record, the holder's page, the "IPO shares" page and the khata entries, always in step.
import { cleanIds, IPO_PAGE_ID, planTxns, reconcile, type Demat, type Ipo } from "./ipo";
import type { IpoHint } from "./ipohints";
import type { Account, Txn } from "./money";
import { SETTINGS_ID, useVault, type Rec } from "./vault";

const v = () => useVault.getState();
const accounts = () => Object.values(v().data.account) as unknown as Account[];

// One at a time: two quick taps must not both see "no entry yet" and book it twice.
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run, run);
  queue = next.catch(() => {});
  return next;
}

/** The holder's khata page: the linked one, else one with that name, else a new one. */
async function pageFor(name: string, page?: string) {
  if (page && v().data.account[page]) return page;
  const same = accounts().find((a) => (a.kind === "person" || a.kind === "business") && a.name.trim().toLowerCase() === name.trim().toLowerCase());
  return same ? same.id : (await v().put("account", { name: name.trim(), kind: "person", opening: 0 })).id;
}

export async function saveDemat(d: Demat): Promise<Demat> {
  return inTurn(async () => {
    const s = (v().data.settings[SETTINGS_ID] || { id: SETTINGS_ID }) as Rec;
    const list: Demat[] = s.demats || [];
    const next: Demat = { ...d, id: d.id || `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: d.name.trim(), ids: cleanIds(d.ids), page: d.mine ? undefined : await pageFor(d.name, d.page) };
    await v().put("settings", { ...s, demats: list.some((x) => x.id === next.id) ? list.map((x) => (x.id === next.id ? next : x)) : [...list, next] });
    return next;
  });
}
/** Past applications keep their own copy, so removing a demat never changes a record. */
export const removeDemat = (id: string) => inTurn(async () => {
  const s = v().data.settings[SETTINGS_ID] as Rec | undefined;
  if (s) await v().put("settings", { ...s, demats: ((s.demats || []) as Demat[]).filter((d) => d.id !== id) });
});

const entriesOf = (id: string) => (Object.values(v().data.txn) as unknown as Txn[]).filter((t) => t.ipo === id).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

async function bringInStep(ipo: Ipo) {
  const plan = planTxns(ipo);
  if (!v().data.account[IPO_PAGE_ID] && plan.some((t) => t.from === IPO_PAGE_ID || t.to === IPO_PAGE_ID)) {
    await v().put("account", { id: IPO_PAGE_ID, name: "IPO shares", kind: "investment", opening: 0, hideOnToday: true });
  }
  // The bank's message may have come first and still be waiting as a new payment: join them, or it is counted twice.
  const waiting = Object.values(v().data.pending || {}) as any[];
  const used = new Set<string>();
  const near = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) <= 5 * 86400_000;
  const bankMsg = (t: { amount: number; from?: string; to?: string; date: string }) => {
    const p = waiting.find((x) => !used.has(x.id) && x.source === "sms" && x.proposal?.amount === t.amount && near(x.proposal.date, t.date)
      && ((t.from && t.from !== IPO_PAGE_ID && x.proposal.from === t.from) || (t.to && t.to !== IPO_PAGE_ID && x.proposal.to === t.to)));
    if (!p) return undefined;
    used.add(p.id);
    return [p.smsId, ...(p.also || [])].filter(Boolean).map(String);
  };
  const { add, change, drop } = reconcile(plan, entriesOf(ipo.id));
  if (add.length) await v().putMany("txn", add.map((t) => { const also = bankMsg(t); return also ? { ...t, also } : t; }) as any);
  for (const id of used) await v().remove("pending", id, { forever: true });
  for (const t of change) await v().put("txn", t as any); // one by one: put keeps the edit history
  for (const id of drop) await v().remove("txn", id, { forever: true });
}

export function saveIpo(ipo: Omit<Ipo, "id"> & { id?: string }): Promise<Ipo> {
  return inTurn(async () => {
    const apps = [];
    for (const a of ipo.apps) apps.push(a.mine ? a : { ...a, page: await pageFor(a.name, a.page) });
    const rec = (await v().put("ipo", { ...ipo, name: ipo.name.trim(), apps } as any)) as unknown as Ipo;
    await bringInStep(rec);
    return rec;
  });
}

/** Keep results found in messages on their IPO. Nothing in the khata changes. */
export function saveHints(found: { ipo: string; hint: IpoHint }[]) {
  return inTurn(async () => {
    for (const { ipo, hint } of found) {
      const i = v().data.ipo[ipo] as unknown as Ipo | undefined;
      if (i && !(i.hints || []).some((h) => h.id === hint.id)) await v().put("ipo", { ...i, hints: [...(i.hints || []), hint].slice(-20) } as any);
    }
  });
}

/** Delete an IPO with the entries it wrote. Returns an undo. */
export async function removeIpo(id: string) {
  const copy = { ...(v().data.ipo[id] as unknown as Ipo) };
  await inTurn(async () => {
    for (const t of entriesOf(id)) await v().remove("txn", t.id, { forever: true });
    await v().remove("ipo", id);
  });
  return () => saveIpo(copy);
}
