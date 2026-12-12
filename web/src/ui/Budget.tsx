import { useState } from "react";
import { budgetLeft, categoriesFor, coverOverspending, leftToPlan, monthKey, planFor, today, type Txn } from "@app/money";
import { moveBudget, tagTotals } from "@app/actual";
import type { Settings } from "../lib/workspace";
import * as session from "../lib/session";
import { Field } from "./EntryEditor";
import { money } from "./format";

export function Budget({ month, txns, settings, tagSearch }: { month: string; txns: Txn[]; settings?: Settings; tagSearch: (tag: string) => void }) {
  const plans = settings?.spendingPlans || {};
  const plan = planFor(plans, month);
  const roll = !!settings?.budgetRollover;
  const rows = budgetLeft(txns, plans, month, roll);
  const [category, setCategory] = useState("");
  const [target, setTarget] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const tags = tagTotals(txns, month);
  const all = [...new Set([...categoriesFor("expense").map(([name]) => name), ...Object.keys(plan)])].sort();
  const save = (next: Record<string, number>) => session.saveSettings({ spendingPlans: { ...plans, [month]: next } }, settings?.updatedAt);
  const attempt = (fn: () => void) => {
    try { setError(""); setFeedback(""); fn(); } catch (e) { setError((e as Error).message); }
  };
  return <div className="stack">
    <div className="card stack">
      <div className="spread action-row"><h3>Budget</h3><b className="num">{money(leftToPlan(txns, plan, month).left)} left to plan</b></div>
      <label className="check-field"><input type="checkbox" checked={roll} onChange={(e) => attempt(() => { session.saveSettings({ budgetRollover: e.target.checked }, settings?.updatedAt); })} /> Carry unspent to next month</label>
      <form className="form-grid inline-form" onSubmit={(e) => { e.preventDefault(); attempt(() => {
        if (!category || !all.includes(category) || !target || !Number.isFinite(Number(target))) throw new Error("Choose a category and target.");
        save({ ...plan, [category]: Number(target) }); setFeedback("Target saved");
      }); }}>
        <Field label="Category"><select className="field" value={category} required onChange={(e) => { setCategory(e.target.value); setTarget(String(plan[e.target.value] ?? "")); }}>
          <option value="">Choose category</option>{all.map((name) => <option key={name}>{name}</option>)}
        </select></Field>
        <Field label="Monthly target"><input className="field num" type="number" step="any" min="0" required value={target} onChange={(e) => setTarget(e.target.value)} /></Field>
        <button className="btn primary">Save target</button>
      </form>
      {!!rows.length && <div className="list">
        {rows.map((r) => <div className="item" key={r.name}>
          <div className="grow"><b>{r.name}</b><div className="muted small">{money(r.spent)} spent · {money(r.target)} target{r.carried ? ` · ${money(r.carried)} carried` : ""}</div></div>
          <b className={`num ${r.left < 0 ? "neg" : ""}`}>{money(r.left)} left</b>
        </div>)}
      </div>}
      {rows.some((r) => r.left < 0) && <div><button className="btn" onClick={() => attempt(() => {
        const covered = coverOverspending(rows, plan);
        if (!covered.moves.length) { setFeedback("No unspent budget to move."); return; }
        save(covered.plan); setFeedback("Budget moved");
      })}>Cover overspending</button></div>}
      {!!rows.length && <form className="form-grid inline-form" onSubmit={(e) => { e.preventDefault(); attempt(() => {
        const spare = rows.find((r) => r.name === from)?.left ?? 0;
        save(moveBudget(plan, from, to, Number(amount), spare)); setAmount(""); setFeedback("Budget moved");
      }); }}>
        <Field label="From category"><select className="field" value={from} required onChange={(e) => setFrom(e.target.value)}>
          <option value="">Choose category</option>{rows.map((r) => <option key={r.name}>{r.name}</option>)}
        </select></Field>
        <Field label="To category"><select className="field" value={to} required onChange={(e) => setTo(e.target.value)}>
          <option value="">Choose category</option>{all.map((name) => <option key={name}>{name}</option>)}
        </select></Field>
        <Field label="Amount"><input className="field num" type="number" step="any" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <button className="btn">Move budget</button>
      </form>}
      {error && <p className="error" role="alert">{error}</p>}
      {feedback && <p className="muted" role="status">{feedback}</p>}
    </div>
    {!!tags.length && <section className="card stack"><h3>Tags</h3><div className="list">
      {tags.map((t) => <button className="item spread" key={t.tag} onClick={() => tagSearch(`#${t.tag}`)}><span>#{t.tag}</span><b className="num">{money(t.spent)}</b></button>)}
    </div></section>}
    {!tags.length && month === monthKey(today()) && <p className="muted small">Add #tags in entry notes to group spending.</p>}
  </div>;
}
