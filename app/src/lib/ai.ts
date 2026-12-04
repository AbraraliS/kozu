// Free AI only: your own Ollama server (Gemma 4 on the Oracle machine) over HTTPS with a token.
// What is sent: the text you typed or spoke, page names, and for questions a money summary.
// Never sent: card numbers, ID numbers, CVV/PIN, photos of IDs (see context.ts).
import { fetch as expoFetch } from "expo/fetch";
import type { Account, Txn } from "./money";
import type { Proposal } from "./parse";
import { today, nowTime } from "./money";
import { DIARY_RULES, toProposals } from "./aiplan";

export type AiConfig = { url: string; token: string; model: string };
export const DEFAULT_MODEL = "gemma4:e4b";

function headers(cfg: AiConfig) {
  return { "content-type": "application/json", ...(cfg.token ? { authorization: `Bearer ${cfg.token}` } : {}) };
}
const base = (cfg: AiConfig) => cfg.url.replace(/\/+$/, "");

export async function testAi(cfg: AiConfig) {
  const res = await fetch(`${base(cfg)}/api/tags`, { headers: headers(cfg) });
  if (res.status === 401) throw new Error("The server refused the token.");
  if (!res.ok) throw new Error(`Server said ${res.status}`);
  const data = await res.json();
  const models: string[] = (data.models || []).map((m: any) => m.name);
  return { models, hasModel: models.includes(cfg.model) };
}

type Msg = { role: "system" | "user" | "assistant"; content: string; images?: string[] };

/** Streamed chat. Calls onToken with each piece; returns the full reply. */
export async function chat(cfg: AiConfig, messages: Msg[], opts: { onToken?: (t: string) => void; signal?: AbortSignal; json?: boolean } = {}) {
  const res = await expoFetch(`${base(cfg)}/api/chat`, {
    method: "POST",
    headers: headers(cfg),
    signal: opts.signal,
    body: JSON.stringify({
      model: cfg.model || DEFAULT_MODEL,
      messages,
      stream: true,
      think: false,
      keep_alive: -1,
      ...(opts.json ? { format: "json" } : {}),
      options: { temperature: opts.json ? 0 : 0.4, num_ctx: 8192 },
    }),
  });
  if (res.status === 401) throw new Error("The AI server refused the token. Check it in Settings.");
  if (!res.ok || !res.body) throw new Error(`AI server said ${res.status}`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let out = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const j = JSON.parse(line);
      if (j.error) throw new Error(j.error);
      const piece = j.message?.content || "";
      if (piece) {
        out += piece;
        opts.onToken?.(piece);
      }
    }
  }
  return out;
}

export function extractJson<T = any>(text: string): T | null {
  const s = text.indexOf("{");
  const e = text.lastIndexOf("}");
  if (s < 0 || e <= s) return null;
  try {
    return JSON.parse(text.slice(s, e + 1));
  } catch {
    return null;
  }
}

export async function parseDiaryAi(cfg: AiConfig, text: string, accounts: Account[], date = today(), recent: Txn[] = [], signal?: AbortSignal): Promise<Proposal[]> {
  const pages = accounts.filter((a) => !a.archived);
  const list = pages.map((a) => `${a.name} (${a.kind === "person" ? "person" : a.kind === "business" ? "business" : "my place: " + a.kind})`).join(", ");
  const nameOf = (id?: string) => pages.find((a) => a.id === id)?.name || "";
  // Short refs (r1, r2...) instead of real ids: fewer tokens, and the model cannot touch other data.
  const refs = recent.slice(-25);
  const recentText = refs.map((t, i) => `r${i + 1}: ${t.date} ${t.kind} ${t.amount} ${t.note || t.category || ""} ${t.from ? "from " + nameOf(t.from) : ""} ${t.to ? "to " + nameOf(t.to) : ""}`.replace(/\s+/g, " ").trim()).join("\n");
  const reply = await chat(cfg, [
    { role: "system", content: DIARY_RULES },
    { role: "user", content: `Today: ${today()}\nWritten on: ${date}\nPages: ${list}\nRecent:\n${recentText || "(none)"}\nDiary: ${text}` },
  ], { json: true, signal });
  const j = extractJson<{ items?: any[]; entries?: any[] }>(reply);
  return toProposals(j?.items || j?.entries || [], accounts, refs, date, text, date === today() ? nowTime() : undefined);
}

/** Read a bill or payment screenshot with the vision model when on-phone text reading was not enough. */
export async function readImageAi(cfg: AiConfig, base64Jpeg: string, signal?: AbortSignal) {
  const reply = await chat(cfg, [
    { role: "system", content: 'Read this bill or payment screenshot. Reply JSON only: {"amount":0,"direction":"out|in","party":"","date":"YYYY-MM-DD","category":"","note":""}' },
    { role: "user", content: "Read it.", images: [base64Jpeg] },
  ], { json: true, signal });
  return extractJson<{ amount: number; direction: "out" | "in"; party?: string; date?: string; category?: string; note?: string }>(reply);
}

export const ASK_SYSTEM = `You are Kozu, a private money and notes assistant on the owner's phone. Answer in the language the owner writes in, short and plain, with rupee amounts in Indian format (₹1,25,000). Use only the data given; if it is not there, say so. Never invent numbers.`;
