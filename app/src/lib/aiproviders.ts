import { dropCodes, redact } from "./redact";

// AI providers Kozu can talk to. Pure data and request builders, so they are tested without a network.
// Four wire formats: Ollama (/api/chat, NDJSON), OpenAI-compatible (/chat/completions, SSE: OpenAI, Groq,
// OpenRouter, Mistral, Together, LM Studio, any custom server), Anthropic (/v1/messages, SSE) and Google's own
// Gemini API (:streamGenerateContent, SSE). Gemini uses its own API because new AI Studio keys ("AQ.…") are
// refused by Google's OpenAI-compatible address but work with the x-goog-api-key header; old "AIza" keys work too.

export type Wire = "ollama" | "openai" | "anthropic" | "gemini";
export type ProviderId = "ollama" | "groq" | "openai" | "gemini" | "anthropic" | "openrouter" | "mistral" | "custom";

export type Provider = {
  id: ProviderId;
  name: string;
  wire: Wire;
  /** Fixed base URL; empty means the owner types it (own server, custom). */
  url: string;
  /** Suggested models: fast first. The real list comes from the provider when testing. */
  models: string[];
  /** A model that reads images, if the first one does not. */
  vision?: string;
  keyHint: string;
  keyUrl?: string;
  note: string;
};

export const PROVIDERS: Provider[] = [
  { id: "groq", name: "Groq", wire: "openai", url: "https://api.groq.com/openai/v1", models: ["openai/gpt-oss-120b", "openai/gpt-oss-20b"], keyHint: "gsk_…", keyUrl: "https://console.groq.com/keys", note: "Very fast, free tier. Does not train on your data." },
  { id: "gemini", name: "Google Gemini", wire: "gemini", url: "https://generativelanguage.googleapis.com/v1beta", models: ["gemini-flash-latest", "gemini-flash-lite-latest", "gemini-pro-latest"], vision: "gemini-flash-latest", keyHint: "AQ.… or AIza…", keyUrl: "https://aistudio.google.com/apikey", note: "Fast, reads photos. Free tier may be used to train Google models." },
  { id: "openai", name: "OpenAI (ChatGPT)", wire: "openai", url: "https://api.openai.com/v1", models: ["gpt-6-luna", "gpt-6.2-sol"], vision: "gpt-6-luna", keyHint: "sk-…", keyUrl: "https://platform.openai.com/api-keys", note: "Paid per use." },
  { id: "anthropic", name: "Anthropic (Claude)", wire: "anthropic", url: "https://api.anthropic.com/v1", models: ["claude-haiku-5-5", "claude-sonnet-5-6", "claude-opus-5-6"], vision: "claude-haiku-5-5", keyHint: "sk-ant-…", keyUrl: "https://console.anthropic.com/settings/keys", note: "Paid per use." },
  { id: "openrouter", name: "OpenRouter", wire: "openai", url: "https://openrouter.ai/api/v1", models: ["openrouter/auto"], keyHint: "sk-or-…", keyUrl: "https://openrouter.ai/keys", note: "Many models, some free." },
  { id: "mistral", name: "Mistral", wire: "openai", url: "https://api.mistral.ai/v1", models: ["mistral-small-latest"], keyHint: "", keyUrl: "https://console.mistral.ai/api-keys", note: "Free tier." },
  { id: "ollama", name: "Own server (Ollama)", wire: "ollama", url: "", models: ["gemma4:e2b", "gemma4:e4b", "qwen3.5:9b"], keyHint: "token", note: "Private, on your machine. Slower; switching models reloads it (about a minute)." },
  { id: "custom", name: "Custom (OpenAI-compatible)", wire: "openai", url: "", models: [], keyHint: "key", note: "LM Studio, vLLM, Together, any /v1 server." },
];

/** How a provider is paid for: free tier to start, paid per use, or your own machine. */
export type Tier = "free" | "paid" | "own";
export const TIER: Record<ProviderId, Tier> = { groq: "free", gemini: "free", mistral: "free", openrouter: "free", openai: "paid", anthropic: "paid", ollama: "own", custom: "own" };
/** The provider to start with: free, fast and it does not train on what you send. */
export const BEST_START: ProviderId = "groq";

