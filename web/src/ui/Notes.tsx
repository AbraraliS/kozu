import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { allFolders, allLabels, findNote, isBlank, matches, sortNotes, type Block, type BlockKind, type MarkCode } from "@app/notes";
import type { EditorState2 } from "../editor/core";
import { drawInto } from "./drawInto";
import type { EditorApi } from "./BlockEditor";

// The editor (Tiptap) loads only when a note opens.
const BlockEditor = lazy(() => import("./BlockEditor"));
import { FONTS, noteLook, PAPERS, SIZES, TINTS, tintOfColor, type NoteStyle } from "@app/notelook";
import { ofType, type Data, type Rec } from "../lib/records";
import * as session from "../lib/session";
import { when } from "./format";
import { GlassChoices, GlassDialog, Loading } from "./GlassControls";

type Note = Rec & { title: string; blocks: Block[]; folder?: string; labels?: string[]; color?: string; pinned?: boolean; archived?: boolean; style?: NoteStyle; cover?: string; emoji?: string };

export function Notes({ data, version, selected }: { data: Data; version: number; selected?: string }) {
  const notes = useMemo(() => ofType<Note>(data, "note").map((n) => ({ ...n, blocks: Array.isArray(n.blocks) ? n.blocks : [] })), [data, version]);
  const [q, setQ] = useState("");
  const [label, setLabel] = useState<string | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const [archived, setArchived] = useState(false);
  const [editing, setEditing] = useState<string | "new" | null>(selected ?? null);
  const [showShares, setShowShares] = useState(false);
  const editorTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!editing) editorTrigger.current?.focus();
  }, [editing]);
  const labels = useMemo(() => allLabels(notes), [notes]);
  const folders = useMemo(() => allFolders(notes), [notes]);
  const list = useMemo(() => sortNotes(notes.filter((n) => matches(n, q) && (!label || n.labels?.includes(label)) && (!folder || n.folder?.trim() === folder)), archived), [notes, q, label, folder, archived]);

  return (
    <div className={`notes-layout ${editing ? "has-editor" : ""}`}>
      <section className="notes-browser" aria-label="Notes list">
        <div className="toolbar">
          <input className="field" type="search" placeholder="Search notes" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search notes" />
          <button className="btn primary" onClick={(e) => { editorTrigger.current = e.currentTarget; setEditing("new"); }}>New note</button>
        </div>
        <div className="note-filters">
          <button className="chip" aria-pressed={!label && !folder && !archived} onClick={() => { setLabel(null); setFolder(null); setArchived(false); }}>All</button>
          {folders.map((f) => <button key={`f:${f}`} className="chip" aria-label={`Folder ${f}`} aria-pressed={folder === f} onClick={() => setFolder(folder === f ? null : f)}>▸ {f}</button>)}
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
                  {n.title ? <div className="t">{n.pinned ? <span aria-hidden="true">📌 </span> : null}<span>{n.emoji ? `${n.emoji} ` : ""}{n.title}</span></div> : null}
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
          <div className="empty">{q || label || folder ? "No notes match." : archived ? "Nothing archived." : "No notes yet."}</div>
        )}
      </section>
      {editing ? <Editor key={editing} note={editing === "new" ? undefined : notes.find((n) => n.id === editing)} notes={notes} open={setEditing} onClose={() => setEditing(null)} /> : null}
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
  { k: "tg", label: "Toggle" },
  { k: "q", label: "Quote" },
  { k: "cd", label: "Code" },
];
const STYLES: { c: MarkCode; label: string; name: string }[] = [
  { c: "b", label: "B", name: "Bold" }, { c: "i", label: "I", name: "Italic" }, { c: "u", label: "U", name: "Underline" }, { c: "s", label: "S", name: "Strikethrough" }, { c: "h", label: "H", name: "Highlight" },
];
const DARK = window.matchMedia("(prefers-color-scheme: dark)");
function useDark() {
  const [dark, set] = useState(DARK.matches);
  useEffect(() => { const on = () => set(DARK.matches); DARK.addEventListener("change", on); return () => DARK.removeEventListener("change", on); }, []);
  return dark;
}

