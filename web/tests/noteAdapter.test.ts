import { describe, expect, it } from "vitest";
import { blocksToDoc, docToBlocks } from "../src/lib/noteAdapter";

describe("note blocks <-> editor document", () => {
  const blocks: any[] = [
    { k: "h", text: "Trip", lv: 2 },
    { k: "t", text: "line one\nline two" },
    { k: "c", text: "tickets", done: true, ind: 1 },
    { k: "n", text: "first" },
    { k: "tg", text: "more", fold: true },
    { k: "cd", text: "a = 1\n\n  b = 2", lang: "py" },
    { k: "p", text: "p_1234" },
    { k: "tb", text: "a|b\n1|2" },
    { k: "hr", text: "" },
    { k: "zz", text: "from a newer app", x: 1 },
    { k: "q", text: "", futureField: "keep" },
    { k: "t", text: "bold both\nred", m: [[0, 9, "b"], [5, 9, "i"], [10, 13, "h"]], mn: 13 },
    { k: "t", text: "Voice note 0:12", au: "p_voice", sec: 12 },
    { k: "p", text: "p_draw", ink: true, w: 60 },
  ];
  it("round-trips every kind, unknown kinds and unknown fields unchanged", () => {
    expect(docToBlocks(blocksToDoc(blocks))).toEqual(blocks);
  });
  it("empty note opens with one empty line", () => {
    expect(docToBlocks(blocksToDoc([]))).toEqual([{ k: "t", text: "" }]);
  });
  it("text keeps blank lines as breaks", () => {
    const d = blocksToDoc([{ k: "t", text: "a\n\nb" } as any]);
    expect(d.content![0].content!.map((c) => c.type)).toEqual(["text", "hardBreak", "hardBreak", "text"]);
  });
  it("formatting left behind by an older app's edit is dropped, the text is kept", () => {
    expect(docToBlocks(blocksToDoc([{ k: "t", text: "bold more", m: [[0, 4, "b"]], mn: 4 } as any]))).toEqual([{ k: "t", text: "bold more" }]);
  });
  it("code never carries formatting", () => {
    expect(docToBlocks(blocksToDoc([{ k: "cd", text: "x", m: [[0, 1, "b"]], mn: 1 } as any]))).toEqual([{ k: "cd", text: "x" }]);
  });
});
