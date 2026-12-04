// Free AI only: your own Ollama server (Gemma 4 on the Oracle machine) over HTTPS with a token.
// What is sent: the text you typed or spoke, page names, and for questions a money summary.
// Never sent: card numbers, ID numbers, CVV/PIN, photos of IDs (see context.ts).
import { fetch as expoFetch } from "expo/fetch";
import type { Account, Txn } from "./money";
import type { Proposal } from "./parse";
import { today, nowTime } from "./money";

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

// A stable prompt prefix, so Ollama can reuse its cache between calls (much faster on 2 CPU cores).
const DIARY_RULES = `You turn a personal money diary (English, Hindi, Gujarati or a mix, any script) into ledger actions.
Each item has an "action":
- "add": a new money movement.
  kind "expense": spent from one of MY places ("from" = place, "category" = spending type).
  kind "income": earned into one of MY places ("to" = place).
  kind "transfer": between pages: my place to my place (deposit, withdraw), or between me and a person or business
  (lend, borrow, repay, settle). Giving to a person: from = my place, to = person. A person giving or returning: from = person, to = my place.
  Shop sales put the shop's money in my hands: from = "Shop" page, to = my place.
- "balance": the owner states how much a place HOLDS now ("SBI me 20000 hai", "cash 3500 bache", "GPay ma 800 che").
  Set "place" and "amount". For a person: amount > 0 if they owe me, < 0 if I owe them.
  A bank or wallet that is not a page yet: still use its name and set "newPlace": "bank" or "wallet" or "cash".
- "fix": the owner corrects an earlier entry ("petrol 600 tha, 500 nahi", "chai was 150"). Set "ref" to the id of
  that entry from Recent and "amount" to the right amount (and any other field that changed).
- "delete": the owner wants an earlier entry removed ("petrol wali entry hatao"). Set "ref" to its id from Recent.
Rules: use page names exactly as listed. A person not listed: their name with "newParty": true. If no place is said
for a spend or income, use "Cash". UPI apps (GPay, PhonePe, Paytm) mean the UPI page. Amounts are rupee numbers.
Skip sentences with no money. Never invent a ref: if no Recent entry matches, leave it out.
Reply with JSON only: {"items":[{"action":"add","kind":"","amount":0,"from":"","to":"","category":"","note":"","newParty":false}]}
Example: "Rahul ne 2000 wapas diye. Petrol 450 GPay se. SBI me 18000 bache. Chai 80 thi, 60 nahi."
{"items":[{"action":"add","kind":"transfer","amount":2000,"from":"Rahul","to":"Cash","note":"Returned"},{"action":"add","kind":"expense","amount":450,"from":"UPI","category":"Fuel","note":"Petrol"},{"action":"balance","place":"SBI","amount":18000},{"action":"fix","ref":"r2","amount":80}]}`;

export async function parseDiaryAi(cfg: AiConfig, text: string, accounts: Account[], date = today(), recent: Txn[] = [], signal?: AbortSignal): Promise<Proposal[]> {
  const pages = accounts.filter((a) => !a.archived);
  const list = pages.map((a) => `${a.name} (${a.kind === "person" ? "person" : a.kind === "business" ? "business" : "my place: " + a.kind})`).join(", ");
  const nameOf = (id?: string) => pages.find((a) => a.id === id)?.name || "";
  // Short refs (r1, r2...) instead of real ids: fewer tokens, and the model cannot touch other data.
  const refs = recent.slice(-25);
  const recentText = refs.map((t, i) => `r${i + 1}: ${t.date} ${t.kind} ${t.amount} ${t.note || t.category || ""} ${t.from ? "from " + nameOf(t.from) : ""} ${t.to ? "to " + nameOf(t.to) : ""}`.replace(/\s+/g, " ").trim()).join("\n");
  const reply = await chat(cfg, [
    { role: "system", content: DIARY_RULES },
    { role: "user", content: `Pages: ${list}\nRecent:\n${recentText || "(none)"}\nDiary: ${text}` },
  ], { json: true, signal });
  const j = extractJson<{ items?: any[]; entries?: any[] }>(reply);
  const byName = (n?: string) => {
    if (!n) return undefined;
    const l = String(n).toLowerCase().trim();
    return pages.find((a) => a.name.toLowerCase() === l || (a.aliases || "").toLowerCase().split(",").map((s) => s.trim()).includes(l));
  };
  const time = date === today() ? nowTime() : undefined;
  const out: Proposal[] = [];
  for (const e of j?.items || j?.entries || []) {
    const action = e.action || "add";
    const amount = Number(e.amount);
    if (action === "fix" || action === "delete") {
      const t = refs[Number(String(e.ref || "").replace(/\D/g, "")) - 1];
      if (!t) continue;
      if (action === "fix" && !(amount > 0)) continue;
      out.push({ kind: t.kind, from: t.from, to: t.to, category: e.category || t.category, note: e.note || t.note || t.category || "", date: t.date, time: t.time,
        amount: action === "fix" ? amount : t.amount, was: t.amount, action, target: t.id, confidence: "high", text });
      continue;
    }
    if (action === "balance") {
      if (!Number.isFinite(amount) || !e.place) continue;
      const page = byName(e.place);
      const kind = ["bank", "wallet", "cash"].includes(e.newPlace) ? e.newPlace : "bank";
      out.push({ kind: page && (page.kind === "person" || page.kind === "business") ? "transfer" : "income", amount, to: page?.id || `new:${String(e.place).trim()}`,
        newKind: page ? undefined : kind, note: "Balance", action: "balance", date, time, confidence: page ? "high" : "low", text });
      continue;
    }
    if (!(amount > 0) || !["expense", "income", "transfer"].includes(e.kind)) continue;
    const from = byName(e.from);
    const to = byName(e.to);
    const p: Proposal = { kind: e.kind, amount, note: String(e.note || ""), category: e.category || undefined, date, time, confidence: "high", text };
    p.from = from?.id || (e.from && e.kind === "transfer" ? `new:${e.from}` : undefined);
    p.to = to?.id || (e.to && e.kind === "transfer" ? `new:${e.to}` : undefined);
    const newName = !from && e.from && e.kind === "transfer" ? e.from : !to && e.to && e.kind === "transfer" ? e.to : undefined;
    if (newName) p.newParty = String(newName);
    if (e.kind === "expense" && !p.from) p.from = pages.find((a) => a.kind === "cash")?.id;
    if (e.kind === "income" && !p.to) p.to = pages.find((a) => a.kind === "cash")?.id;
    out.push(p);
  }
  return out;
}

/** Read a bill or payment screenshot with the vision model when on-phone text reading was not enough. */
export async function readImageAi(cfg: AiConfig, base64Jpeg: string, signal?: AbortSignal) {
  const reply = await chat(cfg, [
    { role: "system", content: 'Read this bill or payment screenshot. Reply JSON only: {"amount":0,"direction":"out|in","party":"","date":"YYYY-MM-DD","category":"","note":""}' },
    { role: "user", content: "Read it.", images: [base64Jpeg] },
  ], { json: true, signal });
  return extractJson<{ amount: number; direction: "out" | "in"; party?: string; date?: string; category?: string; note?: string }>(reply);
}

export const ASK_SYSTEM = `You are Kosh, a private money and notes assistant on the owner's phone. Answer in the language the owner writes in, short and plain, with rupee amounts in Indian format (₹1,25,000). Use only the data given; if it is not there, say so. Never invent numbers.`;
