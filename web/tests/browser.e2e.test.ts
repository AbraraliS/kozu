// Browser end-to-end on a Kozu server (local `wrangler dev` or live), in real Chromium via playwright-core.
// Skipped unless KOZU_E2E_URL and PW_CORE (path to the playwright-core package) are set.
//   KOZU_E2E_URL=http://localhost:8787 KOZU_INVITE=e2e-local PW_CORE=<dir>/node_modules/playwright-core PW_CHROME=<chrome.exe> npx vitest run tests/browser.e2e.test.ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as C from "@app/crypto";
import { makeShare2, shareLink2 } from "../src/lib/share";

const BASE = (process.env.KOZU_E2E_URL || "").replace(/\/$/, "");
const run = BASE && process.env.PW_CORE ? describe : describe.skip;
const SHOTS = process.env.KOZU_SHOTS || "";

const vaultId = crypto.randomUUID();
const token = C.toB64(C.randomBytes(32));
const post = (path: string, body: unknown, auth = true) =>
  fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json", ...(auth ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }).then((r) => r.json());
const note = { title: "Server keys", blocks: [{ k: "h", text: "Production" }, { k: "t", text: "API_KEY=abc123" }, { k: "c", text: "rotate monthly", done: true }] };

let browser: any, ctx: any;
run("web app in a real browser", () => {
  beforeAll(async () => {
    const keyinfo = { vaultId, password: { wrapped: "x", salt: "x" }, recovery: { wrapped: "x" }, syncToken: "x", changedAt: 1 };
    await post("/api/v1/register", { vaultId, tokenHash: C.sha256B64(C.fromB64(token)), keyinfo, invite: process.env.KOZU_INVITE }, false);
    const pw = await import(/* @vite-ignore */ process.env.PW_CORE + "/index.js");
    browser = await pw.chromium.launch({ executablePath: process.env.PW_CHROME || undefined });
    ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
    await post("/api/v1/delete", { vaultId });
  });
  const shot = async (page: any, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

  it("sign-in screen: QR shows, tabs and buttons respond", async () => {
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e: any) => errors.push(String(e)));
    await page.goto(BASE + "/");
    await page.getByRole("tab", { name: "Scan with phone" }).waitFor();
    await page.locator(".qr svg").waitFor({ timeout: 15_000 });
    await shot(page, "1-signin-qr");
    await page.getByRole("tab", { name: "Link code" }).click();
    await page.getByLabel("Link code").fill("not a code");
    await page.getByLabel("Master password").fill("x");
    await page.getByRole("button", { name: "Unlock" }).click();
    await seeText(page.getByRole("alert"), "not a Kozu link code");
    await shot(page, "2-signin-code");
    const box = page.getByRole("checkbox");
    await box.click();
    expect(await box.isChecked()).toBe(false);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it("public share opens from the link alone", async () => {
    const s = await makeShare2(note, { mode: "public", burn: false });
    await post("/api/v1/share", { vaultId, id: s.id, blob: s.blob, ttl: 3600_000 });
    const page = await ctx.newPage();
    await page.goto(shareLink2(BASE, s.id, s.key));
    await page.getByText("API_KEY=abc123").waitFor();
    await shot(page, "3-share-public");
    await page.close();
  }, 60_000);

  it("password share: wrong password refused, right one opens (Argon2id in the page's worker)", async () => {
    const s = await makeShare2(note, { mode: "private", burn: false });
    await post("/api/v1/share", { vaultId, id: s.id, blob: s.blob, ttl: 3600_000, mode: "private", salt: s.salt, kdf: s.kdf, claimHash: s.claimHash });
    const page = await ctx.newPage();
    await page.goto(shareLink2(BASE, s.id));
    await page.getByLabel("Password").fill("wrong-password");
    await shot(page, "4-share-password");
    await page.getByRole("button", { name: "Open" }).click();
    await seeText(page.getByRole("alert"), "Wrong password", 30_000);
    await page.getByLabel("Password").fill(s.password!);
    await page.getByRole("button", { name: "Open" }).click();
    await page.getByText("API_KEY=abc123").waitFor({ timeout: 30_000 });
    await shot(page, "5-share-opened");
    await page.close();
  }, 90_000);

  it("open-once share: opens once, then the link is dead", async () => {
    const s = await makeShare2(note, { mode: "public", burn: true });
    await post("/api/v1/share", { vaultId, id: s.id, blob: s.blob, ttl: 3600_000, burn: true, claimHash: s.claimHash });
    const page = await ctx.newPage();
    await page.goto(shareLink2(BASE, s.id, s.key));
    await page.getByRole("button", { name: "Open (once)" }).click();
    await page.getByText("API_KEY=abc123").waitFor();
    await page.reload();
    await page.waitForTimeout(1500);
    await shot(page, "6-share-used");
    console.log("AFTER RELOAD:", (await page.locator("main").innerText()).slice(0, 200));
    await page.getByText(/expired|already opened/).waitFor();
    await page.close();
  }, 60_000);
  it("signed in: link code + password, notes, password share made in the page, stay signed in across reload, sign out", async () => {
    // A real vault, made the way the phone makes one (Argon2id password wrap, sealed key info).
    const PW = "e2e master password 2026";
    const key = C.generateVaultKey();
    const vid = crypto.randomUUID();
    const tok = C.toB64(C.randomBytes(32));
    const info: any = { v: 1, vaultId: vid, recovery: C.createRecovery(key).record, syncToken: C.encryptJson(key, "sync-token", tok), createdAt: Date.now(), changedAt: Date.now() };
    info.password = await C.wrapForPassword(key, PW, C.ARGON2_PHONE);
    info.mac = C.keyinfoMac(key, info);
    const call = (path: string, body: unknown) => fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${tok}` }, body: JSON.stringify(body) }).then((r) => r.json());
    await post("/api/v1/register", { vaultId: vid, tokenHash: C.sha256B64(C.fromB64(tok)), keyinfo: info, invite: process.env.KOZU_INVITE }, false);
    await call("/api/v1/secure", { vaultId: vid, joinHash: C.sha256B64(new TextEncoder().encode(C.vaultDerived(key, "join"))), resetProof: C.vaultDerived(key, "2fa-reset"), totp: null });
    const now = Date.now();
    const rec = { id: crypto.randomUUID(), type: "note", title: "Wifi at home", blocks: [{ k: "t", text: "password: e2e-wifi" }], createdAt: now, updatedAt: now };
    const pushed = await call("/api/v1/sync", { vaultId: vid, since: 0, push: [{ id: rec.id, updatedAt: now, deleted: 0, blob: C.encryptJson(key, rec.id, rec) }], keyinfo: info });
    const code = `kosh:${BASE}#${vid}.${C.vaultDerived(key, "join")}`;

    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e: any) => errors.push(String(e)));
    // Anything the CSP blocks (e.g. an editor injecting a <style> tag) shows as a console error: fail on it.
    page.on("console", (m: any) => { if (/Content Security Policy/i.test(m.text())) errors.push(m.text()); });
    await page.goto(BASE + "/");
    await page.getByRole("tab", { name: "Link code" }).click();
    await page.getByLabel("Link code").fill(code);
    await page.getByLabel("Master password").fill(PW);
    await page.getByRole("button", { name: "Unlock" }).click();
    await page.getByRole("tab", { name: "Notes" }).click({ timeout: 60_000 });
    await shot(page, "7-signed-in-notes");
    // The Tiptap editor: type a checklist line with a shortcut, it saves and syncs back as a Kozu block.
    await page.getByText("Wifi at home").first().click();
    const doc = page.getByRole("textbox", { name: "Note" });
    await doc.click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("[] buy router");
    await page.locator(".kz-doc .k-c input[type=checkbox]").first().click();
    await page.keyboard.press("Enter");
    await page.keyboard.type("1. first");
    await page.keyboard.press("Enter");
    await page.keyboard.type("second");
    await shot(page, "7b-editor");
    expect(await page.locator(".kz-doc .k-n .kb-g").allTextContents()).toEqual(["1.", "2."]);
    await expect.poll(async () => {
      const back = await call("/api/v1/sync", { vaultId: vid, since: 0, push: [] });
      const saved = back.records.map((r: any) => { try { return C.decryptJson(key, r.id, r.blob); } catch { return null; } }).find((x: any) => x?.type === "note");
      return saved?.blocks;
    }, { timeout: 10_000 }).toEqual([{ k: "t", text: "password: e2e-wifi" }, { k: "c", text: "buy router", done: true }, { k: "n", text: "first" }, { k: "n", text: "second" }]);
    await page.getByRole("button", { name: "Share" }).click();
    await page.getByRole("button", { name: "Password" }).click();
    await shot(page, "8-share-dialog");
    await page.getByRole("button", { name: "Make link" }).click();
    const link = await page.getByLabel("Link", { exact: true }).inputValue({ timeout: 60_000 });
    const pass = await page.getByLabel("Password").inputValue();
    expect(link).toMatch(/\/s\/[A-Za-z0-9_-]{22}$/);
    expect(pass).toMatch(/^[A-Za-z0-9]{6}(-[A-Za-z0-9]{6}){3}$/);
    await shot(page, "9-share-made");
    await page.getByRole("button", { name: "Done" }).click();

    const reader = await ctx.browser().newContext({ viewport: { width: 390, height: 844 } });
    const rp = await reader.newPage();
    await rp.goto(link);
    await rp.getByLabel("Password").fill(pass);
    await rp.getByRole("button", { name: "Open" }).click();
    await rp.getByText("password: e2e-wifi").waitFor({ timeout: 30_000 });
    await reader.close();

    // Stay signed in (checked by default): a reload opens Kozu again without the password.
    await page.reload();
    await page.getByRole("tab", { name: "Notes" }).waitFor({ timeout: 30_000 });
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByRole("tab", { name: "Scan with phone" }).waitFor();
    await page.reload();
    await page.getByRole("tab", { name: "Scan with phone" }).waitFor();
    expect(errors).toEqual([]);
    await page.close();
    await call("/api/v1/delete", { vaultId: vid });
  }, 180_000);
});

/** Wait until a locator (e.g. the alert) shows this text. */
async function seeText(loc: any, text: string, timeout = 10_000) {
  await loc.filter({ hasText: text }).first().waitFor({ timeout });
}
