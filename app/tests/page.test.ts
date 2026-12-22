import { describe, expect, it } from "vitest";
import { fromPage, toPage } from "../src/lib/pagebridge";
import { fromTemplate, importNote, matches, TEMPLATES } from "../src/lib/notes";
import { safeNotificationRoute } from "../src/lib/deeplink";
import { STAMP, PAGE } from "../src/vendor/page.js";
// @ts-ignore plain script
import { stamp } from "../scripts/editor.mjs";

describe("writing page", () => {
  it("vendor/page.js is made from the present sources (run: node scripts/editor.mjs)", () => { expect(STAMP).toBe(stamp()); });
  it("allows no network, no other script and no form", () => {
    const csp = PAGE.match(/Content-Security-Policy" content="([^"]+)"/)![1];
    expect(csp).toMatch(/default-src 'none'/);
    expect(csp).toMatch(/form-action 'none'/);
    expect(csp).not.toMatch(/https?:|unsafe|\*/);
  });
  it("a message cannot break out of the script it is sent in", () => {
    const evil = `"});alert(1);//\u2028\u2029</script>`;
    const js = toPage({ t: "title", title: evil });
    let got: any;
    new Function("window", js)({ kozu: (m: any) => { got = m; } });
    expect(got).toEqual({ t: "title", title: evil });
    expect(js).not.toMatch(/[\u2028\u2029]/);
  });
  it("ignores what is not a message", () => {
    for (const x of [null, 5, "", "{", "[]", `{"a":1}`]) expect(fromPage(x)).toBeNull();
    expect(fromPage(`{"t":"ready"}`)).toEqual({ t: "ready" });
  });
});
describe("notes: import, templates, locks", () => {
  it("takes the title from the first heading, else the file name", () => {
    expect(importNote("x.md", "\uFEFF---\ntags: a\n---\r\n# Trip\r\n- [x] Pack\r\n- Two")).toEqual({ title: "Trip", blocks: [{ k: "c", text: "Pack", done: true }, { k: "b", text: "Two" }] });
    expect(importNote("My list.txt", "one\ntwo").title).toBe("My list");
    expect(importNote("e.txt", "").blocks).toHaveLength(1);
  });
  it("every template opens with lines to write on", () => { for (const x of TEMPLATES) expect(fromTemplate(x.id).blocks.length).toBeGreaterThan(0); });
  it("finds words on a scanned page; a locked note only by its title", () => {
    const n = { title: "Papers", blocks: [{ k: "p" as const, text: "p_1", ocr: "Rent agreement" }, { k: "t" as const, text: "secret" }] };
    expect(matches(n, "agreement")).toBe(true);
    expect(matches({ ...n, locked: true }, "secret")).toBe(false);
    expect(matches({ ...n, locked: true }, "agreement")).toBe(false);
    expect(matches({ ...n, locked: true }, "papers")).toBe(true);
  });
  it("a reminder may open a note, nothing more", () => {
    expect(safeNotificationRoute("/note/0a1b")).toBe("/note/0a1b");
    expect(safeNotificationRoute("/note-share")).toBeNull();
    expect(safeNotificationRoute("/note/../settings")).toBeNull();
  });
});
