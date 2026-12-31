<p align="center">
  <img src="app/assets/icon.png" width="112" alt="Kozu logo: a gold coin split in two by a Z">
</p>

<h1 align="center">Kozu</h1>

<p align="center">
  <b>Private money diary, khata book, password manager, card wallet and notes for Android. Encrypted on your phone, open source, no ads.</b>
</p>

<p align="center">
  <a href="https://github.com/AbraraliS/kozu/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/AbraraliS/kozu?label=download&color=D9A945"></a>
  <a href="LICENSE"><img alt="Licence" src="https://img.shields.io/github/license/AbraraliS/kozu?label=licence&color=121116"></a>
  <a href="https://github.com/AbraraliS/kozu/actions/workflows/android.yml"><img alt="Android build" src="https://img.shields.io/github/actions/workflow/status/AbraraliS/kozu/android.yml?branch=main&label=build"></a>
  <img alt="Android 13+" src="https://img.shields.io/badge/Android-13%2B-3DDC84">
  <img alt="Built with Expo and React Native" src="https://img.shields.io/badge/Expo%20SDK%2058-React%20Native-000">
</p>

**Kozu** is an open-source Android app that keeps your money, passwords, cards, IDs and notes in one
encrypted place on your own phone. You write or say your day the way you would in a notebook
("salary 50,000 in bank, petrol 500 cash, Rahul ko 2000 udhar diye") and Kozu books each line into the
right khata page: cash, bank, UPI, cards, and the people whose money you hold or who owe you. It works
offline, understands English, Hindi, Gujarati and Hinglish, and its optional AI ("Kozu AI") runs on a
server you control.

It is one app in place of several: an expense tracker, a khata (ledger) book, a password manager, a
card and ID wallet, and a notes app.

