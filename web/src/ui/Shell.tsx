import { Suspense, lazy, useEffect, useState, useSyncExternalStore } from "react";
import { addMoment } from "@app/diary";
import { setHomeCurrency } from "@app/currency";
import { setCustomCategories, type Account, type Txn } from "@app/money";
import { ofType, type Rec } from "../lib/records";
import { entriesCsv, settingsOf, type SearchHit } from "../lib/workspace";
import * as session from "../lib/session";
import { setCurrency } from "./format";
import { Logo } from "./Logo";
import { Days, Invest, Khata, Month, useMoney } from "./Money";
import { ThemeButton } from "./theme";
import { GlassChoices, Loading } from "./GlassControls";

const Notes = lazy(() => import("./Notes").then((m) => ({ default: m.Notes })));
const EntryDialog = lazy(() => import("./EntryEditor").then((m) => ({ default: m.EntryDialog })));
const PageEditor = lazy(() => import("./Pages").then((m) => ({ default: m.PageEditor })));
const PageDetail = lazy(() => import("./Pages").then((m) => ({ default: m.PageDetail })));
const DiaryScreen = lazy(() => import("./Diary").then((m) => ({ default: m.DiaryScreen })));
const Search = lazy(() => import("./Search").then((m) => ({ default: m.Search })));
const ImportStatement = lazy(() => import("./Import").then((m) => ({ default: m.ImportStatement })));
const SettingsScreen = lazy(() => import("./Settings").then((m) => ({ default: m.SettingsScreen })));

const TABS = ["Days", "Khata", "Month", "Notes", "Diary", "Invest"] as const;
type Tab = (typeof TABS)[number];
type Modal = { type: "entry" | "page"; record?: Rec; date?: string } | { type: "search"; query: string } | { type: "import" };
type Feedback = { label: string; undo?: () => void; error?: boolean };

const icons: Record<Tab, string> = {
  Days: "M5 4h14v16H5z M8 2v4m8-4v4M5 9h14m-10 4h6m-6 3h4",
  Khata: "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zm0 5h16m-5 4h2",
  Month: "M4 4v16h16M8 16v-4m5 4V8m5 8V5",
  Notes: "M5 4h10l4 4v12H5zm9 0v5h5M8 12h8m-8 4h6",
  Diary: "M4 5a3 3 0 0 1 3-3h13v19H7a3 3 0 0 1 0-6h13M8 6h8m-8 4h5",
  Invest: "m4 17 6-6 4 4 6-8m-5 0h5v5",
};
const desktop = window.matchMedia("(min-width: 1024px)");
const isDesktop = () => desktop.matches;
function subscribeLayout(change: () => void) {
  desktop.addEventListener("change", change);
  return () => desktop.removeEventListener("change", change);
}

