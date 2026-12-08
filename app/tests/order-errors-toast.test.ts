import { describe, expect, it } from "vitest";
import { friendlyError } from "../src/lib/errors";
import { moveId, reorder, slotFromDrag, sortByOrder } from "../src/lib/order";
import { decideToast, toastMs } from "../src/lib/toastRules";

const items = (...ids: string[]) => ids.map((id) => ({ id }));
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

describe("hand-made order", () => {
  it("sorts by the saved order and keeps new items after, or first", () => {
    expect(ids(sortByOrder(items("a", "b", "c", "d"), ["c", "a"]))).toEqual(["c", "a", "b", "d"]);
    expect(ids(sortByOrder(items("a", "b", "c", "d"), ["c", "a"], true))).toEqual(["b", "d", "c", "a"]);
    expect(ids(sortByOrder(items("a", "b"), undefined))).toEqual(["a", "b"]);
    expect(ids(sortByOrder(items("a"), ["gone", "a"]))).toEqual(["a"]);
  });
  it("moves one id onto another's place", () => {
    expect(moveId(["a", "b", "c", "d"], "a", "c")).toEqual(["b", "c", "a", "d"]);
    expect(moveId(["a", "b", "c", "d"], "d", "a")).toEqual(["d", "a", "b", "c"]);
    expect(moveId(["a", "b"], "x", "a")).toEqual(["a", "b"]);
  });
  it("finds the slot a drag ends in, inside the list", () => {
    expect(slotFromDrag(1, 130, 60, 5)).toBe(3);
    expect(slotFromDrag(1, -500, 60, 5)).toBe(0);
    expect(slotFromDrag(1, 900, 60, 5)).toBe(4);
    expect(slotFromDrag(2, 20, 60, 5)).toBe(2);
  });
  it("keeps ids that are not on screen (hidden on Today) at the end", () => {
    expect(reorder(["a", "b", "c"], ["h", "a", "b", "c"], "c", "a")).toEqual(["c", "a", "b", "h"]);
  });
});

describe("friendly errors", () => {
  it("keeps short messages written for people", () => {
    expect(friendlyError(new Error("Wrong invite code"))).toBe("Wrong invite code");
  });
  it("says what happened for network, time-outs and status codes", () => {
    expect(friendlyError(new TypeError("Network request failed"))).toMatch(/No internet/);
    expect(friendlyError(Object.assign(new Error("x"), { name: "AbortError" }))).toMatch(/too long/);
    expect(friendlyError(new Error("HTTP 429 Too Many Requests"))).toMatch(/Too many tries/);
    expect(friendlyError(new Error("Server said 503 status"))).toMatch(/server had a problem/);
  });
  it("hides developer text behind the fallback", () => {
    expect(friendlyError(new Error("undefined is not a function"), "Could not save")).toBe("Could not save");
    expect(friendlyError(new Error('{"error":{"code":500}}'), "Could not save")).toBe("Could not save");
    expect(friendlyError(new Error("java.io.IOException: boom"), "Could not save")).toBe("Could not save");
    expect(friendlyError(null, "Could not save")).toBe("Could not save");
    expect(friendlyError(new Error("x".repeat(200)), "F")).toBe("F");
  });
});

describe("toast rules", () => {
  it("info goes quickly; errors and Undo stay longer", () => {
    expect(toastMs({ text: "Saved" })).toBe(2500);
    expect(toastMs({ text: "No", error: true })).toBe(5000);
    expect(toastMs({ text: "Deleted", action: {} })).toBe(5000);
    expect(toastMs({ text: "x" }, 8000)).toBe(8000);
  });
  it("never piles up: same text refreshes, notes wait behind an Undo", () => {
    expect(decideToast(null, { text: "a" })).toBe("replace");
    expect(decideToast({ text: "a" }, { text: "a" })).toBe("refresh");
    expect(decideToast({ text: "Deleted", action: {} }, { text: "Synced" })).toBe("queue");
    expect(decideToast({ text: "Deleted", action: {} }, { text: "Failed", error: true })).toBe("replace");
    expect(decideToast({ text: "Saved" }, { text: "Synced" })).toBe("replace");
  });
});

import { catKey, toggleHidden, visibleCats } from "../src/lib/catlist";
import type { Cat } from "../src/lib/money";

describe("hidden categories", () => {
  const cats: Cat[] = [["Food", "a", "#000", []], ["Fuel", "b", "#000", []], ["Other", "c", "#000", []]];
  it("leave the picker but never Other or the chosen one", () => {
    const hidden = [catKey("expense", "Food"), catKey("expense", "Other"), catKey("expense", "Fuel")];
    expect(visibleCats(cats, hidden, "expense").map((c) => c[0])).toEqual(["Other"]);
    expect(visibleCats(cats, hidden, "expense", "Fuel").map((c) => c[0])).toEqual(["Fuel", "Other"]);
    expect(visibleCats(cats, [catKey("income", "Food")], "expense")).toHaveLength(3);
  });
  it("toggle on and off", () => {
    expect(toggleHidden(undefined, "expense:Food")).toEqual(["expense:Food"]);
    expect(toggleHidden(["expense:Food"], "expense:Food")).toEqual([]);
  });
});
