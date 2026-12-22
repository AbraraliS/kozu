import { describe, expect, it } from "vitest";
import { ICONS } from "../src/ui/icon-paths";
import { iconFor, noteIcon } from "../src/lib/noteicon";
import { TEMPLATES } from "../src/lib/notes";

const note = (title: string, more = {}) => ({ title, blocks: [], ...more });
describe("note icons", () => {
  it("knows the subject in English, Hinglish, Hindi and Gujarati", () => {
    expect(["Goa trip", "kirana list", "घर का खर्चा", "પ્રવાસ", "Biryani recipe", "Team meeting"].map(iconFor)).toEqual(["travel", "cart", "cash", "travel", "cook", "people"]);
  });
  it("matches whole words only", () => {
    expect(["Carpet", "Reclassify", "Scatter", "Hello"].map(iconFor)).toEqual([undefined, undefined, undefined, undefined]);
  });
  it("an emoji wins, a locked note gives nothing away", () => {
    expect(noteIcon(note("Goa trip", { emoji: "🌴" }))).toBeUndefined();
    expect(noteIcon(note("Goa trip", { locked: true }))).toBeUndefined();
  });
  it("falls back to the folder, then to what is inside", () => {
    expect(noteIcon(note("Day 1", { folder: "Gym" }))).toBe("gym");
    expect(noteIcon(note("Today", { blocks: [{ k: "c", text: "x" }] }))).toBe("checklist");
    expect(noteIcon(note("Hello"))).toBeUndefined();
  });
  it("every icon and template icon is in the app", () => {
    for (const i of TEMPLATES) expect(ICONS).toHaveProperty(i.icon);
    for (const w of ["birthday", "idea", "goal", "gym", "book", "movie", "song", "dog", "repair"]) expect(ICONS).toHaveProperty(iconFor(w)!);
  });
});
