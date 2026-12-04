import { describe, expect, it } from "vitest";
import { allLabels, masonry, matches, nextKind, progress, shortcut, sortNotes, toText, words } from "../src/lib/notes";

describe("notes", () => {
  it("reads typing shortcuts", () => {
    expect(shortcut("# Trip")).toEqual({ k: "h", text: "Trip" });
    expect(shortcut("- milk")).toEqual({ k: "b", text: "milk" });
    expect(shortcut("[] call bank")).toEqual({ k: "c", text: "call bank", done: false });
    expect(shortcut("[x] paid rent")).toEqual({ k: "c", text: "paid rent", done: true });
    expect(shortcut("hello - there")).toBeNull();
    expect(shortcut("#hashtag")).toBeNull();
  });
  it("continues and ends lists", () => {
    expect(nextKind({ k: "c", text: "a" })).toBe("c");
    expect(nextKind({ k: "c", text: " " })).toBe("t");
    expect(nextKind({ k: "b", text: "x" })).toBe("b");
    expect(nextKind({ k: "h", text: "x" })).toBe("t");
  });
  const n = { title: "Groceries", labels: ["home"], blocks: [{ k: "c" as const, text: "Milk 2 ltr", done: true }, { k: "c" as const, text: "Atta" }, { k: "p" as const, text: "p_1" }] };
  it("counts, searches and shares", () => {
    expect(progress(n.blocks)).toEqual({ done: 1, total: 2 });
    expect(words(n)).toBe(5);
    expect(matches(n, "milk home")).toBe(true);
    expect(matches(n, "sugar")).toBe(false);
    expect(toText(n)).toBe("Groceries\n☑ Milk 2 ltr\n☐ Atta");
  });
  it("labels, order and columns", () => {
    const list = [
      { ...n, updatedAt: 1 },
      { title: "B", blocks: [], labels: ["work", "home"], updatedAt: 3 },
      { title: "C", blocks: [], pinned: true, updatedAt: 0 },
      { title: "D", blocks: [], archived: true, labels: ["old"], updatedAt: 9 },
    ];
    expect(allLabels(list)).toEqual(["home", "work"]);
    expect(sortNotes(list).map((x) => x.title)).toEqual(["C", "B", "Groceries"]);
    expect(sortNotes(list, true).map((x) => x.title)).toEqual(["D"]);
    const [a, b] = masonry(sortNotes(list));
    expect(a.length + b.length).toBe(3);
  });
});
