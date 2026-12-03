// Money: where money sits (accounts), how it moves (entries) and the flow between them.
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Segmented, SegmentedButton, Button } from "konsta/react";
import { motion } from "motion/react";
import { Plus, Search, ArrowDownLeft, ArrowUpRight, ArrowLeftRight, Download, ChevronLeft, ChevronRight, Archive } from "lucide-react";
import { toast } from "sonner";
import { useVault } from "../lib/vault.js";
import {
  ACCOUNT_KINDS, EXPENSE_CATEGORIES, INCOME_CATEGORIES, kindOf, catEmoji, balances, totals, periodSummary, flowGraph, sortByDate, today, monthKey, toCsv,
} from "../lib/money.js";
import { niceDate, monthLabel, usePrivacy, money } from "../lib/format.js";
import { Amount, Chips, Empty, FormSheet, haptic } from "../ui.jsx";

const FlowChart = lazy(() => import("../components/FlowChart.jsx"));

export function useMoney() {
  const accMap = useVault((s) => s.data.account);
  const txnMap = useVault((s) => s.data.txn);
  return useMemo(() => {
    const accounts = Object.values(accMap).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name));
    const txns = Object.values(txnMap).sort(sortByDate);
    const bal = balances(accounts, txns);
    return { accounts, txns, bal, tot: totals(accounts, bal), byId: accMap };
  }, [accMap, txnMap]);
}

export default function Money({ intent, clearIntent }) {
  const [view, setView] = useState("overview");
  const [entry, setEntry] = useState(null);
  const [account, setAccount] = useState(null);
  useEffect(() => {
    if (intent === "txn") {
      setEntry({});
      clearIntent();
    }
  }, [intent]);
  return (
    <div className="absolute inset-0 overflow-y-auto tab-safe">
      <header className="px-5 pt-[max(20px,env(safe-area-inset-top))] flex items-end justify-between">
        <h1 className="large-title">Money</h1>
        <button onClick={() => (haptic(), setEntry({}))} aria-label="Add entry" className="w-11 h-11 -mr-2 rounded-full flex items-center justify-center text-primary active:bg-fill">
          <Plus className="w-7 h-7" />
        </button>
      </header>
      <div className="px-4 mt-3 mb-5">
        <Segmented strong rounded>
          {[["overview", "Overview"], ["entries", "Entries"], ["accounts", "Accounts"]].map(([id, l]) => (
            <SegmentedButton key={id} strong rounded active={view === id} onClick={() => (haptic(), setView(id))}>{l}</SegmentedButton>
          ))}
        </Segmented>
      </div>
      {view === "overview" && <Overview onEntry={setEntry} />}
      {view === "entries" && <Entries onEntry={setEntry} />}
      {view === "accounts" && <Accounts onAccount={setAccount} />}
      <EntryForm entry={entry} onClose={() => setEntry(null)} />
      <AccountForm account={account} onClose={() => setAccount(null)} />
    </div>
  );
}

function useMonths(txns) {
  return useMemo(() => {
    const set = new Set([monthKey(today()), ...txns.map((t) => monthKey(t.date))]);
    return [...set].filter(Boolean).sort().reverse();
  }, [txns]);
}