**Website:** [abraralis.github.io/kozu](https://abraralis.github.io/kozu/) · [Guide](https://abraralis.github.io/kozu/guide/) ·
[Download page](https://abraralis.github.io/kozu/download/) · [Try the playground](https://abraralis.github.io/kozu/playground/) ·
[Case study on criza.dev](https://criza.dev/portfolio/kozu)

## Screenshots

Real screens from Kozu 1.25.0 with made-up demo data.

<p align="center">
  <img src="site/public/assets/screens/kozu-screen-1.webp" width="190" alt="Kozu Today screen: write your day in plain words, with money split across cash, bank and UPI (demo data)">
  <img src="site/public/assets/screens/kozu-screen-2.webp" width="190" alt="Kozu khata book: a page for every place money sits and every person (demo data)">
  <img src="site/public/assets/screens/kozu-screen-3.webp" width="190" alt="A person's khata page in Kozu showing who owes whom, with Remind and Settle (demo data)">
  <img src="site/public/assets/screens/kozu-screen-4.webp" width="190" alt="Kozu encrypted card and ID wallet with demo bank cards and a demo PAN card">
</p>
<p align="center">
  <img src="site/public/assets/screens/kozu-screen-5.webp" width="190" alt="Kozu notes and checklists (demo data)">
  <img src="site/public/assets/screens/kozu-screen-6.webp" width="190" alt="Search across Kozu entries, notes and diary days (demo data)">
  <img src="site/public/assets/screens/kozu-screen-7.webp" width="190" alt="Kozu lock screen: encrypted on your phone and works offline">
  <img src="site/public/assets/screens/kozu-screen-8.webp" width="190" alt="Kozu settings: open source, no ads, no analytics, no accounts">
</p>

**Contents:** [Download](#download) · [Features](#features) · [Privacy and security](#privacy-and-security) ·
[Self-hosting](#self-hosting) · [Build from source](#build-from-source) · [Contributing](#contributing) ·
[Licence](#licence-and-name)

## Download

Get the signed APK from **[Releases](https://github.com/AbraraliS/kozu/releases/latest)** and open it on
your phone (Android 13 or newer). Kozu checks this page once a day and offers new versions inside the
app (Settings → Updates). Android installs an update only if it carries the same signature, so a
tampered file cannot replace the app.

## Features

### Money diary and khata book
- Works with any currency.
- Type or speak your day in plain words. Kozu splits it into entries offline; you check them and add
  them with one tap. Unclear lines can go to Kozu AI, and always come back for review.
- Writing your day: a Kozu AI chip chooses AI or the quick reader for each line, long or short. Unsent
  writing is kept (encrypted) if the app closes.
- A page for every place money sits (cash, bank, UPI, card, loan, investment, gold) and every person or
  business, each with a running balance. Every entry is double-entry: moving money or settling with
  someone changes both pages at once.
- Split a bill with people: equal shares (with or without you) or your own amounts. Their shares go on
  their pages as money owed to you; only your share counts as spending.
- Settle all or part of what someone owes, in cash, bank or UPI, with "open since" showing how long it
  has been due.
- Reports: profit and loss, balance sheet (what you have, what you owe, net worth) and a trial balance
  that always matches, for this month, last month, the financial year or all time. Share any as a PDF.
- Changes: every entry added, edited (with the old amount) and deleted, and each entry shows its own
  edit history.
- Your own categories for Spent and Got (name, icon, words that mean it): the offline reader and Kozu AI use
  them, and when nothing fits, Kozu AI names a new one by itself.
- Search everything from the top of any tab: pages with their balances, entries (by name, note, category or
  amount), wallet items (names only, never numbers), notes and investments.
- "In hand": how much money you have right now, and whose it is.
- Day opening and closing balances, and a cash count by notes (₹500 × 3 …) that shows the difference.
- Bank and UPI SMS are read on the phone and wait in an inbox for one tap. Formats of the common Indian banks,
  cards, UPI apps and wallets are covered by tests; OTPs, offers, failed and future payments are skipped.
- Budget like Actual Budget: monthly targets per category, money left to plan, carry unspent to next month,
  cover overspending from other categories in one tap, fill targets from the last 3 months, pace bars.
- Rules: "Swiggy, Zomato → Food" sorts typed, spoken, AI-read and bank-SMS entries by themselves.
- Hold a place on Today to hide it there or leave it out of the total; hold and move to reorder.
- Scan a bill or pick a payment screenshot (Google Pay, PhonePe, Paytm): amount, person and date are filled in.
- Month view: in, out, kept, where it went. Tap the month to jump to any month.
- Today: swipe the week strip for earlier weeks; tap the date to pick any day from a calendar.

### Password manager
- Logins, net-banking sets (password, transaction password, login PIN, T-PIN, profile password),
  secret keys and recovery phrases, in groups you make (for example "SBI").
- Old values are kept when you change a password, so a mistake can be undone.
- Strength meter and a checkup for weak, reused and old passwords. Search across everything.
- Import from Google Password Manager, Chrome, Bitwarden, 1Password and Firefox CSV. There is no plain
  export: passwords leave Kozu only by autofill or copy, after a fingerprint, face or PIN check. Copied
  passwords are hidden from keyboard clipboard previews and clear after 45 seconds.
- Autofill in apps and browsers, like Google and Bitwarden: Kozu suggests the saved login, makes a strong
  password on sign-up pages and offers to save new logins. Look-alike apps get a warning first.

### Card and ID wallet
- One Scan button reads bank cards, Aadhaar (including the secure QR), PAN, driving licence, passport
  (MRZ), voter ID, RC and bank accounts. Cards are shot inside a card-shaped frame and cropped to it, so
  nothing is cut off. Tap a contactless bank card on the phone (NFC) to fill it in.
- Card bills: open or share your bank's PDF statement (HDFC, ICICI, Axis and IDFC FIRST show every spend), or let bank
  SMS bring the total and the last day to pay. Or connect one or more Gmail accounts (off by default, read on your phone,
  only mail the bank signed). Pay through your own UPI app, and see what is left. Based on CardDocket (MIT).
- Loyalty cards, tickets, insurance and warranties with photos and barcodes shown full-screen. Expiry list.

### Diary
- One page per day: your own words, timed moments, an optional mood, and the day in Kozu (money, cash counts,
  notes, wallet adds) worked out from your records. Swipe between days; a month calendar and search across
  every day (by words, mood, or a person or place).
- Words from Home that are not money become a moment on that day ("kal ..." goes to yesterday). Hold send for
  "Diary only". Kozu AI can draft "Write my day" for you to keep or discard. Optional evening reminder.

### Notes with AI
- Blocks like AFFiNE and Notion: headings (three sizes), checklists, bullets, numbered lists, quotes, callouts,
  toggles, code, dividers, tables and photos. Type / for the block menu, [[ to link another note; links and
  "Linked from" show under the note. Indent, find in note, undo and redo, templates (hold New note).
- Colours, labels, pins and search.
- Kozu AI can proofread, rewrite (clear, friendly, professional), shorten, expand, format, turn text into
  a table, points or a to-do list, summarise, title, and translate (English, Hindi, Gujarati).

### Also
- Long stories: write a whole week in one go ("on 9/3 put 20k in my bank, on 11/3 ordered a mixer
  for my sister and she sent me 1900") and Kozu splits it by day, opens pages for new banks and people,
  and turns "give me 5k each month" into a monthly reminder.
- Wallet photos: swipe through them, share or save one, and browse every photo in one gallery.
- Bank SMS alerts (optional): a notification when a money message arrives, even with Kozu closed; tap to add it.
- Tap a contactless card: number, expiry, bank and debit or credit fill in from the chip.
- First-run welcome: privacy in plain words, each permission asked only when you tap Allow, and a Kozu AI choice.
- Recycle bin: deleted items wait 30 days and can be restored.
- Erase everything, behind a typed confirmation.
- Light and dark themes; liquid-glass tab bar and menus (real blur on Android 12+, a still frosted look
  elsewhere; switch it off in Look & feel); hold the round buttons for quick actions.

## Privacy and security

- Every record is encrypted with **AES-256-GCM** under a random vault key before it touches the
  phone's database. The vault key is wrapped by your password (**Argon2id, 64 MiB**, Bitwarden's
  default) and by a recovery code. After 5 wrong passwords each try waits longer.
- Two-step login with any authenticator app, asked when it matters (a new phone, password changes, every 14
  days), and the password key on the phone is bound to its security chip, so a copied database is useless.
- Seeing, copying, editing or filling a password or card number needs a second check (fingerprint, face or
  the phone's PIN), even while Kozu is open.
- Kozu locks after 5 minutes away and wipes the key from memory (Settings › Lock & password: at once, 1, 5 or 15 minutes). Fingerprint unlock keeps the key in
  the Android Keystore behind biometric authentication, so opening the app again is instant.
- Screenshots and screen recording are blocked, with a switch in Settings › Security for when you need one.
- Passwords, card numbers and ID numbers are never sent to the AI.
- Sync is optional and goes to your own Cloudflare Worker (`worker/`), which stores only ciphertext of the
  money side. Cards, IDs, passwords and their photos never leave the phone except in the encrypted backup.
  More in [SECURITY.md](SECURITY.md).
- No ads, no analytics, no accounts.
- Models come from the provider's own live list, so a retired model is never offered; if one is retired later,
  Kozu moves to the best model still available by itself.
- Kozu AI is your choice: your own [Ollama](https://ollama.com) server (see `docs/AI-SERVER.md`), or a cloud
  provider with your own key (Groq, Gemini, OpenAI, Claude, OpenRouter, Mistral or any OpenAI-compatible
  address). Before text goes to a cloud provider, phone numbers, emails, UPI IDs, PAN, Aadhaar, IFSC, card
  and account numbers are masked on the phone.
- Setting it up: paste a key and Kozu knows the provider (Groq, Gemini "AQ." or "AIza", OpenAI, Claude,
  OpenRouter) and checks it. Models are listed free first, then paid, each marked fast, smart or reads photos.
  Groq is the suggested start: free, fast, and it does not train on what you send.
- Chat answers come formatted for a phone: tables, code and messages to send each have their own Copy button,
  links open, and a story whose AI reading fails keeps the quick reading with a short note instead of an error.

Full details: [Privacy policy](PRIVACY.md). Found a security problem? See [SECURITY.md](SECURITY.md).

## FAQ

**Is Kozu free?** Yes. It is open source under the GNU AGPL 3.0, with no ads and no subscription.

**Does Kozu work offline?** Yes. Entries, the diary parser, scanning and the vault all work without
internet. Only Kozu AI and optional sync need a connection.

**Can Kozu replace Google Password Manager or Bitwarden?** It stores logins, net-banking details,
secret keys and recovery phrases with history, a checkup and CSV import from both, and fills them into
apps and browsers through Android autofill.

**Where is my data stored?** On your phone, encrypted. Nothing leaves it unless you turn on sync to your
own server, which receives only encrypted money records (never cards or passwords), or save an encrypted
backup.

**What if I forget my password?** Use the recovery code shown when you set Kozu up. Without the
password or the recovery code nobody, including the developer, can open the vault. After a reset with the
recovery code Kozu gives you a new one to save (the used one stops working). Settings › Lock & password
makes a new code at any time; an old code cannot be shown again, because only a locked form of it is kept.

**Which languages does it understand?** English, Hindi, Gujarati and mixed Hinglish, typed or spoken.

**Is there an iPhone version?** Not yet. Kozu is Android only.

**Is Kozu on Google Play?** Not yet. Download the signed APK from
[GitHub Releases](https://github.com/AbraraliS/kozu/releases/latest) or the
[download page](https://abraralis.github.io/kozu/download/), which shows each file's SHA-256.

**Is Kozu a khata book app?** Yes. Every person, shop or business gets its own khata page with a running
balance, and every place your money sits (cash, bank, UPI, cards, loans) gets one too. You can split bills,
send a reminder and settle in part or in full.

**Can I keep accounts in Gujarati or Hindi?** Yes. Write or speak entries in Gujarati, Hindi, English or
Hinglish; Kozu's offline reader books them into the right khata without a connection.

## Self-hosting

Kozu works fully offline. Every server is optional; run only the parts you want. Ready-to-deploy code is in
[`deploy/`](deploy/README.md).

- **Sync server:** a small Cloudflare Worker with a D1 database (`worker/`). Free plan, stores only
  ciphertext. One command: `bash deploy/sync/deploy.sh`. Guide: [deploy/sync](deploy/sync/README.md).
  Then in the app: Settings › Sync › your Worker address.
- **AI server:** your own Ollama behind a token, with Docker Compose or a one-script Linux setup.
  Guide: [deploy/ai](deploy/ai/README.md), background in [docs/AI-SERVER.md](docs/AI-SERVER.md). You can
  also skip it and use a cloud provider with your own key.
- **Web app:** days, entries, khata, diary, notes, budget and reports in a browser, end-to-end encrypted. Cards, IDs
  and passwords never reach it. Your own server serves it too: see [web](web/README.md).

## Build from source

You need Node.js 24.

```bash
cd app
npm ci
npm test                 # unit tests: diary parser, money maths, scanners, SMS, crypto, passwords
npx tsc --noEmit         # typecheck
```

Release APKs are built and signed by GitHub Actions (`.github/workflows/android.yml`). To build your own
APK, in your fork or on your computer, follow [docs/BUILDING.md](docs/BUILDING.md). End-to-end tests drive
the app on an emulator with [Maestro](https://maestro.mobile.dev): `maestro test app/.maestro`.

```
app/       the Android app (Expo SDK 58, React Native 0.88, TypeScript)
worker/    the optional sync server (Hono on Cloudflare Workers + D1), stores only ciphertext
site/      the Kozu website (Vite)
deploy/    self-hosting: sync server, AI server, web app
docs/      building from source and the AI server
```

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first and follow the
[Code of Conduct](CODE_OF_CONDUCT.md). Report security problems privately, as [SECURITY.md](SECURITY.md) explains.

## No warranty

Kozu is provided **as is, without warranty of any kind**. Keep your password, recovery code and backups
safe. See the [Terms](TERMS.md) and the [Privacy policy](PRIVACY.md).

## Licence and name

GNU Affero General Public License 3.0 (AGPL-3.0-only). See [LICENSE](LICENSE), [NOTICE](NOTICE) and
[THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md). Anyone may study, change and share Kozu, but whoever ships a
changed version, or runs a changed sync server for others, must publish its full source under the same licence,
so no copy can be taken closed and every fork stays open to audit. This applies to every version of Kozu, past, present and future.

The name "Kozu" and its logo are not covered by the licence: forks must use their own name and icon. Install
Kozu only from [GitHub Releases](https://github.com/AbraraliS/kozu/releases): those APKs are signed with Kozu's
key, and Android refuses updates signed with any other.

Made by AbrarAli S. The name comes from *kosh* (कोश), treasury.
