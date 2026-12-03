// Home: the day at a glance, a quick way to add anything, and search across everything.
import { useMemo, useState } from "react";
import { motion } from "motion/react";
import Fuse from "fuse.js";
import { Settings as Gear, Eye, EyeOff, Search, ArrowUpRight, ArrowDownLeft, ArrowLeftRight, CreditCard, NotebookPen } from "lucide-react";
import { useVault } from "../lib/vault.js";
import { usePrivacy } from "../lib/format.js";
import { periodSummary, monthKey, today, catEmoji } from "../lib/money.js";
import { expiringSoon, daysLeft, typeOf } from "../lib/cards.js";
import { Amount, haptic, spring } from "../ui.jsx";
import { useMoney, EntryList, EntryForm } from "./Money.jsx";
import { lazy, Suspense } from "react";
const Settings = lazy(() => import("./Settings.jsx"));

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default function Home({ go }) {
  const { txns, tot } = useMoney();
  const cards = useVault((s) => s.data.card);
  const notes = useVault((s) => s.data.note);
  const accounts = useVault((s) => s.data.account);
  const { hidden, toggle } = usePrivacy();
  const [settings, setSettings] = useState(false);
  const [entry, setEntry] = useState(null);
  const [q, setQ] = useState("");
  const month = useMemo(() => periodSummary(txns, monthKey(today())), [txns]);
  const todayOut = useMemo(() => txns.filter((t) => t.date === today() && t.kind === "expense").reduce((s, t) => s + Number(t.amount), 0), [txns]);
  const soon = useMemo(() => expiringSoon(Object.values(cards), 45).slice(0, 3), [cards]);
  const pinned = useMemo(() => Object.values(notes).filter((n) => n.pinned).slice(0, 4), [notes]);

  const fuse = useMemo(() => {
    const items = [
      ...Object.values(cards).map((c) => ({ type: "card", id: c.id, title: typeOf(c.kind).face(c.values || {}).title, sub: typeOf(c.kind).label, text: `${c.values?.holder || ""} ${c.note || ""}` })),
      ...Object.values(notes).map((n) => ({ type: "note", id: n.id, title: n.title || (n.text || "").slice(0, 40), sub: "Note", text: n.text })),
      ...Object.values(accounts).map((a) => ({ type: "account", id: a.id, title: a.name, sub: "Account", text: a.aliases || "" })),
      ...txns.slice(0, 1000).map((t) => ({ type: "txn", id: t.id, title: t.note || t.category || t.kind, sub: `${t.date} · ₹${t.amount}`, text: `${t.category || ""} ${t.amount}`, t })),
    ];
    return new Fuse(items, { keys: ["title", "text", "sub"], threshold: 0.35, ignoreLocation: true });
  }, [cards, notes, accounts, txns]);
  const results = q.trim() ? fuse.search(q.trim()).slice(0, 12).map((r) => r.item) : [];

  const quick = [
    ["Spent", ArrowUpRight, () => setEntry({ kind: "expense" })],
    ["Received", ArrowDownLeft, () => setEntry({ kind: "income" })],
    ["Moved", ArrowLeftRight, () => setEntry({ kind: "transfer" })],
    ["Card", CreditCard, () => go("wallet", "card")],
    ["Note", NotebookPen, () => go("notes", "note")],
  ];

  return (
    <div className="absolute inset-0 overflow-y-auto tab-safe">
      <header className="px-5 pt-[max(20px,env(safe-area-inset-top))] flex items-start justify-between">
        <div>
          <div className="caption">{new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</div>
          <h1 className="large-title">{greeting()}</h1>
        </div>
        <div className="flex -mr-2 mt-3">
          <button onClick={() => (haptic(), toggle())} className="w-11 h-11 flex items-center justify-center text-primary" aria-label={hidden ? "Show amounts" : "Hide amounts"}>
            {hidden ? <EyeOff className="w-6 h-6" /> : <Eye className="w-6 h-6" />}
          </button>
          <button onClick={() => (haptic(), setSettings(true))} className="w-11 h-11 flex items-center justify-center text-primary" aria-label="Settings">
            <Gear className="w-6 h-6" />
          </button>
        </div>
      </header>

      <div className="mx-4 mt-3 mb-5 flex items-center gap-2 h-10 rounded-[10px] bg-fill px-3">
        <Search className="w-[18px] h-[18px] text-label2" />
        <input className="flex-1 bg-transparent outline-none text-[17px] placeholder:text-label2" placeholder="Search cards, notes, money" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {q.trim() ? (
        <div className="group-card mx-4">
          {results.length ? (
            results.map((r) => (
              <button
                key={r.type + r.id}
                onClick={() => (r.type === "txn" ? setEntry(r.t) : go(r.type === "card" ? "wallet" : r.type === "note" ? "notes" : "money"))}
                className="w-full text-left px-4 min-h-[56px] py-2 border-b hairline last:border-0 active:bg-surface2"
              >
                <div className="truncate">{r.title}</div>
                <div className="caption truncate">{r.sub}</div>
              </button>
            ))
          ) : (
            <div className="caption text-center py-8">Nothing found for “{q}”.</div>
          )}
        </div>
      ) : (
        <>
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={spring} className="group-card mx-4 p-5">
            <div className="caption">Net worth</div>
            <Amount value={tot.net} className="block text-[40px] font-bold tracking-[-0.03em] leading-tight mt-1" />
            <div className="flex gap-6 mt-4 text-[15px]">
              <div>
                <div className="caption">In this month</div>
                <Amount value={month.income} className="font-semibold text-ios-green" />
              </div>
              <div>
                <div className="caption">Out this month</div>
                <Amount value={month.expense} className="font-semibold" />
              </div>
              <div>
                <div className="caption">Today</div>
                <Amount value={todayOut} className="font-semibold" />
              </div>
            </div>
          </motion.div>

          <div className="grid grid-cols-5 gap-2 mx-4 mt-4">
            {quick.map(([label, Icon, on]) => (
              <button key={label} onClick={() => (haptic(), on())} className="pressable flex flex-col items-center gap-1.5 py-1">
                <span className="w-14 h-14 rounded-2xl bg-surface flex items-center justify-center text-primary">
                  <Icon className="w-6 h-6" strokeWidth={2} />
                </span>
                <span className="text-[12px] text-label2">{label}</span>
              </button>
            ))}
          </div>

          {soon.length > 0 && (
            <>
              <div className="section-label mt-7">Coming Up</div>
              <div className="group-card mx-4">
                {soon.map(({ card, exp }) => {
                  const d = daysLeft(exp.date);
                  return (
                    <button key={card.id} onClick={() => go("wallet")} className="w-full flex items-center gap-3 px-4 min-h-[56px] text-left border-b hairline last:border-0 active:bg-surface2">
                      <span className="text-xl">{typeOf(card.kind).emoji}</span>
                      <div className="flex-1 min-w-0">
                        <div className="truncate">{typeOf(card.kind).face(card.values || {}).title}</div>
                        <div className="caption">{exp.label}</div>
                      </div>
                      <span className={`text-[15px] ${d < 0 ? "text-ios-red" : d < 15 ? "text-ios-orange" : "text-label2"}`}>{d < 0 ? "Expired" : d === 0 ? "Today" : `in ${d} days`}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {pinned.length > 0 && (
            <>
              <div className="section-label mt-7">Pinned Notes</div>
              <div className="flex gap-3 overflow-x-auto no-scrollbar px-4">
                {pinned.map((n) => (
                  <button key={n.id} onClick={() => go("notes")} className="pressable shrink-0 w-44 h-28 rounded-2xl bg-surface p-3 text-left overflow-hidden">
                    <div className="headline text-[15px] truncate">{n.title || "Note"}</div>
                    <div className="text-[13px] text-label2 line-clamp-3 whitespace-pre-line mt-0.5">{n.text}</div>
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="section-label mt-7 flex justify-between items-baseline pr-5">
            <span>Recent</span>
            <button onClick={() => go("money")} className="text-primary normal-case text-[15px] tracking-normal">See all</button>
          </div>
          {txns.length ? (
            <EntryList txns={txns.slice(0, 5)} onEntry={setEntry} />
          ) : (
            <div className="group-card mx-4 px-4 py-5 text-[15px] text-label2">
              Try the <b className="text-label">Ask</b> tab: type “450 petrol from cash” and it's saved.
            </div>
          )}
        </>
      )}
      <EntryForm entry={entry} onClose={() => setEntry(null)} />
      {settings && (
        <Suspense fallback={null}>
          <Settings opened onClose={() => setSettings(false)} />
        </Suspense>
      )}
    </div>
  );
}
