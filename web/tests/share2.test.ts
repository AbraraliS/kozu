import { describe, expect, it } from "vitest";
import * as C from "@app/crypto";
import { claimHashOf, claimOf, makeShare2, openShare2, parseSharePath, shareLink2, sharePassword, shareRoot, type Kek } from "../src/lib/share";

const note = { title: "API keys", blocks: [{ k: "t", text: "TOKEN=abc" }, { k: "p", text: "p_photo" }] };
// A fast stand-in for Argon2id in logic tests (one real Argon2id test below).
const fast: Kek = async (pw, salt) => C.fromB64(C.sha256B64(new TextEncoder().encode(pw + C.toB64(salt))));

describe("share links v2", () => {
  it("public: opens with the key in the link, no claim needed", async () => {
    const s = await makeShare2(note, { mode: "public", burn: false });
    expect(s.claimHash).toBeUndefined();
    expect(s.blob).not.toContain("TOKEN");
    const link = shareLink2("https://k.kozuapp.workers.dev/", s.id, s.key);
    const p = parseSharePath(new URL(link).pathname, new URL(link).hash)!;
    expect(p).toEqual({ id: s.id, key: s.key });
    const meta = { mode: "public" as const, burn: false };
    const n = openShare2(p.id, meta, await shareRoot(meta, p.key!), s.blob);
    expect(n.blocks.map((b) => b.text)).toEqual(["TOKEN=abc"]);
  });

  it("private: the password gives the same claim token the server checks, and opens the note", async () => {
    const s = await makeShare2(note, { mode: "private", burn: false, kek: fast });
    expect(s.key).toBeUndefined();
    expect(s.password).toMatch(/^[A-Za-z0-9]{6}(-[A-Za-z0-9]{6}){3}$/);
    expect(shareLink2("https://x.dev", s.id)).toBe(`https://x.dev/s/${s.id}`);
    const meta = { mode: "private" as const, burn: false, salt: s.salt, kdf: s.kdf };
    const root = await shareRoot(meta, s.password!, fast);
    expect(await claimHashOf(claimOf(root))).toBe(s.claimHash);
    expect(openShare2(s.id, meta, root, s.blob).title).toBe("API keys");
    const wrong = await shareRoot(meta, "nope", fast);
    expect(await claimHashOf(claimOf(wrong))).not.toBe(s.claimHash);
    expect(() => openShare2(s.id, meta, wrong, s.blob)).toThrow();
  });

  it("burn and mode are sealed into the ciphertext (the server cannot flip them)", async () => {
    const s = await makeShare2(note, { mode: "public", burn: true });
    expect(s.claimHash).toBeTruthy();
    const root = C.fromB64url(s.key!);
    expect(() => openShare2(s.id, { mode: "public", burn: false }, root, s.blob)).toThrow();
    expect(openShare2(s.id, { mode: "public", burn: true }, root, s.blob).title).toBe("API keys");
  });

  it("refuses unknown password settings (a server cannot make the reader's device do weak or huge work)", async () => {
    await expect(shareRoot({ mode: "private", burn: false, salt: "A".repeat(22), kdf: { alg: "argon2id", m: 8, t: 1, p: 1 } }, "x", fast)).rejects.toThrow();
    await expect(shareRoot({ mode: "private", burn: false, salt: "A".repeat(22), kdf: { alg: "pbkdf2-sha256", i: 1 } as any }, "x", fast)).rejects.toThrow();
  });

  it("generated passwords differ and carry 128+ bits", () => {
    const a = sharePassword(), b = sharePassword();
    expect(a).not.toBe(b);
    expect(a.replace(/-/g, "").length).toBe(24);
  });

  it("real Argon2id: private share opens with its password", async () => {
    const s = await makeShare2(note, { mode: "private", burn: true, password: "correct horse battery staple" });
    const meta = { mode: "private" as const, burn: true, salt: s.salt, kdf: s.kdf };
    const root = await shareRoot(meta, "correct horse battery staple");
    expect(await claimHashOf(claimOf(root))).toBe(s.claimHash);
    expect(openShare2(s.id, meta, root, s.blob).blocks[0].text).toBe("TOKEN=abc");
  }, 120_000);
});
