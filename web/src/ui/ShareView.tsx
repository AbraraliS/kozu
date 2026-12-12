import { useEffect, useRef, useState } from "react";
import { parseTable } from "@app/noteai";
import { getShare, openShareClaim } from "../lib/api";
import { claimOf, openShare, openShare2, shareRoot, type ShareMeta, type SharedNote } from "../lib/share";
import { kekInWorker } from "../lib/unlock";
import { when } from "./format";
import { Logo } from "./Logo";
import { Loading } from "./GlassControls";

/** A shared note, for whoever has the link. Read-only; nothing of the owner's vault is loaded here.
 *  `k` set: a public link (key in the fragment). Else the server says what it needs: a password, or a tap to open a
 *  one-time link (so link previews never use it up). */
export function ShareView({ server, id, k }: { server: string; id: string; k?: string }) {
  const [note, setNote] = useState<SharedNote | null>(null);
  const [meta, setMeta] = useState<ShareMeta | null>(null);
  const [error, setError] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const inflight = useRef(false);
  useEffect(() => {
    getShare(server, id)
      .then((r) => {
        const m: ShareMeta = { mode: r.mode || "public", burn: !!r.burn, salt: r.salt, kdf: r.kdf, expiresAt: r.expiresAt };
        if (r.blob && k && m.mode === "public" && !m.burn) {
          // Older links (v1) and v2 public links: try both forms.
          try { setNote(openShare(id, k, r.blob)); } catch { shareRoot(m, k).then((root) => setNote(openShare2(id, m, root, r.blob!))).catch((e) => setError(String(e?.message || e))); }
        } else setMeta(m);
      })
      .catch((e) => setError(String(e?.message || e)));
  }, [server, id, k]);

  const open = async () => {
    if (!meta || inflight.current) return;
    if (meta.mode === "private" && !pw) return setError("Enter the password.");
    if (meta.mode === "public" && !k) return setError("This link is not complete.");
    inflight.current = true;
    setBusy(true);
    setError("");
    try {
      const root = await shareRoot(meta, meta.mode === "private" ? pw.trim() : k!, kekInWorker);
      const r = await openShareClaim(server, id, claimOf(root));
      setNote(openShare2(id, meta, root, r.blob));
      root.fill(0);
      setPw("");
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      inflight.current = false;
      setBusy(false);
    }
  };
  const text = note ? [note.title, ...note.blocks.map((b) => (b.k === "c" ? `${b.done ? "[x]" : "[ ]"} ${b.text}` : b.k === "b" ? `- ${b.text}` : b.text))].filter(Boolean).join("\n") : "";

  if (!note && meta) return (
    <main className="shared shared-gate">
      <form className="card share-gate-card view-enter" aria-busy={busy} onSubmit={(e) => { e.preventDefault(); open(); }}>
        <h1 style={{ marginBottom: 8 }}>{meta.mode === "private" ? "Protected note" : "Shared note"}</h1>
        <p className="muted small">{meta.burn ? "This note opens once. After you open it, the link stops working, so copy what you need." : "Someone shared an encrypted note with you."}</p>
        {meta.mode === "private" ? (
          <input className="field" type="password" autoFocus autoComplete="off" placeholder="Password" value={pw} onChange={(e) => setPw(e.target.value)} style={{ marginTop: 12 }} aria-label="Password" />
        ) : null}
        {error ? <div className="error" role="alert">{error}</div> : null}
        <button className="btn primary" style={{ width: "100%", marginTop: 16 }} disabled={busy}>{busy ? "Opening…" : meta.burn ? "Open (once)" : "Open"}</button>
      </form>
      <div className="foot"><Logo size={20} /> Shared from Kozu. End-to-end encrypted.</div>
    </main>
  );

  return (
    <main className="shared">
      {error ? <div className="error" role="alert">{error}</div> : !note ? <div className="card"><Loading>Opening…</Loading></div> : (
        <article className="card share-paper view-enter">
          {note.title ? <h1 style={{ marginBottom: 14 }}>{note.title}</h1> : null}
          {note.blocks.map((b, i) =>
            b.k === "h" ? <h2 key={i} style={{ margin: "16px 0 6px" }}>{b.text}</h2>
            : b.k === "b" ? <div key={i} className="blk"><span className="glyph">•</span><p style={{ margin: "6px 0" }}>{b.text}</p></div>
            : b.k === "c" ? <div key={i} className={`blk c ${b.done ? "done" : ""}`}><input type="checkbox" checked={!!b.done} readOnly disabled aria-label={b.done ? "Done" : "Not done"} /><p style={{ margin: "6px 0", ...(b.done ? { textDecoration: "line-through", color: "var(--label3)" } : {}) }}>{b.text}</p></div>
            : b.k === "tb" ? <div key={i} style={{ overflowX: "auto" }}><table className="tb"><tbody>{parseTable(b.text).map((r, ri) => <tr key={ri}>{r.map((c, ci) => <td key={ci}>{c}</td>)}</tr>)}</tbody></table></div>
            : b.k === "hr" ? <hr key={i} />
            : b.k === "q" ? <blockquote key={i} className="share-block">{b.text}</blockquote>
            : b.k === "cd" ? <pre key={i} className="share-block">{b.text}</pre>
            : <p key={i} className="share-block" data-kind={b.k}>{b.text}</p>,
          )}
          <div className="row" style={{ marginTop: 18, justifyContent: "space-between" }}>
            <span className="faint small">Shared {when(note.sharedAt)}</span>
            <button className="btn sm" onClick={async () => { await navigator.clipboard.writeText(text); setCopied(true); }}>{copied ? "Copied" : "Copy all"}</button>
          </div>
        </article>
      )}
      <div className="foot"><Logo size={20} /> Shared from Kozu. End-to-end encrypted{meta?.mode === "private" ? " and opened with a password." : k ? "; the key is only in this link." : "."}</div>
    </main>
  );
}