function Editor({ note, notes, open, onClose }: { note?: Note; notes: Note[]; open: (id: string) => void; onClose: () => void }) {
  const [id, setId] = useState(note?.id);
  const stamp = useRef(note?.updatedAt);
  const [saveError, setSaveError] = useState("");
  const [title, setTitle] = useState(note?.title || "");
  const [blocks, setBlocks] = useState<Block[]>(note?.blocks?.length ? note.blocks : [{ k: "t", text: "" }]);
  const [folder, setFolder] = useState(note?.folder || "");
  const [labels, setLabels] = useState((note?.labels || []).join(", "));
  const [color, setColor] = useState(note?.color || "");
  const [style, setStyle] = useState<NoteStyle | undefined>(note?.style);
  const [pinned, setPinned] = useState(!!note?.pinned);
  const [archived, setArchived] = useState(!!note?.archived);
  const [at, setAt] = useState<EditorState2 | null>(null);
  const [find, setFind] = useState<string | null>(null);
  const [hits, setHits] = useState({ n: 0, at: 0 });
  const look = (q: string, n: number) => { setFind(q); setHits({ n: api.current?.find(q, n) || 0, at: n }); };
  const fresh = useRef(new Map<string, string>()); // drawings made here, before the note that holds them is saved
  const [sharing, setSharing] = useState(false);
  const api = useRef<EditorApi | null>(null);
  const editor = useRef<HTMLDivElement>(null);
  const dirty = useRef(false);
  useEffect(() => { editor.current?.focus(); }, []);

  const fields = () => {
    const clean = blocks.filter((b, i) => b.k === "p" || b.k === "tb" || b.k === "hr" || b.au || b.text.trim() || i < blocks.length - 1);
    return {
      title: title.trim(),
      blocks: clean.length ? clean : [],
      folder: folder.trim() || undefined,
      labels: labels.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 12),
      color,
      style,
      pinned,
      archived,
    };
  };
  const empty = () => !title.trim() && isBlank(blocks);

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
  const draw = (pid?: string) => drawInto(api, pid, pid ? fresh.current.get(pid) || session.photo(pid) : null, (key, url) => fresh.current.set(key, url), (m) => setSaveError(m));
  const close = () => { if (save() || saveError) onClose(); };
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open], .dr")) close();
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

  // The same look as on the phone: paper, colour or gradient, own photo, font and size (app/src/lib/notelook.ts).
  const dark = useDark();
  const all = (ofType(session.getView().data, "settings")[0] as any)?.noteStyle as NoteStyle | undefined;
  const has = !!(style || color || all);
  const theme = noteLook({ style, color }, all, dark, dark ? "#222324" : "#FAFAFB");
  const photo = theme.photo ? session.photo(theme.photo) : null;
  const cover = note?.cover ? session.photo(note.cover) : null;
  const paper = has ? ({ ...theme.vars, colorScheme: theme.dark ? "dark" : "light", color: theme.label,
    backgroundImage: photo ? `linear-gradient(${theme.vars["--veil"]}, ${theme.vars["--veil"]}), url("${photo}")` : `linear-gradient(${theme.bg}, ${theme.bg2 || theme.bg})`, backgroundSize: "cover" } as React.CSSProperties) : undefined;
  const now: NoteStyle = style || (color ? { ...all, tint: tintOfColor(color) } : all) || {};
  const setLook = (patch: NoteStyle) => {
    touch();
    const next = Object.fromEntries(Object.entries({ ...now, ...patch }).filter(([, v]) => v !== undefined)) as NoteStyle;
    setStyle(next);
    setColor(next.tint ? TINTS.find((x) => x.id === next.tint)?.light[0] || "" : ""); // for older Kozu versions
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
      <div className={`card editor-paper ${has ? "themed" : ""}`} style={paper}>
        {cover ? <div className="note-cover" role="img" aria-label="Cover" style={{ backgroundImage: `url("${cover}")` }} /> : null}
        {note?.emoji ? <div className="note-emoji" aria-hidden="true">{note.emoji}</div> : null}
        <input className="title" placeholder="Title" value={title} onChange={(e) => { touch(); setTitle(e.target.value); }} aria-label="Title" />
        <div className="kinds" style={{ margin: "4px 0 10px" }}>
          {KINDS.map((k) => (
            <button key={k.k} className="chip" aria-pressed={at?.k === k.k}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => api.current?.setKind(k.k)}>
              {k.label}
            </button>
          ))}
        </div>
        <div className="kinds" style={{ margin: "0 0 10px" }}>
          {STYLES.map((s) => (
            <button key={s.c} className={`chip st-${s.c}`} aria-label={s.name} title={s.name} aria-pressed={!!at?.marks.includes(s.c)}
              onMouseDown={(e) => e.preventDefault()} onClick={() => api.current?.mark(s.c)}>{s.label}</button>
          ))}
          <button className="chip" aria-label="Undo" disabled={!at?.undo} onMouseDown={(e) => e.preventDefault()} onClick={() => api.current?.undo()}>↶</button>
          <button className="chip" aria-label="Redo" disabled={!at?.redo} onMouseDown={(e) => e.preventDefault()} onClick={() => api.current?.redo()}>↷</button>
          <button className="chip" onClick={() => api.current?.insert({ k: "tb", text: "|  |  |\n| --- | --- |\n|  |  |" })}>Table</button>
          <button className="chip" onClick={() => draw()}>Draw</button>
          <button className="chip" aria-pressed={find !== null} onClick={() => { if (find === null) setFind(""); else { api.current?.find(""); setFind(null); } }}>Find</button>
        </div>
        {find !== null ? (
          <div className="row" style={{ marginBottom: 10 }}>
            <input className="field" autoFocus aria-label="Find in note" placeholder="Find in note" value={find} onChange={(e) => look(e.target.value, 0)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); look(find, hits.at + (e.shiftKey ? -1 : 1)); } }} />
            <span className="faint small num" role="status">{find.trim() ? `${hits.n ? (((hits.at % hits.n) + hits.n) % hits.n) + 1 : 0}/${hits.n}` : ""}</span>
          </div>
        ) : null}
        <Suspense fallback={<div className="kz-editor skeleton"><Loading>Loading…</Loading><i /><i /></div>}>
          <BlockEditor blocks={blocks} api={api} file={(pid) => fresh.current.get(pid) || session.photo(pid)} onState={setAt} onChange={(bs) => { touch(); setBlocks(bs); }}
            titles={() => notes.filter((n) => n.id !== id && n.title && !n.archived).map((n) => n.title)} onDraw={draw}
            onLink={(name) => { const n = findNote(notes, name) as Note | undefined; if (n && n.id !== id && save()) open(n.id); }} />
        </Suspense>
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <label className="lbl" htmlFor="folder" style={{ marginTop: 0 }}>Folder</label>
        <input id="folder" className="field" list="folders" placeholder="None" maxLength={40} value={folder} onChange={(e) => { touch(); setFolder(e.target.value); }} />
        <datalist id="folders">{allFolders(notes).map((f) => <option key={f} value={f} />)}</datalist>
        <label className="lbl" htmlFor="labels">Labels</label>
        <input id="labels" className="field" placeholder="work, home" value={labels} onChange={(e) => { touch(); setLabels(e.target.value); }} />
        <div className="color-options">
          <button aria-label="No colour" aria-pressed={!now.tint} onClick={() => setLook({ tint: undefined })}><span style={{ background: "var(--surface2)" }} /></button>
          {TINTS.map((c) => {
            const [a, b] = dark ? c.dark : c.light;
            return <button key={c.id} aria-label={c.label} title={c.label} aria-pressed={now.tint === c.id} onClick={() => setLook({ tint: c.id })}><span style={{ background: `linear-gradient(${a}, ${b || a})` }} /></button>;
          })}
        </div>
        <div className="kinds" role="group" aria-label="Paper">{PAPERS.map(([k, l]) => <button key={k} className="chip" aria-pressed={(now.paper || "plain") === k} onClick={() => setLook({ paper: k === "plain" ? undefined : k })}>{l}</button>)}</div>
        <div className="kinds" role="group" aria-label="Font" style={{ marginTop: 8 }}>{FONTS.map(([k, l]) => <button key={k} className="chip" aria-pressed={(now.font || "sans") === k} onClick={() => setLook({ font: k === "sans" ? undefined : k })}>{l}</button>)}</div>
        <div className="kinds" role="group" aria-label="Text size" style={{ marginTop: 8 }}>{SIZES.map((n, i) => <button key={n} className="chip" aria-pressed={(now.size || 100) === n} onClick={() => setLook({ size: n === 100 ? undefined : n })}>{["Small", "Normal", "Large", "Largest"][i]}</button>)}</div>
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