function Overview({ onEntry }) {
  const { accounts, txns, tot } = useMoney();
  const months = useMonths(txns);
  const [i, setI] = useState(0);
  const period = months[i] || monthKey(today());
  const sum = useMemo(() => periodSummary(txns, period), [txns, period]);
  const graph = useMemo(() => flowGraph(accounts, txns, period), [accounts, txns, period]);
  const hidden = usePrivacy((s) => s.hidden);
  const maxCat = sum.byCat[0]?.[1] || 1;

  return (
    <div>
      <div className="group-card mx-4 p-5">
        <div className="caption">Net worth</div>
        <Amount value={tot.net} className="block text-[34px] font-bold tracking-tight leading-tight mt-0.5" />
        <div className="grid grid-cols-2 gap-y-3 gap-x-4 mt-4 text-[15px]">
          <Stat label="You have" value={tot.assets} />
          <Stat label="Cards and loans" value={tot.debts} />
          <Stat label="Others owe you" value={tot.owedToMe} />
          <Stat label="You owe people" value={tot.iOwe} />
        </div>
      </div>

      <div className="flex items-center justify-between px-3 mt-7 mb-2">
        <button className="w-11 h-11 flex items-center justify-center text-primary disabled:opacity-30" disabled={i >= months.length - 1} onClick={() => setI(i + 1)} aria-label="Previous month">
          <ChevronLeft className="w-6 h-6" />
        </button>
        <div className="headline">{monthLabel(period)}</div>
        <button className="w-11 h-11 flex items-center justify-center text-primary disabled:opacity-30" disabled={i <= 0} onClick={() => setI(i - 1)} aria-label="Next month">
          <ChevronRight className="w-6 h-6" />
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2 mx-4">
        <Tile label="In" value={sum.income} tone="text-ios-green" />
        <Tile label="Out" value={sum.expense} tone="text-ios-red" />
        <Tile label="Kept" value={sum.saved} tone={sum.saved >= 0 ? "" : "text-ios-red"} />
      </div>

      <div className="section-label mt-7">Money Flow</div>
      <div className="group-card mx-4 p-3">
        {graph.links.length ? (
          <Suspense fallback={<div className="h-[300px]" />}>
            <FlowChart graph={graph} hidden={hidden} />
          </Suspense>
        ) : (
          <div className="caption text-center py-10">Add income, spending or transfers this month to see where your money goes.</div>
        )}
      </div>

      {sum.byCat.length > 0 && (
        <>
          <div className="section-label mt-7">Spending</div>
          <div className="group-card mx-4">
            {sum.byCat.map(([cat, v]) => (
              <div key={cat} className="px-4 py-3 border-b hairline last:border-0">
                <div className="flex items-center gap-3">
                  <span className="text-lg w-7">{catEmoji("expense", cat)}</span>
                  <span className="flex-1">{cat}</span>
                  <Amount value={v} className="text-[15px]" />
                </div>
                <div className="ml-10 mt-1.5 h-1 rounded-full bg-fill overflow-hidden">
                  <motion.div className="h-full bg-primary rounded-full" initial={{ width: 0 }} animate={{ width: `${(v / maxCat) * 100}%` }} transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }} />
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="section-label mt-7">Recent</div>
      <EntryList txns={txns.slice(0, 6)} onEntry={onEntry} />
    </div>
  );
}

const Stat = ({ label, value }) => (
  <div>
    <div className="caption">{label}</div>
    <Amount value={value} className="text-[17px] font-semibold" />
  </div>
);
const Tile = ({ label, value, tone }) => (
  <div className="group-card px-3 py-3">
    <div className="caption">{label}</div>
    <Amount value={value} className={`block text-[17px] font-semibold truncate ${tone}`} />
  </div>
);

export function EntryList({ txns, onEntry, grouped = false }) {
  const { byId } = useMoney();
  if (!txns.length) return <div className="caption text-center py-6">No entries yet.</div>;
  const groups = [];
  for (const t of txns) {
    const key = grouped ? t.date : "_";
    if (!groups.length || groups.at(-1)[0] !== key) groups.push([key, []]);
    groups.at(-1)[1].push(t);
  }
  return groups.map(([key, items]) => (
    <div key={key} className="mb-5">
      {grouped && <div className="section-label">{niceDate(key)}</div>}
      <div className="group-card mx-4">
        {items.map((t) => {
          const Icon = t.kind === "income" ? ArrowDownLeft : t.kind === "expense" ? ArrowUpRight : ArrowLeftRight;
          const title = t.note || (t.kind === "transfer" ? `${byId[t.from]?.name || "?"} → ${byId[t.to]?.name || "?"}` : t.category);
          const sub = t.kind === "transfer" ? `${byId[t.from]?.name || "?"} → ${byId[t.to]?.name || "?"}` : `${t.category || "Other"} · ${byId[t.kind === "income" ? t.to : t.from]?.name || ""}`;
          return (
            <button key={t.id} onClick={() => (haptic(), onEntry(t))} className="w-full flex items-center gap-3 px-4 min-h-[60px] text-left active:bg-surface2 border-b hairline last:border-0">
              <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 text-[17px] ${t.kind === "transfer" ? "bg-fill" : ""}`}>
                {t.kind === "transfer" ? <Icon className="w-[18px] h-[18px] text-primary" /> : catEmoji(t.kind, t.category)}
              </div>
              <div className="flex-1 min-w-0">
                <div className="truncate">{title}</div>
                <div className="caption truncate">{grouped ? sub : `${niceDate(t.date)} · ${sub}`}</div>
              </div>
              <Amount value={t.kind === "income" ? t.amount : t.kind === "expense" ? -t.amount : t.amount} sign={t.kind === "income"} className={`text-[16px] font-medium ${t.kind === "income" ? "text-ios-green" : t.kind === "transfer" ? "text-label2" : ""}`} />
            </button>
          );
        })}
      </div>
    </div>
  ));
}

function Entries({ onEntry }) {
  const { txns, accounts } = useMoney();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return txns.filter((t) => (kind === "all" || t.kind === kind) && (!s || `${t.note} ${t.category} ${t.amount}`.toLowerCase().includes(s)));
  }, [txns, q, kind]);
  const exportCsv = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([toCsv(accounts, txns)], { type: "text/csv" }));
    a.download = `kosh-money-${today()}.csv`;
    a.click();
  };
  return (
    <div>
      <div className="mx-4 mb-3 flex items-center gap-2 h-10 rounded-[10px] bg-fill px-3">
        <Search className="w-[18px] h-[18px] text-label2" />
        <input className="flex-1 bg-transparent outline-none text-[17px] placeholder:text-label2" placeholder="Search entries" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Chips items={[["all", "All"], ["expense", "Spent"], ["income", "Received"], ["transfer", "Moved"]]} value={kind} onChange={setKind} className="mb-5" />
      {list.length ? <EntryList txns={list} onEntry={onEntry} grouped /> : <Empty icon="🧾" title="No entries" text="Tap + to add money that came in, went out or moved." />}
      {txns.length > 0 && (
        <button onClick={exportCsv} className="mx-auto flex items-center gap-2 text-primary text-[15px] min-h-11">
          <Download className="w-4 h-4" /> Export as CSV
        </button>
      )}
    </div>
  );
}

function Accounts({ onAccount }) {
  const { accounts, bal, tot } = useMoney();
  const [showArchived, setShowArchived] = useState(false);
  const groups = ACCOUNT_KINDS.map((k) => [k, accounts.filter((a) => a.kind === k.id && !!a.archived === false)]).filter(([, l]) => l.length);
  const archived = accounts.filter((a) => a.archived);
  return (
    <div>
      {groups.map(([k, list]) => (
        <div key={k.id} className="mb-6">
          <div className="section-label">{k.id === "person" ? "People" : k.label}</div>
          <div className="group-card mx-4">
            {list.map((a) => (
              <button key={a.id} onClick={() => onAccount(a)} className="w-full flex items-center gap-3 px-4 min-h-[56px] text-left active:bg-surface2 border-b hairline last:border-0">
                <div className="w-9 h-9 rounded-[10px] flex items-center justify-center text-[18px]" style={{ background: (a.color || "#8e8e93") + "33" }}>{k.emoji}</div>
                <div className="flex-1 min-w-0">
                  <div className="truncate">{a.name}</div>
                  <div className="caption truncate">
                    {k.id === "person" ? ((bal[a.id] || 0) > 0 ? "Owes you" : (bal[a.id] || 0) < 0 ? "You owe" : "Settled") : [a.group, a.holder && `with ${a.holder}`].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <Amount value={k.id === "person" ? Math.abs(bal[a.id] || 0) : bal[a.id]} className={`text-[16px] font-medium ${(bal[a.id] || 0) < 0 && k.id !== "person" ? "text-ios-red" : ""}`} />
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="px-4 space-y-3">
        <Button large rounded tonal onClick={() => onAccount({})}>Add Account or Person</Button>
        <p className="caption text-center">Banks, cash, UPI wallets, credit cards, loans, investments, gold, a shop's cash box, or a person you lend to.</p>
      </div>
      {archived.length > 0 && (
        <div className="mt-6">
          <button onClick={() => setShowArchived(!showArchived)} className="mx-auto flex items-center gap-2 text-primary text-[15px] min-h-11">
            <Archive className="w-4 h-4" /> {showArchived ? "Hide" : "Show"} archived ({archived.length})
          </button>
          {showArchived && (
            <div className="group-card mx-4 mt-2">
              {archived.map((a) => (
                <button key={a.id} onClick={() => onAccount(a)} className="w-full flex items-center px-4 min-h-[52px] text-left text-label2 border-b hairline last:border-0">
                  <span className="flex-1">{a.name}</span>
                  <Amount value={bal[a.id]} />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="caption text-center mt-6">Net worth <Amount value={tot.net} /></div>
    </div>
  );
}

// ---------- Entry form ----------
function AccountPicker({ label, value, onChange, accounts, bal }) {
  return (
    <label className="flex items-center gap-3 px-4 min-h-[48px] border-b hairline last:border-0">
      <span className="w-24 shrink-0 text-[15px] text-label2">{label}</span>
      <select className="flex-1 min-w-0 bg-transparent outline-none text-[17px] text-right py-3" value={value || ""} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose…</option>
        {ACCOUNT_KINDS.map((k) => {
          const list = accounts.filter((a) => a.kind === k.id && !a.archived);
          if (!list.length) return null;
          return (
            <optgroup key={k.id} label={k.id === "person" ? "People" : k.label}>
              {list.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </optgroup>
          );
        })}
      </select>
    </label>
  );
}

export function EntryForm({ entry, onClose }) {
  const { accounts, bal } = useMoney();
  const [d, setD] = useState(null);
  const [confirmDel, setConfirmDel] = useState(false);
  useEffect(() => {
    setConfirmDel(false);
    if (!entry) return setD(null);
    const last = localStorage.getItem("kosh.lastAccount");
    const def = accounts.find((a) => a.id === last)?.id || accounts.find((a) => !a.archived && a.kind !== "person")?.id;
    setD({ kind: "expense", date: today(), category: "", from: def, to: entry.kind === "income" ? def : "", ...entry, amount: entry.amount ?? "" });
  }, [entry]);
  if (!d || !entry) return <FormSheet opened={false} onClose={onClose} />;
  const set = (k, v) => setD((x) => ({ ...x, [k]: v }));
  const cats = d.kind === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const valid = Number(d.amount) > 0 && (d.kind === "expense" ? d.from : d.kind === "income" ? d.to : d.from && d.to && d.from !== d.to);
  const save = async () => {
    const clean = { ...d, amount: Number(d.amount) };
    if (clean.kind === "expense") delete clean.to;
    if (clean.kind === "income") delete clean.from;
    if (clean.kind === "transfer") delete clean.category;
    await useVault.getState().put("txn", clean);
    localStorage.setItem("kosh.lastAccount", clean.from || clean.to);
    haptic(15);
    toast.success(entry.id ? "Entry updated" : "Saved");
    onClose();
  };
  const del = async () => {
    await useVault.getState().remove("txn", entry.id);
    toast("Entry deleted");
    onClose();
  };
  return (
    <FormSheet opened onClose={onClose} title={entry.id ? "Edit Entry" : "New Entry"} onSave={save} saveDisabled={!valid}>
      <div className="px-4 pt-4">
        <Segmented strong rounded>
          {[["expense", "Spent"], ["income", "Received"], ["transfer", "Moved"]].map(([id, l]) => (
            <SegmentedButton key={id} strong rounded active={d.kind === id} onClick={() => set("kind", id)}>{l}</SegmentedButton>
          ))}
        </Segmented>
      </div>
      <div className="flex items-baseline justify-center gap-1 mt-8 mb-6 px-6">
        <span className="text-[34px] font-semibold text-label2">₹</span>
        <input
          className="bg-transparent outline-none text-[56px] font-bold tracking-tight tnum max-w-[300px] placeholder:text-label3"
          style={{ width: `${Math.max(1, String(d.amount || "0").length) * 0.62 + 0.2}em` }}
          inputMode="decimal"
          placeholder="0"
          autoFocus={!entry.id}
          value={d.amount}
          onChange={(e) => set("amount", e.target.value.replace(/[^\d.]/g, ""))}
        />
      </div>
      <div className="group-card mx-4">
        {(d.kind === "expense" || d.kind === "transfer") && <AccountPicker label="From" value={d.from} onChange={(v) => set("from", v)} accounts={accounts} bal={bal} />}
        {(d.kind === "income" || d.kind === "transfer") && <AccountPicker label={d.kind === "income" ? "Into" : "To"} value={d.to} onChange={(v) => set("to", v)} accounts={accounts} bal={bal} />}
        <label className="flex items-center gap-3 px-4 min-h-[48px] border-b hairline">
          <span className="w-24 shrink-0 text-[15px] text-label2">Date</span>
          <input type="date" className="flex-1 bg-transparent outline-none text-[17px] text-right py-3" value={d.date} onChange={(e) => set("date", e.target.value)} />
        </label>
        <label className="flex items-center gap-3 px-4 min-h-[48px]">
          <span className="w-24 shrink-0 text-[15px] text-label2">Note</span>
          <input className="flex-1 min-w-0 bg-transparent outline-none text-[17px] text-right py-3 placeholder:text-label3" placeholder="What was it for?" value={d.note || ""} onChange={(e) => set("note", e.target.value)} />
        </label>
      </div>
      {d.kind !== "transfer" && (
        <>
          <div className="section-label mt-6">Category</div>
          <div className="flex flex-wrap gap-2 px-4">
            {cats.map(([name, emoji]) => (
              <button
                key={name}
                onClick={() => (haptic(), set("category", name))}
                className={`pressable h-10 px-3.5 rounded-full text-[15px] flex items-center gap-1.5 ${d.category === name ? "bg-primary text-white" : "bg-surface"}`}
              >
                <span>{emoji}</span>
                {name}
              </button>
            ))}
          </div>
        </>
      )}
      {d.kind === "transfer" && <p className="caption px-8 mt-3">Use Moved for ATM withdrawals, paying a credit card bill, lending to or getting money back from a person, or moving money into an investment.</p>}
      {entry.id && (
        <div className="mx-4 mt-10">
          {confirmDel ? (
            <div className="flex gap-2">
              <Button rounded tonal onClick={() => setConfirmDel(false)}>Cancel</Button>
              <Button rounded className="!bg-ios-red" onClick={del}>Delete Entry</Button>
            </div>
          ) : (
            <button onClick={() => setConfirmDel(true)} className="w-full min-h-[52px] rounded-xl bg-surface text-ios-red text-[17px]">Delete Entry</button>
          )}
        </div>
      )}
    </FormSheet>
  );
}

// ---------- Account form ----------
const COLORS = ["#0a84ff", "#30d158", "#ff9f0a", "#ff453a", "#bf5af2", "#64d2ff", "#ffd60a", "#8e8e93"];
function AccountForm({ account, onClose }) {
  const [d, setD] = useState(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const { txns } = useMoney();
  useEffect(() => {
    setConfirmDel(false);
    setD(account ? { kind: "bank", group: "Personal", opening: "", color: COLORS[0], ...account } : null);
  }, [account]);
  if (!d || !account) return <FormSheet opened={false} onClose={onClose} />;
  const set = (k, v) => setD((x) => ({ ...x, [k]: v }));
  const used = account?.id && txns.some((t) => t.from === account.id || t.to === account.id);
  const save = async () => {
    await useVault.getState().put("account", { ...d, opening: Number(d.opening) || 0 });
    haptic(15);
    onClose();
  };
  const del = async () => {
    await useVault.getState().remove("account", account.id);
    onClose();
  };
  return (
    <FormSheet opened onClose={onClose} title={account.id ? "Edit Account" : "New Account"} onSave={save} saveDisabled={!d.name?.trim()}>
      <div className="section-label mt-5">Kind</div>
      <div className="grid grid-cols-5 gap-2 px-4">
        {ACCOUNT_KINDS.map((k) => (
          <button key={k.id} onClick={() => set("kind", k.id)} className={`pressable rounded-xl py-2 flex flex-col items-center gap-1 ${d.kind === k.id ? "bg-primary text-white" : "bg-surface"}`}>
            <span className="text-xl">{k.emoji}</span>
            <span className="text-[11px] leading-tight text-center px-0.5">{k.label}</span>
          </button>
        ))}
      </div>
      <div className="group-card mx-4 mt-6">
        <label className="flex items-center gap-3 px-4 min-h-[48px] border-b hairline">
          <span className="w-32 shrink-0 text-[15px] text-label2">Name</span>
          <input autoFocus={!account.id} className="flex-1 min-w-0 bg-transparent outline-none text-[17px] text-right py-3 placeholder:text-label3" placeholder={d.kind === "person" ? "Rahul" : "HDFC Savings"} value={d.name || ""} onChange={(e) => set("name", e.target.value)} />
        </label>
        <label className="flex items-center gap-3 px-4 min-h-[48px] border-b hairline">
          <span className="w-32 shrink-0 text-[15px] text-label2">{d.kind === "person" ? "Owes you now" : kindOf(d.kind).liability ? "Owed now (−)" : "Balance now"}</span>
          <input inputMode="decimal" className="flex-1 min-w-0 bg-transparent outline-none text-[17px] text-right py-3 tnum placeholder:text-label3" placeholder="0" value={d.opening} onChange={(e) => set("opening", e.target.value.replace(/[^\d.-]/g, ""))} />
        </label>
        <label className="flex items-center gap-3 px-4 min-h-[48px] border-b hairline">
          <span className="w-32 shrink-0 text-[15px] text-label2">Belongs to</span>
          <input list="kosh-groups" className="flex-1 min-w-0 bg-transparent outline-none text-[17px] text-right py-3" value={d.group || ""} onChange={(e) => set("group", e.target.value)} />
          <datalist id="kosh-groups"><option>Personal</option><option>Family</option><option>Business</option><option>Shop</option></datalist>
        </label>
        {d.kind !== "person" && (
          <label className="flex items-center gap-3 px-4 min-h-[48px] border-b hairline">
            <span className="w-32 shrink-0 text-[15px] text-label2">Held by</span>
            <input className="flex-1 min-w-0 bg-transparent outline-none text-[17px] text-right py-3 placeholder:text-label3" placeholder="Me, Mom, shop counter…" value={d.holder || ""} onChange={(e) => set("holder", e.target.value)} />
          </label>
        )}
        <label className="flex items-center gap-3 px-4 min-h-[48px]">
          <span className="w-32 shrink-0 text-[15px] text-label2">Also called</span>
          <input className="flex-1 min-w-0 bg-transparent outline-none text-[17px] text-right py-3 placeholder:text-label3" placeholder="gpay, sbi (for quick add)" value={d.aliases || ""} onChange={(e) => set("aliases", e.target.value)} />
        </label>
      </div>
      <p className="caption px-8 mt-2">{d.kind === "person" ? "Positive means they owe you. Lending is a Moved entry from your account to them." : "The balance it has today. Entries you add move it up or down."}</p>
      <div className="flex gap-3 px-6 mt-6">
        {COLORS.map((c) => (
          <button key={c} onClick={() => set("color", c)} className={`w-8 h-8 rounded-full ring-offset-2 ring-offset-bg ${d.color === c ? "ring-2 ring-primary" : ""}`} style={{ background: c }} aria-label={`Colour ${c}`} />
        ))}
      </div>
      {account.id && (
        <div className="mx-4 mt-10 space-y-3">
          <button onClick={() => set("archived", !d.archived)} className="w-full min-h-[52px] rounded-xl bg-surface text-primary text-[17px]">{d.archived ? "Unarchive" : "Archive"} (save to apply)</button>
          {!used &&
            (confirmDel ? (
              <div className="flex gap-2">
                <Button rounded tonal onClick={() => setConfirmDel(false)}>Cancel</Button>
                <Button rounded className="!bg-ios-red" onClick={del}>Delete</Button>
              </div>
            ) : (
              <button onClick={() => setConfirmDel(true)} className="w-full min-h-[52px] rounded-xl bg-surface text-ios-red text-[17px]">Delete Account</button>
            ))}
          {used && <p className="caption text-center">This account has entries, so it can be archived but not deleted.</p>}
        </div>
      )}
    </FormSheet>
  );
}
