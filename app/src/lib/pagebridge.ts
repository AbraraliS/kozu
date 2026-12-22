// Messages between the app and its writing page (a WebView, web/src/editor/phone.ts). Pure, so it is tested.
import type { Block, BlockKind, MarkCode } from "./notes";

export type PageState = { k: BlockKind | null; lv?: number; marks: MarkCode[]; undo: boolean; redo: boolean; line: number; ind?: number; sel?: string };
export type Cmd =
  | ["setKind", BlockKind, (2 | 3)?] | ["mark", MarkCode] | ["indent", 1 | -1] | ["move", 1 | -1] | ["insert", Block]
  | ["undo"] | ["redo"] | ["focus", ("start" | "end")?] | ["blur"] | ["replace", Block[], [number, number]?] | ["replaceSel", Block[]] | ["find", string, number?];

export type ToPage =
  | { t: "open"; title: string | null; blocks: Block[]; titles?: string[]; placeholder?: string; focus?: "title" | "start" | "end" }
  | { t: "theme"; dark: boolean; bottom: number; vars: Record<string, string>; photo?: string | null }
  | { t: "around"; labels: string[]; info: string; cover?: string | null; emoji?: string; titles?: string[]; links: { name: string; items: { label: string; id?: string; title?: string }[] }[] }
  | { t: "title"; title: string }
  | { t: "file"; id: string; url: string | null }
  | { t: "ink"; id: string; ink: unknown }
  | { t: "draw" } | { t: "closeDraw" }
  | { t: "cmd"; cmd: Cmd };

export type FromPage =
  | { t: "ready" }
  | { t: "title"; title: string }
  | { t: "blocks"; blocks: Block[] }
  | { t: "state"; state: PageState }
  | { t: "file"; id: string } | { t: "ink"; id: string }
  | { t: "link"; title: string } | { t: "go"; id?: string; title?: string } | { t: "labels" } | { t: "cover" } | { t: "view"; id: string }
  | { t: "extra"; what: "photo" | "voice" }
  | { t: "drawing"; open: boolean }
  | { t: "drawn"; key: string; id?: string; jpeg: string; ink: unknown }
  | { t: "found"; n: number };

/** JavaScript that hands a message to the page. JSON is safe inside a script except for two line separators. */
export const toPage = (m: ToPage) => `window.kozu&&window.kozu(${JSON.stringify(m).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")});true;`;

/** A message from the page, or null when it is not one. */
export function fromPage(data: unknown): FromPage | null {
  if (typeof data !== "string") return null;
  try { const m = JSON.parse(data); return m && typeof m.t === "string" ? m : null; } catch { return null; }
}
