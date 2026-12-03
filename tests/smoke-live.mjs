// Quick check of a deployed Kosh (creates a throwaway vault in the browser only; nothing is synced).
import { chromium } from "playwright";
const url = process.argv[2];
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: "dark" });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(url);
await page.getByText("Set Up Kosh").click();
await page.getByPlaceholder("Master password").fill("smoke test password 1");
await page.getByPlaceholder("Type it again").fill("smoke test password 1");
await page.getByText("Create My Vault").click();
await page.getByText("Save your recovery key").waitFor({ timeout: 30000 });
await page.getByText("I have saved it somewhere safe").click();
await page.locator(".k-navbar").getByRole("link", { name: "Done" }).last().click();
await page.getByText("Net worth").first().waitFor();
for (const t of ["Wallet", "Money", "Notes", "Ask"]) {
  await page.getByRole("link", { name: t, exact: true }).click();
  await page.waitForTimeout(800);
}
const sw = await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()));
console.log(errors.length ? "ERRORS: " + errors.join(" | ") : "OK: all tabs load, no errors", "| service worker:", sw);
await browser.close();
