import { useEffect, useState } from "react";
import { categoriesFor, cleanCatName, type Account, type CustomCat } from "@app/money";
import { cleanRule, describeRule, type Rule } from "@app/rules";
import { newId } from "@app/crypto";
import * as session from "../lib/session";
import type { LinkedBrowser } from "../lib/api";
import type { Settings, SettingsFields } from "../lib/workspace";
import { Field, PageSelect } from "./EntryEditor";
import { ThemeSelect } from "./theme";
import { when } from "./format";

export function SettingsScreen({ settings, accounts, idle, setIdle }: {
  settings?: Settings; accounts: Account[]; idle: number; setIdle: (n: number) => void;
}) {
  const [name, setName] = useState("");
  const [categoryKind, setCategoryKind] = useState<CustomCat["kind"]>("expense");
  const [rule, setRule] = useState<Partial<Rule> & { id?: string }>({ field: "any" });
  const [ruleStamp, setRuleStamp] = useState<number>();
  const [devices, setDevices] = useState<LinkedBrowser[]>();
  const [deviceError, setDeviceError] = useState("");
  const [error, setError] = useState("");
  const cats = settings?.categories || [];
  const rules = settings?.rules || [];
  const hidden = settings?.hiddenCats || [];
  const patch = (fields: SettingsFields, stamp = settings?.updatedAt) => session.saveSettings(fields, stamp);
  const attempt = (fn: () => void) => {
    try { setError(""); fn(); } catch (e) { setError((e as Error).message); }
  };
  const changeRule = (fields: Partial<Rule>) => {
    if (!rule.id) setRuleStamp(settings?.updatedAt);
    setRule({ ...rule, ...fields, id: rule.id ?? newId() });
  };

  useEffect(() => {
    let mounted = true;
    session.linkedBrowsers().then((res) => {
      if (mounted) setDevices(res.devices || []);
    }).catch(() => { if (mounted) setDeviceError("Could not load linked browsers."); });
    return () => { mounted = false; };
  }, []);

  return <div className="stack">
    <section className="card stack"><h2>Appearance and lock</h2>
      <Field label="Theme"><ThemeSelect /></Field>
      <Field label="Lock timer"><select className="field" value={idle} onChange={(e) => setIdle(Number(e.target.value))}>
        {session.IDLE_OPTIONS.map((n) => <option key={n} value={n}>{n ? `${n} minutes` : "Never lock"}</option>)}
      </select></Field>
    </section>
    <section className="card stack"><h2>Categories</h2>
      <form className="form-grid inline-form" onSubmit={(e) => { e.preventDefault(); attempt(() => {
        const clean = cleanCatName(name);
        if (!clean || categoriesFor(categoryKind).some(([cat]) => cat.toLowerCase() === clean.toLowerCase())) throw new Error("Enter a new category name.");
        patch({ categories: [...cats, { name: clean, kind: categoryKind }] }); setName("");
      }); }}>
        <Field label="Type"><select className="field" value={categoryKind} onChange={(e) => setCategoryKind(e.target.value as CustomCat["kind"])}>
          <option value="expense">Expense</option><option value="income">Income</option>
        </select></Field>
        <Field label="Name"><input className="field" value={name} onChange={(e) => setName(e.target.value)} required /></Field>
        <button className="btn primary">Add category</button>
      </form>
      <details><summary>Manage {categoryKind} categories</summary><div className="list">
        {categoriesFor(categoryKind).map(([label]) => {
          const custom = cats.some((cat) => cat.kind === categoryKind && cat.name === label);
          const key = `${categoryKind}:${label}`;
          return <div className="item spread" key={key}><span>{label}</span>
            {custom ? <button className="btn sm" aria-label={`Remove ${label}`} onClick={() => attempt(() =>
              patch({ categories: cats.filter((cat) => cat.kind !== categoryKind || cat.name !== label) }))}>Remove</button>
              : <button className="btn sm" aria-label={`${hidden.includes(key) ? "Show" : "Hide"} ${label}`} onClick={() => attempt(() =>
                patch({ hiddenCats: hidden.includes(key) ? hidden.filter((item) => item !== key) : [...hidden, key] }))}>{hidden.includes(key) ? "Show" : "Hide"}</button>}
          </div>;
        })}
      </div></details>
    </section>
    <section className="card stack"><h2>Rules</h2>
      {!!rules.length && <div className="list">{rules.map((item, index) => <div className="item action-row" key={item.id}>
        <button className="row-link grow" onClick={() => { setRule(item); setRuleStamp(settings?.updatedAt); }}>{describeRule(item, accounts)}{item.off ? " · Off" : ""}</button>
        {index > 0 && <button className="btn sm" aria-label={`Move rule ${index + 1} up`} onClick={() => attempt(() => {
          const next = [...rules]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; patch({ rules: next });
        })}>↑</button>}
        <button className="btn sm" aria-label={`Remove rule ${index + 1}`} onClick={() => attempt(() => {
          patch({ rules: rules.filter((r) => r.id !== item.id) }); if (rule.id === item.id) setRule({ field: "any" });
        })}>Remove</button>
      </div>)}</div>}
      <form className="stack" onSubmit={(e) => { e.preventDefault(); attempt(() => {
        const clean = cleanRule({ ...rule, id: rule.id || newId() });
        if (!clean) throw new Error("Add matching words and an action.");
        const next = rules.some((item) => item.id === clean.id) ? rules.map((item) => item.id === clean.id ? clean : item) : [...rules, clean];
        session.saveSettings({ rules: next }, ruleStamp); setRule({ field: "any" });
      }); }}>
        <div className="form-grid">
          <Field label="Contains"><input className="field" required value={rule.contains || ""} onChange={(e) => changeRule({ contains: e.target.value })} /></Field>
          <Field label="Match in"><select className="field" value={rule.field || "any"} onChange={(e) => changeRule({ field: e.target.value as Rule["field"] })}>
            <option value="any">Anywhere</option><option value="note">Note</option><option value="party">Person or business</option><option value="sender">SMS sender</option>
          </select></Field>
          <Field label="Entry type"><select className="field" value={rule.kind || ""} onChange={(e) => changeRule({ kind: (e.target.value || undefined) as Rule["kind"] })}>
            <option value="">Any</option><option value="expense">Expense</option><option value="income">Income</option>
          </select></Field>
          <Field label="Set category"><input className="field" value={rule.category || ""} onChange={(e) => changeRule({ category: e.target.value })} /></Field>
          <Field label="Minimum"><input className="field" type="number" min="0" step="any" value={rule.min ?? ""} onChange={(e) => changeRule({ min: e.target.value ? Number(e.target.value) : undefined })} /></Field>
          <Field label="Maximum"><input className="field" type="number" min="0" step="any" value={rule.max ?? ""} onChange={(e) => changeRule({ max: e.target.value ? Number(e.target.value) : undefined })} /></Field>
          <Field label="Set page"><PageSelect accounts={accounts} value={rule.page} onChange={(page) => changeRule({ page })} /></Field>
          <Field label="Set note"><input className="field" value={rule.note || ""} onChange={(e) => changeRule({ note: e.target.value })} /></Field>
        </div>
        <label className="check-field"><input type="checkbox" checked={!rule.off} onChange={(e) => changeRule({ off: !e.target.checked })} /> Enabled</label>
        <div className="form-actions">
          {rule.id && <button type="button" className="btn" onClick={() => setRule({ field: "any" })}>Clear</button>}
          <button className="btn primary">{rules.some((item) => item.id === rule.id) ? "Update rule" : "Add rule"}</button>
        </div>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
    <section className="card stack"><h2>Linked browsers</h2>
      {devices?.length ? <div className="list">{devices.map((device) => <div className="item spread" key={device.id}><span>{device.label}</span><span className="muted small">{when(device.lastSeen)}</span></div>)}</div>
        : <p className="muted">{deviceError || (devices ? "No linked browsers." : "Loading…")}</p>}
    </section>
  </div>;
}
