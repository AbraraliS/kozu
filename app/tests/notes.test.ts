import { describe, expect, it } from "vitest";
import {
  allLabels, backlinks, backspace, blocksToMarkdown, Block, changeTag, cleanBlocks, completeLink, dropIndex, emptyEnter, emptyHistory,
  findInNote, findNote, fromMarkdown, fromTemplate, HISTORY_MAX, indent, linkQuery, linksIn, masonry, matches, moveBlock, moveBy, nextBlock,
  nextKind, noteToMarkdown, numbering, progress, readBlocks, record, redo, segments, shortcut, slashItems, slashQuery, sortNotes, splitEnter,
  subtreeEnd, TEMPLATES, toText, undo, visibleIndices, words,
} from "../src/lib/notes";

describe("notes", () => {
  it("reads typing shortcuts", () => {
    expect(shortcut("# Trip")).toEqual({ k: "h", text: "Trip" });
    expect(shortcut("## Day 1")).toEqual({ k: "h", lv: 2, text: "Day 1" });
    expect(shortcut("### Small")).toEqual({ k: "h", lv: 3, text: "Small" });
    expect(shortcut("- milk")).toEqual({ k: "b", text: "milk" });
    expect(shortcut("[] call bank")).toEqual({ k: "c", text: "call bank", done: false });
    expect(shortcut("[ ] call bank")).toEqual({ k: "c", text: "call bank", done: false });
    expect(shortcut("[x] paid rent")).toEqual({ k: "c", text: "paid rent", done: true });
    expect(shortcut("1. first")).toEqual({ k: "n", text: "first" });
    expect(shortcut("> said")).toEqual({ k: "q", text: "said" });
    expect(shortcut("! careful")).toEqual({ k: "co", text: "careful" });
    expect(shortcut("+ more")).toEqual({ k: "tg", text: "more" });
    expect(shortcut("```")).toEqual({ k: "cd", text: "" });
    expect(shortcut("---")).toEqual({ k: "hr", text: "" });
    expect(shortcut("hello - there")).toBeNull();
    expect(shortcut("#hashtag")).toBeNull();
    expect(shortcut("2024 was good")).toBeNull();
  });

  it("continues and ends lists", () => {
    expect(nextKind({ k: "c", text: "a" })).toBe("c");
    expect(nextKind({ k: "c", text: " " })).toBe("t");
    expect(nextKind({ k: "b", text: "x" })).toBe("b");
    expect(nextKind({ k: "h", text: "x" })).toBe("t");
    expect(nextBlock({ k: "n", text: "a", ind: 1 })).toEqual({ k: "n", text: "", ind: 1 });
    expect(nextBlock({ k: "tg", text: "More" })).toEqual({ k: "t", text: "", ind: 1 });
    expect(nextBlock({ k: "tg", text: "More", fold: true })).toEqual({ k: "t", text: "" });
    expect(emptyEnter({ k: "b", text: "", ind: 2 })).toEqual({ ind: 1 });
    expect(emptyEnter({ k: "b", text: "" })).toEqual({ k: "t", done: undefined });
    expect(emptyEnter({ k: "t", text: "" })).toBeNull();
    expect(backspace({ k: "c", text: "", ind: 1 })).toBe("outdent");
    expect(backspace({ k: "q", text: "" })).toBe("plain");
    expect(backspace({ k: "t", text: "" })).toBe("merge");
  });

  it("finds a typed line break", () => {
    expect(splitEnter("abcd", "ab\ncd")).toEqual({ before: "ab", after: "cd" });
    expect(splitEnter("abcd", "abcd\n")).toEqual({ before: "abcd", after: "" });
    expect(splitEnter("abcd", "abcde")).toBeNull();
    expect(splitEnter("ab", "a\nb\nc")).toBeNull();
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
      { ...n, updatedAt: 1, createdAt: 5 },
      { title: "b", blocks: [], labels: ["work", "home"], updatedAt: 3, createdAt: 1 },
      { title: "C", blocks: [], pinned: true, updatedAt: 0, createdAt: 0 },
      { title: "D", blocks: [], archived: true, labels: ["old"], updatedAt: 9 },
      { title: "", blocks: [], updatedAt: 2, createdAt: 9 },
    ];
    expect(allLabels(list)).toEqual(["home", "work"]);
    expect(sortNotes(list).map((x) => x.title)).toEqual(["C", "b", "", "Groceries"]);
    expect(sortNotes(list, false, "created").map((x) => x.title)).toEqual(["C", "", "Groceries", "b"]);
    expect(sortNotes(list, false, "title").map((x) => x.title)).toEqual(["C", "b", "Groceries", ""]);
    expect(sortNotes(list, true).map((x) => x.title)).toEqual(["D"]);
    const [a, b] = masonry(sortNotes(list));
    expect(a.length + b.length).toBe(4);
  });
});

