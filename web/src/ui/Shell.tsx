import { useEffect, useState } from "react";
import { ofType } from "../lib/records";
import * as session from "../lib/session";
import { setCurrency } from "./format";
import { Logo } from "./Logo";
import { Days, Invest, Khata, Month, useMoney } from "./Money";
import { Notes } from "./Notes";
import { ThemeButton } from "./theme";

const TABS = ["Days", "Khata", "Month", "Notes", "Invest"] as const;
type Tab = (typeof TABS)[number];

export function Shell() {
  const s = session.useSession();
  const [tab, setTab] = useState<Tab>("Days");
  const m = useMoney(s.data, s.version);
  const settings = ofType<{ currency?: string }>(s.data, "settings")[0];
  setCurrency(settings?.currency);
  const tabs = TABS.filter((t) => t !== "Invest" || m.holdings.length);
  const [idle, setIdle] = useState(session.idleMinutes());
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  const ago = s.lastSync ? Math.round((Date.now() - s.lastSync) / 60000) : null;

  return (
    <>
      <header className="top">
        <div className="top-inner">
          <Logo size={34} />
          <div className="tabs" role="tablist">
            {tabs.map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t}</button>)}
          </div>
          <span className="grow" />
          <button className="status" style={{ border: 0, background: "transparent" }} onClick={() => session.syncNow()} title={s.error || "Sync now"}>
            <span className={`dot ${s.error ? "bad" : s.syncing ? "busy" : ""}`} />
            <span className="txt">{s.error ? "Offline" : s.syncing ? "Syncing" : ago === null ? "…" : ago < 1 ? "Up to date" : `${ago} min ago`}</span>
          </button>
          <select className="btn sm" style={{ appearance: "none" }} value={idle} aria-label="Lock after"
            onChange={(e) => { const n = Number(e.target.value); session.setIdleMinutes(n); setIdle(n); }}>
            {session.IDLE_OPTIONS.map((n) => <option key={n} value={n}>{n ? `Lock after ${n} min` : "Never lock"}</option>)}
          </select>
          <ThemeButton />
          <button className="btn ink sm" onClick={() => session.lock()}>Lock</button>
          {session.isRemembered() ? <button className="btn sm" onClick={() => session.signOut()} title="Forget this browser">Sign out</button> : null}
        </div>
      </header>
      <main className="shell">
        {s.error ? <div className="error" role="status" style={{ marginTop: 12 }}>{s.error}</div> : null}
        {tab === "Days" ? <Days m={m} /> : tab === "Khata" ? <Khata m={m} /> : tab === "Month" ? <Month m={m} /> : tab === "Notes" ? <Notes data={s.data} version={s.version} /> : <Invest m={m} />}
      </main>
    </>
  );
}
