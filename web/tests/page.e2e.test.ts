// The phone's writing page (app/src/vendor/page.js) in real Chromium, with a stand-in for the app's side of the bridge.
// Skipped unless PW_CORE (path to playwright-core) is set:
//   PW_CORE=<dir>/node_modules/playwright-core PW_CHROME=<chrome.exe> npx vitest run tests/page.e2e.test.ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Block } from "@app/notes";

const run = process.env.PW_CORE ? describe : describe.skip;
const SHOTS = process.env.KOZU_SHOTS || "";
const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFElEQVR4nGP4z8DwHwyBNAMDAwAyPgX7dV1L5wAAAABJRU5ErkJggg==";

let browser: any, ctx: any, page: any, errors: string[];
const send = (m: unknown) => page.evaluate((x: any) => (window as any).kozu(x), m);
const sent = (t: string) => page.evaluate((k: string) => (window as any).out.filter((m: any) => m.t === k), t);
const blocks = async (): Promise<Block[]> => { const all = await sent("blocks"); return all.at(-1)?.blocks ?? []; };
const open = (b: Block[], more = {}) => send({ t: "open", title: "Trip", blocks: b, titles: ["Groceries", "Goa plan"], placeholder: "Write", ...more });
const line = (n: number) => page.locator(".kz-doc > *").nth(n);
const shot = async (name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

run("writing page", () => {
  beforeAll(async () => {
    const pw = await import(/* @vite-ignore */ "file:///" + process.env.PW_CORE!.replace(/\\/g, "/") + "/index.js");
    browser = await (pw.default || pw).chromium.launch({ executablePath: process.env.PW_CHROME || undefined });
    // An Android phone, not a desktop: there the editor leaves Enter to the browser, which is a different path.
    ctx = await browser.newContext({ userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36", viewport: { width: 390, height: 760 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    await ctx.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
  }, 60_000);
  afterAll(() => browser?.close());
  beforeEach(async () => {
    await page?.close();
    errors = [];
    page = await ctx.newPage();
    page.on("pageerror", (e: any) => errors.push(String(e)));
    page.on("console", (m: any) => { if (m.type() === "error") errors.push(m.text()); });
    await page.addInitScript(() => { const w = window as any; w.out = []; w.ReactNativeWebView = { postMessage: (s: string) => w.out.push(JSON.parse(s)) }; });
    const { PAGE } = await import("../../app/src/vendor/page.js" as string);
    // Served as a real page load, so the bridge above exists before the page's own script runs. Nothing else is reachable.
    await page.route("**/*", (r: any) => (r.request().url() === "https://page.test/" ? r.fulfill({ contentType: "text/html", body: PAGE }) : r.abort()));
    await page.goto("https://page.test/");
    await page.waitForFunction(() => (window as any).out?.some((m: any) => m.t === "ready"), undefined, { timeout: 5000 });
  });
  const clean = () => expect(errors).toEqual([]);

  it("one caret moves and selects across lines; delete takes them all", async () => {
    await open([{ k: "t", text: "first line" }, { k: "c", text: "second" }, { k: "b", text: "third line" }]);
    await line(0).click();
    await page.keyboard.press("Control+Home");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.type("X");
    expect((await blocks())[1].text).toContain("X");
    await page.keyboard.press("Control+Home");
    for (let i = 0; i < 2; i++) await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+End");
    await page.keyboard.press("Backspace");
    expect(await blocks()).toEqual([{ k: "t", text: "" }]);
    clean();
  });

  it("typing marks makes lists, and Enter carries on or ends them", async () => {
    await open([{ k: "t", text: "" }], { focus: "end" });
    await page.keyboard.type("[] milk");
    await page.keyboard.press("Enter");
    await page.keyboard.type("bread");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.type("# Plan");
    await page.keyboard.press("Enter");
    await page.keyboard.type("- one");
    expect(await blocks()).toEqual([{ k: "c", text: "milk", done: false }, { k: "c", text: "bread", done: false }, { k: "h", text: "Plan" }, { k: "b", text: "one" }]);
    await page.locator(".kb-check").first().click();
    expect((await blocks())[0].done).toBe(true);
    clean();
  });

  it("Enter at the start of an item opens one above; on a closed toggle it lands after the hidden lines", async () => {
    await open([{ k: "tg", text: "More", fold: true }, { k: "t", text: "hidden", ind: 1 }, { k: "b", text: "item" }]);
    await line(0).locator(".kb-t").click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("after");
    expect((await blocks()).map((b) => b.text)).toEqual(["More", "hidden", "after", "item"]);
    await line(3).locator(".kb-t").click();
    await page.keyboard.press("Home");
    await page.keyboard.press("Enter");
    expect((await blocks()).slice(3).map((b) => [b.k, b.text])).toEqual([["b", ""], ["b", "item"]]);
    clean();
  });

  it("formatting, kinds over several lines, undo and redo", async () => {
    await open([{ k: "t", text: "pay rent" }, { k: "t", text: "call bank" }], { focus: "start" });
    await page.keyboard.press("Control+a");
    await send({ t: "cmd", cmd: ["mark", "b"] });
    await send({ t: "cmd", cmd: ["setKind", "c"] });
    expect(await blocks()).toEqual([{ k: "c", text: "pay rent", done: false, m: [[0, 8, "b"]], mn: 8 }, { k: "c", text: "call bank", done: false, m: [[0, 9, "b"]], mn: 9 }]);
    expect((await sent("state")).at(-1).state).toMatchObject({ k: "c", marks: ["b"], undo: true });
    await send({ t: "cmd", cmd: ["undo"] });
    expect((await blocks())[0].k).toBe("t");
    await send({ t: "cmd", cmd: ["redo"] });
    expect((await blocks())[0].k).toBe("c");
    clean();
  });

  it("Hindi and Gujarati typed through an input method stay whole", async () => {
    await open([{ k: "c", text: "" }], { focus: "end" });
    const cdp = await ctx.newCDPSession(page);
    // An empty item of every kind: the first letter must not double.
    for (const k of ["t", "c", "b", "n", "tg", "q", "co", "h", "cd"] as const) {
      await open([{ k, text: "" }], { focus: "end" });
      await page.waitForTimeout(120); // the browser moves its input method to the new page first; nobody types sooner
      for (const text of ["द", "दू", "दूध"]) await cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
      await cdp.send("Input.insertText", { text: "दूध" });
      await expect.poll(async () => [k, (await blocks())[0]?.text], { timeout: 1500, interval: 20 }).toEqual([k, "दूध"]);
    }
    await open([{ k: "c", text: "" }], { focus: "end" });
    await page.waitForTimeout(120);
    for (const word of ["दूध लाना", " અને શાક"]) {
      for (let i = 1; i <= word.length; i++) await cdp.send("Input.imeSetComposition", { text: word.slice(0, i), selectionStart: i, selectionEnd: i });
      // What is still being composed has already reached the app, so locking now would keep it.
      await expect.poll(async () => (await blocks())[0]?.text, { timeout: 1500, interval: 20 }).toContain(word.trim());
      await cdp.send("Input.insertText", { text: word });
    }
    await expect.poll(async () => (await blocks())[0]?.text, { timeout: 1500, interval: 20 }).toBe("दूध लाना અને શાક");
    await page.keyboard.press("Enter");
    await page.keyboard.type("ok");
    await expect.poll(async () => (await blocks()).map((b) => b.text), { timeout: 1500, interval: 20 }).toEqual(["दूध लाना અને શાક", "ok"]);
    clean();
  });

  it("Enter from a phone keyboard: a new line at the end, in the middle, while a word is still being typed", async () => {
    const cdp = await ctx.newCDPSession(page);
    const texts = () => blocks().then((all) => all.map((b) => `${b.k}:${b.text}`));
    const shown = () => page.locator(".kz-doc > .kb .kb-t").allInnerTexts().then((all: string[]) => all.map((x) => x.replace(/\n/g, "")));
    for (const k of ["t", "c", "b", "n", "q"] as const) {
      const next = k === "q" ? "t" : k; // after a quote comes plain text
      await open([{ k, text: "hello world" }], { focus: "end" });
      await page.waitForTimeout(120);
      await page.keyboard.press("Enter");
      await page.keyboard.type("two");
      await expect.poll(texts, { timeout: 1500, interval: 20 }).toEqual([`${k}:hello world`, `${next}:two`]);
      // In the middle of a line: what follows the caret moves down, nothing else.
      await page.keyboard.press("Home");
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("Enter");
      await expect.poll(texts, { timeout: 1500, interval: 20 }).toEqual([`${k}:hello world`, `${next}:t`, `${next}:wo`]);
      expect(await shown()).toEqual(["hello world", "t", "wo"]);
      // Back again with the delete key.
      await page.keyboard.press("Backspace");
      if (next !== "t") await page.keyboard.press("Backspace");
      await expect.poll(texts, { timeout: 1500, interval: 20 }).toEqual([`${k}:hello world`, `${next}:two`]);
    }
    // The word is still underlined by the keyboard when Enter comes.
    await open([{ k: "t", text: "" }], { focus: "end" });
    await page.waitForTimeout(120);
    for (const word of ["milk", "bread", "eggs"]) {
      for (let i = 1; i <= word.length; i++) await cdp.send("Input.imeSetComposition", { text: word.slice(0, i), selectionStart: i, selectionEnd: i });
      await page.keyboard.press("Enter");
    }
    await page.keyboard.type("end");
    await expect.poll(texts, { timeout: 1500, interval: 20 }).toEqual(["t:milk", "t:bread", "t:eggs", "t:end"]);
    expect(await shown()).toEqual(["milk", "bread", "eggs", "end"]);
    clean();
  });

  it("slash and link menus", async () => {
    await open([{ k: "t", text: "" }], { focus: "end" });
    await page.keyboard.type("/tab");
    await page.locator(".kz-menu button", { hasText: "Table" }).click();
    await page.locator("table.tb td").first().click();
    await page.keyboard.type("Item");
    await page.keyboard.press("Tab");
    await page.keyboard.type("Price");
    await page.getByLabel("Add a row").click();
    await page.keyboard.type("Tea");
    const tb = (await blocks()).find((b) => b.k === "tb")!;
    expect(tb.text.split("\n")).toHaveLength(4);
    expect(tb.text).toContain("| Item | Price |");
    expect(tb.text).toContain("| Tea |");
    await shot("table");
    await page.locator(".kz-doc > .kb").last().click();
    await page.keyboard.type("see [[goa");
    expect((await blocks()).at(-1)!.text).toBe("see [[goa");
    await shot("link-menu");
    await page.keyboard.press("Enter");
    expect((await blocks()).at(-1)!.text.trim()).toBe("see [[Goa plan]]");
    await page.locator(".kb-link").click();
    expect((await sent("link")).at(-1).title).toBe("Goa plan");
    clean();
  });

  it("dragging the grip moves a line with what is under it", async () => {
    await open([{ k: "t", text: "one" }, { k: "b", text: "parent" }, { k: "b", text: "child", ind: 1 }, { k: "t", text: "last" }]);
    await line(1).locator(".kb-t").click();
    const g = await page.locator(".kz-grip").boundingBox();
    const to = await line(3).boundingBox();
    await page.mouse.move(g.x + 15, g.y + 15);
    await page.mouse.down();
    await page.mouse.move(g.x + 15, to.y + to.height + 10, { steps: 6 });
    await page.mouse.up();
    expect((await blocks()).map((b) => b.text)).toEqual(["one", "last", "parent", "child"]);
    clean();
  });

  it("photos: shown when they arrive, resized, deleted", async () => {
    await open([{ k: "t", text: "a" }, { k: "p", text: "p_1" }, { k: "t", text: "Voice note 0:03", au: "p_2", sec: 3 }]);
    expect((await sent("file")).map((m: any) => m.id)).toEqual(["p_1", "p_2"]);
    await send({ t: "file", id: "p_1", url: PIXEL });
    await page.locator(".ka-frame img").click();
    await shot("photo");
    await page.getByLabel("Change size").click();
    expect((await blocks())[1]).toEqual({ k: "p", text: "p_1", w: 75 });
    await page.getByLabel("Delete picture").click();
    expect((await blocks()).map((b) => b.k)).toEqual(["t", "t"]);
    await send({ t: "cmd", cmd: ["undo"] });
    expect((await blocks())[1].text).toBe("p_1");
    clean();
  });

  it("drawing: strokes, eraser, undo, saves by itself and opens again", async () => {
    await open([{ k: "t", text: "a" }]);
    await send({ t: "draw" });
    const v = await page.locator(".dr-view").boundingBox();
    const stroke = async (x: number, y: number) => { await page.mouse.move(v.x + x, v.y + y); await page.mouse.down(); for (let i = 1; i <= 12; i++) await page.mouse.move(v.x + x + i * 14, v.y + y + Math.sin(i / 2) * 40); await page.mouse.up(); };
    await stroke(60, 120);
    await page.getByLabel("Blue").click();
    await page.getByLabel("Brush").click();
    await stroke(60, 220);
    await page.getByLabel("Highlight").click();
    await page.getByLabel("Yellow").click();
    await stroke(60, 170);
    await page.waitForFunction(() => (window as any).out.some((m: any) => m.t === "drawn" && m.ink.strokes.length === 3));
    const first = (await sent("drawn")).at(-1);
    // The app puts the saved picture in the note at once: the text must not take the focus (the keyboard would open).
    await send({ t: "cmd", cmd: ["insert", { k: "p", text: "p_new", ink: true }] });
    expect(await page.evaluate(() => document.getElementById("scroll")!.contains(document.activeElement))).toBe(false);
    expect(first.id).toBeUndefined();
    expect(first.jpeg.startsWith("data:image/jpeg;base64,")).toBe(true);
    expect(first.ink.strokes).toHaveLength(3);
    await shot("drawing");
    await page.getByLabel("Erase").click();
    await stroke(60, 120);
    await page.getByLabel("Undo").click();
    await page.getByLabel("Done").click();
    const last = (await sent("drawn")).at(-1);
    expect(last.key).toBe(first.key);
    expect(last.ink.strokes).toHaveLength(3);
    expect(await page.locator(".dr").count()).toBe(0);
    expect(errors).toEqual([]);
    // Again, from what was saved.
    await open([{ k: "p", text: "p_9", ink: true }]);
    await send({ t: "file", id: "p_9", url: last.jpeg });
    await page.locator(".ka-frame img").click();
    await page.getByLabel("Draw on this").click();
    await send({ t: "ink", id: "p_9", ink: last.ink });
    await page.locator(".dr-view").waitFor();
    await page.getByLabel("Undo").click();
    await page.getByLabel("Done").click();
    expect((await sent("drawn")).at(-1)).toMatchObject({ id: "p_9" });
    expect((await sent("drawn")).at(-1).ink.strokes).toHaveLength(2);
    clean();
  });

  it("two fingers zoom and do not draw", async () => {
    await open([{ k: "t", text: "a" }]);
    await send({ t: "draw" });
    const v = await page.locator(".dr-view").boundingBox();
    const cdp = await ctx.newCDPSession(page);
    const pts = (d: number) => [{ x: v.x + 190 - d, y: v.y + 200, id: 1 }, { x: v.x + 190 + d, y: v.y + 200, id: 2 }];
    const before = await page.locator(".dr-sheet").evaluate((e: any) => e.getBoundingClientRect().width);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pts(40) });
    for (let d = 40; d <= 120; d += 20) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pts(d) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    expect(await page.locator(".dr-sheet").evaluate((e: any) => e.getBoundingClientRect().width)).toBeGreaterThan(before * 2);
    await page.getByLabel("Done").click();
    expect(await sent("drawn")).toEqual([]);
    clean();
  });

  it("find, replace as one undo step, dark theme", async () => {
    await open([{ k: "tg", text: "Box", fold: true }, { k: "t", text: "gold loan", ind: 1 }, { k: "t", text: "Gold rate" }]);
    await send({ t: "cmd", cmd: ["find", "gold", 0] });
    expect((await sent("found")).at(-1).n).toBe(2);
    expect((await blocks())[0].fold).toBeUndefined();
    await send({ t: "cmd", cmd: ["replace", [{ k: "h", text: "New" }]] });
    expect(await blocks()).toEqual([{ k: "h", text: "New" }]);
    await send({ t: "cmd", cmd: ["undo"] });
    expect(await blocks()).toHaveLength(3);
    await send({ t: "theme", dark: true, bottom: 0, vars: { "--bg": "#000", "--label": "#fff", "--label2": "#a1a1a6", "--surface": "#1c1c1e", "--fill": "rgba(255,255,255,.1)" } });
    await send({ t: "around", labels: ["home"], info: "3 words", links: [{ name: "Linked from", items: [{ label: "Budget", id: "n1" }] }] });
    await page.getByText("Budget").click();
    expect((await sent("go")).at(-1).id).toBe("n1");
    await shot("dark");
    clean();
  });

  it("selected text: the app hears it and can replace just that", async () => {
    await open([{ k: "t", text: "buy red apples" }, { k: "t", text: "two" }]);
    await line(0).locator(".kb-t").dblclick({ position: { x: 45, y: 12 } });
    await page.waitForFunction(() => (window as any).out.some((m: any) => m.t === "state" && m.state.sel === "red"));
    await send({ t: "cmd", cmd: ["replaceSel", [{ k: "t", text: "green" }]] });
    expect((await blocks())[0].text).toBe("buy green apples");
    await page.keyboard.press("Control+Home");
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+End");
    await send({ t: "cmd", cmd: ["replaceSel", [{ k: "h", text: "New" }, { k: "b", text: "x" }]] });
    expect(await blocks()).toEqual([{ k: "h", text: "New" }, { k: "b", text: "x" }]);
    clean();
  });

  it("themes: every colour, paper and font shows, with a photo, cover and icon", async () => {
    const { noteLook } = await import("@app/notelook");
    const text: Block[] = [{ k: "h", text: "Monsoon trip" }, { k: "t", text: "Lonavala by the early train. गरम चाय और भजिया, અને વરસાદ.", m: [[0, 8, "b"]], mn: 60 }, { k: "c", text: "Umbrella", done: true }, { k: "c", text: "Tickets" }, { k: "q", text: "Leave early" }, { k: "t", text: "" }];
    text[1].mn = text[1].text.length;
    await open(text);
    for (const [name, style, dark] of [["dusk", { tint: "dusk", paper: "lines", font: "serif" }, false], ["night", { tint: "night", paper: "dots" }, false], ["grid-dark", { tint: "sea", paper: "grid", size: 130 }, true], ["photo", { photo: "p_1", paper: "lines" }, false]] as const) {
      const l = noteLook({ style }, undefined, dark, dark ? "#17181C" : "#E4E5E8");
      await send({ t: "theme", dark: l.dark, bottom: 0, vars: l.vars, photo: "photo" in style ? PIXEL : null });
      await send({ t: "around", labels: ["▸ Travel", "rain"], info: "1/2 done · 14 words", links: [], emoji: "🌧", cover: name === "dusk" ? PIXEL : null });
      expect(await page.locator(".kz-doc .k-t .kb-t").first().evaluate((e: any) => getComputedStyle(e).color)).toBe(l.dark ? "rgb(245, 245, 247)" : "rgb(29, 29, 31)");
      await shot(`theme-${name}`);
    }
    await page.locator("#cover").waitFor({ state: "hidden" });
    clean();
  });
});
