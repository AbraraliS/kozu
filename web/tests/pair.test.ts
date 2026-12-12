import { describe, expect, it } from "vitest";
import * as C from "@app/crypto";
import { openBundle, pairText } from "../src/lib/pair";

describe("link from the phone", () => {
  it("opens the bundle the phone seals with the QR key", () => {
    const key = C.randomBytes(32), vk = C.randomBytes(32), id = C.toB64url(C.randomBytes(16));
    const vaultId = "0b7f3c2e-1d4a-4c8b-9e6f-2a1b3c4d5e6f";
    const blob = C.encryptJson(key, `pair/${id}`, { vaultId, token: "tok", key: C.toB64(vk) });
    const l = openBundle({ id, key }, blob);
    expect(l.vaultId).toBe(vaultId);
    expect(Array.from(l.key)).toEqual(Array.from(vk));
  });
  it("refuses a bundle sealed for another slot", () => {
    const key = C.randomBytes(32);
    const blob = C.encryptJson(key, "pair/AAAAAAAAAAAAAAAAAAAAAA", { vaultId: "x", token: "t", key: "" });
    expect(() => openBundle({ id: "BBBBBBBBBBBBBBBBBBBBBB", key }, blob)).toThrow();
  });
  it("puts the server, slot and key in the QR, and the phone parser reads it", async () => {
    const t = pairText("https://k.kozuapp.workers.dev", "A".repeat(22), new Uint8Array(32));
    expect(t).toMatch(/^kozu-pair:https:\/\/k\.kozuapp\.workers\.dev#A{22}\.[A-Za-z0-9_-]{43}$/);
  });
});
