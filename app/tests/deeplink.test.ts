import { describe, expect, it } from "vitest";
import { safeNotificationRoute, safeSystemPath } from "../src/lib/deeplink";

describe("safeSystemPath", () => {
  it("opens the card bills, never one card's or with values", () => {
    expect(safeSystemPath("kosh://bills?add=1", false)).toBe("/bills");
    expect(safeSystemPath("kosh://bill/icici-1111", false)).toBeNull();
    expect(safeSystemPath("kosh://expo-sharing", true)).toBe("/");
    expect(safeSystemPath("kosh://expo-sharing", false)).toBeNull();
  });
  it("opens the inbox and the home page", () => {
    expect(safeSystemPath("kosh://inbox", false)).toBe("/inbox");
    expect(safeSystemPath("kosh:///inbox/", false)).toBe("/inbox");
    expect(safeSystemPath("kosh:///", true)).toBe("/");
    expect(safeSystemPath("/", true)).toBe("/");
  });
  it("drops query values and refuses other screens", () => {
    expect(safeSystemPath("kosh://inbox?amount=999&to=x", false)).toBe("/inbox");
    expect(safeSystemPath("kosh://card/abc", false)).toBeNull();
    expect(safeSystemPath("kosh://card-edit?id=abc", false)).toBeNull();
    expect(safeSystemPath("kosh://settings?section=sync", false)).toBeNull();
    expect(safeSystemPath("kosh://review", true)).toBe("/");
  });
  it("refuses other schemes, link codes and odd paths", () => {
    expect(safeSystemPath("https://evil.example/inbox", false)).toBeNull();
    expect(safeSystemPath("kosh:https://sync.example#0000", false)).toBeNull();
    expect(safeSystemPath("kosh://inbox/../card-edit", false)).toBeNull();
    expect(safeSystemPath("kosh://%2e%2e/inbox", false)).toBeNull();
    expect(safeSystemPath("kosh://in%ZZbox", false)).toBeNull();
    expect(safeSystemPath("kosh://" + "a".repeat(5000), true)).toBe("/");
  });
});

describe("safeNotificationRoute", () => {
  it("opens Kozu's own reminder screens only", () => {
    expect(safeNotificationRoute("/")).toBe("/");
    expect(safeNotificationRoute("/card/c_12ab-CD")).toBe("/card/c_12ab-CD");
    expect(safeNotificationRoute("/ipo/12ab-CD")).toBe("/ipo/12ab-CD");
    expect(safeNotificationRoute("/invest")).toBe("/invest");
    expect(safeSystemPath("kosh://invest", false)).toBeNull();
    expect(safeNotificationRoute("/ipo-edit")).toBeNull();
    expect(safeNotificationRoute("/card/x/edit")).toBeNull();
    expect(safeNotificationRoute("/card-edit?id=1")).toBeNull();
    expect(safeNotificationRoute("kosh://card/1")).toBeNull();
    expect(safeNotificationRoute("https://evil.example")).toBeNull();
    expect(safeNotificationRoute(42)).toBeNull();
  });
});

import { safeNotificationRoute as route } from "../src/lib/deeplink";
describe("diary reminder", () => {
  it("opens today's diary page and nothing else under diary", () => {
    expect(route("/diary/today")).toBe("/diary/today");
    expect(route("/diary/2026-01-01")).toBeNull();
  });
});
