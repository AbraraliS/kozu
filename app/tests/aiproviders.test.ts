import { describe, expect, it } from "vitest";
import { buildRequest, errorText, modelFor, modelsRequest, streamPiece } from "../src/lib/aiproviders";

const msgs = [
  { role: "system" as const, content: "Be short." },
  { role: "user" as const, content: "What is this?", images: ["AAAA"] },
];

describe("AI providers", () => {
  it("builds an OpenAI-compatible request with an image and JSON", () => {
    const r = buildRequest({ provider: "groq", url: "", token: "k", model: "llama-3.3-70b-versatile", visionModel: "meta-llama/llama-4-scout-17b-16e-instruct" }, msgs, { json: true });
    expect(r.url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(r.headers.authorization).toBe("Bearer k");
    expect(r.body.model).toBe("meta-llama/llama-4-scout-17b-16e-instruct");
    expect(r.body.response_format).toEqual({ type: "json_object" });
    expect(r.body.messages[1].content[1].image_url.url).toBe("data:image/jpeg;base64,AAAA");
  });

  it("builds an Anthropic request with system apart and base64 image", () => {
    const r = buildRequest({ provider: "anthropic", url: "", token: "sk-ant", model: "claude-haiku-5-5" }, msgs);
    expect(r.url).toBe("https://api.anthropic.com/v1/messages");
    expect(r.headers["x-api-key"]).toBe("sk-ant");
    expect(r.body.system).toBe("Be short.");
    expect(r.body.messages[0].content[0]).toMatchObject({ type: "image", source: { type: "base64", data: "AAAA" } });
  });

  it("keeps the own Ollama server format", () => {
    const r = buildRequest({ provider: "ollama", url: "https://ai.example.com/", token: "t", model: "gemma4:e4b" }, msgs, { json: true });
    expect(r.url).toBe("https://ai.example.com/api/chat");
    expect(r.body.format).toBe("json");
    expect(r.body.messages[1].images).toEqual(["AAAA"]);
  });

  it("reads streamed pieces from each format", () => {
    expect(streamPiece("ollama", '{"message":{"content":"Hi"}}')).toBe("Hi");
    expect(streamPiece("openai", 'data: {"choices":[{"delta":{"content":"Hi"}}]}')).toBe("Hi");
    expect(streamPiece("openai", "data: [DONE]")).toBe("");
    expect(streamPiece("anthropic", 'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi"}}')).toBe("Hi");
    expect(streamPiece("anthropic", "event: ping")).toBe("");
    expect(() => streamPiece("openai", 'data: {"error":{"message":"bad key"}}')).toThrow("bad key");
  });

  it("masks identifying numbers for cloud providers only", () => {
    const m = [{ role: "user" as const, content: "Card 4111 1111 1111 1111, petrol 450" }];
    expect(buildRequest({ provider: "gemini", url: "", token: "k", model: "x" }, m).body.messages[0].content).toBe("Card [card number], petrol 450");
    expect(buildRequest({ provider: "ollama", url: "https://a", token: "", model: "x" }, m).body.messages[0].content).toContain("4111");
  });

  it("lists models and explains errors", () => {
    const g = modelsRequest({ provider: "gemini", url: "", token: "AIza", model: "" });
    expect(g.url).toBe("https://generativelanguage.googleapis.com/v1beta/openai/models");
    expect(g.read({ data: [{ id: "models/gemini-2.5-flash" }] })).toEqual(["gemini-2.5-flash"]);
    expect(modelFor({ provider: "groq", url: "", token: "", model: "" }, false)).toBe("llama-3.3-70b-versatile");
    expect(errorText(429, "")).toMatch(/busy/);
    expect(errorText(400, '{"error":{"message":"no such model"}}')).toContain("no such model");
  });
});
