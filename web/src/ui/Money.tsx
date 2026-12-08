import { useMemo, useState } from "react";
import { activeDays, balances, catOf, dayPage, flowOf, isParty, kindOf, monthKey, periodSummary, today, totals, type Account, type Txn } from "@app/money";
import { summary, holdingValue, TYPE_INFO, type Holding } from "@app/invest";
import { ofType, type Data } from "../lib/records";
import { dayLabel, money, monthLabel } from "./format";

export function useMoney(data: Data, version: number) {
  return useMemo(() => {
    const accounts = ofType<Account>(data, "account");
    const txns = ofType<Txn>(data, "txn");
    const diary = ofType<{ id: string; date: string; text: string }>(data, "diary");
    const holdings = ofType<Holding>(data, "holding");
    return { accounts, txns, diary, holdings };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, version]);
}
type M = ReturnType<typeof useMoney>;

const initial = (s: string) => (s || "?").trim().charAt(0).toUpperCase();
function Swatch({ a }: { a?: Account }) {
  const k = kindOf(a?.kind);
  const tint = a?.color || k.tint;
  return <span className="swatch" style={{ background: `${tint}22`, color: tint }}>{initial(a?.name || k.label)}</span>;
}

// ---------- Days ----------
export function Days({ m }: { m: M }) {
  const days = useMemo(() => {
    const set = new Set([...activeDays(m.txns), ...m.diary.filter((d) => d.text?.trim()).map((d) => d.date)]);
    return [...set].sort().reverse();
  }, [m]);
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked && days.includes(picked) ? picked : days[0] || today();
  const page = useMemo(() => dayPage(m.accounts, m.txns, day), [m, day]);
  const acc = (id?: string) => m.accounts.find((a) => a.id === id);
  const diary = m.diary.find((d) => d.date === day);

  if (!days.length) return <div className="empty">No entries yet. Write your day on the phone; it shows here in seconds.</div>;
  return (
    <div className="days">
      <nav className="list daylist" aria-label="Days">
        {days.slice(0, 400).map((d) => (
          <button key={d} className="item" aria-current={d === day} onClick={() => setPicked(d)}>
            <span className="grow">{dayLabel(d)}</span>
            <span className="faint small num">{d.slice(5).split("-").reverse().join("/")}</span>
          </button>
        ))}
      </nav>
      <section className="stack">
        <div className="card">
          <div className="spread">
            <h2>{dayLabel(day)}</h2>
            <span className="faint small">{day}</span>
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
                <div className="item" key={t.id}>
                  <span className="swatch" style={{ background: `${catOf(t.kind, t.category)[2]}22`, color: catOf(t.kind, t.category)[2] }}>{initial(t.category || title)}</span>
                  <div className="grow">
                    <div className="ellipsis">{title}</div>
                    <div className="faint small ellipsis">{[t.time, t.category, other?.name].filter(Boolean).join(" · ")}</div>
                  </div>
                  <b className={`num ${f === "income" ? "pos" : f === "expense" ? "" : "muted"}`}>{f === "income" ? "+" : f === "expense" ? "−" : ""}{money(t.amount)}</b>
                </div>
              );
            })}
          </div>
        ) : null}
        {page.changed.length ? (
          <>
            <h3 style={{ margin: "8px 2px 0" }}>Pages that moved</h3>
            <div className="list">
              {page.changed.map((c) => (
                <div className="item" key={c.account.id}>
                  <Swatch a={c.account} />
                  <span className="grow ellipsis">{c.account.name}</span>
                  <span className="faint num small">{money(c.open)}</span>
                  <span className="faint">→</span>
                  <b className="num">{money(c.close)}</b>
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
export function Khata({ m }: { m: M }) {
  const bal = useMemo(() => balances(m.accounts, m.txns), [m]);
  const t = useMemo(() => totals(m.accounts, bal), [m, bal]);
  const live = m.accounts.filter((a) => !a.archived);
  const places = live.filter((a) => !isParty(a)).sort((a, b) => (bal[b.id] || 0) - (bal[a.id] || 0));
  const people = live.filter((a) => isParty(a)).sort((a, b) => Math.abs(bal[b.id] || 0) - Math.abs(bal[a.id] || 0));
  const row = (a: Account) => {
    const v = bal[a.id] || 0;
    const party = isParty(a);
    return (
      <div className="item" key={a.id}>
        <Swatch a={a} />
        <div className="grow">
          <div className="ellipsis">{a.name}{a.last4 ? <span className="faint"> ·{a.last4}</span> : null}</div>
          <div className="faint small">{party ? (v > 0 ? "Owes you" : v < 0 ? "You owe" : "Settled") : kindOf(a.kind).label}</div>
        </div>
        <b className={`num ${party ? (v > 0 ? "pos" : v < 0 ? "neg" : "muted") : v < 0 ? "neg" : ""}`}>{money(party ? Math.abs(v) : v)}</b>
      </div>
    );
  };
  return (
    <div style={{ marginTop: 18 }}>
      <div className="card">
        <div className="muted small">Mine</div>
        <div className="big num">{money(t.mine)}</div>
        <div className="stats" style={{ marginTop: 12 }}>
          <div className="stat"><span className="muted small">In hand</span><b className="num">{money(t.inHand)}</b></div>
          {t.other ? <div className="stat"><span className="muted small">Other assets</span><b className="num">{money(t.other)}</b></div> : null}
          <div className="stat"><span className="muted small">Owed to me</span><b className="num pos">{money(t.owedToMe)}</b></div>
          <div className="stat"><span className="muted small">I owe</span><b className="num neg">{money(t.iOwe + t.dues)}</b></div>
        </div>
      </div>
      <div className="grid2" style={{ marginTop: 14 }}>
        <section>
          <div className="section-head"><h3>Places</h3></div>
          {places.length ? <div className="list">{places.map(row)}</div> : <div className="empty">No places yet.</div>}
        </section>
        <section>
          <div className="section-head"><h3>People</h3></div>
          {people.length ? <div className="list">{people.map(row)}</div> : <div className="empty">No people yet.</div>}
        </section>
      </div>
    </div>
  );
}

// ---------- Month ----------
export function Month({ m }: { m: M }) {
  const months = useMemo(() => {
    const s = new Set(m.txns.map((t) => monthKey(t.date)).filter(Boolean));
    s.add(monthKey(today()));
    return [...s].sort().reverse();
  }, [m]);
  const [mon, setMon] = useState(months[0]);
  const s = useMemo(() => periodSummary(m.txns, mon), [m, mon]);
  const top = s.byCat[0]?.[1] || 1;
  return (
    <div style={{ marginTop: 18 }} className="stack">
      <div className="spread">
        <h2>{monthLabel(mon)}</h2>
        <select className="field" style={{ width: "auto", minHeight: 40 }} value={mon} onChange={(e) => setMon(e.target.value)} aria-label="Month">
          {months.map((k) => <option key={k} value={k}>{monthLabel(k)}</option>)}
        </select>
      </div>
      <div className="card stats">
        <div className="stat"><span className="muted small">Income</span><b className="num pos">{money(s.income)}</b></div>
        <div className="stat"><span className="muted small">Spent</span><b className="num neg">{money(s.expense)}</b></div>
        <div className="stat"><span className="muted small">Kept</span><b className={`num ${s.kept < 0 ? "neg" : ""}`}>{money(s.kept)}</b></div>
      </div>
      {s.byCat.length ? (
        <div className="card stack">
          <h3>Where it went</h3>
          {s.byCat.map(([name, v]) => {
            const tint = catOf("expense", name)[2];
            return (
              <div key={name}>
                <div className="spread small"><span>{name}</span><span className="num">{money(v)} <span className="faint">{s.expense ? Math.round((v / s.expense) * 100) : 0}%</span></span></div>
                <div className="bar" style={{ marginTop: 6 }}><i style={{ width: `${Math.max(2, (v / top) * 100)}%`, background: tint }} /></div>
              </div>
            );
          })}
        </div>
      ) : <div className="empty">Nothing spent this month.</div>}
    </div>
  );
}

// ---------- Investments ----------
export function Invest({ m }: { m: M }) {
  const day = today();
  const s = useMemo(() => summary(m.holdings, day), [m, day]);
  const open = m.holdings.filter((h) => !h.closed);
  return (
    <div style={{ marginTop: 18 }} className="stack">
      <div className="card">
        <div className="muted small">Worth now</div>
        <div className="big num">{money(s.current)}</div>
        <div className="stats" style={{ marginTop: 12 }}>
          <div className="stat"><span className="muted small">Put in</span><b className="num">{money(s.invested)}</b></div>
          <div className="stat"><span className="muted small">Gain</span><b className={`num ${s.gain < 0 ? "neg" : "pos"}`}>{money(s.gain, { sign: true })} <span className="small">{s.pct.toFixed(1)}%</span></b></div>
        </div>
      </div>
      {s.byType.map((g) => (
        <section key={g.key}>
          <div className="section-head"><h3>{TYPE_INFO[g.key as keyof typeof TYPE_INFO]?.label || g.key}</h3><span className="num small muted">{money(g.current)}</span></div>
          <div className="list">
            {g.items.map((h) => {
              const v = holdingValue(h, day);
              return (
                <div className="item" key={h.id}>
                  <span className="swatch" style={{ background: `${TYPE_INFO[h.asset]?.color || "#888"}22`, color: TYPE_INFO[h.asset]?.color }}>{initial(h.name)}</span>
                  <div className="grow"><div className="ellipsis">{h.name}</div><div className="faint small ellipsis">{[h.where, h.maturity ? `matures ${h.maturity}` : ""].filter(Boolean).join(" · ")}</div></div>
                  <b className="num">{money(v)}</b>
                </div>
              );
            })}
          </div>
        </section>
      ))}
      {!open.length ? <div className="empty">No investments synced.</div> : null}
    </div>
  );
}
