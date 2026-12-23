import { lazy, Suspense, useMemo, useState, type CSSProperties } from "react";
import { activeDays, balances, catOf, dayPage, flowOf, isParty, kindOf, monthKey, periodSummary, today, totals, type Account, type Txn } from "@app/money";
import { summary, holdingValue, TYPE_INFO, type Holding } from "@app/invest";
import { byStage, calc, collectFrom, ipoDay, ipoStage, ipoTotals, stageOf, type Ipo, type Stage } from "@app/ipo";
import { ofType, type Data } from "../lib/records";
import { dayLabel, money, monthLabel } from "./format";
import { formatMoney, pageCurrency, txnCurrency } from "@app/currency";
import { GlassChoices, Loading } from "./GlassControls";
import type { Settings } from "../lib/workspace";

const Budget = lazy(() => import("./Budget").then((m) => ({ default: m.Budget })));
const Reports = lazy(() => import("./Reports").then((m) => ({ default: m.Reports })));

export function useMoney(data: Data, version: number) {
  return useMemo(() => {
    const accounts = ofType<Account>(data, "account");
    const txns = ofType<Txn>(data, "txn");
    const diary = ofType<{ id: string; date: string; text: string }>(data, "diary");
    const holdings = ofType<Holding>(data, "holding");
    const ipos = ofType<Ipo>(data, "ipo").filter((i) => Array.isArray(i.apps)).sort((a, b) => ipoDay(b).localeCompare(ipoDay(a)));
    return { accounts, txns, diary, holdings, ipos };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, version]);
}
type M = ReturnType<typeof useMoney>;

const initial = (s: string) => (s || "?").trim().charAt(0).toUpperCase();
function Swatch({ a }: { a?: Account }) {
  const k = kindOf(a?.kind);
  const tint = a?.color || k.tint;
  return <span className="swatch" aria-hidden="true" style={{ "--swatch": tint } as CSSProperties}>{initial(a?.name || k.label)}</span>;
}

// ---------- Days ----------
export function Days({ m, editEntry, addEntry, openDiary }: { m: M; editEntry: (id: string) => void; addEntry: (date: string) => void; openDiary: (date: string) => void }) {
  const days = useMemo(() => {
    const set = new Set([...activeDays(m.txns), ...m.diary.filter((d) => d.text?.trim()).map((d) => d.date)]);
    return [...set].sort().reverse();
  }, [m]);
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked && days.includes(picked) ? picked : days[0] || today();
  const page = useMemo(() => dayPage(m.accounts, m.txns, day), [m, day]);
  const acc = (id?: string) => m.accounts.find((a) => a.id === id);
  const diary = m.diary.find((d) => d.date === day);


  return (
    <div className="days">
      <nav className="list daylist" aria-label="Days">
        {(days.length ? days.slice(0, 400) : [day]).map((d) => (
          <button key={d} className="item" aria-current={d === day} onClick={() => setPicked(d)}>
            <span className="grow">{dayLabel(d)}</span>
            <span className="faint small num">{d.slice(5).split("-").reverse().join("/")}</span>
          </button>
        ))}
      </nav>
      <section className="stack">
        <div className="card summary-card">
          <div className="spread report-heading">
            <h2>{dayLabel(day)}</h2>
            <time className="faint small num" dateTime={day}>{day}</time>
          </div>
          <div className="form-actions day-actions">
            <button className="btn sm" onClick={() => openDiary(day)}>Open diary</button>
            {days.length > 0 && <button className="btn sm" onClick={() => addEntry(day)}>Add to day</button>}
          </div>
          <div className="stats" style={{ marginTop: 14 }}>
            <div className="stat"><span className="muted small">In</span><b className="num pos">{money(page.income)}</b></div>
            <div className="stat"><span className="muted small">Out</span><b className="num neg">{money(page.expense)}</b></div>
            {page.moved ? <div className="stat"><span className="muted small">Moved</span><b className="num">{money(page.moved)}</b></div> : null}
          </div>
        </div>
        {diary?.text?.trim() ? <div className="card diary">{diary.text}</div> : null}
        {page.entries.length ? (
          <div className="list">
            {page.entries.map((t) => {
              const f = flowOf(t, m.accounts);
              const other = t.kind === "expense" ? acc(t.from) : t.kind === "income" ? acc(t.to) : acc(isParty(acc(t.to)) ? t.to : t.from);
              const title = t.note || (t.kind === "transfer" ? `${acc(t.from)?.name || "?"} → ${acc(t.to)?.name || "?"}` : t.category || "Entry");
              return (
                <button className="item" key={t.id} onClick={() => editEntry(t.id)}>
                  <span className="swatch" aria-hidden="true" style={{ "--swatch": catOf(t.kind, t.category)[2] } as CSSProperties}>{initial(t.category || title)}</span>
                  <div className="grow">
                    <div className="ellipsis">{title}</div>
                    <div className="faint small ellipsis">{[t.time, t.category, other?.name].filter(Boolean).join(" · ")}</div>
                  </div>
                  <b className={`num ${f === "income" ? "pos" : f === "expense" ? "neg" : "muted"}`}>{f === "income" ? "+" : f === "expense" ? "−" : ""}{formatMoney(t.amount, txnCurrency(t, m.accounts))}</b>
                </button>
              );
            })}
          </div>
        ) : null}
        {page.changed.length ? (
          <>
            <h3 className="section-head">Pages that moved</h3>
            <div className="list">
              {page.changed.map((c) => (
                <div className="item moved-item" key={c.account.id}>
                  <Swatch a={c.account} />
                  <span className="grow ellipsis">{c.account.name}</span>
                  <span className="balance-change num"><span className="faint small">{money(c.open)}</span><span className="faint">→</span><b>{money(c.close)}</b></span>
                </div>
              ))}
            </div>
          </>
        ) : null}
      </section>
    </div>
  );
}

