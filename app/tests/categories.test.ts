import { afterEach, describe, expect, it } from "vitest";
import { catOf, categoriesFor, cleanCatName, knownCat, setCustomCategories } from "../src/lib/money";
import { parseClause } from "../src/lib/parse";
import { readTidy } from "../src/lib/aitidy";

afterEach(() => setCustomCategories([]));

describe("custom categories", () => {
  it("sit before Other and look up by name", () => {
    setCustomCategories([{ name: "Pet Care", kind: "expense", icon: "heart", words: ["vet", "dog food"] }]);
    const names = categoriesFor("expense").map((c) => c[0]);
    expect(names.slice(-2)).toEqual(["Pet Care", "Other"]);
    expect(catOf("expense", "Pet Care")[1]).toBe("heart");
    expect(categoriesFor("income").map((c) => c[0])).not.toContain("Pet Care");
    expect(knownCat("expense", "pet care")).toBe("Pet Care");
  });
  it("clean names", () => {
    expect(cleanCatName("  pet   care!! ")).toBe("Pet Care");
    expect(cleanCatName("x".repeat(40)).length).toBe(24);
  });
  it("the offline reader uses their words", () => {
    setCustomCategories([{ name: "Pet Care", kind: "expense", words: ["vet"] }]);
    const p = parseClause("vet 600 cash", [{ id: "c", name: "Cash", kind: "cash" } as any]);
    expect(p?.category).toBe("Pet Care");
  });
  it("AI tidy keeps known names (any case) and new clear names, never Other", () => {
    const list: any[] = [{ id: "1", kind: "expense", note: "a" }, { id: "2", kind: "expense", note: "b" }, { id: "3", kind: "income", note: "c" }];
    expect(readTidy({ r1: "food", r2: "pet  care", r3: "Other" }, list)).toEqual([{ id: "1", category: "Food" }, { id: "2", category: "Pet Care" }]);
  });
});
