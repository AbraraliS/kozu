import { describe, expect, it } from "vitest";
import { cardNumberIn, expiryIn, readPaymentCard } from "../src/lib/scan";

// Test numbers only (standard Luhn-valid test cards), never real ones.
describe("card scanning", () => {
  it("joins a number split across lines and spacing", () => {
    expect(cardNumberIn("VISA\n4111 1111\n1111 1111\nVALID THRU 08/29")).toBe("4111111111111111");
    expect(cardNumberIn("5555 5555 5555 4444")).toBe("5555555555554444");
    expect(cardNumberIn("4111111111111111")).toBe("4111111111111111");
    expect(cardNumberIn("3782 822463 10005")).toBe("378282246310005");
  });
  it("fixes embossed digits read as letters", () => {
    expect(cardNumberIn("4III IIII IIII IIII")).toBe("4111111111111111");
    expect(cardNumberIn("5555 5555 5555 4444".replace(/5/g, "S"))).toBe("5555555555554444");
  });
  it("does not take a phone number or a date as a card", () => {
    expect(cardNumberIn("Call 1800 1234 5678 or 9876543210")).toBe("");
  });
  it("picks the valid-thru date", () => {
    expect(expiryIn("VALID FROM 01/24 VALID THRU 01/29")).toBe("01/29");
    expect(expiryIn("MEMBER SINCE 2019 EXP 11-2030")).toBe("11/30");
    expect(expiryIn("12/27 09/31")).toBe("09/31");
    expect(expiryIn("no date")).toBe("");
  });
  it("reads a whole card", () => {
    const r = readPaymentCard("HDFC BANK\nPlatinum\n4111 1111 1111 1111\nVALID FROM 02/24 VALID THRU 02/29\nTEST PERSON");
    expect(r.fields).toMatchObject({ number: "4111111111111111", expiry: "02/29", bank: "HDFC Bank", variant: "Credit" });
  });
});