/** What a suggested model is good at. */
export type ModelKind = "fast" | "smart" | "photos";
export type ModelTip = { id: string; label: string; kind: ModelKind; tier: "free" | "paid" | "own"; note: string };
/** Suggested models per provider, best first. The live list still comes from the provider after the key is checked. */
export const MODEL_TIPS: Record<ProviderId, ModelTip[]> = {
  // Providers retire models often (Groq's Llama, Gemini 2.5 in Dec 2026): these are only shown before the key is
  // checked. After that the list comes from the provider itself (rankModels), so a retired name never shows.
  groq: [
    { id: "openai/gpt-oss-120b", label: "GPT-OSS 120B", kind: "smart", tier: "free", note: "Best answers on the free tier" },
    { id: "openai/gpt-oss-20b", label: "GPT-OSS 20B", kind: "fast", tier: "free", note: "Quicker, higher free limits" },
  ],
  gemini: [
    { id: "gemini-flash-latest", label: "Gemini Flash", kind: "smart", tier: "free", note: "Smart, reads photos, always the newest" },
    { id: "gemini-flash-lite-latest", label: "Gemini Flash-Lite", kind: "fast", tier: "free", note: "Fastest, highest free limits" },
    { id: "gemini-pro-latest", label: "Gemini Pro", kind: "smart", tier: "free", note: "Smartest; small free limit" },
  ],
  mistral: [
    { id: "mistral-small-latest", label: "Mistral Small", kind: "fast", tier: "free", note: "Free tier, quick" },
  ],
  openrouter: [
    { id: "openrouter/auto", label: "Auto", kind: "smart", tier: "paid", note: "Picks a model per question (paid)" },
  ],
  openai: [
    { id: "gpt-6-luna", label: "GPT-6 Luna", kind: "fast", tier: "paid", note: "Low cost, reads photos" },
    { id: "gpt-6.2-sol", label: "GPT-6.2 Sol", kind: "smart", tier: "paid", note: "Better answers" },
  ],
  anthropic: [
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", kind: "fast", tier: "paid", note: "Fast, reads photos" },
    { id: "claude-sonnet-5-6", label: "Claude Sonnet 5.6", kind: "smart", tier: "paid", note: "Quick and smart" },
    { id: "claude-opus-5-6", label: "Claude Opus 5.6", kind: "smart", tier: "paid", note: "Best answers, costs more" },
  ],
  ollama: [
    { id: "gemma4:e2b", label: "Gemma 4 E2B", kind: "fast", tier: "own", note: "Light, fits small servers" },
    { id: "gemma4:e4b", label: "Gemma 4 E4B", kind: "smart", tier: "own", note: "Better answers, needs more memory" },
  ],
  custom: [],
};

/** Free or paid, for any model id: a suggestion's own tier, the provider's, or OpenRouter's ":free" mark. */
export function modelTier(provider: ProviderId, id: string): "free" | "paid" | "own" {
  const tip = MODEL_TIPS[provider]?.find((m) => m.id === id);
  if (tip) return tip.tier;
  if (provider === "openrouter") return /:free$/.test(id) ? "free" : "paid";
  return TIER[provider] === "own" ? "own" : TIER[provider] === "free" ? "free" : "paid";
}
/** What a model is good at, from the suggestions or its name. */
export function modelKind(provider: ProviderId, id: string): ModelKind {
  const tip = MODEL_TIPS[provider]?.find((m) => m.id === id);
  if (tip) return tip.kind;
  if (/vision|scout|pixtral|-vl\b|llava/i.test(id)) return "photos";
  if (/instant|lite|mini|small|8b|e2b|flash|luna|haiku/i.test(id)) return "fast";
  return "smart";
}

/** Models that cannot chat (speech, images, video, embeddings, safety filters): never offered. */
const NOT_CHAT = /whisper|tts|transcribe|embed|guard|safeguard|moderation|imagen|veo|lyria|image-generation|-image\b|nano-banana|dall-e|sora|audio|realtime|live|aqa|computer-use|robotics|orpheus|playai|babbage|davinci|search-preview|learnlm|gemma-3n/i;
export const isChatModel = (id: string) => !!id && !NOT_CHAT.test(id);