// ---------- Khata ----------
export function Khata({ m, openPage, newPage }: { m: M; openPage: (id: string) => void; newPage: () => void }) {
  const bal = useMemo(() => balances(m.accounts, m.txns), [m]);
  const t = useMemo(() => totals(m.accounts, bal), [m, bal]);
  const live = m.accounts.filter((a) => !a.archived);
  const places = live.filter((a) => !isParty(a)).sort((a, b) => (bal[b.id] || 0) - (bal[a.id] || 0));
  const people = live.filter((a) => isParty(a)).sort((a, b) => Math.abs(bal[b.id] || 0) - Math.abs(bal[a.id] || 0));
  const row = (a: Account) => {
    const v = bal[a.id] || 0;
    const party = isParty(a);
    return (
      <button className="item" key={a.id} onClick={() => openPage(a.id)}>
        <Swatch a={a} />
        <div className="grow">
          <div className="ellipsis">{a.name}</div>
          <div className="faint small">{party ? (v > 0 ? "Owes you" : v < 0 ? "You owe" : "Settled") : kindOf(a.kind).label}</div>
        </div>
        <b className={`num ${party ? (v > 0 ? "pos" : v < 0 ? "neg" : "muted") : v < 0 ? "neg" : ""}`}>{formatMoney(party ? Math.abs(v) : v, pageCurrency(a))}</b>
      </button>
    );
  };
  return (
    <div className="stack">
      <div className="card summary-card balance-summary">
        <div className="muted small">Mine</div>
        <div className="big num">{money(t.mine)}</div>
        <div className="stats" style={{ marginTop: 12 }}>
          <div className="stat"><span className="muted small">In hand</span><b className="num">{money(t.inHand)}</b></div>
          {t.other ? <div className="stat"><span className="muted small">Other assets</span><b className="num">{money(t.other)}</b></div> : null}
          <div className="stat"><span className="muted small">Owed to me</span><b className="num pos">{money(t.owedToMe)}</b></div>
          <div className="stat"><span className="muted small">I owe</span><b className="num neg">{money(t.iOwe + t.dues)}</b></div>
        </div>
      </div>
      <div className="spread action-row"><h2>Pages</h2><button className="btn primary" onClick={newPage}>New page</button></div>
      <div className="grid2">
        <section>
          <div className="section-head"><h3>Places</h3></div>
          {places.length ? <div className="list">{places.map(row)}</div> : <div className="empty">No places yet.</div>}
        </section>
        <section>
          <div className="section-head"><h3>People</h3></div>
          {people.length ? <div className="list">{people.map(row)}</div> : <div className="empty">No people yet.</div>}
        </section>
      </div>
      {m.accounts.some((a) => a.archived) && <details><summary>Archived pages</summary><div className="list">{m.accounts.filter((a) => a.archived).map(row)}</div></details>}
    </div>
  );
}

