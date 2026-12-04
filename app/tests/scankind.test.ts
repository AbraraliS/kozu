import { describe, expect, it } from "vitest";
import { readUpiQr, whatIs } from "../src/lib/scan";

describe("whatIs", () => {
  it("tells cards, payments, bills, UPI codes and documents apart", () => {
    expect(whatIs("INCOME TAX DEPARTMENT\nPermanent Account Number Card\nABCDE1234F\nName\nRAVI KUMAR\nDate of Birth\n14/03/1990")).toBe("card");
    expect(whatIs("4111 1111 1111 1111\nVALID THRU 12/29\nRAVI KUMAR")).toBe("card");
    expect(whatIs("PhonePe\nPaid to\nRamesh Kirana\n₹450\nTransaction ID T2412041234567890")).toBe("payment");
    expect(whatIs("SHREE STORES\nCash Memo\nAtta 2 x 60\nGrand Total 450.00")).toBe("bill");
    expect(whatIs("Scan to pay", ["upi://pay?pa=shop@okaxis&pn=Shree%20Stores"])).toBe("upi");
    expect(whatIs("Meeting notes\nCall the plumber on Monday\nBuy paint")).toBe("doc");
  });
  it("reads a UPI QR", () => {
    expect(readUpiQr("upi://pay?pa=shop@okaxis&pn=Shree%20Stores&am=120")).toEqual({ vpa: "shop@okaxis", name: "Shree Stores", amount: 120 });
    expect(readUpiQr("https://x.y")).toBeNull();
  });
});
