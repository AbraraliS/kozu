// Kozu AI: the owner picks a provider (own Ollama server, Groq, Gemini, OpenAI, Claude, OpenRouter, custom).
// What is sent: the text you typed or spoke, page names, and for questions a money summary.
// Never sent: card numbers, ID numbers, CVV/PIN, photos of IDs (see context.ts).
import { fetch as expoFetch } from "expo/fetch";
import type { Account, Txn } from "./money";
import type { Proposal } from "./parse";
import { categoriesFor, today, nowTime } from "./money";
import { DIARY_RULES, toProposals } from "./aiplan";
import { bestModel, buildRequest, errorText, isPrivate, modelGone, modelsRequest, pickVision, streamPiece, wireOf, type AiConfig, type ChatOpts, type Msg } from "./aiproviders";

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
/** Saves a model Kozu switched to by itself (set by hooks.ts, which owns the settings). */
export const healed = { save: (_model: string, _forPhotos: boolean) => {} };

/** Streamed chat on any provider. Calls onToken with each piece; returns the full reply. When the provider has
 *  retired the saved model, Kozu moves to the best one it still offers, saves that, and asks again once. */
export async function chat(cfg: AiConfig, messages: Msg[], opts: ChatOpts & { onToken?: (t: string) => void; signal?: AbortSignal } = {}, retried = false): Promise<string> {
  const req = buildRequest(cfg, messages, opts);
  const wire = wireOf(cfg);
  const res = await expoFetch(req.url, { method: "POST", headers: req.headers, signal: opts.signal, body: JSON.stringify(req.body) });
  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => "");
    if (!retried && cfg.provider && cfg.provider !== "ollama" && cfg.provider !== "custom" && modelGone(res.status, body)) {
      const photos = messages.some((m) => m.images?.length) && !!cfg.visionModel;
      const live = await testAi(cfg).then((r) => r.models).catch(() => [] as string[]);
      const next = photos ? pickVision(cfg.provider, live) : bestModel(cfg.provider, live);
      const used = photos ? cfg.visionModel : cfg.model;
      if (next && next !== used) {
        // The person's choice is only replaced when the provider's own list shows it is gone; otherwise this
        // one answer uses another model and their pick stays.
        if (live.length && used && !live.includes(used)) healed.save(next, photos);
        return chat(photos ? { ...cfg, visionModel: next } : { ...cfg, model: next }, messages, opts, true);
      }
    }
    throw new Error(errorText(res.status, body));
  }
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
    { role: "user", content: `Today: ${today()}\nWritten on: ${date}\nPages: ${list}\nSpending categories: ${categoriesFor("expense").map((c) => c[0]).join(", ")}\nIncome categories: ${categoriesFor("income").map((c) => c[0]).join(", ")}\nRecent:\n${recentText || "(none)"}\nDiary: ${text}` },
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

// How Kozu AI answers in chat: the answer first, formatted only as much as it helps on a phone screen.
const STYLE = `How to answer:
- Answer in the language and script the owner writes in (English, Hindi, Gujarati or Hinglish).
- Put the direct answer in the first line. Then add only the detail that helps; no filler, no repeating the question.
- Format for a phone: short paragraphs; **bold** for the key number or word; "-" bullets for lists; numbered steps for how-to; a Markdown table when comparing 3 or more items or showing totals by category, person or month; "##" headings only for long answers with several parts.
- Put anything meant to be copied (a message to send, code, a template, a UPI note) in a fenced code block.
- Rupees in Indian format: ₹1,25,000. Dates like 4 Dec.
- If the question is unclear, give your best answer and ask one short question at the end.
- End with one useful next step or tip when there is a natural one; otherwise stop.`;

export const ASK_SYSTEM = `You are Kozu, a private money and notes assistant on the owner's phone. Use only the data given below; if something is not there, say so plainly. Never invent numbers, names or dates. When you add things up, show the total and what it is made of (a small table or list). Point out anything that looks unusual: a big spend, money still owed, a bill due soon.

${STYLE}`;

export const FREE_SYSTEM = `You are Kozu, a helpful, knowledgeable assistant on the owner's phone (India). Give accurate, complete answers; say when you are not sure instead of guessing. For money, health or legal questions give practical general guidance and say when a professional should check it.

${STYLE}`;
