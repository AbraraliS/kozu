import { describe, expect, it } from "vitest";
import { blocksToMd, mdToBlocks, parseTable, tableToMd } from "../src/lib/noteai";

describe("note AI tools", () => {
  it("sends blocks as Markdown", () => {
    expect(blocksToMd([{ k: "h", text: "Trip" }, { k: "t", text: "Leave at 6" }, { k: "c", text: "Tickets", done: true }, { k: "b", text: "Snacks" }, { k: "p", text: "photo:1" }], "Goa"))
      .toBe("# Goa\n# Trip\nLeave at 6\n- [x] Tickets\n- Snacks");
  });

  it("reads the AI's Markdown back, tables included", () => {
    const md = "```markdown\n# Shop list\n**Buy** today:\n- [ ] Rice 5kg\n- [x] Oil\n1. Call Ravi\n\n| Item | Qty | Price |\n|---|:---:|---|\n| Rice | 5 | 300 |\n| Oil | 1 | 180 |\nTotal 480\n```";
    const b = mdToBlocks(md);
    expect(b.map((x) => x.k)).toEqual(["h", "t", "c", "c", "b", "tb", "t"]);
    expect(b[1].text).toBe("Buy today:");
    expect(b[3].done).toBe(true);
    expect(parseTable(b[5].text)).toEqual([["Item", "Qty", "Price"], ["Rice", "5", "300"], ["Oil", "1", "180"]]);
  });

  it("writes an edited table back", () => {
    const md = tableToMd([["Item", "Qty"], ["Rice", "5"], ["Dal"]]);
    expect(md).toBe("| Item | Qty |\n| --- | --- |\n| Rice | 5 |\n| Dal |  |");
    expect(parseTable(md)).toEqual([["Item", "Qty"], ["Rice", "5"], ["Dal", ""]]);
  });
});
