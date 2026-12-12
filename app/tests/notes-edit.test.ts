import { describe, expect, it } from "vitest";
import { mergeUp, pasteLines, removeLines, turnLines, type Block } from "../src/lib/notes";

const b = (k: Block["k"], text: string, extra: Partial<Block> = {}): Block => ({ k, text, ...extra });

describe("Backspace at the start of a line", () => {
  it("joins the line to the one above, cursor at the join", () => {
    const r = mergeUp([b("c", "Milk"), b("t", " and eggs")], 1)!;
    expect(r.blocks).toEqual([b("c", "Milk and eggs")]);
    expect(r).toMatchObject({ focus: 0, caret: 4 });
  });
  it("removes a divider above instead of joining", () => {
    expect(mergeUp([b("t", "a"), b("hr", ""), b("t", "b")], 2)!.blocks).toEqual([b("t", "a"), b("t", "b")]);
  });
  it("never deletes a photo above; an empty line under it goes", () => {
    expect(mergeUp([b("p", "ph1"), b("t", "words")], 1)).toBeNull();
    expect(mergeUp([b("p", "ph1"), b("t", "")], 1)!.blocks).toEqual([b("p", "ph1")]);
  });
  it("does nothing on the first line", () => expect(mergeUp([b("t", "x")], 0)).toBeNull());
});

describe("pasting several lines", () => {
  it("makes one block per line with shortcuts", () => {
    const r = pasteLines([b("t", "")], 0, "Shopping\n- milk\n[] call bank")!;
    expect(r).toEqual([b("t", "Shopping"), b("b", "milk"), b("c", "call bank")]);
  });
  it("keeps the kind of the line it was pasted into", () => {
    expect(pasteLines([b("c", "")], 0, "one\ntwo")).toEqual([b("c", "one"), b("t", "two")]);
  });
  it("leaves a one-line paste alone", () => expect(pasteLines([b("t", "")], 0, "just this")).toBeNull());
});

describe("selected lines", () => {
  const note = [b("t", "a"), b("b", "b"), b("p", "ph"), b("c", "d", { done: true })];
  it("removes the picked lines and keeps one empty line at least", () => {
    expect(removeLines(note, [0, 2])).toEqual([b("b", "b"), b("c", "d", { done: true })]);
    expect(removeLines(note, [0, 1, 2, 3])).toEqual([b("t", "")]);
  });
  it("turns picked lines into one kind, photos untouched", () => {
    const r = turnLines(note, [0, 1, 2], "c");
    expect(r.slice(0, 3)).toEqual([b("c", "a", { done: false }), b("c", "b", { done: false }), b("p", "ph")]);
    expect(turnLines(note, [3], "h", 2)[3]).toMatchObject({ k: "h", lv: 2, text: "d" });
  });
});

import { continueList, normaliseMarks, toggleTodoLine } from "../src/lib/notes";
describe("diary plain-text lists", () => {
  it("continues bullets, to-dos and numbers on Enter", () => {
    expect(continueList("- milk", "- milk\n")).toEqual({ text: "- milk\n- ", caret: 9 });
    expect(continueList("[x] paid rent", "[x] paid rent\n")!.text).toBe("[x] paid rent\n[ ] ");
    expect(continueList("2. two", "2. two\n")!.text).toBe("2. two\n3. ");
  });
  it("ends the list on Enter in an empty item", () => {
    expect(continueList("- milk\n- ", "- milk\n- \n")).toEqual({ text: "- milk\n", caret: 7 });
  });
  it("ignores ordinary lines and pastes", () => {
    expect(continueList("hello", "hello\n")).toBeNull();
    expect(continueList("- a", "- a\nb\nc")).toBeNull();
  });
  it("reads [] as an open to-do and toggles boxes", () => {
    expect(normaliseMarks("[] call\n- [] x")).toBe("[ ] call\n- [ ] x");
    expect(toggleTodoLine("a\n[] call", 1)).toBe("a\n[x] call");
    expect(toggleTodoLine("[x] call", 0)).toBe("[ ] call");
  });
});
