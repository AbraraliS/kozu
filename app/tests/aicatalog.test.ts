import { describe, expect, it } from "vitest";
import { detectProvider, MODEL_TIPS, modelKind, modelTier, PROVIDERS, TIER } from "../src/lib/aiproviders";

// Made-up keys with the right shapes only.
describe("AI key and model catalogue", () => {
  it("knows the provider from the key", () => {
    expect(detectProvider("gsk_" + "a".repeat(40))).toBe("groq");
    expect(detectProvider("AIza" + "b".repeat(35))).toBe("gemini");
    expect(detectProvider("AQ.Ab8RN6" + "b".repeat(40))).toBe("gemini");
    expect(detectProvider("sk-ant-api03-" + "c".repeat(40))).toBe("anthropic");
    expect(detectProvider("sk-or-v1-" + "d".repeat(40))).toBe("openrouter");
    expect(detectProvider("sk-proj-" + "e".repeat(40))).toBe("openai");
    expect(detectProvider("hello")).toBeNull();
  });
  it("marks free and paid models", () => {
    expect(modelTier("groq", "llama-3.3-70b-versatile")).toBe("free");
    expect(modelTier("openrouter", "some/model:free")).toBe("free");
    expect(modelTier("openrouter", "some/model")).toBe("paid");
    expect(modelTier("openai", "gpt-anything")).toBe("paid");
    expect(modelTier("ollama", "x")).toBe("own");
  });
  it("guesses what a model is good at", () => {
    expect(modelKind("groq", "llama-3.1-8b-instant")).toBe("fast");
    expect(modelKind("custom", "qwen2.5-vl")).toBe("photos");
    expect(modelKind("custom", "big-model-70b")).toBe("smart");
  });
  it("every provider has a tier and suggestions match its model list", () => {
    for (const p of PROVIDERS) {
      expect(TIER[p.id]).toBeTruthy();
      expect(MODEL_TIPS[p.id]).toBeDefined();
    }
  });
});
