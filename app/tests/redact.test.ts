import { describe, expect, it } from "vitest";
import { redact } from "../src/lib/redact";

describe("redact for cloud AI", () => {
  it("masks identifying numbers", () => {
    const s = redact("Card 4111 1111 1111 1111, Aadhaar 2341 2341 2346, PAN ABCDE1234F, IFSC SBIN0001234, A/c No: 30123456789, call 98765 43210, mail ravi@example.com, upi ravi@okaxis");
    for (const leak of ["4111", "2341 2341", "ABCDE1234F", "SBIN0001234", "30123456789", "98765", "ravi@example.com", "ravi@okaxis"]) expect(s).not.toContain(leak);
  });
  it("keeps amounts, dates and words", () => {
    expect(redact("Petrol ₹450 on 2026-12-04, salary 50,000, Rahul ko 2000 udhar")).toBe("Petrol ₹450 on 2026-12-04, salary 50,000, Rahul ko 2000 udhar");
    expect(redact("Rs.1,25,000 kept in SBI")).toBe("Rs.1,25,000 kept in SBI");
  });
});
