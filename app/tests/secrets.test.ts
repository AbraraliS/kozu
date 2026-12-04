import { describe, expect, it } from "vitest";
import { makePassword, totp } from "../src/lib/crypto";

// RFC 6238 appendix B: ASCII "12345678901234567890" in base32, SHA-1.
const KEY = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

describe("password manager helpers", () => {
  it("makes authenticator codes (RFC 6238 vectors)", () => {
    expect(totp(KEY, 59_000, 8).code).toBe("94287082");
    expect(totp(KEY, 1111111109_000, 8).code).toBe("07081804");
    expect(totp(KEY, 1234567890_000, 8).code).toBe("89005924");
    expect(totp(KEY, 59_000).code).toBe("287082");
    expect(totp(KEY, 59_000).left).toBe(1);
    // otpauth links and spaced lower-case keys work too
    expect(totp(`otpauth://totp/Test?secret=${KEY}&issuer=X`, 59_000).code).toBe("287082");
    expect(totp(KEY.toLowerCase().replace(/(.{4})/g, "$1 "), 59_000).code).toBe("287082");
    expect(() => totp("not-base32!!")).toThrow();
  });

  it("makes strong passwords with every kind of character", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const p = makePassword(18);
      expect(p).toHaveLength(18);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/[0-9]/);
      expect(p).toMatch(/[!@#$%&*\-_+=?]/);
      seen.add(p);
    }
    expect(seen.size).toBe(50);
    expect(makePassword(12, { digits: false, symbols: false })).toMatch(/^[a-zA-Z]{12}$/);
  });
});
