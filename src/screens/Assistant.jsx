// Ask: type naturally. "450 petrol from hdfc" is saved as an entry (no AI needed), "note: …" makes a
// note, and questions go to your free private AI with a summary of your data.
import { useEffect, useRef, useState } from "react";
import { Button, Progressbar } from "konsta/react";
import { motion, AnimatePresence } from "motion/react";
import { ArrowUp, Square, Sparkles, Check, Cpu, Server } from "lucide-react";
import { toast } from "sonner";
import { useVault } from "../lib/vault.js";
import { parseQuick, catEmoji } from "../lib/money.js";
import { chat, aiSettings, useAiStatus, aiEnabled } from "../lib/ai.js";
import { buildContext, SYSTEM_PROMPT } from "../lib/context.js";
import { Amount, haptic } from "../ui.jsx";
import { useMoney } from "./Money.jsx";

const SUGGESTIONS = ["Where did my money go this month?", "Who owes me money?", "Which cards or IDs expire soon?", "450 petrol from cash", "note: renew bike insurance"];

let session = []; // kept while the app is open, never saved

export default function Assistant() {
  const [msgs, setMsgs] = useState(session);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const abort = useRef(null);
  const end = useRef(null);
  const { accounts } = useMoney();
  const status = useAiStatus();
  useEffect(() => {
    session = msgs;
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [msgs]);

  const push = (m) => setMsgs((x) => [...x, { id: crypto.randomUUID(), ...m }]);
  const patchLast = (p) => setMsgs((x) => x.map((m, i) => (i === x.length - 1 ? { ...m, ...p } : m)));

  const send = async (raw = text) => {
    const q = raw.trim();
    if (!q || busy) return;
    setText("");
    haptic();
    push({ role: "user", content: q });

    // 1. Notes: "note: …", "remember …", "todo …"
    const nm = q.match(/^(?:note|remember|todo|remind me to)\s*[:\-]?\s+(.+)$/is);
    if (nm) {
      const body = nm[1].trim();
      const isTodo = /^todo|remind/i.test(q);
      const html = isTodo ? `<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>${escapeHtml(body)}</p></li></ul>` : `<p>${escapeHtml(body)}</p>`;
      await useVault.getState().put("note", { title: isTodo ? "To do" : "", html, text: body });
      push({ role: "assistant", content: isTodo ? "Added to your notes as a task." : "Saved to your notes." });
      return;
    }
    // 2. Money: starts with or contains an amount and reads like an entry.
    const def = localStorage.getItem("kosh.lastAccount") || accounts.find((a) => a.kind !== "person")?.id;
    const looksLikeEntry = /^\s*(₹|rs\.?\s*)?\d/i.test(q) || /^(spent|paid|got|received|lent|gave|sent|bought|borrowed)\b/i.test(q);
    const parsed = looksLikeEntry && !q.endsWith("?") ? parseQuick(q, accounts, def) : null;
    if (parsed) {
      push({ role: "assistant", kind: "entry", entry: parsed });
      return;
    }
    // 3. Questions: the AI with your data as context.
    if (!aiEnabled()) {
      push({ role: "assistant", content: "AI is off. Turn on free AI in Home › Settings › AI: it can run on this phone or on your own server. Entries like “450 petrol from cash” and “note: …” work without it." });
      return;
    }
    setBusy(true);
    push({ role: "assistant", content: "", streaming: true });
    const ctrl = new AbortController();
    abort.current = ctrl;
    try {
      const history = msgs.filter((m) => !m.kind && m.content).slice(-6).map(({ role, content }) => ({ role, content }));
      await chat(
        [{ role: "system", content: `${SYSTEM_PROMPT}\n\n--- DATA ---\n${buildContext()}` }, ...history, { role: "user", content: q }],
        { signal: ctrl.signal, onToken: (out) => patchLast({ content: out }) },
      );
      patchLast({ streaming: false });
    } catch (e) {
      if (e.name !== "AbortError") patchLast({ content: e.message, streaming: false, error: true });
      else patchLast({ streaming: false });
    } finally {
      setBusy(false);
      abort.current = null;
    }
  };

  const s = aiSettings();
  return (
    <div className="absolute inset-0 flex flex-col">
      <header className="px-5 pt-[max(20px,env(safe-area-inset-top))] pb-2 flex items-end justify-between">
        <h1 className="large-title">Ask</h1>
        <span className="caption flex items-center gap-1 mb-2">
          {s.provider === "local" ? <Cpu className="w-3.5 h-3.5" /> : s.provider === "ollama" ? <Server className="w-3.5 h-3.5" /> : null}
          {s.provider === "local" ? "On this phone" : s.provider === "ollama" ? "Your server" : "AI off"}
        </span>
      </header>
      {status.state === "loading" && (
        <div className="px-5 pb-2">
          <Progressbar progress={status.progress} />
          <div className="caption mt-1 truncate">Getting the on-device model ready (first time only)… {Math.round(status.progress * 100)}%</div>
        </div>
      )}
      <div className="flex-1 overflow-y-auto px-4 pb-4">
        {!msgs.length && (
          <div className="pt-6">
            <Sparkles className="w-9 h-9 text-primary" strokeWidth={1.6} />
            <p className="text-[17px] mt-3 mb-5 text-label2 leading-snug">Type how you'd tell a friend. Money and notes are saved straight away; questions are answered privately.</p>
            <div className="flex flex-col items-start gap-2">
              {SUGGESTIONS.map((x) => (
                <button key={x} onClick={() => send(x)} className="pressable rounded-2xl bg-surface px-4 py-2.5 text-[15px] text-left">{x}</button>
              ))}
            </div>
          </div>
        )}
        <AnimatePresence initial={false}>
          {msgs.map((m) => (
            <motion.div key={m.id} initial={{ opacity: 0, y: 8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} className={`flex mt-2 ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              {m.kind === "entry" ? (
                <EntryCard entry={m.entry} />
              ) : (
                <div
                  className={`max-w-[82%] px-4 py-2.5 rounded-[20px] text-[17px] leading-snug whitespace-pre-wrap selectable ${
                    m.role === "user" ? "bg-primary text-white rounded-br-md" : m.error ? "bg-surface text-ios-red rounded-bl-md" : "bg-surface rounded-bl-md"
                  }`}
                >
                  {m.content || (m.streaming ? <span className="inline-flex gap-1 py-1"><Dot /><Dot d={0.15} /><Dot d={0.3} /></span> : "")}
                </div>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
        <div ref={end} />
      </div>
      <div className="px-3 pt-2 pb-[calc(96px+env(safe-area-inset-bottom))]">
        <div className="flex items-end gap-2 rounded-[22px] bg-surface pl-4 pr-1.5 py-1.5">
          <textarea
            rows={1}
            className="flex-1 bg-transparent outline-none text-[17px] py-1.5 resize-none max-h-32 placeholder:text-label3"
            placeholder="450 petrol from HDFC, or ask anything"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && (e.preventDefault(), send())}
          />
          <button
            onClick={() => (busy ? abort.current?.abort() : send())}
            disabled={!busy && !text.trim()}
            className="w-9 h-9 rounded-full bg-primary text-white flex items-center justify-center disabled:opacity-30 shrink-0"
            aria-label={busy ? "Stop" : "Send"}
          >
            {busy ? <Square className="w-4 h-4" fill="currentColor" /> : <ArrowUp className="w-5 h-5" strokeWidth={2.5} />}
          </button>
        </div>
      </div>
    </div>
  );
}

const Dot = ({ d = 0 }) => <motion.span className="w-2 h-2 rounded-full bg-label2 inline-block" animate={{ opacity: [0.3, 1, 0.3] }} transition={{ repeat: Infinity, duration: 1, delay: d }} />;

function EntryCard({ entry }) {
  const { byId, accounts } = useMoney();
  const [e, setE] = useState(entry);
  const [saved, setSaved] = useState(false);
  const save = async () => {
    await useVault.getState().put("txn", e);
    localStorage.setItem("kosh.lastAccount", e.from || e.to);
    haptic(15);
    setSaved(true);
    toast.success("Saved");
  };
  const label = e.kind === "income" ? "Received" : e.kind === "expense" ? "Spent" : "Moved";
  const pick = (key) => (
    <select className="bg-fill rounded-lg px-2 h-8 text-[15px] outline-none max-w-[140px]" value={e[key] || ""} disabled={saved} onChange={(ev) => setE({ ...e, [key]: ev.target.value })}>
      {accounts.filter((a) => !a.archived).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
    </select>
  );
  return (
    <div className="w-[88%] rounded-[20px] bg-surface p-4 rounded-bl-md">
      <div className="caption">{label}{e.category ? ` · ${catEmoji(e.kind, e.category)} ${e.category}` : ""}</div>
      <Amount value={e.amount} className="block text-[28px] font-bold tracking-tight" />
      <div className="flex flex-wrap items-center gap-2 mt-2 text-[15px]">
        {(e.kind === "expense" || e.kind === "transfer") && <>from {pick("from")}</>}
        {(e.kind === "income" || e.kind === "transfer") && <>{e.kind === "income" ? "into" : "to"} {pick("to")}</>}
      </div>
      {e.note && <div className="caption mt-2">“{e.note}”</div>}
      <div className="mt-3">
        {saved ? (
          <div className="flex items-center gap-1.5 text-ios-green text-[15px] font-medium"><Check className="w-4 h-4" /> Saved to Money</div>
        ) : (
          <Button rounded small onClick={save} disabled={!(e.from || e.to)}>Save Entry</Button>
        )}
      </div>
    </div>
  );
}

function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
