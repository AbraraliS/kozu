import { describe, expect, it } from "vitest";
import { addMoment, dayInKozu, diaryBlocks, diaryMarkdown, diaryText, editMoment, hasWriting, homeMoment, onThisDay, searchDiary, tagsFor, withBlocks, writtenDays } from "../src/lib/diary";

describe("diary records", () => {
  it("opens an old text-only record as paragraph blocks", () => {
    expect(diaryBlocks({ date: "2026-12-01", text: "Went to college\nMet Ravi" })).toEqual([{ k: "t", text: "Went to college" }, { k: "t", text: "Met Ravi" }]);
    expect(diaryBlocks(null)).toEqual([]);
  });
  it("keeps the plain text in step with the blocks and moments", () => {
    const d = withBlocks({ date: "2026-12-01", moments: [{ id: "a", at: "16:10", text: "Met Ravi" }] }, [{ k: "h", text: "College" }, { k: "c", text: "Pay fees", done: true }]);
    expect(d.text).toBe("College\n[x] Pay fees\n16:10 · Met Ravi");
    expect(diaryText([{ k: "p", text: "p_1" }], [])).toBe("");
  });
  it("adds, edits and removes moments in time order", () => {
    let d = addMoment(null, "2026-12-01", "Tea with Sara", new Date(2026, 11, 1, 18, 5), "voice");
    d = addMoment(d, "2026-12-01", "  Bought   books ", new Date(2026, 11, 1, 9, 30));
    expect(d.moments!.map((m) => m.text)).toEqual(["Tea with Sara", "Bought books"]);
    expect(d.text).toBe("09:30 · Bought books\n18:05 · Tea with Sara");
    expect(d.moments![0].source).toBe("voice");
    const id = d.moments![1].id;
    d = editMoment(d, id, "Bought two books");
    expect(d.text).toContain("Bought two books");
    d = editMoment(d, id, "");
    expect(d.moments).toHaveLength(1);
  });
  it("turns an old record into blocks when a moment is added, keeping its text", () => {
    const d = addMoment({ date: "2026-12-01", text: "Old line" }, "2026-12-01", "New", new Date(2026, 11, 1, 8, 0));
    expect(d.blocks).toEqual([{ k: "t", text: "Old line" }]);
    expect(d.text).toBe("Old line\n08:00 · New");
  });
  it("puts the leftover words of a Home entry on the entry's day", () => {
    expect(homeMoment(["met Ravi at college"], ["2026-12-10"], "2026-12-11")).toEqual({ text: "met Ravi at college", date: "2026-12-10" });
    expect(homeMoment(["a", "b"], ["2026-12-10", "2026-12-11"], "2026-12-11")).toEqual({ text: "a. b", date: "2026-12-11" });
    expect(homeMoment(["hello"], [], "2026-12-11").date).toBe("2026-12-11");
  });
});

describe("the day in Kozu", () => {
  const day = "2026-12-05";
  const at = new Date(2026, 11, 5, 12).getTime();
  const data = {
    txn: {
      a: { id: "a", kind: "expense", amount: 450, date: day, time: "09:00", category: "Fuel" },
      b: { id: "b", kind: "income", amount: 2000, date: day, category: "Salary" },
      c: { id: "c", kind: "transfer", amount: 500, date: day },
      d: { id: "d", kind: "expense", amount: 99, date: day, category: "Balance fix" },
      e: { id: "e", kind: "expense", amount: 70, date: "2026-12-04" },
    },
    note: { n: { id: "n", title: "Shopping", createdAt: at, updatedAt: at }, o: { id: "o", title: "Old", createdAt: 1, updatedAt: 1 } },
    count: { k: { id: "k", date: day, total: 1500 } },
    card: { w: { id: "w", cardType: "payment", bank: "HDFC", number: "4111111111111111", createdAt: at } },
  };
  it("builds the timeline from mixed records", () => {
    const r = dayInKozu(day, data);
    expect(r.entries.map((x) => x.id)).toEqual(["b", "c", "d", "a"]);
    expect([r.spent, r.earned, r.moved]).toEqual([450, 2000, 500]);
    expect(r.notes).toEqual([{ id: "n", title: "Shopping", made: true }]);
    expect(r.counts).toEqual([{ id: "k", total: 1500 }]);
  });
  it("names wallet adds without any number", () => {
    const r = dayInKozu(day, data);
    expect(r.cards).toEqual([{ id: "w", name: "HDFC" }]);
    expect(JSON.stringify(r.cards)).not.toContain("4111");
  });
});

describe("finding days", () => {
  const days = [
    { date: "2026-11-05", text: "Diwali with family", mood: 5 },
    { date: "2026-12-05", text: "Exam day", mood: 2, tags: ["ravi"] },
    { date: "2025-12-05", text: "First job" },
    { date: "2026-12-09" },
  ];
  it("shows the same date last month and last year", () => {
    expect(onThisDay("2026-12-05", days).map((x) => x.label)).toEqual(["A month ago", "A year ago"]);
    expect(onThisDay("2026-03-31", days)).toEqual([]);
  });
  it("marks written days of a month", () => expect([...writtenDays(days, "2026-12")]).toEqual(["2026-12-05"]));
  it("searches words, mood and people", () => {
    expect(searchDiary(days, "exam").map((d) => d.date)).toEqual(["2026-12-05"]);
    expect(searchDiary(days, "", { mood: 5 }).map((d) => d.date)).toEqual(["2026-11-05"]);
    expect(searchDiary(days, "", { tag: "ravi" })).toHaveLength(1);
    expect(hasWriting(days[3])).toBe(false);
  });
  it("links names of khata pages", () => {
    expect(tagsFor("Met Ravi bhai at SBI", [{ id: "r", name: "Ravi" }, { id: "s", name: "State Bank", aliases: "sbi" }, { id: "x", name: "Cash" }])).toEqual(["r", "s"]);
  });
  it("exports Markdown", () => {
    const md = diaryMarkdown([{ date: "2026-12-05", blocks: [{ k: "t", text: "Exam" }], moments: [{ id: "1", at: "10:00", text: "Left home" }], mood: 4 }]);
    expect(md).toBe("## 2026-12-05 · Good\nExam\n\n- 10:00 Left home");
  });
});