describe("note structure", () => {
  const tree: Block[] = [
    { k: "tg", text: "Trip" },
    { k: "b", text: "tickets", ind: 1 },
    { k: "b", text: "train", ind: 2 },
    { k: "t", text: "after" },
    { k: "n", text: "one" },
  ];
  it("finds children, folds and numbers", () => {
    expect(subtreeEnd(tree, 0)).toBe(3);
    expect(subtreeEnd(tree, 1)).toBe(3);
    expect(visibleIndices(tree)).toEqual([0, 1, 2, 3, 4]);
    expect(visibleIndices([{ ...tree[0], fold: true }, ...tree.slice(1)])).toEqual([0, 3, 4]);
    const list: Block[] = [{ k: "n", text: "a" }, { k: "n", text: "b" }, { k: "n", text: "b1", ind: 1 }, { k: "b", text: "x", ind: 1 }, { k: "n", text: "c" }, { k: "t", text: "" }, { k: "n", text: "a" }];
    expect(numbering(list)).toEqual([1, 2, 1, 0, 3, 0, 1]);
  });

  it("indents with children and keeps nesting valid", () => {
    const out = indent(tree, 1, -1);
    expect(out.map((b) => b.ind || 0)).toEqual([0, 0, 1, 0, 0]);
    expect(indent(tree, 0, 1)).toBe(tree); // first line cannot go deeper
    expect(indent(tree, 3, 1).map((b) => b.ind || 0)).toEqual([0, 1, 2, 1, 0]);
    expect(indent(tree, 3, 9)[3].ind).toBe(3); // one deeper than the line above at most
    expect(indent([{ k: "h", text: "x" }], 0, 1)[0].ind).toBeUndefined();
  });

  it("moves blocks with their children", () => {
    const { blocks, at } = moveBlock(tree, 0, 5);
    expect(blocks.map((b) => b.text)).toEqual(["after", "one", "Trip", "tickets", "train"]);
    expect(at).toBe(2);
    expect(moveBlock(tree, 0, 2).blocks).toBe(tree); // into itself: no change
    // a nested line moved to the top loses its nesting
    const top = moveBlock(tree, 2, 0);
    expect(top.blocks[0]).toEqual({ k: "b", text: "train" });
    expect(moveBy(tree, 3, -1).blocks.map((b) => b.text)).toEqual(["after", "Trip", "tickets", "train", "one"]);
    expect(moveBy(tree, 0, 1).blocks.map((b) => b.text)).toEqual(["after", "Trip", "tickets", "train", "one"]);
    expect(moveBy(tree, 4, 1).at).toBe(4);
  });

  it("works out where a dragged row lands", () => {
    const h = [40, 40, 80, 40];
    expect(dropIndex(h, 0, 10)).toBe(0);
    expect(dropIndex(h, 0, 25)).toBe(1);
    expect(dropIndex(h, 0, 90)).toBe(2);
    expect(dropIndex(h, 3, -50)).toBe(2);
    expect(dropIndex(h, 3, -500)).toBe(0);
    expect(dropIndex(h, 1, 999)).toBe(3);
  });

  it("stores clean blocks and reads bad data safely", () => {
    expect(cleanBlocks([{ k: "c", text: "a", done: false, ind: 0, fold: false, _k: "b1" } as any])).toEqual([{ k: "c", text: "a" }]);
    expect(cleanBlocks([{ k: "x" as any, text: "a", extra: 1 } as any])).toEqual([{ k: "x", text: "a", extra: 1 }]);
    expect(readBlocks(null)).toEqual([]);
    expect(readBlocks([{ k: "t" }, null, { text: 5 }])).toEqual([{ k: "t", text: "" }, { k: "t", text: "" }]);
  });
});