/** Best first, per provider. Ties go to the newest version; previews and dated snapshots come last. */
const PREFER: Partial<Record<ProviderId, RegExp[]>> = {
  groq: [/gpt-oss-120b/, /llama-3\.3-70b|kimi-k2|qwen3/, /gpt-oss-20b/, /llama-4|scout|maverick/, /8b-instant/, /compound/],
  gemini: [/^gemini-flash-latest$/, /^gemini-[\d.]+-flash$/, /^gemini-flash-lite-latest$/, /^gemini-[\d.]+-flash-lite$/, /^gemini-pro-latest$/, /^gemini-[\d.]+-pro$/, /flash/, /pro/],
  openai: [/^gpt-[\d.]+-luna$/, /^gpt-[\d.]+-terra$/, /^gpt-[\d.]+-sol$/, /^gpt-5(\.\d+)?-mini$/, /^gpt-4\.1-mini$/, /^gpt-5(\.\d+)?$/, /^gpt-4o-mini$/, /^gpt-4\.1$/],
  anthropic: [/haiku/, /sonnet/, /opus/],
  mistral: [/mistral-small-latest/, /mistral-medium-latest/, /pixtral|mistral-large-latest/],
  openrouter: [/:free$/],
};
const rough = (id: string) => /preview|exp|\d{2}-\d{2}|\d{4}$|-0\d{3}/.test(id);

