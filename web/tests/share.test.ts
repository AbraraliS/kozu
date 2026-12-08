import { describe, expect, it } from "vitest";
import { makeShare, openShare, parseShareHash, shareLink } from "../src/lib/share";

const note = { title: "Trip list", blocks: [{ k: "c", text: "tickets", done: true }, { k: "p", text: "p_photo" }, { k: "t", text: "Leave at 6" }] };

describe("shared notes", () => {
  it("encrypts with a fresh key and opens with the link's key", () => {
    const s = makeShare(note, 42);
    expect(s.id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(s.key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(s.blob).toMatch(/^k1\./);
    expect(s.blob).not.toContain("Trip");
    const n = openShare(s.id, s.key, s.blob);
    expect(n.title).toBe("Trip list");
    expect(n.sharedAt).toBe(42);
  });

  it("leaves photos out", () => {
    const s = makeShare(note);
    expect(openShare(s.id, s.key, s.blob).blocks.map((b) => b.k)).toEqual(["c", "t"]);
  });

  it("does not open with another key or under another id", () => {
    const a = makeShare(note);
    const b = makeShare(note);
    expect(() => openShare(a.id, b.key, a.blob)).toThrow();
    expect(() => openShare(b.id, a.key, a.blob)).toThrow();
  });

  it("keeps everything secret in the fragment", () => {
    const s = makeShare(note);
    const link = shareLink("https://kozu.example/app/?x=1#/old", "https://sync.example/", s.id, s.key);
    const u = new URL(link);
    expect(u.search).toBe("?x=1");
    expect(link.split("#")[0]).not.toContain(s.key);
    expect(parseShareHash(u.hash)).toEqual({ server: "https://sync.example", id: s.id, key: s.key });
  });

  it("refuses bad links", () => {
    expect(parseShareHash("#/s?u=javascript:alert(1)&i=aaaaaaaaaaaaaaaaaaaaaa&k=" + "a".repeat(43))).toBeNull();
    expect(parseShareHash("#/s?u=https://x&i=short&k=" + "a".repeat(43))).toBeNull();
    expect(parseShareHash("")).toBeNull();
  });
});