describe("note markdown", () => {
  const blocks: Block[] = [
    { k: "h", text: "Plan" },
    { k: "h", lv: 2, text: "Week" },
    { k: "t", text: "Leave at 6, see [[Packing]]" },
    { k: "t", text: "" },
    { k: "t", text: "# not a heading" },
    { k: "b", text: "Snacks" },
    { k: "b", text: "Chips", ind: 1 },
    { k: "n", text: "Book" },
    { k: "n", text: "Pay" },
    { k: "c", text: "Tickets", done: true },
    { k: "c", text: "Hotel", ind: 1 },
    { k: "q", text: "Travel light" },
    { k: "co", text: "Carry ID\nand a pen" },
    { k: "tg", text: "Extra", fold: true },
    { k: "t", text: "hidden line", ind: 1 },
    { k: "cd", text: "let a = 1\n  b()", lang: "js" },
    { k: "hr", text: "" },
    { k: "tb", text: "| Item | Qty |\n| --- | --- |\n| Rice | 5 |" },
    { k: "p", text: "p_9" },
    { k: "t", text: "end" },
  ];

  it("round-trips every block kind", () => {
    const md = blocksToMarkdown(blocks, { photos: true });
    expect(fromMarkdown(md)).toEqual(cleanBlocks(blocks));
    expect(md).toContain("## Week");
    expect(md).toContain("  - Chips");
    expect(md).toContain("2. Pay");
    expect(md).toContain("\\# not a heading");
    expect(md).toContain("> [!NOTE] Carry ID\n> and a pen");
    expect(md).toContain("```js\nlet a = 1\n  b()\n```");
  });

  it("shares a note as Markdown without photos", () => {
    const md = noteToMarkdown({ title: "Goa", blocks: [{ k: "c", text: "Tickets" }, { k: "p", text: "p_1" }] });
    expect(md).toBe("# Goa\n\n- [ ] Tickets");
  });

  it("reads common Markdown and old shared text", () => {
    expect(fromMarkdown("* a\n+ b\n1) c\n☑ d\n☐ e\n#### deep\n\n\n").map((b) => [b.k, b.text, b.done || false, b.lv || 1])).toEqual([
      ["b", "a", false, 1], ["b", "b", false, 1], ["n", "c", false, 1], ["c", "d", true, 1], ["c", "e", false, 1], ["h", "deep", false, 3],
    ]);
    expect(fromMarkdown("```\nunclosed")).toEqual([{ k: "cd", text: "unclosed" }]);
  });
});

describe("note links", () => {
  const notes = [
    { id: "a", title: "Packing", blocks: [{ k: "t" as const, text: "see [[Trip]]" }], updatedAt: 1 },
    { id: "b", title: "Trip", blocks: [{ k: "t" as const, text: "[[packing]] and [[Packing]] and [[ Budget ]]" }], updatedAt: 2 },
    { id: "c", title: "Old", archived: true, blocks: [{ k: "t" as const, text: "[[Trip]]" }] },
    { id: "d", title: "trip", archived: true, blocks: [] },
  ];
  it("finds links, targets and backlinks", () => {
    expect(linksIn(notes[1].blocks)).toEqual(["packing", "Budget"]);
    expect(findNote(notes, "TRIP")?.id).toBe("b");
    expect(findNote(notes, "nope")).toBeUndefined();
    expect(backlinks(notes, notes[1]).map((x) => x.id)).toEqual(["a"]);
    expect(backlinks(notes, notes[0]).map((x) => x.id)).toEqual(["b"]);
    expect(backlinks(notes, { title: "" })).toEqual([]);
  });
  it("completes a link while typing", () => {
    expect(linkQuery("go to [[Pa")).toBe("Pa");
    expect(linkQuery("go to [[")).toBe("");
    expect(linkQuery("[[Done]] ok")).toBeNull();
    expect(completeLink("go to [[Pa", "Packing")).toBe("go to [[Packing]]");
  });
  it("cuts a line into links and find hits", () => {
    expect(segments("see [[Trip]] now")).toEqual([{ s: "see " }, { s: "Trip", link: "Trip" }, { s: " now" }]);
    expect(segments("a trip, [[Trip]]", "trip")).toEqual([
      { s: "a " }, { s: "trip", hit: true }, { s: ", " }, { s: "Trip", link: "Trip", hit: true },
    ]);
    expect(findInNote([{ k: "t", text: "aXa xa" }, { k: "p", text: "xa" }, { k: "h", text: "X" }], "x")).toEqual([{ i: 0, start: 1 }, { i: 0, start: 4 }, { i: 2, start: 0 }]);
  });
});

