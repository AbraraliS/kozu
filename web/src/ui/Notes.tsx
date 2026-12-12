import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { allLabels, matches, sortNotes, type Block, type BlockKind } from "@app/notes";
import type { EditorApi } from "./BlockEditor";

// The editor (Tiptap) loads only when a note opens.
const BlockEditor = lazy(() => import("./BlockEditor"));
import { ofType, type Data, type Rec } from "../lib/records";
import * as session from "../lib/session";
import { when } from "./format";
import { GlassChoices, GlassDialog, Loading } from "./GlassControls";

type Note = Rec & { title: string; blocks: Block[]; labels?: string[]; color?: string; pinned?: boolean; archived?: boolean };

export function Notes({ data, version, selected }: { data: Data; version: number; selected?: string }) {
  const notes = useMemo(() => ofType<Note>(data, "note").map((n) => ({ ...n, blocks: Array.isArray(n.blocks) ? n.blocks : [] })), [data, version]);
  const [q, setQ] = useState("");
  const [label, setLabel] = useState<string | null>(null);
  const [archived, setArchived] = useState(false);
  const [editing, setEditing] = useState<string | "new" | null>(selected ?? null);
  const [showShares, setShowShares] = useState(false);
  const editorTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!editing) editorTrigger.current?.focus();
  }, [editing]);
  const labels = useMemo(() => allLabels(notes), [notes]);
  const list = useMemo(() => sortNotes(notes.filter((n) => matches(n, q) && (!label || n.labels?.includes(label))), archived), [notes, q, label, archived]);

  return (
    <div className={`notes-layout ${editing ? "has-editor" : ""}`}>
      <section className="notes-browser" aria-label="Notes list">
        <div className="toolbar">
          <input className="field" type="search" placeholder="Search notes" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search notes" />
          <button className="btn primary" onClick={(e) => { editorTrigger.current = e.currentTarget; setEditing("new"); }}>New note</button>
        </div>
        <div className="note-filters">
          <button className="chip" aria-pressed={!label && !archived} onClick={() => { setLabel(null); setArchived(false); }}>All</button>
          {labels.map((l) => <button key={l} className="chip" aria-pressed={label === l} onClick={() => setLabel(label === l ? null : l)}>{l}</button>)}
          <button className="chip" aria-pressed={archived} onClick={() => setArchived(!archived)}>Archived</button>
          <button className="btn ghost sm" onClick={(e) => { e.currentTarget.focus({ preventScroll: true }); setShowShares(true); }}>Shared links</button>
        </div>
        {list.length ? (
          <div className="notes-grid">
            {list.map((n) => {
              const body = n.blocks.filter((b) => b.k !== "p" && b.k !== "tb").map((b) => (b.k === "c" ? `${b.done ? "☑" : "☐"} ${b.text}` : b.k === "b" ? `• ${b.text}` : b.text)).join("\n");
              const photos = n.blocks.filter((b) => b.k === "p").length;
              return (
                <button key={n.id} className="note-card" aria-current={editing === n.id}
                  style={n.color ? { borderLeftColor: n.color } : undefined}
                  onClick={(e) => { editorTrigger.current = e.currentTarget; setEditing(n.id); }}>
                  {n.title ? <div className="t">{n.pinned ? <span aria-hidden="true">📌 </span> : null}<span>{n.title}</span></div> : null}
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
      </section>
      {editing ? <Editor key={editing} note={editing === "new" ? undefined : notes.find((n) => n.id === editing)} onClose={() => setEditing(null)} /> : null}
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
  { k: "n", label: "Numbered" },
  { k: "q", label: "Quote" },
  { k: "cd", label: "Code" },
];
const COLORS = ["", "#F4C95D", "#F28B82", "#A7D8A0", "#9EC9F5", "#C7B5F0", "#F6AE7A"];

function Editor({ note, onClose }: { note?: Note; onClose: () => void }) {
  const [id, setId] = useState(note?.id);
  const stamp = useRef(note?.updatedAt);
  const [saveError, setSaveError] = useState("");
  const [title, setTitle] = useState(note?.title || "");
  const [blocks, setBlocks] = useState<Block[]>(note?.blocks?.length ? note.blocks : [{ k: "t", text: "" }]);
  const [labels, setLabels] = useState((note?.labels || []).join(", "));
  const [color, setColor] = useState(note?.color || "");
  const [pinned, setPinned] = useState(!!note?.pinned);
  const [archived, setArchived] = useState(!!note?.archived);
  const [kind, setKind] = useState<BlockKind | null>(null);
  const [sharing, setSharing] = useState(false);
  const api = useRef<EditorApi | null>(null);
  const editor = useRef<HTMLDivElement>(null);
  const dirty = useRef(false);
  useEffect(() => { editor.current?.focus(); }, []);

  const fields = () => {
    const clean = blocks.filter((b, i) => b.k === "p" || b.k === "tb" || b.k === "hr" || b.text.trim() || i < blocks.length - 1);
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
    if (!dirty.current || (empty() && !id) || !session.getView().open) return true;
    try {
      const rec = session.saveNote(id, fields(), stamp.current);
      stamp.current = rec.updatedAt;
      dirty.current = false;
      setId(rec.id);
      setSaveError("");
      return true;
    } catch (e) {
      setSaveError((e as Error).message);
      return false;
    }
  };
  // Save shortly after typing stops, and when the editor closes.
  useEffect(() => {
    const t = setTimeout(save, 900);
    return () => clearTimeout(t);
  });
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => () => { latest.current(); }, []);
  const touch = () => (dirty.current = true);
  const close = () => { if (save() || saveError) onClose(); };
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) close();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  });

  const remove = () => {
    if (id && confirm("Delete this note? It goes to the recycle bin on your phone.")) {
      try {
        session.deleteNote(id, stamp.current);
        dirty.current = false;
        onClose();
      } catch (e) { setSaveError((e as Error).message); }
    }
  };

  return (
    <div ref={editor} className="editor view-enter" tabIndex={-1}>
      <div className="editor-actions">
        <button className="btn ghost sm" onClick={close}>‹ Notes</button>
        <div className="editor-tools">
          <button className="btn ghost sm" aria-pressed={pinned} onClick={() => { touch(); setPinned(!pinned); }}>{pinned ? "Unpin" : "Pin"}</button>
          <button className="btn ghost sm" onClick={() => { touch(); setArchived(!archived); }}>{archived ? "Unarchive" : "Archive"}</button>
          <button className="btn ghost sm" disabled={empty()} onClick={(e) => { e.currentTarget.focus({ preventScroll: true }); if (save()) setSharing(true); }}>Share</button>
          {id ? <button className="btn ghost sm danger" onClick={remove}>Delete</button> : null}
        </div>
      </div>
      {saveError && <div className="error" role="alert">{saveError}</div>}
      <div className="card editor-paper" style={color ? { borderTopColor: color } : undefined}>
        <input className="title" placeholder="Title" value={title} onChange={(e) => { touch(); setTitle(e.target.value); }} aria-label="Title" />
        <div className="kinds" style={{ margin: "4px 0 10px" }}>
          {KINDS.map((k) => (
            <button key={k.k} className="chip" aria-pressed={kind === k.k}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => api.current?.setKind(k.k)}>
              {k.label}
            </button>
          ))}
        </div>
        <Suspense fallback={<div className="kz-editor skeleton"><Loading>Loading…</Loading><i /><i /></div>}>
          <BlockEditor blocks={blocks} api={api} photo={(pid) => session.photo(pid) || undefined} onKind={setKind} onChange={(bs) => { touch(); setBlocks(bs); }} />
        </Suspense>
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <label className="lbl" htmlFor="labels" style={{ marginTop: 0 }}>Labels</label>
        <input id="labels" className="field" placeholder="work, home" value={labels} onChange={(e) => { touch(); setLabels(e.target.value); }} />
        <div className="color-options">
          {COLORS.map((c) => (
            <button key={c || "none"} aria-label={c ? `Colour ${c}` : "No colour"} aria-pressed={color === c}
              onClick={() => { touch(); setColor(c); }}><span style={{ background: c || "var(--surface2)" }} /></button>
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
  const [mode, setMode] = useState<"public" | "private">("public");
  const [burn, setBurn] = useState(false);
  const [own, setOwn] = useState(false);
  const [pw, setPw] = useState("");
  const [made, setMade] = useState<{ link: string; password?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const make = async () => {
    if (mode === "private" && own && pw.length < 12) return setError("Use 12 or more characters, or let Kozu make the password.");
    setBusy(true);
    setError("");
    try {
      const s = await session.shareNote(note, ttl, { mode, burn, password: mode === "private" && own ? pw : undefined });
      setMade({ link: s.link, password: s.password });
      setPw("");
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  };
  const copy = async (what: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(what);
  };
  return (
    <GlassDialog label="Share note" onClose={onClose}>
        <h2>Share a note</h2>
        {!made ? (
          <>
            <GlassChoices<"public" | "private"> value={mode} onChange={setMode} label="Who can open it"
              options={[{ value: "public", label: "Link" }, { value: "private", label: "Password" }]} />
            <p className="muted small" style={{ marginTop: 8 }}>
              {mode === "public"
                ? "The key is inside the link. Send the link only to the person it is for."
                : "The link alone does not open it. Send the password another way (say it, or a different app). Good for keys and .env files."}
            </p>
            {mode === "private" ? (
              <label className="check-row small">
                <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} /> Use my own password
              </label>
            ) : null}
            {mode === "private" && own ? <input className="field" type="password" aria-label="Password" autoComplete="new-password" placeholder="12+ characters" value={pw} onChange={(e) => setPw(e.target.value)} /> : null}
            <label className="check-row small">
              <input type="checkbox" checked={burn} onChange={(e) => setBurn(e.target.checked)} /> Open once, then delete
            </label>
            <GlassChoices value={ttl} onChange={setTtl} label="Link expiry" options={session.SHARE_TTLS.map((t) => ({ value: t.ms, label: t.label }))} />
            <p className="faint small" style={{ marginTop: 8 }}>Encrypted in this browser. Photos are left out.</p>
            {error ? <div className="error" role="alert">{error}</div> : null}
            <div className="row" style={{ marginTop: 18, justifyContent: "flex-end" }}>
              <button className="btn ghost" onClick={onClose}>Cancel</button>
              <button className="btn primary" disabled={busy} onClick={make}>{busy ? "Encrypting…" : "Make link"}</button>
            </div>
          </>
        ) : (
          <>
            <div className="copybox">
              <input className="field" readOnly value={made.link} onFocus={(e) => e.target.select()} aria-label="Link" />
              <button className="btn primary" onClick={() => copy("link", made.link)}>{copied === "link" ? "Copied" : "Copy"}</button>
            </div>
            {made.password ? (
              <div className="copybox" style={{ marginTop: 8 }}>
                <input className="field num" readOnly value={made.password} title="Password" onFocus={(e) => e.target.select()} aria-label="Password" />
                <button className="btn" onClick={() => copy("pw", made.password!)}>{copied === "pw" ? "Copied" : "Copy"}</button>
              </div>
            ) : null}
            <p className="faint small">Kozu does not keep {made.password ? "this link or password" : "this link"}. Copy {made.password ? "them" : "it"} now.{burn ? " It opens once." : ""} Stop it any time in Shared links.</p>
            <div className="row dialog-actions"><button className="btn" autoFocus onClick={onClose}>Done</button></div>
          </>
        )}
    </GlassDialog>
  );
}

function SharesDialog({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<{ id: string; createdAt: number; expiresAt: number; mode?: string; burn?: boolean }[] | null>(null);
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
    <GlassDialog label="Shared links" onClose={onClose}>
        <h2>Shared links</h2>
        {error ? <div className="error" role="alert">{error}</div> : null}
        {list === null && !error ? <Loading>Loading…</Loading> : null}
        {list && !list.length && !error ? <p className="empty">No links are open.</p> : null}
        {list?.length ? (
          <div className="list" style={{ marginTop: 12, boxShadow: "none", border: "1px solid var(--sep)" }}>
            {list.map((s) => (
              <div className="item" key={s.id}>
                <div className="grow"><div className="small">{s.mode === "private" ? "Password" : "Link"}{s.burn ? " · opens once" : ""} · made {when(s.createdAt)}</div><div className="faint small">Ends {when(s.expiresAt)}</div></div>
                <button className="btn sm danger" onClick={() => stop(s.id)}>Stop</button>
              </div>
            ))}
          </div>
        ) : null}
        <div className="row" style={{ marginTop: 16, justifyContent: "flex-end" }}><button className="btn" onClick={onClose}>Done</button></div>
    </GlassDialog>
  );
}