// ---------- Month ----------
export function Month({ m, settings, exportCsv, importCsv, tagSearch }: { m: M; settings?: Settings; exportCsv: () => void; importCsv: () => void; tagSearch: (tag: string) => void }) {
  const months = useMemo(() => {
    const s = new Set(m.txns.map((t) => monthKey(t.date)).filter(Boolean));
    s.add(monthKey(today()));
    return [...s].sort().reverse();
  }, [m]);
  const [mon, setMon] = useState(months[0]);
  const [view, setView] = useState<"Summary" | "Budget" | "Reports">("Summary");
  const available = [...new Set([mon, ...months])].sort().reverse();
  const s = useMemo(() => periodSummary(m.txns, mon), [m, mon]);
  const top = s.byCat[0]?.[1] || 1;
  return (
    <div className="stack">
      <div className="spread report-heading">
        <h2>{monthLabel(mon)}</h2>
        <input type="month" className="field month-select" value={mon} aria-label="Month" onChange={(e) => { if (e.target.value) setMon(e.target.value); }} />
      </div>
      <div className="spread action-row">
        <GlassChoices label="Month view" value={view} onChange={setView} options={(["Summary", "Budget", "Reports"] as const).map((value) => ({ value, label: value }))} />
        <div className="form-actions">
          <button className="btn sm" onClick={exportCsv}>Export CSV</button><button className="btn sm" onClick={importCsv}>Import statement</button>
        </div>
      </div>
      <Suspense fallback={<Loading>Opening {view.toLowerCase()}</Loading>}>
        {view === "Budget" && <Budget key={mon} month={mon} txns={m.txns} settings={settings} tagSearch={tagSearch} />}
        {view === "Reports" && <Reports month={mon} txns={m.txns} accounts={m.accounts} holdings={m.holdings} />}
      </Suspense>
      {view === "Summary" && <>
      <div className="card stats summary-card">
        <div className="stat"><span className="muted small">Income</span><b className="num pos">{money(s.income)}</b></div>
        <div className="stat"><span className="muted small">Spent</span><b className="num neg">{money(s.expense)}</b></div>
        <div className="stat"><span className="muted small">Kept</span><b className={`num ${s.kept < 0 ? "neg" : ""}`}>{money(s.kept)}</b></div>
      </div>
      {s.byCat.length ? (
        <div className="card stack">
          <h3>Where it went</h3>
          <div className="category-grid">{s.byCat.map(([name, v]) => {
            const tint = catOf("expense", name)[2];
            return (
              <div className="category-row" key={name}>
                <div className="spread small"><span>{name}</span><span className="num">{money(v)} <span className="faint">{s.expense ? Math.round((v / s.expense) * 100) : 0}%</span></span></div>
                <div className="bar" style={{ marginTop: 6 }}><i style={{ width: `${Math.max(2, (v / top) * 100)}%`, background: tint }} /></div>
              </div>
            );
          })}</div>
        </div>
      ) : <div className="empty">Nothing spent this month.</div>}
      </>}
    </div>
  );
}

// ---------- Investments ----------
export function Invest({ m }: { m: M }) {
  const day = today();
  const s = useMemo(() => summary(m.holdings, day), [m, day]);
  const open = m.holdings.filter((h) => !h.closed);
  return (
    <div className="stack">
      {open.length ? <div className="card summary-card balance-summary">
        <div className="muted small">Worth now</div>
        <div className="big num">{money(s.current)}</div>
        <div className="stats" style={{ marginTop: 12 }}>
          <div className="stat"><span className="muted small">Put in</span><b className="num">{money(s.invested)}</b></div>
          <div className="stat"><span className="muted small">Gain</span><b className={`num ${s.gain < 0 ? "neg" : "pos"}`}>{money(s.gain, { sign: true })} <span className="small">{s.pct.toFixed(1)}%</span></b></div>
        </div>
      </div> : null}
      <div className="grid2">{s.byType.map((g) => (
        <section key={g.key}>
          <div className="section-head"><h3>{TYPE_INFO[g.key as keyof typeof TYPE_INFO]?.label || g.key}</h3><span className="num small muted">{money(g.current)}</span></div>
          <div className="list">
            {g.items.map((h) => {
              const v = holdingValue(h, day);
              return (
                <div className="item" key={h.id}>
                  <span className="swatch" aria-hidden="true" style={{ "--swatch": TYPE_INFO[h.asset]?.color || "#888" } as CSSProperties}>{initial(h.name)}</span>
                  <div className="grow"><div className="ellipsis">{h.name}</div><div className="faint small ellipsis">{[h.where, h.maturity ? `matures ${h.maturity}` : ""].filter(Boolean).join(" · ")}</div></div>
                  <b className="num">{money(v)}</b>
                </div>
              );
            })}
          </div>
        </section>
      ))}</div>
      {!open.length && !m.ipos.length ? <div className="empty">No investments synced.</div> : null}
      {m.ipos.length ? <Ipos list={m.ipos} /> : null}
    </div>
  );
}

