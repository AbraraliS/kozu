import { useState } from "react";
import { searchRecords, type SearchHit } from "../lib/workspace";
import type { Data } from "../lib/records";
import { GlassDialog } from "./GlassControls";

export function Search({ data, initial, close, select }: {
  data: Data; initial: string; close: () => void; select: (hit: SearchHit) => void;
}) {
  const [q, setQ] = useState(initial);
  const hits = searchRecords(data, q).slice(0, 100);
  const label = { account: "Page", txn: "Entry", note: "Note", diary: "Diary" };
  return <GlassDialog label="Search Kozu" onClose={close}>
    <h2>Search</h2>
    <form className="stack" onSubmit={(e) => { e.preventDefault(); if (hits.length) select(hits[0]); }}>
      <input className="field" autoFocus type="search" aria-label="Search Kozu" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Entries, pages, notes, diary" />
      {hits.length ? <div className="list">{hits.map((hit) => <button key={hit.id} className="item spread" type="button" onClick={() => select(hit)}>
        <span className="grow ellipsis">{hit.title}</span><span className="muted small">{[label[hit.type], hit.detail].filter(Boolean).join(" · ")}</span>
      </button>)}</div> : q.trim() ? <p className="muted" role="status">No matches.</p> : null}
      <div className="form-actions"><button type="button" className="btn" onClick={close}>Close</button></div>
    </form>
  </GlassDialog>;
}
