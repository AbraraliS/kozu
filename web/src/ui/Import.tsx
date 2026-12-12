import { useMemo, useState } from "react";
import { duplicateLines } from "@app/actual";
import { isParty, type Account, type Txn } from "@app/money";
import { parseClause } from "@app/parse";
import { pageCurrency, formatMoney } from "@app/currency";
import { readStatement } from "../lib/statement";
import { Field, PageSelect, type ReviewedEntry } from "./EntryEditor";
import { GlassDialog } from "./GlassControls";

export function ImportStatement({ accounts, txns, close, save }: {
  accounts: Account[]; txns: Txn[]; close: () => void; save: (entries: ReviewedEntry[]) => void;
}) {
  const places = accounts.filter((a) => !a.archived && !isParty(a));
  const [account, setAccount] = useState(places.find((a) => a.kind === "bank")?.id || places[0]?.id || "");
  const [file, setFile] = useState<File>();
  const [parsed, setParsed] = useState<ReturnType<typeof readStatement>>();
  const [useDayFirst, setDayFirst] = useState<boolean>();
  const [skipped, setSkipped] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const duplicates = useMemo(() => duplicateLines(parsed?.rows || [], txns, account), [parsed, txns, account]);
  const queued = parsed?.rows.filter((row) => !duplicates.has(row.line) && !skipped.has(row.line)) || [];
  const currency = pageCurrency(accounts.find((page) => page.id === account));

  const read = async (order = useDayFirst) => {
    if (!file || busy) return;
    setBusy(true); setError("");
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error("Choose a CSV under 10 MB.");
      const result = readStatement(await file.text(), order);
      setParsed(result); setSkipped(new Set());
    } catch (err) { setParsed(undefined); setError((err as Error).message); }
    finally { setBusy(false); }
  };

  return <GlassDialog label="Import statement" onClose={close}>
    <h2>{parsed ? "Review statement" : "Import statement"}</h2>
    <form className="stack" onSubmit={(e) => {
      e.preventDefault();
      if (!parsed) { void read(); return; }
      try {
        save(queued.map((row) => {
          const guess = parseClause(`${row.note} ${row.amount}`, accounts);
          return { kind: row.kind, amount: row.amount, date: row.date, note: row.note, text: row.note, source: "import",
            from: row.kind === "expense" ? account : undefined, to: row.kind === "income" ? account : undefined,
            category: guess?.kind === row.kind ? guess.category : undefined };
        }));
      } catch (err) { setError((err as Error).message); }
    }}>
      <Field label="Statement page"><PageSelect accounts={places} value={account} onChange={setAccount} required /></Field>
      <Field label="CSV file"><input type="file" accept=".csv,text/csv,text/plain" className="field" onChange={(e) => { setFile(e.target.files?.[0]); setParsed(undefined); }} disabled={busy} /></Field>
      {parsed && <>
        <Field label="Date order"><select className="field" value={parsed.dayFirst ? "day" : "month"} disabled={busy} onChange={(e) => {
          const dayFirst = e.target.value === "day"; setDayFirst(dayFirst); void read(dayFirst);
        }}><option value="day">Day first</option><option value="month">Month first</option></select></Field>
        <p className="muted small">{queued.length} selected · {duplicates.size} already in Kozu · {parsed.skipped} unreadable</p>
        <div className="list import-rows">
          {parsed.rows.map((row) => <label key={row.line} className="item">
            <input type="checkbox" aria-label={`Import line ${row.line}`} checked={!duplicates.has(row.line) && !skipped.has(row.line)} disabled={duplicates.has(row.line)}
              onChange={(e) => { const next = new Set(skipped); if (e.target.checked) next.delete(row.line); else next.add(row.line); setSkipped(next); }} />
            <span className="grow"><span>{row.note || "Statement entry"}</span><small className="muted import-date">{row.date}{duplicates.has(row.line) ? " · Already in Kozu" : ""}</small></span>
            <b className="num">{formatMoney(row.kind === "expense" ? -row.amount : row.amount, currency)}</b>
          </label>)}
        </div>
      </>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form-actions"><button className="btn" type="button" onClick={close}>Close</button>
        <button className="btn primary" disabled={busy || !account || !file || (!!parsed && !queued.length)}>{busy ? "Reading…" : parsed ? "Import selected" : "Review"}</button></div>
    </form>
  </GlassDialog>;
}
