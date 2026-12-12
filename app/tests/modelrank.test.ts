import { describe, expect, it } from "vitest";
import { bestModel, modelGone, pickVision, rankModels } from "../src/lib/aiproviders";

describe("live model ranking", () => {
  it("Groq: only chat models, GPT-OSS 120B first, speech and guards dropped", () => {
    const live = ["whisper-large-v3", "openai/gpt-oss-20b", "meta-llama/llama-prompt-guard-2-86m", "openai/gpt-oss-120b", "groq/compound", "playai-tts"];
    expect(rankModels("groq", live)).toEqual(["openai/gpt-oss-120b", "openai/gpt-oss-20b", "groq/compound"]);
    expect(bestModel("groq", live)).toBe("openai/gpt-oss-120b");
  });
  it("Gemini: the flash alias, then the newest stable flash, never previews or image models first", () => {
    const live = ["gemini-2.5-flash", "gemini-3.5-flash-preview-09-2026", "gemini-3.8-flash", "gemini-flash-latest", "gemini-3.8-flash-image", "text-embedding-004", "gemini-pro-latest"];
    const r = rankModels("gemini", live);
    expect(r[0]).toBe("gemini-flash-latest");
    expect(r[1]).toBe("gemini-3.8-flash");
    expect(r).not.toContain("gemini-3.8-flash-image");
    expect(r).not.toContain("text-embedding-004");
    expect(pickVision("gemini", live)).toBe("gemini-flash-latest");
  });
  it("Gemini without aliases picks the newest version", () => {
    expect(bestModel("gemini", ["gemini-2.5-flash", "gemini-3.8-flash", "gemini-3.5-flash"])).toBe("gemini-3.8-flash");
  });
  it("knows when a model is gone", () => {
    expect(modelGone(404, "")).toBe(true);
    expect(modelGone(400, '{"error":{"message":"The model `llama-3.3-70b-versatile` has been decommissioned"}}')).toBe(true);
    expect(modelGone(400, '{"error":{"message":"bad json"}}')).toBe(false);
    expect(modelGone(429, "model busy")).toBe(false);
    // An error that only mentions "model" (bad request, too long) must not replace the person's pick.
    expect(modelGone(400, '{"error":{"message":"Please reduce the length of the messages for this model"}}')).toBe(false);
    expect(modelGone(400, '{"error":{"code":"model_not_found"}}')).toBe(true);
  });
});

import { quickModels } from "../src/lib/aiproviders";
describe("quick switch models", () => {
  it("uses the live list when the key was checked, last pick first", () => {
    const live = ["openai/gpt-oss-20b", "openai/gpt-oss-120b", "whisper-large-v3"];
    expect(quickModels("groq", "openai/gpt-oss-20b", live)).toEqual(["openai/gpt-oss-20b", "openai/gpt-oss-120b"]);
  });
  it("drops a last pick the live list says is gone", () => {
    expect(quickModels("groq", "llama-3.1-8b-instant", ["openai/gpt-oss-120b"])).toEqual(["openai/gpt-oss-120b"]);
  });
  it("falls back to suggestions before any check", () => {
    expect(quickModels("ollama", undefined, undefined)).toEqual(["gemma4:e2b", "gemma4:e4b", "qwen3.5:9b"]);
  });
});