export function Shell() {
  const s = session.useSession();
  const [picked, setTab] = useState<Tab>("Days");
  const [showSettings, setSettings] = useState(false);
  const [pageId, setPageId] = useState<string>();
  const [diaryDay, setDiaryDay] = useState<string>();
  const [note, setNote] = useState<{ id: string; visit: number }>();
  const [modal, setModal] = useState<Modal>();
  const [feedback, setFeedback] = useState<Feedback>();
  const m = useMoney(s.data, s.version);
  const settings = settingsOf(s.data);
  setCurrency(settings?.currency);
  setHomeCurrency(settings?.currency, settings?.rates);
  setCustomCategories(settings?.categories);
  const tabs = TABS.filter((t) => t !== "Invest" || m.holdings.length || m.ipos.length);
  const tab = tabs.includes(picked) ? picked : "Days";
  const vertical = useSyncExternalStore(subscribeLayout, isDesktop);
  const [idle, setIdle] = useState(session.idleMinutes());
  const updateIdle = (n: number) => { session.setIdleMinutes(n); setIdle(n); };
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!feedback || feedback.undo || feedback.error) return;
    const t = setTimeout(() => setFeedback(undefined), 3500);
    return () => clearTimeout(t);
  }, [feedback]);

  useEffect(() => {
    const shortcuts = (event: KeyboardEvent) => {
      const target = event.target;
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
        (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select, [role=textbox]")))) return;
      if (modal || document.querySelector("dialog[open]")) return;
      if (event.key === "/") { event.preventDefault(); setModal({ type: "search", query: "" }); }
      if (event.key.toLowerCase() === "n") { event.preventDefault(); setModal({ type: "entry", date: tab === "Diary" ? diaryDay : undefined }); }
    };
    window.addEventListener("keydown", shortcuts);
    return () => window.removeEventListener("keydown", shortcuts);
  }, [tab, diaryDay, modal]);

  const ago = s.lastSync ? Math.round((Date.now() - s.lastSync) / 60000) : null;
  const choose = (next: Tab) => { setTab(next); setSettings(false); };
  const close = () => setModal(undefined);
  const openSearch = (query = "") => setModal({ type: "search", query });
  const addEntry = (date?: string) => setModal({ type: "entry", date });
  const editEntry = (id: string) => {
    const record = s.data.recs.get(id);
    if (record?.type === "txn") setModal({ type: "entry", record });
  };
  const openDiary = (date: string) => { choose("Diary"); setDiaryDay(date); };
  const selectHit = (hit: SearchHit) => {
    close();
    switch (hit.type) {
      case "txn": editEntry(hit.id); break;
      case "account": choose("Khata"); setPageId(hit.id); break;
      case "note": choose("Notes"); setNote({ id: hit.id, visit: (note?.visit ?? 0) + 1 }); break;
      case "diary": if (hit.date) openDiary(hit.date); break;
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([entriesCsv(s.data)], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "kozu-entries.csv";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const page = m.accounts.find((a) => a.id === pageId);

  return (
    <div className="workspace">
      <header className="top">
        <div className="shell-brand"><Logo size={36} /><span aria-hidden="true">Kozu</span></div>
        <div className="shell-nav">
          <GlassChoices value={tab} onChange={choose} label="Kozu" panelId="workspace-panel" vertical={vertical}
            options={tabs.map((value) => ({
              value, label: value,
              icon: <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={icons[value]} /></svg>,
            }))} />
        </div>
        <div className="shell-status">
          <button className="status" onClick={() => session.syncNow()} title={s.error || "Sync now"}>
            <span className={`dot ${s.error ? "bad" : s.syncing ? "busy" : ""}`} />
            <span className="txt">{s.error ? "Sync issue" : s.syncing ? "Syncing" : ago === null ? "…" : ago < 1 ? "Up to date" : `${ago} min ago`}</span>
          </button>
          <select className="field lock-timer" value={idle} aria-label="Lock after" onChange={(e) => updateIdle(Number(e.target.value))}>
            {session.IDLE_OPTIONS.map((n) => <option key={n} value={n}>{n ? `Lock after ${n} min` : "Never lock"}</option>)}
          </select>
        </div>
        <div className="shell-actions">
          <ThemeButton />
          <button className="btn ink sm" onClick={() => session.lockAfterSync()}>Lock</button>
          {session.isRemembered() ? <button className="btn sm" onClick={() => session.signOut()} title="Forget this browser">Sign out</button> : null}
        </div>
      </header>
      <main className="shell">
        <div className="spread workspace-heading action-row">
          <h1 className="page-title">{showSettings ? "Settings" : tab}</h1>
          <div className="form-actions workspace-tools">
            <button className="btn primary sm" aria-keyshortcuts="N" onClick={() => addEntry(tab === "Diary" ? diaryDay : undefined)}>New entry</button>
            <button className="btn sm" aria-keyshortcuts="/" onClick={() => openSearch()}>Search</button>
            <button className="btn sm" aria-pressed={showSettings} onClick={() => setSettings(!showSettings)}>{showSettings ? "Back" : "Settings"}</button>
          </div>
        </div>
        {s.error ? <div className="error sync-error" role="alert">{s.error}</div> : null}
        <Suspense fallback={<Loading>Opening {showSettings ? "settings" : tab.toLowerCase()}</Loading>}>
          <div id="workspace-panel" className="tab-panel" role={showSettings ? "region" : "tabpanel"} aria-label={showSettings ? "Settings" : undefined}
            aria-labelledby={showSettings ? undefined : `workspace-panel-tab-${tabs.indexOf(tab)}`} tabIndex={0}>
            {s.syncing && !s.lastSync && !s.version && !s.error ? (
              <div className="card skeleton"><Loading>Syncing</Loading><i /><i /></div>
            ) : (
              <div key={showSettings ? "settings" : tab} className="view-enter">
                {showSettings ? <SettingsScreen settings={settings} accounts={m.accounts} idle={idle} setIdle={updateIdle} />
                  : tab === "Days" ? <Days m={m} editEntry={editEntry} addEntry={addEntry} openDiary={openDiary} />
                  : tab === "Khata" ? page ? <PageDetail key={page.id} page={page} accounts={m.accounts} txns={m.txns}
                    back={() => setPageId(undefined)} edit={() => setModal({ type: "page", record: s.data.recs.get(page.id) })} editEntry={editEntry}
                    settle={(fields) => { session.saveEntries([fields]); setFeedback({ label: "Payment saved" }); }} />
                    : <Khata m={m} openPage={setPageId} newPage={() => setModal({ type: "page" })} />
                  : tab === "Month" ? <Month m={m} settings={settings} exportCsv={download} importCsv={() => setModal({ type: "import" })} tagSearch={openSearch} />
                  : tab === "Notes" ? <Notes key={note?.visit} data={s.data} version={s.version} selected={note?.id} />
                  : tab === "Diary" ? <DiaryScreen data={s.data} date={diaryDay} setDate={setDiaryDay} addEntry={addEntry} editEntry={editEntry} />
                  : <Invest m={m} />}
              </div>
            )}
          </div>
        </Suspense>
      </main>
      <Suspense fallback={modal ? <div className="workspace-toast"><Loading>Opening</Loading></div> : null}>
        {modal?.type === "search" && <Search data={s.data} initial={modal.query} close={close} select={selectHit} />}
        {modal?.type === "page" && <PageEditor page={modal.record as (Rec & Account) | undefined} close={close} save={(fields) => {
          const saved = session.savePage(fields, modal.record); setPageId(saved.id); close(); setFeedback({ label: "Page saved" });
        }} />}
        {modal?.type === "entry" && <EntryDialog key={modal.record?.id || "new"} accounts={m.accounts} txns={m.txns}
          original={modal.record as (Rec & Txn) | undefined} date={modal.date} settings={settings} close={close}
          save={(drafts, rules) => {
            if (modal.record) session.saveEntry(drafts[0], modal.record);
            else session.saveEntries(drafts, rules);
            close(); setFeedback({ label: drafts.length > 1 ? "Entries saved" : "Entry saved" });
          }}
          remove={modal.record ? () => {
            const undo = session.deleteRecord(modal.record!); close(); setFeedback({ label: "Entry deleted", undo });
          } : undefined}
          saveWords={(date, text) => {
            const existing = ofType<Rec>(s.data, "diary").find((d) => d.date === date);
            session.saveDiary(addMoment(existing as Parameters<typeof addMoment>[0], date, text, new Date()), existing);
            setFeedback({ label: "Moment saved" });
          }} />}
        {modal?.type === "import" && <ImportStatement accounts={m.accounts} txns={m.txns} close={close} save={(rows) => {
          session.saveEntries(rows, true); close(); setFeedback({ label: `${rows.length} entries imported` });
        }} />}
      </Suspense>
      {feedback && <div className="workspace-toast" role={feedback.error ? "alert" : "status"}>
        <span>{feedback.label}</span>
        {feedback.undo && <button className="btn sm" onClick={() => {
          try { feedback.undo!(); setFeedback({ label: "Entry restored" }); }
          catch (err) { setFeedback({ label: (err as Error).message, error: true }); }
        }}>Undo</button>}
        <button type="button" className="btn icon sm" aria-label="Dismiss" onClick={() => setFeedback(undefined)}>×</button>
      </div>}
    </div>
  );
}
