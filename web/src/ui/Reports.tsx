import { useState } from "react";
import { addDays, flows, monthKey, netWorthTrend, today, type Account, type Txn } from "@app/money";
import { profitLoss, balanceSheet } from "@app/reports";
import { holdingValue, type Holding } from "@app/invest";
import { GlassChoices } from "./GlassControls";
import { money, monthLabel } from "./format";

type Report = "P&L" | "Balance sheet" | "Net worth" | "Cash flow";
const reports: Report[] = ["P&L", "Balance sheet", "Net worth", "Cash flow"];

function Lines({ title, values }: { title: string; values: { name: string; amount: number }[] }) {
  if (!values.length) return null;
  return <section className="card stack"><h3>{title}</h3><div className="list">
    {values.map((line, i) => <div className="item spread" key={i}><span>{line.name}</span><b className="num">{money(line.amount)}</b></div>)}
  </div></section>;
}

export function Reports({ month, txns, accounts, holdings }: { month: string; txns: Txn[]; accounts: Account[]; holdings: Holding[] }) {
  const [report, setReport] = useState<Report>("P&L");
  const first = `${month}-01`;
  const [year, mo] = month.split("-").map(Number);
  const next = new Date(year, mo, 1);
  const last = addDays(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-01`, -1);
  const asOf = month === monthKey(today()) ? today() : last;
  const pl = profitLoss(txns, first, last);
  const sheet = balanceSheet(accounts, txns, asOf, holdings.filter((h) => (!h.start || h.start <= asOf) && !h.closed)
    .map((h) => ({ id: h.id, name: h.name, amount: holdingValue(h, asOf) })));
  const names = new Map(accounts.map((a) => [a.id, a.name]));
  const name = (key: string) => key.startsWith("acc:") ? names.get(key.slice(4)) || "Page" : key.slice(key.indexOf(":") + 1);
  const cash = flows(accounts, txns, month).map((row) => ({ name: `${name(row.from)} → ${name(row.to)}`, amount: row.value }));
  return <div className="stack">
    <GlassChoices label="Report" value={report} onChange={setReport} options={reports.map((value) => ({ value, label: value }))} />
    {report === "P&L" && <>
      <div className="card spread"><h3>Net income</h3><b className="num">{money(pl.net)}</b></div>
      <div className="grid2"><Lines title={`Income · ${money(pl.totalIncome)}`} values={pl.income} /><Lines title={`Expenses · ${money(pl.totalExpense)}`} values={pl.expense} /></div>
      {!pl.income.length && !pl.expense.length && <div className="empty">No entries this month.</div>}
    </>}
    {report === "Balance sheet" && <>
      <div className="card spread"><h3>Net worth · {asOf}</h3><b className="num">{money(sheet.netWorth)}</b></div>
      <div className="grid2">
        <Lines title={`Assets · ${money(sheet.assets)}`} values={[...sheet.money, ...sheet.invest, ...sheet.owedToMe]} />
        <Lines title={`Liabilities · ${money(sheet.liabilities)}`} values={[...sheet.cards, ...sheet.iOwe, ...sheet.overdrawn]} />
      </div>
    </>}
    {report === "Net worth" && <Lines title="Six-month trend" values={netWorthTrend(accounts, txns, month).map((point) => ({ name: monthLabel(point.month), amount: point.mine }))} />}
    {report === "Cash flow" && (cash.length ? <Lines title="Cash flow" values={cash} /> : <div className="empty">No cash flow this month.</div>)}
  </div>;
}
