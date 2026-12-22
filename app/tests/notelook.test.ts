import { describe, expect, it } from "vitest";
import { contrast, noteLook, TINTS, tintOfColor } from "../src/lib/notelook";
import { noteHtml } from "../src/lib/notehtml";
import { keepVersion, KEEP } from "../src/lib/notever";

const PAGE = { light: "#E4E5E8", dark: "#17181C" };
describe("note look", () => {
  it("text reads on every colour, light and dark, both ends of a gradient (WCAG AA)", () => {
    for (const dark of [false, true]) for (const tint of [undefined, ...TINTS.map((x) => x.id)]) {
      const l = noteLook({ style: { tint } }, undefined, dark, dark ? PAGE.dark : PAGE.light);
      for (const bg of [l.bg, l.bg2 || l.bg]) {
        expect([tint, dark, contrast(l.label, bg) >= 7]).toEqual([tint, dark, true]);
        expect([tint, dark, contrast(l.label2, bg) >= 4.5]).toEqual([tint, dark, true]);
      }
    }
  });
  it("a note's own style wins over the default; the old colour field still works, dark in dark mode", () => {
    expect(noteLook({ style: { tint: "sky" } }, { tint: "rose" }, false, PAGE.light).bg).toBe("#D6E4F5");
    expect(noteLook({}, { tint: "rose" }, false, PAGE.light).bg).toBe("#F3D9E2");
    expect(tintOfColor("#f6e7b8")).toBe("sand");
    expect(noteLook({ color: "#F6E7B8" }, undefined, false, PAGE.light).bg).toBe("#F6E7B8");
    expect(noteLook({ color: "#F6E7B8" }, undefined, true, PAGE.dark).dark).toBe(true);
    const odd = noteLook({ color: "#F28B82" }, undefined, true, PAGE.dark);
    expect(contrast(odd.label, odd.bg)).toBeGreaterThan(7);
  });
  it("sizes stay in range and a photo gets a veil", () => {
    expect(noteLook({ style: { size: 900 } }, undefined, false, PAGE.light).vars["--size"]).toBe("23.8px");
    expect(noteLook({ style: { photo: "p_1" } }, undefined, false, PAGE.light).vars["--veil"]).toBe("#E4E5E8D1");
  });
});
describe("PDF page", () => {
  it("escapes everything written and takes only data: pictures", () => {
    const html = noteHtml({ title: "<b>x", blocks: [
      { k: "t", text: `<script>alert(1)</script>`, m: [[0, 8, "b"]], mn: 25 }, { k: "tb", text: "| <i> | b |\n| --- | --- |\n| 1 | 2 |" },
      { k: "p", text: "p_1", w: 50 }, { k: "p", text: "p_2" }, { k: "c", text: "ok", done: true }, { k: "n", text: "one" }, { k: "n", text: "two" }] },
      { p_1: "data:image/jpeg;base64,AAAA", p_2: `https://x.test/"onerror=1` });
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("<b>&lt;script&gt;</b>");
    expect(html).toContain("<th>&lt;i&gt;</th>");
    expect(html).toContain(`<img src="data:image/jpeg;base64,AAAA" style="width:50%">`);
    expect(html).not.toContain("x.test");
    expect(html).toContain("<span>2.</span>");
  });
});
describe("earlier versions", () => {
  const v = (text: string, at = 1) => ({ at, title: "n", blocks: [{ k: "t" as const, text }] });
  it("keeps what was there before a change, not every keystroke", () => {
    const a = keepVersion([], v("one", 5), v("two"), 1000)!;
    expect(a).toEqual([v("one", 5)]);
    expect(keepVersion(a, v("two", 1100), v("three"), 1200)).toBeNull();
    expect(keepVersion(a, v("two", 1100), v("three"), 1200, true)).toHaveLength(2);
    expect(keepVersion(a, v("two", 700_000), v("three"), 700_001)![0].blocks[0].text).toBe("two");
    expect(keepVersion(a, v("same"), v("same"), 9e6)).toBeNull();
    expect(keepVersion([], { at: 1, title: "", blocks: [{ k: "t", text: "" }] }, v("x"), 9e6)).toBeNull();
  });
  it("never grows without end", () => {
    let list = [] as any[];
    for (let i = 0; i < 40; i++) list = keepVersion(list, v(`t${i}`, i * 1e6), v("next"), i * 1e6)!;
    expect(list).toHaveLength(KEEP);
    const big = "x".repeat(300_000);
    expect(keepVersion([v(big + "1", 1)], v(big + "2", 2e6), v("n"), 2e6)).toHaveLength(1);
  });
});
