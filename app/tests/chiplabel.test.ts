import { describe, expect, it } from "vitest";
import { fromChipLabel } from "../src/lib/scan";

describe("card chip label", () => {
  it("reads bank and type", () => {
    expect(fromChipLabel("SBI DEBIT")).toEqual({ bank: "SBI", variant: "Debit" });
    expect(fromChipLabel("HDFC Bank Credit")).toEqual({ bank: "HDFC Bank", variant: "Credit" });
    expect(fromChipLabel("RuPay Debit")).toEqual({ variant: "Debit" });
    expect(fromChipLabel("VISA")).toEqual({});
    expect(fromChipLabel("")).toEqual({});
  });
});
