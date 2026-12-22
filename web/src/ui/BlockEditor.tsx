// The web notes editor: a thin React holder around editor/core.ts, which the Android app uses too. Loaded only when a
// note opens (React.lazy in Notes.tsx), so sign-in stays small.
import { useEffect, useRef } from "react";
import type { Block } from "@app/notes";
import { mountEditor, type EditorApi, type EditorHost } from "../editor/core";
import "../editor/editor.css";

export type { EditorApi };

export default function BlockEditor({ api, ...host }: Omit<EditorHost, "blocks"> & { blocks: Block[]; api: { current: EditorApi | null } }) {
  const box = useRef<HTMLDivElement>(null);
  const cb = useRef(host);
  cb.current = host;
  useEffect(() => {
    const now = cb.current;
    api.current = mountEditor(box.current!, {
      ...now,
      titles: () => cb.current.titles?.() || [],
      file: (id) => cb.current.file(id),
      onChange: (b) => cb.current.onChange(b),
      onState: (s) => cb.current.onState?.(s),
      onLink: now.onLink ? (x) => cb.current.onLink?.(x) : undefined,
      onDraw: now.onDraw ? (id) => cb.current.onDraw?.(id) : undefined,
    });
    return () => { api.current?.destroy(); api.current = null; };
    // The editor owns the text once open; the note is re-opened (keyed) to load another.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <div ref={box} />;
}
