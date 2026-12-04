import { redact } from "./redact";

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
  { id: "groq", name: "Groq", wire: "openai", url: "https://api.groq.com/openai/v1", models: ["llama-3.3-70b-versatile", "meta-llama/llama-4-scout-17b-16e-instruct", "llama-3.1-8b-instant"], vision: "meta-llama/llama-4-scout-17b-16e-instruct", keyHint: "gsk_…", keyUrl: "https://console.groq.com/keys", note: "Very fast, free tier. Does not train on your data." },
  { id: "gemini", name: "Google Gemini", wire: "gemini", url: "https://generativelanguage.googleapis.com/v1beta", models: ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.5-pro"], vision: "gemini-2.5-flash", keyHint: "AQ.… or AIza…", keyUrl: "https://aistudio.google.com/apikey", note: "Fast, reads photos. Free tier may be used to train Google models." },
  { id: "openai", name: "OpenAI (ChatGPT)", wire: "openai", url: "https://api.openai.com/v1", models: ["gpt-5-mini", "gpt-4.1-mini", "gpt-4o-mini"], vision: "gpt-4.1-mini", keyHint: "sk-…", keyUrl: "https://platform.openai.com/api-keys", note: "Paid per use." },
  { id: "anthropic", name: "Anthropic (Claude)", wire: "anthropic", url: "https://api.anthropic.com/v1", models: ["claude-haiku-5-5", "claude-sonnet-5-5"], vision: "claude-haiku-5-5", keyHint: "sk-ant-…", keyUrl: "https://console.anthropic.com/settings/keys", note: "Paid per use." },
  { id: "openrouter", name: "OpenRouter", wire: "openai", url: "https://openrouter.ai/api/v1", models: ["openrouter/auto"], keyHint: "sk-or-…", keyUrl: "https://openrouter.ai/keys", note: "Many models, some free." },
  { id: "mistral", name: "Mistral", wire: "openai", url: "https://api.mistral.ai/v1", models: ["mistral-small-latest", "pixtral-12b-latest"], vision: "pixtral-12b-latest", keyHint: "", keyUrl: "https://console.mistral.ai/api-keys", note: "Free tier." },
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
  groq: [
    { id: "llama-3.3-70b-versatile", label: "Llama 3.3 70B", kind: "smart", tier: "free", note: "Best all-round on the free tier" },
    { id: "openai/gpt-oss-120b", label: "GPT-OSS 120B", kind: "smart", tier: "free", note: "Strong reasoning, free" },
    { id: "llama-3.1-8b-instant", label: "Llama 3.1 8B", kind: "fast", tier: "free", note: "Instant replies, highest free limits" },
    { id: "meta-llama/llama-4-scout-17b-16e-instruct", label: "Llama 4 Scout", kind: "photos", tier: "free", note: "Bills, screenshots and receipts" },
  ],
  gemini: [
    { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash", kind: "smart", tier: "free", note: "Smart and reads photos" },
    { id: "gemini-2.5-flash-lite", label: "Gemini 2.5 Flash-Lite", kind: "fast", tier: "free", note: "Fastest, highest free limits" },
    { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro", kind: "smart", tier: "free", note: "Smartest; small free limit" },
  ],
  mistral: [
    { id: "mistral-small-latest", label: "Mistral Small", kind: "fast", tier: "free", note: "Free tier, quick" },
    { id: "pixtral-12b-latest", label: "Pixtral 12B", kind: "photos", tier: "free", note: "Bills and screenshots" },
  ],
  openrouter: [
    { id: "openrouter/auto", label: "Auto", kind: "smart", tier: "paid", note: "Picks a model per question (paid)" },
  ],
  openai: [
    { id: "gpt-5-mini", label: "GPT-5 mini", kind: "smart", tier: "paid", note: "Smart, low cost" },
    { id: "gpt-4.1-mini", label: "GPT-4.1 mini", kind: "photos", tier: "paid", note: "Best with bills and screenshots" },
    { id: "gpt-4o-mini", label: "GPT-4o mini", kind: "fast", tier: "paid", note: "Cheapest and quick" },
  ],
  anthropic: [
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", kind: "fast", tier: "paid", note: "Fast, reads photos" },
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", kind: "smart", tier: "paid", note: "Best answers" },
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
  if (/instant|lite|mini|small|8b|e2b|flash/i.test(id)) return "fast";
  return "smart";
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
  const messages = isPrivate(cfg) ? raw : raw.map((m) => ({ ...m, content: redact(m.content) }));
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
    const max = o.maxTokens || (o.think ? 8000 : 2000);
    return {
      url: `${base}/messages`,
      headers: { "content-type": "application/json", "x-api-key": cfg.token, "anthropic-version": "2023-06-01" },
      body: { model, max_tokens: max, system: system || undefined, messages: msgs, stream: true, ...(o.think ? { thinking: { type: "enabled", budget_tokens: Math.min(4000, max - 1000) } } : { temperature: o.json ? 0 : 0.4 }) },
    };
  }
  if (wire === "gemini") {
    const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const contents = messages.filter((m) => m.role !== "system").map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [...(m.images || []).map((data) => ({ inline_data: { mime_type: "image/jpeg", data } })), { text: m.content }],
    }));
    // Flash models think by default, which only slows short answers; Pro cannot turn it off.
    const thinking = /flash/.test(model) ? { thinkingConfig: { thinkingBudget: o.think ? -1 : 0 } } : {};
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
    body: { model, messages: msgs, stream: true, ...(o.json ? { response_format: { type: "json_object" } } : {}), ...(o.think || /^(gpt-5|o\d)/.test(model) ? {} : { temperature: o.json ? 0 : 0.4 }) },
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

/** Plain-language error for a failed request. */
export function errorText(status: number, body: string) {
  if (status === 401 || status === 403) return "The AI refused the key. Check it in Settings.";
  if (status === 404) return "Model or address not found. Pick another model in Settings.";
  if (status === 429) return "The AI is busy or over its free limit. Try again in a minute.";
  let msg = "";
  try { const j = JSON.parse(body); msg = j.error?.message || j.error || j.message || ""; } catch {}
  return `AI said ${status}${msg ? `: ${String(msg).slice(0, 140)}` : ""}`;
}
