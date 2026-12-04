// Kozu AI: the owner picks a provider (own Ollama server, Groq, Gemini, OpenAI, Claude, OpenRouter, custom).
// What is sent: the text you typed or spoke, page names, and for questions a money summary.
// Never sent: card numbers, ID numbers, CVV/PIN, photos of IDs (see context.ts).
import { fetch as expoFetch } from "expo/fetch";
import type { Account, Txn } from "./money";
import type { Proposal } from "./parse";
import { today, nowTime } from "./money";
import { DIARY_RULES, toProposals } from "./aiplan";
import { buildRequest, errorText, isPrivate, modelsRequest, streamPiece, wireOf, type AiConfig, type ChatOpts, type Msg } from "./aiproviders";

export type { AiConfig, Msg } from "./aiproviders";
export const DEFAULT_MODEL = "gemma4:e2b";

/** Checks the key and returns the models the provider offers. */
export async function testAi(cfg: AiConfig) {
  const r = modelsRequest(cfg);
  const res = await fetch(r.url, { headers: r.headers as any });
  if (!res.ok) throw new Error(errorText(res.status, await res.text().catch(() => "")));
  const models: string[] = r.read(await res.json());
  return { models, hasModel: !cfg.model || models.includes(cfg.model) };
}

/** Streamed chat on any provider. Calls onToken with each piece; returns the full reply. */
export async function chat(cfg: AiConfig, messages: Msg[], opts: ChatOpts & { onToken?: (t: string) => void; signal?: AbortSignal } = {}) {
  const req = buildRequest(cfg, messages, opts);
  const wire = wireOf(cfg);
  const res = await expoFetch(req.url, { method: "POST", headers: req.headers, signal: opts.signal, body: JSON.stringify(req.body) });
  if (!res.ok || !res.body) throw new Error(errorText(res.status, await res.text().catch(() => "")));
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let out = "";
  const take = (line: string) => {
    const piece = streamPiece(wire, line);
    if (piece) { out += piece; opts.onToken?.(piece); }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      take(line);
    }
  }
  if (buf.trim()) take(buf);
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
export async function readImageAi(cfg: AiConfig, base64Jpeg: string, ocr = "", signal?: AbortSignal) {
  // The phone's own text reading goes along: the model checks it against the picture instead of reading from zero.
  const reply = await chat(cfg, [
    { role: "system", content: 'Read this bill or payment screenshot (India, rupees). "out" = money paid, "in" = money received. Reply JSON only: {"amount":0,"direction":"out|in","party":"","date":"YYYY-MM-DD","category":"","note":""}' },
    { role: "user", content: ocr.trim() ? `Text the phone read (may have mistakes):\n${ocr.slice(0, 1500)}` : "Read it.", ...(isPrivate(cfg) && ocr.trim().length > 20 ? {} : { images: [base64Jpeg] }) },
  ], { json: true, signal, maxTokens: 300 });
  return extractJson<{ amount: number; direction: "out" | "in"; party?: string; date?: string; category?: string; note?: string }>(reply);
}

export const ASK_SYSTEM = `You are Kozu, a private money and notes assistant on the owner's phone. Answer in the language the owner writes in, short and plain, with rupee amounts in Indian format (₹1,25,000). Use only the data given; if it is not there, say so. Never invent numbers.`;
