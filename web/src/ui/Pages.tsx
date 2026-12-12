import { useState } from "react";
import { KINDS, isParty, nowTime, today, type Account, type Kind, type Txn } from "@app/money";
import { CURRENCIES, formatMoney, pageCurrency } from "@app/currency";
import { ledger, meaning, periods } from "@app/ledger";
import { agingBuckets, openItems } from "@app/actual";
import { Field, PageSelect } from "./EntryEditor";
import { GlassDialog } from "./GlassControls";
import type { EntryFields, PageFields } from "../lib/workspace";

export function PageEditor({ page, close, save }: { page?: Account; close: () => void; save: (fields: PageFields) => void }) {
  const [draft, setDraft] = useState<PageFields>(page || { name: "", kind: "bank", opening: 0, openingDate: today() });
  const [error, setError] = useState("");
  const set = (patch: Partial<PageFields>) => setDraft({ ...draft, ...patch });
  const label = page ? "Edit page" : "New page";
  return <GlassDialog label={label} onClose={close}>
    <h2>{label}</h2>
    <form className="stack" onSubmit={(e) => {
      e.preventDefault();
      try { save(draft); } catch (err) { setError((err as Error).message); }
    }}>
      <Field label="Name"><input className="field" autoFocus required value={draft.name} onChange={(e) => set({ name: e.target.value })} /></Field>
      <div className="form-grid">
        <Field label="Kind"><select className="field" value={draft.kind} onChange={(e) => set({ kind: e.target.value as Kind })}>
          {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select></Field>
        <Field label="Opening balance"><input className="field num" type="number" step="any" value={draft.opening ?? ""} onChange={(e) => set({ opening: Number(e.target.value) })} /></Field>
        <Field label="Opening date"><input className="field" type="date" value={draft.openingDate || ""} onChange={(e) => set({ openingDate: e.target.value })} /></Field>
        <Field label="Currency"><select className="field" value={draft.currency || ""} onChange={(e) => set({ currency: e.target.value })}>
          <option value="">Home currency</option>{CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
        </select></Field>
        <Field label="Aliases"><input className="field" value={draft.aliases || ""} onChange={(e) => set({ aliases: e.target.value })} /></Field>
        <Field label="Colour"><input className="field" type="color" value={draft.color || "#808080"} onChange={(e) => set({ color: e.target.value })} /></Field>
      </div>
      <label className="check-field"><input type="checkbox" checked={!!draft.archived} onChange={(e) => set({ archived: e.target.checked })} /> Archived</label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form-actions"><button className="btn" type="button" onClick={close}>Close</button><button className="btn primary">Save</button></div>
    </form>
  </GlassDialog>;
}

export function PageDetail({ page, accounts, txns, back, edit, editEntry, settle }: {
  page: Account; accounts: Account[]; txns: Txn[]; back: () => void; edit: () => void; editEntry: (id: string) => void; settle: (fields: EntryFields) => void;
}) {
  const date = today();
  const choices = periods(date);
  const [period, setPeriod] = useState("all");
  const [settling, setSettling] = useState(false);
  const [via, setVia] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const selected = choices.find((p) => p.id === period);
  const book = ledger(page, txns, accounts, selected?.from, selected?.to);
  const posted = txns.filter((t) => t.date <= date);
  const balance = ledger(page, posted, accounts, undefined, date).closing;
  const cur = pageCurrency(page);
  const fm = (n: number) => formatMoney(n, cur);
  const party = isParty(page);
  const places = accounts.filter((a) => !isParty(a) && !a.archived && pageCurrency(a) === cur);
  const openingDate = page.openingDate || (page.createdAt ? new Date(page.createdAt).toISOString().slice(0, 10) : date);
  const { oldestDays, ...ages } = agingBuckets(openItems(page.id, posted, openingDate <= date ? page.opening : 0, openingDate), date);

  return <div className="stack">
    <div className="spread action-row"><button className="btn" onClick={back}>‹ Pages</button><button className="btn" onClick={edit}>Edit page</button></div>
    <section className="card summary-card stack">
      <h2>{page.name}</h2>
      <div><div className="muted small">{meaning(page, balance)}</div><div className="num big">{fm(party ? Math.abs(balance) : balance)}</div></div>
      {party && balance !== 0 && <div><button className="btn primary" onClick={() => { setError(""); setSettling(true); }}>Settle</button></div>}
    </section>
    {party && oldestDays > 0 && <section className="card stack">
      <h3>Debt age</h3><p className="muted">Oldest open amount · {oldestDays} days</p>
      <div className="form-grid">{Object.entries(ages).map(([range, amount]) => <div className="spread" key={range}><span>{range} days</span><b className="num">{fm(Math.abs(amount))}</b></div>)}</div>
    </section>}
    <div className="spread action-row"><h3>Ledger</h3>
      <select aria-label="Ledger period" className="field month-select" value={period} onChange={(e) => setPeriod(e.target.value)}>
        {choices.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
      </select>
    </div>
    <div className="list">
      <div className="item spread"><span>Opening</span><b className="num">{fm(book.opening)}</b></div>
      {book.rows.map((row) => <div className="item" key={row.id}>
        <div className="grow">
          {row.id === "opening" ? <span>{row.particulars}</span> : <button className="row-link" onClick={() => editEntry(row.id)}>{row.particulars}</button>}
          <div className="muted small">{row.date} · {row.dr ? "+" : "−"}{fm(row.dr || row.cr)}</div>
        </div>
        <b className="num">{fm(row.balance)}</b>
      </div>)}
      <div className="item spread"><span>Closing</span><b className="num">{fm(book.closing)}</b></div>
    </div>
    {settling && <GlassDialog label="Settle balance" onClose={() => setSettling(false)}>
      <h2>Settle balance</h2>
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        const value = amount === "" ? Math.abs(balance) : Number(amount);
        if (!places.some((a) => a.id === via) || !(value > 0 && value <= Math.abs(balance))) {
          setError("Choose a place and enter an amount up to the open balance.");
          return;
        }
        try {
          settle({ kind: "transfer", amount: value, from: balance > 0 ? page.id : via, to: balance > 0 ? via : page.id,
            date, time: nowTime(), note: value === Math.abs(balance) ? "Settled" : "Part payment" });
          setSettling(false); setAmount(""); setVia("");
        } catch (err) { setError((err as Error).message); }
      }}>
        <Field label="Via"><PageSelect accounts={places} value={via} onChange={setVia} required /></Field>
        <Field label="Amount"><input className="field num" type="number" step="any" min="0.001" max={Math.abs(balance)} value={amount} placeholder={String(Math.abs(balance))} onChange={(e) => setAmount(e.target.value)} /></Field>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="form-actions"><button className="btn" type="button" onClick={() => setSettling(false)}>Close</button><button className="btn primary" disabled={!places.length}>Save payment</button></div>
      </form>
    </GlassDialog>}
  </div>;
}
