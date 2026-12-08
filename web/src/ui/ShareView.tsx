import { useEffect, useState } from "react";
import { parseTable } from "@app/noteai";
import { getShare } from "../lib/api";
import { openShare, type SharedNote } from "../lib/share";
import { when } from "./format";
import { Logo } from "./Logo";

/** A shared note, for whoever has the link. Read-only; nothing of the owner's vault is loaded here. */
export function ShareView({ server, id, k }: { server: string; id: string; k: string }) {
  const [note, setNote] = useState<SharedNote | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    getShare(server, id)
      .then((r) => setNote(openShare(id, k, r.blob)))
      .catch((e) => setError(String(e?.message || e)));
  }, [server, id, k]);

  return (
    <main className="shared">
      {error ? <div className="empty">{error}</div> : !note ? <div className="empty">Opening…</div> : (
        <article className="card" style={{ padding: 28 }}>
          {note.title ? <h1 style={{ marginBottom: 14 }}>{note.title}</h1> : null}
          {note.blocks.map((b, i) =>
            b.k === "h" ? <h2 key={i} style={{ margin: "16px 0 6px" }}>{b.text}</h2>
            : b.k === "b" ? <div key={i} className="blk"><span className="glyph">•</span><p style={{ margin: "6px 0" }}>{b.text}</p></div>
            : b.k === "c" ? <div key={i} className={`blk c ${b.done ? "done" : ""}`}><input type="checkbox" checked={!!b.done} readOnly disabled aria-label={b.done ? "Done" : "Not done"} /><p style={{ margin: "6px 0", ...(b.done ? { textDecoration: "line-through", color: "var(--label3)" } : {}) }}>{b.text}</p></div>
            : b.k === "tb" ? <div key={i} style={{ overflowX: "auto" }}><table className="tb"><tbody>{parseTable(b.text).map((r, ri) => <tr key={ri}>{r.map((c, ci) => <td key={ci}>{c}</td>)}</tr>)}</tbody></table></div>
            : <p key={i} style={{ margin: "6px 0", whiteSpace: "pre-wrap" }}>{b.text}</p>,
          )}
          <div className="faint small" style={{ marginTop: 18 }}>Shared {when(note.sharedAt)}</div>
        </article>
      )}
      <div className="foot"><Logo size={20} /> Shared from Kozu. End-to-end encrypted; the key is only in this link.</div>
    </main>
  );
}