describe("note undo history", () => {
  const s = (title: string, blocks: Block[] = []) => ({ title, blocks });
  it("joins quick typing in one line, splits other edits", () => {
    const b1: Block[] = [{ k: "t", text: "a" }];
    const b2: Block[] = [{ k: "t", text: "ab" }];
    expect(changeTag(s("x", b1), s("x", b2))).toBe("type:0");
    expect(changeTag(s("x", b1), s("x", [...b1, { k: "t", text: "" }]))).toBe("edit");
    expect(changeTag(s("x", b1), s("xy", b1))).toBe("type:title");
    expect(changeTag(s("x", b1), s("x", [{ k: "c", text: "a" }]))).toBe("edit");
    let h = record(emptyHistory(), s("1"), 0, "type:0");
    h = record(h, s("2"), 500, "type:0");
    expect(h.past.length).toBe(1);
    h = record(h, s("3"), 5000, "type:0");
    expect(h.past.length).toBe(2);
    h = record(h, s("4"), 5100, "edit");
    expect(h.past.map((x) => x.title)).toEqual(["1", "3", "4"]);
  });
  it("undoes and redoes, bounded", () => {
    let h = emptyHistory();
    for (let i = 0; i < HISTORY_MAX + 20; i++) h = record(h, s(String(i)), i * 10000, "edit");
    expect(h.past.length).toBe(HISTORY_MAX);
    const u = undo(h, s("now"))!;
    expect(u.snap.title).toBe(String(HISTORY_MAX + 19));
    const r = redo(u.h, u.snap)!;
    expect(r.snap.title).toBe("now");
    expect(redo(r.h, r.snap)).toBeNull();
    expect(undo(emptyHistory(), s("x"))).toBeNull();
    // a new edit after undo drops the redo steps
    expect(record(u.h, u.snap, 1e9, "edit").future).toEqual([]);
  });
});

describe("slash menu and templates", () => {
  it("reads the slash search", () => {
    expect(slashQuery("/")).toBe("");
    expect(slashQuery("/Head")).toBe("head");
    expect(slashQuery("a/b")).toBeNull();
    expect(slashItems("head").map((x) => x.id)).toEqual(["h1", "h2", "h3"]);
    expect(slashItems("todo").map((x) => x.id)).toEqual(["c"]);
    expect(slashItems("").length).toBeGreaterThan(10);
  });
  it("builds templates", () => {
    const now = new Date(2026, 11, 8);
    expect(TEMPLATES.map((x) => x.id).slice(0, 5)).toEqual(["blank", "check", "meeting", "journal", "shop"]);
    expect(fromTemplate("journal", now).title).toBe("Tue, 8 Dec");
    expect(fromTemplate("meeting", now).blocks[0].text).toBe("8 Dec 2026");
    expect(fromTemplate("shop", now)).toEqual({ title: "Shopping", blocks: [{ k: "c", text: "" }] });
    expect(fromTemplate("nope").blocks).toEqual([{ k: "t", text: "" }]);
  });
});
