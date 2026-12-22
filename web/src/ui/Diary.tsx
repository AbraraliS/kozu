import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { addMoment, diaryBlocks, editMoment, MOODS, onThisDay, sortMoments, withBlocks, writtenDays, type DiaryRec } from "@app/diary";
import { addDays, monthKey, today, type Txn } from "@app/money";
import { type Data, type Rec, ofType } from "../lib/records";
import * as session from "../lib/session";
import { Field } from "./EntryEditor";
import { Loading } from "./GlassControls";
import { dayLabel, monthLabel } from "./format";
import type { EditorApi } from "./BlockEditor";

import { drawInto } from "./drawInto";

const BlockEditor = lazy(() => import("./BlockEditor"));
type Diary = Rec & DiaryRec;
export function DiaryScreen({ data, date, setDate, addEntry, editEntry }: {
  data: Data; date?: string; setDate: (day?: string) => void; addEntry: (day: string) => void; editEntry: (id: string) => void;
}) {
  const days = ofType<Diary>(data, "diary");
  const [picked, setMonth] = useState(monthKey(date || today()));
  const month = date ? monthKey(date) : picked;
  const written = writtenDays(days, month);
  const first = `${month}-01`;
  const dates: string[] = [];
  for (let day = first; day.startsWith(month) && dates.length < 31; day = addDays(day, 1)) dates.push(day);
  if (date) return <Day key={date} date={date} original={days.find((d) => d.date === date)} days={days}
    txns={ofType<Txn>(data, "txn").filter((t) => t.date === date)} editEntry={editEntry} addEntry={() => addEntry(date)}
    back={() => { setMonth(month); setDate(undefined); }} open={setDate} />;
  return <div className="stack">
    <div className="spread action-row"><h2>{monthLabel(month)}</h2><input className="field month-select" aria-label="Diary month" type="month" value={month} onChange={(e) => { if (e.target.value) setMonth(e.target.value); }} /></div>
    <div className="card calendar" aria-label={monthLabel(month)}>
      {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((label) => <span key={label} className="muted small">{label}</span>)}
      {dates.map((day, i) => <button className="btn calendar-day" key={day} aria-label={written.has(day) ? `${day}, has writing` : day} aria-current={day === today() ? "date" : undefined}
        style={i ? undefined : { gridColumnStart: (new Date(day + "T00:00:00").getDay() + 6) % 7 + 1 }}
        onClick={() => setDate(day)}>{Number(day.slice(8))}{written.has(day) && <i aria-hidden="true" />}</button>)}
    </div>
  </div>;
}

function Day({ date, original, days, back, open, txns, editEntry, addEntry }: {
  date: string; original?: Diary; days: Diary[]; back: () => void; open: (day: string) => void;
  txns: Txn[]; editEntry: (id: string) => void; addEntry: () => void;
}) {
  const [base, setBase] = useState(original);
  const [draft, setDraft] = useState<DiaryRec>(original || { date });
  const [moment, setMoment] = useState("");
  const [editing, setEditing] = useState<string>();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const api = useRef<EditorApi | null>(null);
  const fresh = useRef(new Map<string, string>());
  const now = useRef({ draft, base });
  const dirty = useRef(false);
  // The editor calls back between renders, so the newest day is kept in a ref and never rebuilt from an old one.
  const update = (next: DiaryRec) => { now.current.draft = next; dirty.current = true; setDraft(next); setSaved(false); };
  /** Saves a moment after typing stops, on leaving the page and on closing the tab: writing is never lost. */
  const save = () => {
    if (!dirty.current || !session.getView().open) return;
    try {
      const rec = session.saveDiary(now.current.draft, now.current.base) as Diary;
      now.current = { draft: rec, base: rec };
      dirty.current = false;
      setBase(rec); setDraft(rec); setSaved(true); setError("");
    } catch (err) { setError((err as Error).message); }
  };
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => { const h = setTimeout(() => latest.current(), 900); return () => clearTimeout(h); }, [draft]);
  useEffect(() => {
    const hide = () => latest.current();
    window.addEventListener("pagehide", hide);
    return () => { window.removeEventListener("pagehide", hide); latest.current(); };
  }, []);
  const draw = (id?: string) => drawInto(api, id, id ? fresh.current.get(id) || session.photo(id) : null, (k, url) => fresh.current.set(k, url), setError);
  const finishMoment = () => {
    if (editing) update(editMoment(draft, editing, moment));
    else if (moment.trim()) update(addMoment(draft, date, moment, new Date()));
    setMoment(""); setEditing(undefined);
  };
  return <div className="stack">
    <div className="spread action-row"><button className="btn" onClick={back}>‹ Month</button><span className="muted small">{date}</span></div>
    <h2>{dayLabel(date)}</h2>
    <div className="card diary-editor stack">
      <Field label="Mood"><select className="field" value={draft.mood ?? ""} onChange={(e) => update({ ...draft, mood: Number(e.target.value) || undefined })}>
        <option value="">No mood</option>{MOODS.map((mood, i) => <option key={mood} value={i + 1}>{mood}</option>)}
      </select></Field>
      <Suspense fallback={<Loading>Opening diary</Loading>}><BlockEditor blocks={diaryBlocks(draft)} onChange={(blocks) => update(withBlocks(now.current.draft, blocks))}
        placeholder="How was the day?" label="Diary" file={(id) => fresh.current.get(id) || session.photo(id)} api={api} onDraw={draw} /></Suspense>
      <h3>Moments</h3>
      {!!draft.moments?.length && <div className="list">{sortMoments(draft.moments).map((m) => <button className="item" key={m.id}
        onClick={() => { setMoment(m.text); setEditing(m.id); }}><span className="num muted">{m.at}</span><span>{m.text}</span></button>)}</div>}
      <form className="toolbar action-row" onSubmit={(e) => { e.preventDefault(); finishMoment(); }}>
        <input className="field" aria-label="Moment" value={moment} onChange={(e) => setMoment(e.target.value)} placeholder="Write a moment" />
        <button className="btn" disabled={!editing && !moment.trim()}>{editing ? "Update moment" : "Add moment"}</button>
        {editing && <button className="btn danger" type="button" onClick={() => { update(editMoment(draft, editing, "")); setEditing(undefined); setMoment(""); }}>Remove</button>}
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form-actions">
        {saved && <span role="status" className="muted">Saved</span>}
        <button className="btn" type="button" onClick={() => draw()}>Draw</button>
        <button className="btn primary" onClick={() => { if (editing || moment.trim()) finishMoment(); dirty.current = true; save(); }}>Save day</button>
      </div>
    </div>
    <div className="spread action-row"><h3>Entries</h3><button className="btn" onClick={addEntry}>New entry</button></div>
    {txns.length > 0 && <div className="list">{txns.map((t) => <button className="item" key={t.id} onClick={() => editEntry(t.id)}>{t.note || t.category || "Entry"}<span className="grow" />{t.time}</button>)}</div>}
    {onThisDay(date, days).map((past) => <button key={past.date} className="btn" onClick={() => open(past.date)}>{past.label} · {dayLabel(past.date)}</button>)}
  </div>;
}
