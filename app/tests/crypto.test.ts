import { describe, expect, it } from "vitest";

describe("key settings", () => {
  it("asks for Bitwarden's 64 MiB setting when native Argon2 is there", async () => {
    const C = await import("../src/lib/crypto");
    expect(C.defaultKdf()).toEqual(C.ARGON2_PHONE);
    C.setNativeArgon2(async () => new Uint8Array(32));
    expect(C.defaultKdf()).toEqual(C.ARGON2_STRONG);
    expect(C.weakerKdf(C.ARGON2_PHONE)).toBe(true);
    expect(C.weakerKdf(C.ARGON2_STRONG)).toBe(false);
    expect(C.weakerKdf({ alg: "pbkdf2-sha256", i: 600000 })).toBe(true);
    C.setNativeArgon2(null);
  });
});
