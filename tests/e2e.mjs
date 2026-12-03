// Full end-to-end check of Kosh in phone-sized browsers. Needs the app served with its sync API:
//   npm run build && npx wrangler d1 execute kosh --local --file=worker/schema.sql -y && npx wrangler dev --port 8787
//   node tests/e2e.mjs [http://127.0.0.1:8787] [screenshot-dir]
// PW_CHANNEL=msedge uses installed Edge (default: Playwright's Chromium).
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const URL_ = process.argv[2] || "http://127.0.0.1:8787";
const OUT = process.argv[3] || "test-results";
fs.mkdirSync(OUT, { recursive: true });
const PW = "Correct horse battery 7";
const PW2 = "Second strong password 9";
const PW3 = "Third password after recovery";

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
const results = [];
const errors = [];
const check = (name, ok, extra = "") => {
  results.push({ name, ok: !!ok, extra });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  (" + extra + ")" : ""}`);
};

async function device(name, { scheme = "dark" } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    colorScheme: scheme,
    acceptDownloads: true,
    permissions: ["clipboard-read", "clipboard-write"],
  });
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`[${name}] ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`[${name}] ${m.text()}`));
  page.shot = (n) => page.screenshot({ path: path.join(OUT, `${name}-${n}.png`) });
  return { ctx, page };
}
const wait = (p, ms) => p.waitForTimeout(ms);
const tab = (p, n) => p.getByRole("link", { name: n, exact: true }).click();
// The open sheet is the Konsta popup whose navbar shows this title.
const sheet = (p, title) => p.locator(".k-popup").filter({ has: p.locator(".k-navbar", { hasText: title }) }).last();
const done = async (p, title, label = "Done") => {
  await sheet(p, title).locator(".k-navbar").getByRole("link", { name: label, exact: true }).click();
  await wait(p, 600);
};
const bodyText = async (p) => (await p.locator("body").innerText()).replace(/(EXPIRING SOON|COMING UP|PINNED NOTES|PINNED|NOTES|RECENT|DETAILS)/g, (m) => m[0] + m.slice(1).toLowerCase());
const toastHas = async (p, text) => p.getByText(text).first().isVisible().catch(() => false);

async function section(name, fn) {
  try {
    await fn();
  } catch (e) {
    check(`${name}: finished without error`, false, e.message.split("\n").slice(0, 3).join(" ").slice(0, 300));
    await a?.screenshot({ path: path.join(OUT, `FAIL-${name.replace(/\W+/g, "-")}.png`) }).catch(() => {});
  }
}

// ---------------- Device A: set up and use everything ----------------
const A = await device("A");
const a = A.page;
let recoveryCode = "";

await section("Onboarding", async () => {
  await a.goto(URL_);
  await a.getByText("Set Up Kosh").waitFor();
  await a.shot("01-welcome");
  await a.getByText("Set Up Kosh").click();
  await a.getByPlaceholder("Master password").fill("short");
  await a.getByPlaceholder("Type it again").fill("short");
  check("Short password cannot create a vault", await a.getByText("Create My Vault").isDisabled());
  await a.getByPlaceholder("Master password").fill(PW);
  await a.getByPlaceholder("Type it again").fill(PW + "x");
  check("Mismatched passwords are flagged", await a.getByText("The two passwords are different.").isVisible());
  await a.getByPlaceholder("Type it again").fill(PW);
  await a.getByText("Create My Vault").click();
  await a.getByText("Save your recovery key").waitFor({ timeout: 30000 });
  await wait(a, 400);
  await a.shot("02-recovery");
  recoveryCode = (await a.locator(".font-mono").first().innerText()).trim();
  check("Recovery key shown (8 groups of 5)", /^([0-9A-Z]{5}-){7}[0-9A-Z]{5}$/.test(recoveryCode), recoveryCode.slice(0, 11) + "…");
  await done(a, "Recovery Key");
  check("Done is blocked until the key is saved", await a.getByText("Save your recovery key").isVisible());
  await a.getByText("I have saved it somewhere safe").click();
  await done(a, "Recovery Key");
  check("Vault opens on Home after setup", await a.getByText("Net worth").first().isVisible());
  await a.shot("03-home-empty");
});

await section("Ask: quick entries and notes", async () => {
  await tab(a, "Ask");
  await wait(a, 500);
  const box = a.getByPlaceholder("450 petrol from HDFC, or ask anything");
  const say = async (t) => {
    await box.fill(t);
    await box.press("Enter");
    await wait(a, 350);
  };
  await say("450 petrol from cash");
  check("Quick entry understood as Fuel spend", (await bodyText(a)).includes("Fuel") && (await bodyText(a)).includes("₹450"));
  await a.getByText("Save Entry").last().click();
  await wait(a, 300);
  await say("got 52000 salary in main bank");
  check("Salary understood as income", (await bodyText(a)).includes("₹52,000"));
  await a.getByText("Save Entry").last().click();
  await wait(a, 300);
  await say("note: renew bike insurance");
  check("note: creates a note", (await bodyText(a)).includes("Saved to your notes."));
  await say("todo pay electricity bill");
  check("todo creates a task", (await bodyText(a)).includes("Added to your notes as a task."));
  await say("How much did I spend this month?");
  check("Questions with AI off explain how to turn it on", (await bodyText(a)).includes("AI is off"));
  await a.shot("04-ask");
});

await section("Money: entries", async () => {
  await tab(a, "Money");
  await wait(a, 600);
  const bt = await bodyText(a);
  check("Overview shows month income", bt.includes("₹52,000"));
  check("Cash below zero is not shown as debt", bt.includes("Cards and loans") && !bt.includes("−₹450\nOthers"));
  await a.shot("05-money-overview");
  await a.getByLabel("Add entry").click();
  await wait(a, 500);
  const s = sheet(a, "New Entry");
  await s.getByPlaceholder("0").first().fill("1200");
  await s.getByRole("button", { name: "Food" }).click();
  await s.getByPlaceholder("What was it for?").fill("Dinner with family");
  await a.shot("06-entry-form");
  await done(a, "New Entry");
  await a.getByText("Entries", { exact: true }).click();
  await wait(a, 400);
  check("New entry listed", await a.getByText("Dinner with family").isVisible());
  await a.getByText("Dinner with family").click();
  await wait(a, 500);
  await sheet(a, "Edit Entry").getByPlaceholder("0").first().fill("1300");
  await done(a, "Edit Entry");
  check("Edited amount shows", (await bodyText(a)).includes("₹1,300"));
  await a.getByText("Dinner with family").click();
  await wait(a, 500);
  await sheet(a, "Edit Entry").getByText("Delete Entry").click();
  await sheet(a, "Edit Entry").getByText("Delete Entry").last().click();
  await wait(a, 600);
  check("Deleted entry is gone", !(await a.getByText("Dinner with family").isVisible().catch(() => false)));
  await a.getByPlaceholder("Search entries").fill("petrol");
  await wait(a, 300);
  check("Search finds the petrol entry", (await bodyText(a)).includes("₹450"));
  await a.getByPlaceholder("Search entries").fill("");
  await a.getByText("Received", { exact: true }).click();
  await wait(a, 300);
  const rt = await bodyText(a);
  check("Received filter shows only income", rt.includes("₹52,000") && !rt.includes("₹450"));
  await a.getByText("All", { exact: true }).click();
  const [dl] = await Promise.all([a.waitForEvent("download"), a.getByText("Export as CSV").click()]);
  const csv = fs.readFileSync(await dl.path(), "utf8");
  check("CSV export has the entries", csv.startsWith('"Date","Type"') && csv.includes("52000"));
});

await section("Money: accounts and people", async () => {
  await a.getByText("Accounts", { exact: true }).click();
  await wait(a, 400);
  await a.getByText("Add Account or Person").click();
  await wait(a, 500);
  const s = sheet(a, "New Account");
  await s.getByRole("button", { name: "Person" }).click();
  await s.getByPlaceholder("Rahul").fill("Rahul");
  await done(a, "New Account");
  await a.getByText("Add Account or Person").click();
  await wait(a, 500);
  const s2 = sheet(a, "New Account");
  await s2.getByRole("button", { name: "Credit card" }).click();
  await s2.getByPlaceholder("HDFC Savings").fill("HDFC Credit Card");
  await done(a, "New Account");
  // Lend 2000 to Rahul from cash; spend 3000 on the credit card.
  for (const [kind, amount, from, to] of [["Moved", "2000", "Cash in hand", "Rahul"], ["Spent", "3000", "HDFC Credit Card", null]]) {
    await a.getByLabel("Add entry").click();
    await wait(a, 500);
    const e = sheet(a, "New Entry");
    await e.getByText(kind, { exact: true }).click();
    await e.getByPlaceholder("0").first().fill(amount);
    const selects = e.locator("select");
    await selects.nth(0).selectOption({ label: from });
    if (to) await selects.nth(1).selectOption({ label: to });
    else await e.getByRole("button", { name: "Shopping" }).click();
    await done(a, "New Entry");
  }
  await a.getByText("Accounts", { exact: true }).click();
  await wait(a, 400);
  const at = await bodyText(a);
  check("Person account shows they owe you", at.includes("Rahul") && at.includes("Owes you") && at.includes("₹2,000"));
  check("Credit card shows money owed", at.includes("−₹3,000"));
  await a.shot("07-accounts");
  await a.getByText("Overview", { exact: true }).click();
  await wait(a, 900);
  const ot = await bodyText(a);
  check("Overview: others owe ₹2,000, cards and loans ₹3,000", ot.includes("₹2,000") && ot.includes("₹3,000"));
  check("Money flow chart is drawn", (await a.locator(".recharts-sankey-link, .recharts-sankey-links path, path.recharts-sankey-link").count()) > 0 || (await a.locator(".recharts-surface").count()) > 0);
  await a.shot("08-money-flow");
});

await section("Wallet", async () => {
  await tab(a, "Wallet");
  await wait(a, 500);
  const add = async (type, fill, extra) => {
    await a.getByLabel("Add card").click();
    await wait(a, 500);
    await sheet(a, "Add to Wallet").getByText(type, { exact: true }).click();
    await wait(a, 600);
    const s = sheet(a, type);
    const inputs = s.locator(".group-card").first().locator("input");
    for (const [i, v] of fill) await inputs.nth(i).fill(v);
    if (extra) await extra(s);
    await done(a, type);
  };
  // Bank card: first a mistyped number.
  await a.getByLabel("Add card").click();
  await wait(a, 500);
  await sheet(a, "Add to Wallet").getByText("Bank Card", { exact: true }).click();
  await wait(a, 500);
  const bank = sheet(a, "Bank Card");
  const bi = bank.locator(".group-card").first().locator("input");
  await bi.nth(1).fill("4111111111111112");
  check("Mistyped card number warning", await bank.getByText("This card number looks mistyped.").isVisible());
  await bi.nth(0).fill("HDFC Bank");
  await bi.nth(1).fill("4111111111111111");
  check("Network detected", await bank.getByText("VISA card").isVisible());
  await bi.nth(2).fill("RAVI KUMAR");
  await bi.nth(3).fill("08/29");
  await bi.nth(4).fill("123");
  await bank.locator("select").first().selectOption("Credit");
  await a.shot("09-card-form");
  await done(a, "Bank Card");

  await add("Aadhaar", [[0, "123412341234"], [1, "Ravi Kumar"]]);
  const soon = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10);
  await add("Driving Licence", [[0, "GJ01 20200012345"], [1, "Ravi Kumar"], [5, soon]]);
  await add("Loyalty / Store", [[0, "DMart"], [1, "998877665544"]], async (s) => {
    await s.locator("select").last().selectOption("code_128");
    await s.locator(".group-card").nth(1).locator("input").last().fill("998877665544");
  });
  await wait(a, 600);
  check("Four cards in the stack", (await a.locator(".wcard").count()) >= 4, String(await a.locator(".wcard").count()));
  check("Expiring Soon lists the licence", (await bodyText(a)).toLowerCase().includes("expiring soon") && /\d+ days/.test(await bodyText(a)));
  await a.shot("10-wallet");

  // Detail: masked by default, reveal, copy, secret toggle.
  await a.locator(".wcard", { hasText: "HDFC Bank" }).first().click({ position: { x: 120, y: 24 } });
  await wait(a, 900);
  await a.shot("11-card-detail");
  const dt = await bodyText(a);
  check("Card number masked on the card face", dt.includes("•••• 1111"));
  check("CVV hidden until asked", dt.includes("••••••"));
  await a.getByLabel("Show CVV").click();
  check("CVV can be revealed", (await bodyText(a)).includes("123"));
  await a.getByLabel("Copy Card number").click();
  const clip = await a.evaluate(() => navigator.clipboard.readText());
  check("Card number copied", clip === "4111111111111111");
  await a.getByLabel("Show numbers").click();
  check("Eye reveals full number", (await bodyText(a)).includes("4111 1111 1111 1111"));
  // Edit.
  await a.getByLabel("Edit card").click();
  await wait(a, 600);
  await sheet(a, "Edit Card").locator(".group-card").first().locator("input").first().fill("HDFC Bank Regalia");
  await done(a, "Edit Card");
  check("Edit saved", (await bodyText(a)).includes("HDFC Bank Regalia"));
  await a.getByText("Done", { exact: true }).first().click();
  await wait(a, 500);
  // Barcode.
  await a.locator(".wcard", { hasText: "DMart" }).first().click({ position: { x: 120, y: 24 } });
  await wait(a, 800);
  await a.getByText("Show Code").click();
  await wait(a, 600);
  check("Barcode drawn", (await a.locator("svg rect, svg path").count()) > 10);
  await a.shot("12-barcode");
  await a.mouse.click(195, 100);
  await wait(a, 400);
  // Delete with confirmation.
  await a.getByText("Delete Card").click();
  await a.getByRole("button", { name: "Delete", exact: true }).click();
  await wait(a, 800);
  check("Card deleted after confirming", !(await bodyText(a)).includes("DMart"));
  await tab(a, "Wallet");
  await a.getByText("IDs", { exact: true }).click();
  await wait(a, 400);
  check("IDs filter shows only IDs", (await a.locator(".wcard").count()) === 2, String(await a.locator(".wcard").count()));
  await a.getByText("All", { exact: true }).click();
});

await section("Notes", async () => {
  await tab(a, "Notes");
  await wait(a, 600);
  check("Notes from Ask are listed", await a.getByText("renew bike insurance").first().waitFor({ timeout: 8000 }).then(() => true).catch(() => false));
  await a.getByLabel("New note").click();
  await wait(a, 600);
  await a.getByPlaceholder("Title").fill("Groceries");
  await a.locator(".ProseMirror").click();
  await a.getByLabel("Checklist").click();
  await a.keyboard.type("Milk");
  await a.keyboard.press("Enter");
  await a.keyboard.type("Rice");
  await a.locator('.ProseMirror input[type="checkbox"]').first().check();
  await a.getByLabel("Pin").click();
  await a.shot("13-note-editor");
  await a.getByText("Done", { exact: true }).first().click();
  await wait(a, 700);
  const nt = await bodyText(a);
  check("Note saved and pinned", nt.includes("Pinned") && nt.includes("Groceries"));
  check("Checklist progress shown", nt.includes("1/2"));
  await a.getByPlaceholder("Search notes").fill("bike");
  await wait(a, 300);
  check("Note search", (await bodyText(a)).includes("renew bike insurance") && !(await bodyText(a)).includes("Groceries"));
  await a.getByPlaceholder("Search notes").fill("");
  await a.getByText("renew bike insurance").first().click();
  await wait(a, 600);
  await a.getByLabel("Delete note").click();
  await a.getByText("Delete?").click();
  await wait(a, 700);
  check("Note deleted", !(await bodyText(a)).includes("renew bike insurance"));
  await a.shot("14-notes");
});

await section("Home", async () => {
  await tab(a, "Home");
  await wait(a, 600);
  const ht = await bodyText(a);
  check("Home: coming up shows the licence", ht.toLowerCase().includes("coming up") && ht.includes("Driving Licence"));
  check("Home: pinned note", ht.includes("Groceries"));
  await a.shot("15-home");
  await a.getByPlaceholder("Search cards, notes, money").fill("groc");
  await wait(a, 300);
  check("Global search finds the note", (await bodyText(a)).includes("Groceries"));
  await a.getByPlaceholder("Search cards, notes, money").fill("aadhaar");
  await wait(a, 300);
  check("Global search finds the card", (await bodyText(a)).includes("Aadhaar"));
  await a.getByPlaceholder("Search cards, notes, money").fill("");
  await a.getByLabel("Hide amounts").click();
  check("Privacy mode hides amounts", (await bodyText(a)).includes("₹ ••••"));
  await a.getByLabel("Show amounts").click();
  await a.getByRole("button", { name: "Received" }).click();
  await wait(a, 500);
  check("Quick action opens a Received entry", await sheet(a, "New Entry").getByText("Into").isVisible());
  await sheet(a, "New Entry").locator(".k-navbar").getByRole("link", { name: "Cancel" }).click();
  await wait(a, 500);
});

await section("Data at rest is encrypted", async () => {
  const dump = await a.evaluate(
    () =>
      new Promise((res) => {
        const r = indexedDB.open("kosh");
        r.onsuccess = () => {
          const tx = r.result.transaction(["records", "meta"]);
          const all = [];
          tx.objectStore("records").getAll().onsuccess = (e) => all.push(...e.target.result);
          tx.objectStore("meta").getAll().onsuccess = (e) => all.push(...e.target.result);
          tx.oncomplete = () => res(JSON.stringify(all));
        };
      }),
  );
  const leaks = ["4111111111111111", "HDFC", "Abrar", "Groceries", "Rahul", "petrol", "123412341234"].filter((w) => dump.includes(w));
  check("No readable personal data in the browser database", leaks.length === 0, leaks.join(", ") || `${dump.length} bytes checked`);
});

await section("Lock, wrong password, unlock", async () => {
  await tab(a, "Home");
  await a.getByLabel("Settings").click();
  await wait(a, 900);
  await a.shot("16-settings");
  await a.getByText("Lock now").click();
  await wait(a, 600);
  check("Lock now shows the lock screen", await a.getByText("Kosh is locked").isVisible());
  await a.getByPlaceholder("Master password").fill("wrong password");
  await a.getByText("Unlock", { exact: true }).click();
  const refused = await a.getByText("Wrong master password").first().waitFor({ timeout: 20000 }).then(() => true).catch(() => false);
  check("Wrong password refused", refused && (await a.getByText("Kosh is locked").isVisible()));
  await a.getByPlaceholder("Master password").fill(PW);
  await a.getByText("Unlock", { exact: true }).click();
  await a.getByText("Net worth").first().waitFor({ timeout: 20000 });
  check("Right password unlocks with data intact", (await bodyText(a)).includes("Groceries"));
  await a.reload();
  await a.getByText("Kosh is locked").waitFor();
  check("Reload locks the vault", true);
  await a.getByPlaceholder("Master password").fill(PW);
  await a.getByPlaceholder("Master password").press("Enter");
  await a.getByText("Net worth").first().waitFor({ timeout: 20000 });
});

await section("Change password and recovery key", async () => {
  await a.getByLabel("Settings").click();
  await wait(a, 900);
  await a.getByText("Change master password").click();
  await wait(a, 500);
  const s = sheet(a, "Change Password");
  const pw = s.locator('input[type="password"]');
  await pw.nth(0).fill(PW);
  await pw.nth(1).fill(PW2);
  await pw.nth(2).fill(PW2);
  await done(a, "Change Password", "Continue");
  check("Password changed", await a.getByText("Password changed").first().waitFor({ timeout: 20000 }).then(() => true).catch(() => false));
  await a.getByText("Make a new recovery key").click();
  await wait(a, 500);
  await sheet(a, "New Recovery Key").locator('input[type="password"]').fill(PW2);
  await done(a, "New Recovery Key", "Continue");
  await a.getByText("Save your recovery key").last().waitFor({ timeout: 20000 });
  const newCode = (await sheet(a, "Recovery Key").locator(".font-mono").first().innerText()).trim();
  check("New recovery key differs from the first", newCode !== recoveryCode && newCode.length === 47);
  recoveryCode = newCode;
  await sheet(a, "Recovery Key").getByText("I have saved it somewhere safe").click();
  await done(a, "Recovery Key");
  await a.getByText("Lock now").click();
  await wait(a, 600);
  await a.getByPlaceholder("Master password").fill(PW);
  await a.getByText("Unlock", { exact: true }).click();
  await wait(a, 2500);
  check("Old password no longer works", await a.getByText("Kosh is locked").isVisible());
  await a.getByText("Forgot password? Use recovery key").click();
  await a.locator("textarea").fill(recoveryCode.toLowerCase());
  await a.getByPlaceholder("New master password (10+ characters)").fill(PW3);
  await a.getByText("Unlock and Set Password").click();
  await a.getByText("Net worth").first().waitFor({ timeout: 30000 });
  check("Recovery key opens the vault and sets a new password", (await bodyText(a)).includes("Groceries"));
});

let backupFile = "";
await section("Encrypted backup", async () => {
  await a.getByLabel("Settings").click();
  await wait(a, 900);
  const [dl] = await Promise.all([a.waitForEvent("download"), a.getByText("Save encrypted backup").click()]);
  backupFile = path.join(OUT, "backup.kosh.json");
  await dl.saveAs(backupFile);
  const txt = fs.readFileSync(backupFile, "utf8");
  check("Backup file saved, still encrypted", txt.includes('"app":"kosh"') && !txt.includes("4111111111111111") && !txt.includes("Groceries"));
});

await section("Sync on", async () => {
  await a.getByText("Turn on sync").scrollIntoViewIfNeeded();
  await a.getByPlaceholder("https://kosh.example.com").fill(URL_);
  await a.getByText("Turn on sync").click();
  await a.getByText("Last sync").waitFor({ timeout: 20000 });
  check("Sync turned on", await a.getByText("Sync now").isVisible());
  await a.getByText("Link another device").click();
  await wait(a, 500);
  await a.shot("17-sync");
});
const link = await a.locator(".font-mono.text-\\[12px\\]").innerText().catch(() => "");
check("Link code shown", link.startsWith("kosh:"), link.slice(0, 40));
await a.getByRole("link", { name: "Done" }).first().click().catch(() => {});

// ---------------- Device B: restore from backup ----------------
await section("Restore backup on a new device", async () => {
  const B = await device("B");
  const b = B.page;
  await b.goto(URL_);
  await b.getByText("I Use Kosh on Another Device").click();
  const [chooser] = await Promise.all([b.waitForEvent("filechooser"), b.getByText("Or restore from a backup file").click()]);
  await chooser.setFiles(backupFile);
  await b.getByText("Kosh is locked").waitFor({ timeout: 15000 });
  await b.getByPlaceholder("Master password").fill(PW3);
  await b.getByPlaceholder("Master password").press("Enter");
  await b.getByText("Net worth").first().waitFor({ timeout: 30000 });
  await tab(b, "Wallet");
  await wait(b, 700);
  check("Backup restored cards on device B", (await b.locator(".wcard").count()) === 3);
  await B.ctx.close();
});

// ---------------- Device C: join through sync ----------------
await section("Second device through sync", async () => {
  const C = await device("C", { scheme: "light" });
  const c = C.page;
  await c.goto(URL_);
  await c.getByText("I Use Kosh on Another Device").click();
  await c.locator("textarea").fill(link);
  await c.getByText("Continue").click();
  await c.getByText("Kosh is locked").waitFor({ timeout: 15000 });
  await c.getByPlaceholder("Master password").fill(PW3);
  await c.getByPlaceholder("Master password").press("Enter");
  await c.getByText("Net worth").first().waitFor({ timeout: 30000 });
  await wait(c, 4000);
  await tab(c, "Wallet");
  await wait(c, 800);
  check("Synced cards arrive on device C", (await c.locator(".wcard").count()) === 3, String(await c.locator(".wcard").count()));
  await c.shot("01-wallet-light");
  await tab(c, "Money");
  await wait(c, 900);
  await c.shot("02-money-light");
  await tab(c, "Home");
  await wait(c, 600);
  await c.shot("03-home-light");
  // New note on C, then sync it to A.
  await tab(c, "Ask");
  const box = c.getByPlaceholder("450 petrol from HDFC, or ask anything");
  await box.fill("note: written on device C");
  await box.press("Enter");
  await wait(c, 5500);
  await a.getByText("Sync now").click().catch(async () => {
    await a.getByLabel("Settings").click();
    await a.getByText("Sync now").click();
  });
  await wait(a, 2500);
  await a.locator(".k-navbar").getByRole("link", { name: "Done" }).first().click().catch(() => {});
  await tab(a, "Notes");
  await wait(a, 800);
  check("Note made on device C reaches device A", (await bodyText(a)).includes("written on device C"));
  await C.ctx.close();
});

await section("Server stores only ciphertext", async () => {
  const dir = ".wrangler/state/v3/d1";
  const files = fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith(".sqlite")) : [];
  let leaks = [];
  for (const f of files) {
    const buf = fs.readFileSync(path.join(dir, f)).toString("latin1");
    leaks.push(...["4111111111111111", "HDFC", "Groceries", "Rahul", "written on device C"].filter((w) => buf.includes(w)));
  }
  check("Sync database has no readable personal data", files.length > 0 && leaks.length === 0, files.length ? leaks.join(", ") || "clean" : "no local D1 file found");
});

// ---------------- Fingerprint unlock with a virtual authenticator ----------------
await section("Fingerprint unlock (passkey PRF)", async () => {
  const cdp = await A.ctx.newCDPSession(a);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true, automaticPresenceSimulation: true },
  });
  await a.reload();
  await a.getByPlaceholder("Master password").fill(PW3);
  await a.getByPlaceholder("Master password").press("Enter");
  await a.getByText("Net worth").first().waitFor({ timeout: 30000 });
  await a.getByLabel("Settings").click();
  await wait(a, 900);
  const toggle = a.locator(".k-toggle, label:has(input[type=checkbox])").first();
  await a.getByText("Fingerprint unlock").click().catch(() => {});
  if (!(await sheet(a, "Fingerprint Unlock").isVisible().catch(() => false))) await toggle.click();
  await wait(a, 500);
  await sheet(a, "Fingerprint Unlock").locator('input[type="password"]').fill(PW3);
  await done(a, "Fingerprint Unlock", "Continue");
  const bioOn = await a.getByText("Fingerprint unlock is on").first().waitFor({ timeout: 20000 }).then(() => true).catch(() => false);
  await a.shot("19-fingerprint");
  check("Fingerprint unlock turned on", bioOn, bioOn ? "" : (await bodyText(a)).slice(0, 200).replace(/\s+/g, " "));
  await a.getByText("Lock now").click();
  await a.getByText("Net worth").first().waitFor({ timeout: 15000 }).catch(() => {});
  check("Lock screen unlocks with the fingerprint passkey", await a.getByText("Net worth").first().isVisible());
});

// ---------------- Works offline (installed app) ----------------
await section("Offline", async () => {
  await a.reload();
  await wait(a, 1500);
  await A.ctx.setOffline(true);
  await a.reload();
  // With fingerprint unlock on, the passkey opens the vault by itself; otherwise type the password.
  const state = await Promise.race([
    a.getByText("Kosh is locked").waitFor({ timeout: 15000 }).then(() => "locked"),
    a.getByText("Net worth").first().waitFor({ timeout: 15000 }).then(() => "open"),
  ]).catch(() => "none");
  check("App opens with no internet (service worker)", state !== "none");
  if (state === "locked") {
    await a.getByPlaceholder("Master password").fill(PW3, { timeout: 3000 }).catch(() => {});
    await a.getByPlaceholder("Master password").press("Enter", { timeout: 3000 }).catch(() => {});
  }
  const open = await a.getByText("Net worth").first().waitFor({ timeout: 30000 }).then(() => true).catch(() => false);
  check("Vault unlocks offline", open);
  await A.ctx.setOffline(false);
});

await section("Phone sizes", async () => {
  for (const [w, h] of [[320, 640], [430, 932]]) {
    await a.setViewportSize({ width: w, height: h });
    for (const t of ["Home", "Wallet", "Money", "Notes"]) {
      await tab(a, t);
      await wait(a, 400);
      const overflow = await a.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      if (overflow) check(`No sideways scroll on ${t} at ${w}px`, false);
    }
    await a.shot(`18-size-${w}`);
  }
  check("Layouts fit 320px and 430px wide phones", !results.some((r) => r.name.startsWith("No sideways") && !r.ok));
});

check("No JavaScript errors during the run", errors.length === 0, errors.slice(0, 5).join(" | "));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ results, errors }, null, 2));
await browser.close();
process.exit(failed.length ? 1 : 0);