// ---------- IPOs (read only: a change also moves khata entries, which the phone does) ----------
const STAGE: Record<Stage, string> = { applied: "Waiting for the result", holding: "Holding shares", collect: "Money to come back", done: "Done" };
function ipoLine(i: Ipo, a: Ipo["apps"][number]) {
  const c = calc(i, a);
  if (!a.result) return `${money(c.amount)} ${a.route === "send" ? "sent to apply" : "blocked in bank"}`;
  const bits = a.result === "no" ? ["Not allotted"] : [`${c.shares} shares`, c.sold ? (c.left ? `${c.sold} sold` : "all sold") : ""];
  return [...bits, c.due > 0.005 ? `${money(c.due)} to come back` : ""].filter(Boolean).join(" · ");
}
function Ipos({ list }: { list: Ipo[] }) {
  const sum = useMemo(() => ipoTotals(list), [list]);
  const people = useMemo(() => collectFrom(list), [list]);
  return (
    <section className="stack" aria-label="IPOs">
      <div className="card summary-card">
        <h2>IPOs</h2>
        <div className="stats" style={{ marginTop: 12 }}>
          <div className="stat"><span className="muted small">My profit</span><b className={`num ${sum.profit < 0 ? "neg" : "pos"}`}>{money(sum.profit, { sign: true })}</b></div>
          <div className="stat"><span className="muted small">Allotted</span><b className="num">{sum.allotted} of {sum.decided}</b></div>
          {sum.blocked ? <div className="stat"><span className="muted small">Blocked in bank</span><b className="num">{money(sum.blocked)}</b></div> : null}
          {sum.withThem ? <div className="stat"><span className="muted small">Sent to apply</span><b className="num">{money(sum.withThem)}</b></div> : null}
          {sum.due ? <div className="stat"><span className="muted small">To come back</span><b className="num">{money(sum.due)}</b></div> : null}
        </div>
      </div>
      {people.length ? <section>
        <div className="section-head"><h3>Who owes you</h3></div>
        <div className="list">{people.map((p) => <div className="item" key={p.page}><div className="grow"><div className="ellipsis">{p.name}</div><div className="faint small ellipsis">{p.ipos.join(", ")}</div></div><b className="num">{money(p.amount)}</b></div>)}</div>
      </section> : null}
      {byStage(list, ipoStage).map((g) => (
        <section key={g.stage}>
          <div className="section-head"><h3>{STAGE[g.stage]}</h3><span className="num small muted">{g.items.length}</span></div>
          <div className="list">
            {g.items.map((i) => {
              const c = ipoTotals([i]);
              return (
                <details className="ipo" key={i.id}>
                  <summary className="item">
                    <div className="grow"><div className="ellipsis">{i.name}</div><div className="faint small ellipsis">{[ipoDay(i), `${i.apps.length} applied`, i.listOn ? `lists ${i.listOn}` : ""].filter(Boolean).join(" · ")}</div></div>
                    <b className={`num ${c.profit < 0 ? "neg" : c.profit > 0 ? "pos" : ""}`}>{c.profit ? money(c.profit, { sign: true }) : c.blocked + c.withThem ? money(c.blocked + c.withThem) : ""}</b>
                  </summary>
                  {i.apps.map((a) => (
                    <div className="item" key={a.id}>
                      <div className="grow"><div className="ellipsis">{a.name}{a.lots > 1 ? ` · ${a.lots} lots` : ""}</div><div className="faint small">{ipoLine(i, a)}</div></div>
                      <span className="faint small">{stageOf(i, a) === "done" && a.result === "yes" ? money(calc(i, a).profit, { sign: true }) : ""}</span>
                    </div>
                  ))}
                </details>
              );
            })}
          </div>
        </section>
      ))}
      <p className="faint small">Add and change IPOs on your phone.</p>
    </section>
  );
}