/** The provider's live model list, chat models only, best first. */
export function rankModels(provider: ProviderId, ids: string[]): string[] {
  const pref = PREFER[provider] || [];
  const score = (id: string) => { const i = pref.findIndex((r) => r.test(id)); return i < 0 ? pref.length : i; };
  return [...new Set(ids)].filter(isChatModel).sort((a, b) =>
    score(a) - score(b) || Number(rough(a)) - Number(rough(b)) || b.localeCompare(a, undefined, { numeric: true }));
}
/** The model to use when the saved one is gone: the best the provider still has. */
export const bestModel = (provider: ProviderId, ids: string[]) => rankModels(provider, ids)[0] || "";
/** A model for photos from the live list, if the provider has one. */
export function pickVision(provider: ProviderId, ids: string[]) {
  const live = rankModels(provider, ids);
  if (provider === "gemini" || provider === "anthropic" || provider === "openai") return live[0] || "";
  return live.find((m) => modelKind(provider, m) === "photos") || "";
}
/** A short name for any model id. */
export function modelLabel(provider: ProviderId, id: string) {
  const tip = MODEL_TIPS[provider]?.find((m) => m.id === id);
  if (tip) return tip.label;
  return id.replace(/^.*\//, "").replace(/-latest$/, "").replace(/[-_]/g, " ").replace(/\b(gpt|oss)\b/gi, (w) => w.toUpperCase()).replace(/\b([a-z])/g, (c) => c.toUpperCase());
}

/** The provider a pasted key belongs to, from its prefix; null when it cannot tell. */
export function detectProvider(key: string): ProviderId | null {
  const k = key.trim();
  if (/^gsk_/.test(k)) return "groq";
  if (/^AQ\.[\w.-]{20,}/.test(k) || /^AIza[\w-]{20,}/.test(k)) return "gemini"; // new "AQ." and old "AIza" keys
  if (/^sk-ant-/.test(k)) return "anthropic";
  if (/^sk-or-/.test(k)) return "openrouter";
  if (/^sk-(proj-|svcacct-)?[\w-]{20,}/.test(k)) return "openai";
  return null;
}

export const providerOf = (id?: string) => PROVIDERS.find((p) => p.id === id) || PROVIDERS.find((p) => p.id === "ollama")!;

export type AiConfig = { provider?: ProviderId; url: string; token: string; model: string; visionModel?: string };
export type Msg = { role: "system" | "user" | "assistant"; content: string; images?: string[] };
export type ChatOpts = { json?: boolean; think?: boolean; maxTokens?: number; vision?: boolean };

/** Own server (Ollama, or a custom address on this network): text is sent unmasked. */
export const isPrivate = (cfg: AiConfig) => cfg.provider === "ollama" || (!cfg.provider && !!cfg.url);
export const baseUrl = (cfg: AiConfig) => (cfg.url || providerOf(cfg.provider).url).replace(/\/+$/, "");
export const wireOf = (cfg: AiConfig): Wire => providerOf(cfg.provider).wire;
/** The model for this call: the vision model when images are sent and one is set. */
export const modelFor = (cfg: AiConfig, hasImages: boolean) => (hasImages && cfg.visionModel ? cfg.visionModel : cfg.model) || providerOf(cfg.provider).models[0] || "";

export function buildRequest(cfg: AiConfig, raw: Msg[], o: ChatOpts = {}): { url: string; headers: Record<string, string>; body: any } {
  const wire = wireOf(cfg);
  // Cloud providers never see identifying numbers; your own server gets the text as is.
  // Login and payment codes never go to any AI, not even your own server.
  const messages = raw.map((m) => ({ ...m, content: isPrivate(cfg) ? dropCodes(m.content) : redact(dropCodes(m.content)) }));
  const base = baseUrl(cfg);
  const hasImages = messages.some((m) => m.images?.length);
  const model = modelFor(cfg, hasImages);
  const auth: Record<string, string> = cfg.token ? { authorization: `Bearer ${cfg.token}` } : {};
  if (wire === "ollama") {
    return {
      url: `${base}/api/chat`,
      headers: { "content-type": "application/json", ...auth },
      body: { model, messages, stream: true, think: !!o.think, keep_alive: -1, ...(o.json ? { format: "json" } : {}), options: { temperature: o.json ? 0 : 0.4, ...(o.maxTokens ? { num_predict: o.maxTokens } : {}) } },
    };
  }
  if (wire === "anthropic") {
    const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const msgs = messages.filter((m) => m.role !== "system").map((m) => ({
      role: m.role,
      content: m.images?.length
        ? [...m.images.map((data) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } })), { type: "text", text: m.content }]
        : m.content,
    }));
    // Claude 5 and newer decide themselves how much to think ("effort" sets how hard) and refuse a token budget or a
    // temperature. Thinking counts toward max_tokens, so a short answer still gets room for it.
    const now = /claude-[a-z]+-([5-9]|\d{2})(-|$)/.test(model);
    const max = (o.maxTokens || (o.think ? 8000 : 2000)) + (now ? 3000 : 0);
    const how = now ? { thinking: { type: "adaptive" }, output_config: { effort: o.think ? "high" : "low" } } : {};
    return {
      url: `${base}/messages`,
      headers: { "content-type": "application/json", "x-api-key": cfg.token, "anthropic-version": "2023-06-01" },
      body: { model, max_tokens: max, system: system || undefined, messages: msgs, stream: true, ...how },
    };
  }
  if (wire === "gemini") {
    const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const contents = messages.filter((m) => m.role !== "system").map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [...(m.images || []).map((data) => ({ inline_data: { mime_type: "image/jpeg", data } })), { text: m.content }],
    }));
    // Flash models think by default, which only slows short answers; Pro cannot turn it off.
    // Gemini 3 and the "-latest" aliases choose their own thinking and reject a 2.5-style budget.
    const thinking = /2\.5-flash/.test(model) ? { thinkingConfig: { thinkingBudget: o.think ? -1 : 0 } } : {};
    return {
      url: `${base}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
      headers: { "content-type": "application/json", "x-goog-api-key": cfg.token },
      body: {
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        contents,
        generationConfig: { temperature: o.json ? 0 : 0.4, ...(o.maxTokens ? { maxOutputTokens: o.maxTokens } : {}), ...(o.json ? { responseMimeType: "application/json" } : {}), ...thinking },
      },
    };
  }
  const msgs = messages.map((m) => ({
    role: m.role,
    content: m.images?.length
      ? [{ type: "text", text: m.content }, ...m.images.map((d) => ({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${d}` } }))]
      : m.content,
  }));
  return {
    url: `${base}/chat/completions`,
    headers: { "content-type": "application/json", ...auth, ...(cfg.provider === "openrouter" ? { "x-title": "Kozu" } : {}) },
    body: { model, messages: msgs, stream: true, ...(o.json ? { response_format: { type: "json_object" } } : {}), ...(/^(gpt-[5-9]|o\d)/.test(model) ? (cfg.provider === "openai" ? { reasoning_effort: o.think ? "high" : "low" } : {}) : o.think ? {} : { temperature: o.json ? 0 : 0.4 }) },
  };
}

