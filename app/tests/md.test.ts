import { describe, expect, it } from "vitest";
import { inline, parseMd, plain, tableText } from "../src/lib/md";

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

  it("reads tables, links, strikethrough and task lists", () => {
    const md = "| Item | Amount |\n|---|---:|\n| Petrol | 450 |\n| **Tea** | 20 |\n\nSee [the guide](https://example.com/a) or https://example.com/b.\n\n- [x] paid rent\n- [ ] ~~old~~ new";
    const b = parseMd(md);
    expect(b[0]).toMatchObject({ k: "table", raw: [["Item", "Amount"], ["Petrol", "450"], ["**Tea**", "20"]] });
    expect(tableText((b[0] as any).raw)).toBe("Item\tAmount\nPetrol\t450\nTea\t20");
    const links = (b[1] as any).parts.filter((p: any) => p.href).map((p: any) => [p.text, p.href]);
    expect(links).toEqual([["the guide", "https://example.com/a"], ["https://example.com/b", "https://example.com/b"]]);
    expect(b[2]).toMatchObject({ k: "li", done: true });
    expect((b[3] as any).parts.find((p: any) => p.s).text).toBe("old");
    expect(plain(md)).toContain("Petrol\t450");
    expect(plain(md)).toContain("the guide (https://example.com/a)");
  });
});
