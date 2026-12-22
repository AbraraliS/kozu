import { describe, expect, it } from "vitest";
import { allFolders, blocksToMarkdown, filesIn, fromMarkdown, isBlank, markRuns, matches, noteToMarkdown, runsToMarks, type Block } from "../src/lib/notes";

const b: Block = { k: "t", text: "pay rent today", m: [[4, 8, "b"], [6, 14, "h"]], mn: 14 };
describe("formatting", () => {
  it("cuts a line where its formatting changes, and joins it back", () => {
    expect(markRuns(b)).toEqual([{ s: "pay ", marks: [] }, { s: "re", marks: ["b"] }, { s: "nt", marks: ["b", "h"] }, { s: " today", marks: ["h"] }]);
    expect(runsToMarks(markRuns(b))).toEqual(b.m);
  });
  it("ignores marks that an older app's edit left behind, and broken ones", () => {
    expect(markRuns({ ...b, text: "pay rent" })).toEqual([{ s: "pay rent", marks: [] }]);
    expect(markRuns({ k: "t", text: "ab", mn: 2, m: [[1, 9, "b"], [0, 1, "zz" as any]] })).toEqual([{ s: "ab", marks: [] }]);
  });
  it("keeps emoji and Hindi whole", () => {
    const t = "दूध 🥛 लाओ";
    const r = markRuns({ k: "t", text: t, m: [[0, 3, "b"]], mn: t.length });
    expect(r.map((x) => x.s).join("")).toBe(t);
  });
  it("shares formatting as Markdown but keeps plain Markdown plain (diary, AI)", () => {
    expect(noteToMarkdown({ title: "", blocks: [{ k: "b", text: "pay rent ", m: [[0, 9, "b"]], mn: 9 }] })).toBe("- **pay rent** ");
    expect(blocksToMarkdown([b])).toBe("pay rent today");
    expect(fromMarkdown(blocksToMarkdown([b]))).toEqual([{ k: "t", text: "pay rent today" }]);
  });
});
describe("files and folders", () => {
  it("finds photos, drawings and voice notes", () => {
    expect(filesIn([{ k: "p", text: "p_1" }, { k: "t", text: "Voice note", au: "p_2" }, { k: "t", text: "p_3" }])).toEqual(["p_1", "p_2"]);
    expect(isBlank([{ k: "t", text: " " }])).toBe(true);
    expect(isBlank([{ k: "p", text: "p_1" }])).toBe(false);
    expect(isBlank([{ k: "t", text: "", au: "p_2" }])).toBe(false);
  });
  it("lists folders once and searches them", () => {
    const n = (folder?: string, archived?: boolean) => ({ title: "x", blocks: [], folder, archived });
    expect(allFolders([n("work"), n("Home"), n("work"), n(" "), n(), n("Old", true)])).toEqual(["Home", "work"]);
    expect(matches(n("work"), "WORK")).toBe(true);
  });
});
