import { describe, expect, it } from "vitest";
import { inline, parseMd, plain } from "../src/lib/md";

describe("markdown for AI replies", () => {
  it("reads inline marks", () => {
    expect(inline("You spent **₹500** on *fuel* via `UPI`")).toEqual([
      { text: "You spent " }, { text: "₹500", b: true }, { text: " on " }, { text: "fuel", i: true }, { text: " via " }, { text: "UPI", code: true },
    ]);
    expect(inline("2 * 3 = 6")).toEqual([{ text: "2 * 3 = 6" }]);
  });
  it("reads blocks", () => {
    const b = parseMd("## Summary\nYou spent less.\nGood week.\n\n- Food ₹300\n- Fuel ₹200\n1. First\n```\ncode here\n```\n> note\n---");
    expect(b.map((x) => x.k)).toEqual(["h", "p", "li", "li", "li", "code", "quote", "hr"]);
    expect(b[1]).toEqual({ k: "p", parts: [{ text: "You spent less. Good week." }] });
    expect(b[4]).toMatchObject({ k: "li", ordered: true, n: 1 });
    expect(b[5]).toEqual({ k: "code", lang: "", text: "code here" });
  });
  it("makes plain text", () => {
    expect(plain("## Hi\n**bold** and `x`")).toBe("Hi\nbold and x");
  });
});
