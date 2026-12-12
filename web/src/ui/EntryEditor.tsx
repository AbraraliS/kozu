import { Children, cloneElement, isValidElement, useId, useState, type ReactElement, type ReactNode } from "react";
import { addDays, categoriesFor, nowTime, today, type Account, type Txn, type TxnKind } from "@app/money";
import { pageCurrency } from "@app/currency";
import { parseDiary, type Proposal } from "@app/parse";
import { homeMoment } from "@app/diary";
import type { Split } from "@app/postings";
import { entryFields, type EntryFields, type Settings } from "../lib/workspace";
import { GlassDialog } from "./GlassControls";
import { applyRules } from "@app/rules";
import { when } from "./format";

export function Field({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return <div className="form-field">
    <label className="small muted" htmlFor={id}>{label}</label>
    {Children.map(children, (child, index) => index === 0 && isValidElement(child)
      ? cloneElement(child as ReactElement<{ id?: string }>, { id }) : child)}
  </div>;
}

export function PageSelect({ id, accounts, value, onChange, required = false }: {
  id?: string; accounts: Account[]; value?: string; onChange: (value: string) => void; required?: boolean;
}) {
  const missing = value && !accounts.some((a) => a.id === value);
  return <select id={id} className="field" value={value || ""} onChange={(e) => onChange(e.target.value)} required={required}>
    <option value="">Choose page</option>
    {missing ? <option value={value}>{value.startsWith("new:") ? `New: ${value.slice(4)}` : "Unavailable page"}</option> : null}
    {accounts.filter((a) => !a.archived || a.id === value).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
  </select>;
}

export function EntryInputs({ draft, onChange, accounts, hidden, compact = false }: {
  draft: EntryFields; onChange: (patch: Partial<EntryFields>) => void; accounts: Account[]; hidden?: string[]; compact?: boolean;
}) {
  const categories = useId();
  const splits = draft.splits || [];
  const visibleCats = categoriesFor(draft.kind).filter(([name]) => !hidden?.includes(draft.kind + ":" + name));
  const from = accounts.find((a) => a.id === draft.from);
  const to = accounts.find((a) => a.id === draft.to);
  const cross = draft.kind === "transfer" && !!draft.from && !!draft.to && pageCurrency(from) !== pageCurrency(to);
  const setSplit = (i: number, patch: Partial<Split>) => onChange({ splits: splits.map((s, j) => i === j ? { ...s, ...patch } : s) });
  return <div className="stack">
    <div className="form-grid">
      <Field label="Type"><select className="field" value={draft.kind} onChange={(e) => onChange({ kind: e.target.value as TxnKind, splits: undefined, toAmount: undefined })}>
        <option value="expense">Expense</option><option value="income">Income</option><option value="transfer">Transfer</option>
      </select></Field>
      <Field label="Amount"><input className="field num" required type="number" min="0.001" step="any" value={draft.amount || ""} onChange={(e) => onChange({ amount: Number(e.target.value) })} /></Field>
      {draft.kind !== "income" && <Field label="From"><PageSelect accounts={accounts} value={draft.from} onChange={(from) => onChange({ from, toAmount: undefined })} required /></Field>}
      {draft.kind !== "expense" && <Field label="To"><PageSelect accounts={accounts} value={draft.to} onChange={(to) => onChange({ to, toAmount: undefined })} required /></Field>}
      {cross && <Field label={`Received (${pageCurrency(to)})`}><input className="field num" required type="number" min="0.001" step="any" value={draft.toAmount || ""} onChange={(e) => onChange({ toAmount: Number(e.target.value) })} /></Field>}
      {draft.kind !== "transfer" && <Field label="Category"><input className="field" list={categories} value={draft.category || ""} onChange={(e) => onChange({ category: e.target.value })} />
        <datalist id={categories}>{visibleCats.map(([name]) => <option value={name} key={name} />)}</datalist></Field>}
      <Field label="Date"><input className="field" type="date" required value={draft.date} onChange={(e) => onChange({ date: e.target.value })} /></Field>
      <Field label="Time"><input className="field" type="time" value={draft.time || ""} onChange={(e) => onChange({ time: e.target.value })} /></Field>
    </div>
    <Field label="Note"><input className="field" value={draft.note || ""} onChange={(e) => onChange({ note: e.target.value })} /></Field>
    {(!compact || splits.length > 0) && (!cross || splits.length > 0) && <div className="stack">
      {splits.map((split, index) => <fieldset className="split-fields" key={index}>
        <legend>Split {index + 1}</legend>
        <div className="form-grid">
          <Field label="Amount"><input className="field num" type="number" min="0.001" step="any" required value={split.amount || ""} onChange={(e) => setSplit(index, { amount: Number(e.target.value) })} /></Field>
          <Field label="Page"><PageSelect accounts={accounts} value={split.acct} onChange={(acct) => setSplit(index, { acct })} required={draft.kind === "transfer"} /></Field>
          {!split.acct && draft.kind !== "transfer" && <Field label="Category"><input className="field" list={categories} value={split.category || ""} onChange={(e) => setSplit(index, { category: e.target.value })} /></Field>}
          <Field label="Note"><input className="field" value={split.note || ""} onChange={(e) => setSplit(index, { note: e.target.value })} /></Field>
        </div>
        <button type="button" className="btn sm" onClick={() => onChange({ splits: splits.filter((_, i) => i !== index) })}>Remove split</button>
      </fieldset>)}
      {!cross && <button className="btn sm" type="button" onClick={() => onChange({ splits: [...splits, { amount: 0 }] })}>Add split</button>}
    </div>}
  </div>;
}

export type ReviewedEntry = EntryFields & Partial<Proposal>;
export function EntryDialog({ accounts, txns, original, date, settings, close, save, remove, saveWords }: {
  accounts: Account[]; txns: Txn[]; original?: Txn; date?: string; settings?: Settings; close: () => void;
  save: (drafts: ReviewedEntry[], applyRules: boolean) => void;
  remove?: () => void; saveWords: (date: string, words: string) => void;
}) {
  const [mode, setMode] = useState<"form" | "quick" | "review">(original ? "form" : "quick");
  const defaultDay = date || today();
  const first = accounts.find((a) => !a.archived && a.kind === "cash") || accounts.find((a) => !a.archived);
  const [draft, setDraft] = useState<EntryFields>(original ?? { kind: "expense", category: "Other", amount: 0, from: first?.id, to: first?.id, date: defaultDay, time: defaultDay === today() ? nowTime() : undefined });
  const [text, setText] = useState("");
  const [review, setReview] = useState<{ index: number; entry: ReviewedEntry }[]>([]);
  const [words, setWords] = useState({ text: "", date: defaultDay });
  const [unsupported, setUnsupported] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const attempt = (fn: () => void) => { try { setError(""); fn(); } catch (e) { setError((e as Error).message); } };
  const read = () => {
    const cutoff = addDays(defaultDay, -14);
    const parsed = parseDiary(text, accounts.filter((a) => !a.archived), defaultDay, txns.filter((t) => t.date >= cutoff && t.date <= defaultDay));
    setReview(parsed.entries.filter((p) => !p.action).map((p, index) => ({ index, entry: { ...p, source: "diary" } })));
    setUnsupported(parsed.entries.filter((p) => p.action).map((p) => p.text));
    setWords(homeMoment(parsed.words, parsed.entries.map((p) => p.date), defaultDay));
    setMode("review");
  };

  return <GlassDialog label={original ? "Edit entry" : "New entry"} onClose={close}>
    <h2>{original ? "Edit entry" : mode === "review" ? "Review entries" : "New entry"}</h2>
    <form className="stack" onSubmit={(e) => { e.preventDefault(); attempt(() => {
      if (mode === "quick") read();
      else if (mode === "form") save([entryFields(draft, accounts)], false);
      else if (review.length) save(review.map(({ entry }) => entry), true);
    }); }}>
      {mode === "quick" && <Field label="Quick add"><textarea className="field" rows={3} autoFocus required value={text} placeholder="petrol 500 cash" onChange={(e) => setText(e.target.value)} /></Field>}
      {mode === "form" && <EntryInputs draft={draft} accounts={accounts} hidden={settings?.hiddenCats} onChange={(patch) => setDraft({ ...draft, ...patch })} />}
      {mode === "review" && <>
        {review.map(({ index, entry }) => {
          const ruled = applyRules(settings?.rules, entry, { accounts });
          const page = (id?: string) => accounts.find((a) => a.id === id)?.name || id?.replace(/^new:/, "");
          return <fieldset className="split-fields" key={index}>
          <legend>{entry.confidence === "low" ? "Check entry" : "Entry"} {index + 1}</legend>
          <EntryInputs draft={entry} compact accounts={accounts} hidden={settings?.hiddenCats} onChange={(patch) => setReview(review.map((row) => row.index === index ? { index, entry: { ...entry, ...patch } } : row))} />
          {!!ruled.used.length && <p className="muted small">After rules · {[
            ruled.entry.kind, ruled.entry.category, page(ruled.entry.from), page(ruled.entry.to), ruled.entry.note,
          ].filter(Boolean).join(" · ")}</p>}
          <button className="btn sm" type="button" onClick={() => setReview(review.filter((r) => r.index !== index))}>Skip entry</button>
        </fieldset>;
        })}
        {unsupported.length > 0 && <div className="muted small">Open the entry or page to make this change. {unsupported.join(" · ")}</div>}
        {words.text && <div className="card stack"><p>{words.text}</p><button className="btn sm" type="button" onClick={() => attempt(() => {
          saveWords(words.date, words.text); setWords({ ...words, text: "" });
        })}>Save as moment</button></div>}
        {!review.length && !words.text && <p className="muted">No entries to review.</p>}
      </>}
      {error && <p className="error" role="alert">{error}</p>}
      {!!original?.rev?.length && <details><summary>Edit history</summary><div className="list">
        {[...original.rev].reverse().map((rev, i) => <div className="item spread" key={i}>
          <span>{rev.note || rev.category || rev.kind}</span><span className="num">{rev.amount}</span><time className="muted small" dateTime={new Date(rev.at).toISOString()}>{when(rev.at)}</time>
        </div>)}
      </div></details>}
      {confirmDelete && <p role="status">Move this entry to the recycle bin?</p>}
      <div className="form-actions">
        {remove && <button className="btn danger" type="button" onClick={() => confirmDelete ? attempt(remove) : setConfirmDelete(true)}>{confirmDelete ? "Confirm delete" : "Delete"}</button>}
        {!original && mode !== "form" && <button className="btn" type="button" onClick={() => { setError(""); setMode(mode === "review" ? "quick" : "form"); }}>{mode === "review" ? "Back" : "Manual entry"}</button>}
        {!original && mode === "form" && <button className="btn" type="button" onClick={() => { setError(""); setMode("quick"); }}>Quick add</button>}
        <button className="btn" type="button" onClick={close}>Close</button>
        <button className="btn primary" type="submit" disabled={mode === "review" && !review.length}>{mode === "quick" ? "Review" : "Save"}</button>
      </div>
    </form>
  </GlassDialog>;
}
