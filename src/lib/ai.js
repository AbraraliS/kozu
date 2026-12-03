// Free, private AI. Two engines, both chosen by you in Settings:
//   local   a small model running on this phone in the browser (WebLLM + WebGPU). Fully offline
//           after a one-time download. Nothing leaves the device.
//   ollama  your own Ollama server (for example on Oracle Cloud Free Tier). Data goes only to that
//           server, over HTTPS, with an optional access token.
// Card and ID details are never included in what is sent to a model.
import { create } from "zustand";
import { useVault } from "./vault.js";

export const LOCAL_MODELS = [
  { id: "Qwen2.5-1.5B-Instruct", label: "Qwen 2.5 1.5B (recommended)", size: "≈1 GB" },
  { id: "gemma-4-E2B-it", label: "Gemma 4 E2B (smarter, bigger)", size: "≈2.6 GB" },
  { id: "Llama-3.2-3B-Instruct", label: "Llama 3.2 3B", size: "≈2 GB" },
  { id: "Qwen2.5-0.5B-Instruct", label: "Qwen 2.5 0.5B (tiny, fast)", size: "≈0.4 GB" },
];

export const DEFAULT_AI = { provider: "off", localModel: LOCAL_MODELS[0].id, ollamaUrl: "", ollamaModel: "qwen3:4b", ollamaKey: "" };

export function aiSettings() {
  return { ...DEFAULT_AI, ...(useVault.getState().data.settings.settings?.ai || {}) };
}
export async function saveAiSettings(ai) {
  const cur = useVault.getState().data.settings.settings || { id: "settings" };
  await useVault.getState().put("settings", { ...cur, id: "settings", ai: { ...aiSettings(), ...ai } });
}

// Progress of the local model download, for the UI.
export const useAiStatus = create(() => ({ state: "idle", progress: 0, text: "" }));

let engine = null;
let engineModel = null;
let loading = null;

export const webgpuAvailable = () => typeof navigator !== "undefined" && !!navigator.gpu;

async function supportsF16() {
  try {
    const adapter = await navigator.gpu.requestAdapter();
    return !!adapter?.features.has("shader-f16");
  } catch {
    return false;
  }
}

async function localEngine(modelBase) {
  if (!webgpuAvailable()) throw new Error("This browser has no WebGPU, so the on-device model cannot run here. Use Chrome on Android 12+ or your Ollama server.");
  const modelId = `${modelBase}-${(await supportsF16()) ? "q4f16_1" : "q4f32_1"}-MLC`;
  if (engine && engineModel === modelId) return engine;
  if (loading) return loading;
  loading = (async () => {
    const webllm = await import("@mlc-ai/web-llm");
    useAiStatus.setState({ state: "loading", progress: 0, text: "Starting…" });
    const worker = new Worker(new URL("./llm.worker.js", import.meta.url), { type: "module" });
    if (engine) await engine.unload().catch(() => {});
    engine = await webllm.CreateWebWorkerMLCEngine(worker, modelId, {
      initProgressCallback: (p) => useAiStatus.setState({ state: "loading", progress: p.progress, text: p.text }),
    });
    engineModel = modelId;
    useAiStatus.setState({ state: "ready", progress: 1, text: "Ready" });
    return engine;
  })().finally(() => (loading = null));
  try {
    return await loading;
  } catch (e) {
    useAiStatus.setState({ state: "error", text: e.message });
    throw e;
  }
}

export async function isLocalModelCached(modelBase) {
  try {
    const webllm = await import("@mlc-ai/web-llm");
    return (await webllm.hasModelInCache(`${modelBase}-q4f16_1-MLC`)) || (await webllm.hasModelInCache(`${modelBase}-q4f32_1-MLC`));
  } catch {
    return false;
  }
}
export async function deleteLocalModel(modelBase) {
  const webllm = await import("@mlc-ai/web-llm");
  for (const q of ["q4f16_1", "q4f32_1"]) await webllm.deleteModelAllInfoInCache(`${modelBase}-${q}-MLC`).catch(() => {});
  if (engineModel?.startsWith(modelBase)) {
    await engine?.unload().catch(() => {});
    engine = null;
    engineModel = null;
    useAiStatus.setState({ state: "idle", progress: 0, text: "" });
  }
}
export const preloadLocal = (modelBase) => localEngine(modelBase);

// messages: [{ role: "system" | "user" | "assistant", content }]
export async function chat(messages, { onToken, signal, json = false, temperature = 0.4 } = {}) {
  const s = aiSettings();
  if (s.provider === "local") {
    const eng = await localEngine(s.localModel);
    const stream = await eng.chat.completions.create({ messages, stream: true, temperature, ...(json ? { response_format: { type: "json_object" } } : {}) });
    let out = "";
    for await (const chunk of stream) {
      if (signal?.aborted) {
        eng.interruptGenerate();
        break;
      }
      const t = chunk.choices[0]?.delta?.content || "";
      out += t;
      if (t) onToken?.(out);
    }
    return out;
  }
  if (s.provider === "ollama") {
    if (!s.ollamaUrl) throw new Error("Add your Ollama server address in Settings › AI.");
    const res = await fetch(s.ollamaUrl.replace(/\/$/, "") + "/api/chat", {
      method: "POST",
      signal,
      headers: { "content-type": "application/json", ...(s.ollamaKey ? { authorization: `Bearer ${s.ollamaKey}` } : {}) },
      body: JSON.stringify({ model: s.ollamaModel, messages, stream: true, think: false, options: { temperature }, ...(json ? { format: "json" } : {}) }),
    });
    if (!res.ok) throw new Error(`Your AI server said ${res.status}. Check the address, model name and token in Settings › AI.`);
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let out = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        const msg = JSON.parse(line);
        if (msg.error) throw new Error(msg.error);
        const t = msg.message?.content || "";
        out += t;
        if (t) onToken?.(out);
      }
    }
    return out;
  }
  throw new Error("AI is off. Turn it on in Settings › AI (free: on this phone or your own server).");
}

export async function testOllama(url, key) {
  const res = await fetch(url.replace(/\/$/, "") + "/api/tags", { headers: key ? { authorization: `Bearer ${key}` } : {} });
  if (!res.ok) throw new Error(`Server said ${res.status}`);
  const data = await res.json();
  return (data.models || []).map((m) => m.name);
}

export const aiEnabled = () => aiSettings().provider !== "off";

// Pull the first JSON object out of a model reply.
export function extractJson(text) {
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]);
  } catch {
    return null;
  }
}