/** Pulls text out of one streamed line. Returns "" for lines without text; throws on an error line. */
export function streamPiece(wire: Wire, line: string): string {
  const l = line.trim();
  if (!l) return "";
  if (wire === "ollama") {
    const j = JSON.parse(l);
    if (j.error) throw new Error(String(j.error));
    return j.message?.content || "";
  }
  if (!l.startsWith("data:")) return "";
  const data = l.slice(5).trim();
  if (!data || data === "[DONE]") return "";
  const j = JSON.parse(data);
  if (j.error) throw new Error(j.error.message || String(j.error));
  if (wire === "anthropic" && j.type === "message_delta" && j.delta?.stop_reason === "refusal") throw new Error("The AI declined to answer this.");
  if (wire === "anthropic") return j.type === "content_block_delta" && j.delta?.type === "text_delta" ? j.delta.text || "" : "";
  if (wire === "gemini") return (j.candidates?.[0]?.content?.parts || []).filter((x: any) => !x.thought).map((x: any) => x.text || "").join("");
  return j.choices?.[0]?.delta?.content || "";
}

/** The model list endpoint and how to read it. */
export function modelsRequest(cfg: AiConfig) {
  const wire = wireOf(cfg);
  const base = baseUrl(cfg);
  if (wire === "ollama") return { url: `${base}/api/tags`, headers: cfg.token ? { authorization: `Bearer ${cfg.token}` } : {}, read: (j: any) => (j.models || []).map((m: any) => m.name as string) };
  if (wire === "anthropic") return { url: `${base}/models`, headers: { "x-api-key": cfg.token, "anthropic-version": "2023-06-01" }, read: (j: any) => (j.data || []).map((m: any) => m.id as string) };
  if (wire === "gemini") return {
    url: `${base}/models?pageSize=200`,
    headers: { "x-goog-api-key": cfg.token },
    // Only models that can chat, without the "models/" prefix.
    read: (j: any) => (j.models || []).filter((m: any) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes("generateContent")).map((m: any) => String(m.name || "").replace(/^models\//, "")).filter(Boolean),
  };
  return { url: `${base}/models`, headers: cfg.token ? { authorization: `Bearer ${cfg.token}` } : {}, read: (j: any) => (j.data || j.models || []).map((m: any) => String(m.id || m.name || "").replace(/^models\//, "")).filter(Boolean) };
}

/** True when a failed request means the model itself is gone or not allowed (so another model may work). */
/** The provider says this model does not exist (any more). Not every error that mentions "model". */
export const modelGone = (status: number, body: string) =>
  status === 404 || ((status === 400 || status === 403) && /decommission|model[^.]{0,40}(not found|does not exist|no longer (available|supported)|has been (removed|retired|deprecated))|unknown model|invalid model|model_not_found|not supported for generatecontent/i.test(body));

/** Plain-language error for a failed request. */
export function errorText(status: number, body: string) {
  if (status === 401 || status === 403) return "The AI refused the key. Check it in Settings.";
  let msg = "";
  try { const j = JSON.parse(body); msg = j.error?.message || j.error || j.message || ""; } catch {}
  if (status === 404) return `Model or address not found${msg ? ` (${String(msg).slice(0, 100)})` : ""}. Pick another model in Settings.`;
  if (status === 429) return "The AI is busy or over its free limit. Try again in a minute.";
  if (status === 524 || status === 504 || status === 408) return "The AI server took too long (over 100 seconds). Try a shorter text or a smaller model.";
  if (status === 530 || status === 502 || status === 521 || status === 522 || status === 523) return "The AI server is off or its tunnel is down. Check that it is running.";
  if (status === 503) return "The AI server is starting or busy. Try again in a minute.";
  if (status >= 500) return `The AI server had a problem (${status}). Try again in a minute.`;
  return `AI said ${status}${msg ? `: ${String(msg).slice(0, 140)}` : ""}`;
}

/** Models for the quick switch: the last one used first, then the provider's live list (best first) when Kozu has
 *  checked the key, else the suggestions. Never a model the live list shows is gone. */
export function quickModels(provider: ProviderId, last: string | undefined, live: string[] | undefined, n = 4): string[] {
  const ranked = live?.length ? rankModels(provider, live) : [];
  const pool = ranked.length ? ranked : providerOf(provider).models;
  const first = last && (!ranked.length || ranked.includes(last)) ? [last] : [];
  return [...new Set([...first, ...pool])].filter(Boolean).slice(0, n);
}
