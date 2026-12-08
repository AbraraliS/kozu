import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { allLabels, matches, nextKind, shortcut, sortNotes, type Block, type BlockKind } from "@app/notes";
import { parseTable } from "@app/noteai";
import { ofType, type Data, type Rec } from "../lib/records";
import * as session from "../lib/session";
import { shareLink } from "../lib/share";
import { when } from "./format";

type Note = Rec & { title: string; blocks: Block[]; labels?: string[]; color?: string; pinned?: boolean; archived?: boolean };

export function Notes({ data, version }: { data: Data; version: number }) {
  const notes = useMemo(() => ofType<Note>(data, "note").map((n) => ({ ...n, blocks: Array.isArray(n.blocks) ? n.blocks : [] })), [data, version]);
  const [q, setQ] = useState("");
  const [label, setLabel] = useState<string | null>(null);
  const [archived, setArchived] = useState(false);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [showShares, setShowShares] = useState(false);
  const labels = useMemo(() => allLabels(notes), [notes]);
  const list = useMemo(() => sortNotes(notes.filter((n) => matches(n, q) && (!label || n.labels?.includes(label))), archived), [notes, q, label, archived]);

  if (editing) return <Editor key={editing} note={editing === "new" ? undefined : notes.find((n) => n.id === editing)} onClose={() => setEditing(null)} />;
  return (
    <div>
      <div className="toolbar">
        <input className="field" type="search" placeholder="Search notes" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search notes" />
        <button className="btn primary" onClick={() => setEditing("new")}>New note</button>
      </div>
      <div className="row" style={{ flexWrap: "wrap", marginBottom: 16, gap: 6 }}>
        <button className={`chip ${!label && !archived ? "gold" : ""}`} style={{ border: 0 }} onClick={() => { setLabel(null); setArchived(false); }}>All</button>
        {labels.map((l) => <button key={l} className={`chip ${label === l ? "gold" : ""}`} style={{ border: 0 }} onClick={() => setLabel(label === l ? null : l)}>{l}</button>)}
        <button className={`chip ${archived ? "gold" : ""}`} style={{ border: 0 }} onClick={() => setArchived(!archived)}>Archived</button>
        <span className="grow" />
        <button className="btn ghost sm" onClick={() => setShowShares(true)}>Shared links</button>
      </div>
      {list.length ? (
        <div className="notes-grid">
          {list.map((n) => {
            const body = n.blocks.filter((b) => b.k !== "p" && b.k !== "tb").map((b) => (b.k === "c" ? `${b.done ? "☑" : "☐"} ${b.text}` : b.k === "b" ? `• ${b.text}` : b.text)).join("\n");
            const photos = n.blocks.filter((b) => b.k === "p").length;
            return (
              <button key={n.id} className="note-card" style={n.color ? { borderLeftColor: n.color } : undefined} onClick={() => setEditing(n.id)}>
                {n.title ? <div className="t">{n.pinned ? "📌 " : ""}{n.title}</div> : null}
                {body ? <div className="b">{body}</div> : null}
                <div className="row small faint" style={{ marginTop: 10, gap: 6, flexWrap: "wrap" }}>
                  {(n.labels || []).slice(0, 3).map((l) => <span key={l} className="chip">{l}</span>)}
                  {photos ? <span className="chip">{photos} photo{photos > 1 ? "s" : ""}</span> : null}
                  <span className="grow" />
                  <span>{when(n.updatedAt)}</span>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="empty">{q || label ? "No notes match." : archived ? "Nothing archived." : "No notes yet."}</div>
      )}
      {showShares ? <SharesDialog onClose={() => setShowShares(false)} /> : null}
    </div>
  );
}

// ---------- Editor ----------
const KINDS: { k: BlockKind; label: string }[] = [
  { k: "t", label: "Text" },
  { k: "h", label: "Heading" },
  { k: "b", label: "Bullet" },
  { k: "c", label: "Checklist" },
];
const COLORS = ["", "#F4C95D", "#F28B82", "#A7D8A0", "#9EC9F5", "#C7B5F0", "#F6AE7A"];

function Editor({ note, onClose }: { note?: Note; onClose: () => void }) {
  const [id, setId] = useState(note?.id);
  const [title, setTitle] = useState(note?.title || "");
  const [blocks, setBlocks] = useState<Block[]>(note?.blocks?.length ? note.blocks : [{ k: "t", text: "" }]);
  const [labels, setLabels] = useState((note?.labels || []).join(", "));
  const [color, setColor] = useState(note?.color || "");
  const [pinned, setPinned] = useState(!!note?.pinned);
  const [archived, setArchived] = useState(!!note?.archived);
  const [focus, setFocus] = useState(0);
  const [sharing, setSharing] = useState(false);
  const refs = useRef<(HTMLTextAreaElement | null)[]>([]);
  const dirty = useRef(false);
  const focusNext = useRef<{ i: number; at: "start" | "end" } | null>(null);

  const fields = () => {
    const clean = blocks.filter((b, i) => b.k === "p" || b.k === "tb" || b.text.trim() || i < blocks.length - 1);
    return {
      title: title.trim(),
      blocks: clean.length ? clean : [],
      labels: labels.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 12),
      color,
      pinned,
      archived,
    };
  };
  const empty = () => !title.trim() && !blocks.some((b) => b.k === "p" || b.k === "tb" || b.text.trim());

  const save = () => {
    if (!dirty.current || (empty() && !id)) return;
    dirty.current = false;
    const rec = session.saveNote(id, { ...fields(), ...(note && !id ? {} : {}) });
    setId(rec.id);
  };
  // Save shortly after typing stops, and when the editor closes.
  useEffect(() => {
    const t = setTimeout(save, 900);
    return () => clearTimeout(t);
  });
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => () => latest.current(), []);
  const touch = () => (dirty.current = true);

  const setBlock = (i: number, patch: Partial<Block>) => {
    touch();
    setBlocks((bs) => bs.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  };
  useLayoutEffect(() => {
    refs.current.forEach((el) => {
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    });
    const f = focusNext.current;
    if (f) {
      focusNext.current = null;
      const el = refs.current[f.i];
      if (el) {
        el.focus();
        const pos = f.at === "start" ? 0 : el.value.length;
        el.setSelectionRange(pos, pos);
      }
    }
  });

  const onKey = (i: number, e: KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    const b = blocks[i];
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      touch();
      if ((b.k === "c" || b.k === "b") && !b.text.trim()) return setBlock(i, { k: "t" });
      const before = b.text.slice(0, el.selectionStart);
      const after = b.text.slice(el.selectionEnd);
      const nb: Block = { k: nextKind({ ...b, text: before || b.text }), text: after, ...(b.k === "c" ? { done: false } : {}) };
      setBlocks((bs) => [...bs.slice(0, i), { ...b, text: before }, nb, ...bs.slice(i + 1)]);
      focusNext.current = { i: i + 1, at: "start" };
    } else if (e.key === "Backspace" && el.selectionStart === 0 && el.selectionEnd === 0) {
      if (b.k !== "t") {
        e.preventDefault();
        return setBlock(i, { k: "t", done: undefined });
      }
      const prev = blocks[i - 1];
      if (i > 0 && prev && prev.k !== "p" && prev.k !== "tb") {
        e.preventDefault();
        touch();
        setBlocks((bs) => [...bs.slice(0, i - 1), { ...prev, text: prev.text + b.text }, ...bs.slice(i + 1)]);
        focusNext.current = { i: i - 1, at: "end" };
        // caret lands at the end of the joined text; fine for a short join
      }
    } else if (e.key === "ArrowUp" && el.selectionStart === 0 && i > 0) {
      focusNext.current = { i: i - 1, at: "end" };
      setFocus(i - 1);
    }
  };

  const onText = (i: number, text: string) => {
    const b = blocks[i];
    const s = b.k === "t" ? shortcut(text) : null;
    if (s) setBlock(i, s);
    else setBlock(i, { text });
  };

  const remove = () => {
    if (id && confirm("Delete this note? It goes to the recycle bin on your phone.")) {
      dirty.current = false;
      session.deleteNote(id);
      onClose();
    }
  };

  const current = blocks[focus];
  return (
    <div className="editor">
      <div className="spread" style={{ marginBottom: 8 }}>
        <button className="btn ghost sm" onClick={() => { save(); onClose(); }}>‹ Notes</button>
        <div className="row" style={{ gap: 4 }}>
          <button className="btn ghost sm" aria-pressed={pinned} onClick={() => { touch(); setPinned(!pinned); }}>{pinned ? "Unpin" : "Pin"}</button>
          <button className="btn ghost sm" onClick={() => { touch(); setArchived(!archived); }}>{archived ? "Unarchive" : "Archive"}</button>
          <button className="btn ghost sm" disabled={empty()} onClick={() => { save(); setSharing(true); }}>Share</button>
          {id ? <button className="btn ghost sm danger" onClick={remove}>Delete</button> : null}
        </div>
      </div>
      <div className="card" style={color ? { borderTop: `4px solid ${color}` } : undefined}>
        <input className="title" placeholder="Title" value={title} onChange={(e) => { touch(); setTitle(e.target.value); }} aria-label="Title" />
        <div className="kinds" style={{ margin: "4px 0 10px" }}>
          {KINDS.map((k) => (
            <button key={k.k} className={`chip ${current?.k === k.k ? "gold" : ""}`} style={{ border: 0 }}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => current && current.k !== "p" && current.k !== "tb" && setBlock(focus, { k: k.k, ...(k.k === "c" ? { done: !!current.done } : { done: undefined }) })}>
              {k.label}
            </button>
          ))}
        </div>
        {blocks.map((b, i) => {
          if (b.k === "p") {
            const url = session.photo(b.text);
            return <div className="blk" key={i}>{url ? <img src={url} alt="" /> : <span className="faint small">Photo</span>}</div>;
          }
          if (b.k === "tb") {
            const rows = parseTable(b.text);
            return (
              <div className="blk" key={i} style={{ overflowX: "auto" }}>
                <table className="tb"><tbody>{rows.map((r, ri) => <tr key={ri}>{r.map((c, ci) => <td key={ci}>{c}</td>)}</tr>)}</tbody></table>
              </div>
            );
          }
          return (
            <div key={i} className={`blk ${b.k} ${b.done ? "done" : ""}`}>
              {b.k === "c" ? <input type="checkbox" checked={!!b.done} onChange={(e) => setBlock(i, { done: e.target.checked })} aria-label="Done" /> : b.k === "b" ? <span className="glyph">•</span> : null}
              <textarea
                ref={(el) => { refs.current[i] = el; }}
                rows={1}
                value={b.text}
                placeholder={i === 0 && blocks.length === 1 ? "Write…" : ""}
                onFocus={() => setFocus(i)}
                onChange={(e) => onText(i, e.target.value)}
                onKeyDown={(e) => onKey(i, e)}
              />
            </div>
          );
        })}
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <label className="lbl" htmlFor="labels" style={{ marginTop: 0 }}>Labels</label>
        <input id="labels" className="field" placeholder="work, home" value={labels} onChange={(e) => { touch(); setLabels(e.target.value); }} />
        <div className="row" style={{ marginTop: 12, gap: 8 }}>
          {COLORS.map((c) => (
            <button key={c || "none"} aria-label={c ? `Colour ${c}` : "No colour"} aria-pressed={color === c}
              onClick={() => { touch(); setColor(c); }}
              style={{ width: 30, height: 30, borderRadius: 15, background: c || "var(--surface2)", border: color === c ? "2.5px solid var(--accent)" : "1px solid var(--sep)" }} />
          ))}
        </div>
        {note?.updatedAt ? <div className="faint small" style={{ marginTop: 12 }}>Edited {when(note.updatedAt)}</div> : null}
      </div>
      {sharing && id ? <ShareDialog note={session.getView().data.recs.get(id) as Note} onClose={() => setSharing(false)} /> : null}
    </div>
  );
}

// ---------- Sharing ----------
function ShareDialog({ note, onClose }: { note: Note; onClose: () => void }) {
  const [ttl, setTtl] = useState(session.SHARE_TTLS[1].ms);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const make = async () => {
    setBusy(true);
    setError("");
    try {
      const s = await session.shareNote(note, ttl);
      setLink(shareLink(location.href, session.getView().url, s.id, s.key));
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    await navigator.clipboard.writeText(link);
    setCopied(true);
  };
  return (
    <div className="scrim" onClick={onClose}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label="Share note" onClick={(e) => e.stopPropagation()}>
        <h2>Share a note</h2>
        <p className="muted small">Anyone with the link can read this note until it expires. It is encrypted; the key is only in the link. Photos are left out.</p>
        {!link ? (
          <>
            <div className="seg" style={{ marginTop: 10 }}>
              {session.SHARE_TTLS.map((t) => <button key={t.ms} aria-pressed={ttl === t.ms} onClick={() => setTtl(t.ms)}>{t.label}</button>)}
            </div>
            {error ? <div className="error">{error}</div> : null}
            <div className="row" style={{ marginTop: 18, justifyContent: "flex-end" }}>
              <button className="btn ghost" onClick={onClose}>Cancel</button>
              <button className="btn primary" disabled={busy} onClick={make}>{busy ? "Making…" : "Make link"}</button>
            </div>
          </>
        ) : (
          <>
            <div className="copybox">
              <input className="field" readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Link" />
              <button className="btn primary" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
            </div>
            <p className="faint small">Kozu does not keep this link. Copy it now. Stop it any time in Shared links.</p>
            <div className="row" style={{ marginTop: 10, justifyContent: "flex-end" }}><button className="btn" onClick={onClose}>Done</button></div>
          </>
        )}
      </div>
    </div>
  );
}

function SharesDialog({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<{ id: string; createdAt: number; expiresAt: number }[] | null>(null);
  const [error, setError] = useState("");
  const load = () => session.myShares().then((r) => { setList(r.shares); if (r.off) setError("Sharing is not set up on your sync server yet."); }).catch((e) => setError(String(e?.message || e)));
  useEffect(() => { load(); }, []);
  const stop = async (id: string) => {
    try {
      await session.stopShare(id);
      load();
    } catch (e: any) {
      setError(String(e?.message || e));
    }
  };
  return (
    <div className="scrim" onClick={onClose}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label="Shared links" onClick={(e) => e.stopPropagation()}>
        <h2>Shared links</h2>
        {error ? <div className="error">{error}</div> : null}
        {list === null && !error ? <p className="muted">Loading…</p> : null}
        {list && !list.length && !error ? <p className="muted">No links are open.</p> : null}
        {list?.length ? (
          <div className="list" style={{ marginTop: 12, boxShadow: "none", border: "1px solid var(--sep)" }}>
            {list.map((s) => (
              <div className="item" key={s.id}>
                <div className="grow"><div className="small">Made {when(s.createdAt)}</div><div className="faint small">Ends {when(s.expiresAt)}</div></div>
                <button className="btn sm danger" onClick={() => stop(s.id)}>Stop</button>
              </div>
            ))}
          </div>
        ) : null}
        <div className="row" style={{ marginTop: 16, justifyContent: "flex-end" }}><button className="btn" onClick={onClose}>Done</button></div>
      </div>
    </div>
  );
}
