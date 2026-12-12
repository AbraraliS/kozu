# Kozu: agent context

The owner's personal Android app: a money diary (day page + khata pages for places and people), an
encrypted wallet for cards and IDs, a password manager, and notes, with free AI on the owner's own server.
Open source since 2026-12-04 at github.com/AbraraliS/kozu (public; AGPL-3.0-only for every version, past, present and future (owner 2026-12-08); the name and logo stay the owner's).
Never commit real personal data, even in tests. Releases: tag v<version> -> CI attaches kozu-<version>.apk to a
GitHub Release, which the app's updater (lib/update.ts) reads. Write `release-notes/<version>.md` (full, plain notes) before
tagging; CI publishes it (fallback: commits since the last tag). Versions: minor per feature batch, patch (1.23.1) for small fixes.

- `app/`: Expo SDK 58 / React Native 0.88 (New Architecture), expo-router (routes in `app/src/app`),
  swipeable home tabs (react-native-tab-view + pager-view, `src/app/index.tsx`, screens in
  `src/features/tabs`), Reanimated 4, Gesture Handler swipe rows, Inter fonts, Phosphor icons (MIT, `src/ui/Icon.tsx`). Floating chrome (header buttons, add button, tab bar, Ask) lives in `src/app/index.tsx` above the pages.
- `worker/`: Kozu server (Hono + D1): the sync API and the web app (`web/dist` as Worker assets) in one Worker,
  live at https://k.kozuapp.workers.dev on the owner's personal Cloudflare account (moved 2026-12-12; the old
  kosh.crizatech.workers.dev only forwards there). `WEB_UI=off` serves the API alone. Web login: QR from the phone
  (Settings › Sync › Link a browser, claim secret + QR key, server never sees the key) or link code + password,
  "stay signed in" = rotating HttpOnly cookie + server-sealed key in localStorage (`web_devices`).
  Deploy: `npm run deploy` at the repo root (builds web with KOZU_BASE=/; in Git Bash set MSYS2_ENV_CONV_EXCL=KOZU_BASE).
- The first PWA version was removed 2026-12-04 (git history has it); `app/tests/fixtures/web-k1.json` keeps
  its encryption format so the app proves it can still open that data.

## Rules
- Crypto lives only in `app/src/lib/crypto.ts` (@noble AES-GCM, Argon2id, HKDF). Only ciphertext is
  stored (`lib/db.ts`) or synced. Never put card/ID numbers in an AI prompt (`lib/context.ts`).
- Money logic is pure and tested: `lib/money.ts`, `lib/parse.ts` (Hinglish/Gujarati diary parser),
  `lib/scan.ts` (cards, IDs, Aadhaar QR, screenshots, bills), `lib/sms.ts`.
- Understanding words: `lib/read.ts` is the one entry point (offline parser, then AI). `lib/intent.ts` reads
  balances ("SBI me 20,000 hai"), fixes ("petrol 600 tha, 500 nahi") and removals; `lib/when.ts` reads date words
  (kal, parso, 5 tarikh, somvare). Saving goes through `applyProposals` (hooks.ts), which returns an undo.
  Balance differences are booked with category "Balance fix", left out of income/spending totals.
- Offline first: the parser answers instantly; AI (`lib/ai.ts`, Ollama, model `gemma4:e4b`) is a
  fallback for unclear text and always goes through the review screen.
- Design: Apple HIG feel on Android (skills `apple-hig`, `animate-expo`, `emil-design-eng`). Few
  words on screen, 44 px targets, light and dark, no animation on high-frequency actions.
- SMS is read by our own Expo module `app/modules/kosh-sms` (Kotlin).

## Commands (in `app/`)
- `npm test` (vitest), `npx tsc --noEmit`.
- Build: on GitHub Actions only (`.github/workflows/android.yml`; push builds the signed release APK,
  `workflow_dispatch` with `emulator: true` adds an x86_64 debug APK for Metro). Local native builds
  fail on Windows path length and heat the laptop; the owner asked not to install build tools locally.
- Native modules in `app/modules`: `kosh-sms` (SMS inbox), `kosh-crypto` (Argon2id via BouncyCastle,
  same bytes as @noble, makes unlock fast), `kosh-nfc` (tap a contactless bank card: number, expiry, network via
  EMV-NFC-Paycard-Enrollment, Apache-2.0).
- Security: leaving the app locks the vault at once (key wiped); wrap pickers, scanners and share sheets that
  Kozu opens in `away()` (lib/vault). Deletes go to the recycle bin (`bin` records, 30 days); secrets keep
  their old values (`withHistory`, lib/bin). Password items never reach the AI (`isSecretType`).
- The AI feature is called "Kozu AI" on screen.
- E2E: `maestro test .maestro` on the `kosh` emulator. Run before every release.
- Diary: `lib/diary.ts` (pure, tested), routes `app/diary/index.tsx` (month, search) and `app/diary/[date].tsx`
  (day page). Home words that are not money become moments (`saveMoment` in hooks.ts). The record keeps `text`
  as a plain copy so older versions and the web app still show the day.
- SMS: `lib/sms.ts` reads bank/UPI messages, tested against made-up samples in `tests/fixtures/sms-in.ts`. The code
  pattern `OTP_RE` lives in `lib/redact.ts` and must match `SmsAlertReceiver.kt` (a test checks). `dropCodes` runs on
  every AI request.
- Glass: `ui/Glass.tsx`, only on floating surfaces (tab bar with live blur via `BlurTargetView` per page, menus,
  plus menu). Never inside a scrolling list. Settings › Look & feel can turn it off.
- Notes editor (`app/note/[id].tsx`) renders every block kind of `lib/notes.ts`, slash menu, [[links]], backlinks,
  find, undo/redo and templates (`?tpl=`).
- Budget helpers (Actual Budget-style) in `lib/money.ts`: `budgetLeft`, `leftToPlan`, `averageSpend`,
  `coverOverspending`, `budgetPace`; rules in `lib/rules.ts` with a screen in Settings › Money › Rules.
- Ported from Actual Budget (MIT, written fresh) in `lib/actual.ts` (tested): `moveBudget`, #tags (`tagTotals`),
  `distributeRemainder`, bank statement CSV import (`parseCsv`, `guessCsvMap`, `statementRows`, `duplicateLines`;
  screen `app/import-statement.tsx` feeds the review screen), khata `openItems`/`agingBuckets`/`simpleInterest`.
- Note shares v2 (`lib/share.ts`, shared with the web): public `/s/<id>#k=<key>` or password `/s/<id>`
  (Argon2id), open-once burns via `DELETE…RETURNING`; the server keeps only a claim hash
  (`POST /api/v1/share/:id/open`, 10 wrong tries delete). D1 migration `worker/migrations/0002_shares_v2.sql`.
- Liquid-glass design (bilalgursen/liquid-glass, MIT; catalogue in `docs/plans/liquid-glass-catalog.md`): tokens
  and `springs` in `ui/theme.ts`; use `Toggle` from `ui/kit.tsx`, never RN `Switch`.
- Web notes editor: Tiptap (MIT) in `web/src/ui/BlockEditor.tsx`, lazy-loaded; `web/src/lib/noteAdapter.ts`
  maps blocks to the document and back unchanged (tested).
- Web e2e: `web/tests/browser.e2e.test.ts` (playwright-core, against `wrangler dev --local`; needs KOZU_E2E_URL,
  KOZU_INVITE, PW_CORE, PW_CHROME) and `web/tests/live.e2e.test.ts` (KOZU_LIVE_URL). Both skip without them.

## Plans
- Feature plans not yet built live in `docs/plans/` (web sync next steps: `docs/plans/web.md`; payment-app
  notifications: `docs/plans/notifications.md`; deals, IPOs and profit shares: `docs/plans/deals.md`; E2EE chat,
  plan only: `docs/plans/chat.md`; research for the 2026-12 upgrades: `docs/plans/research-2026-12.md`). The Diary plan (`docs/plans/diary.md`) is built in 1.23.0.

## Workspace
- Rules (no AI attribution in commits, owner is the only author): `E:\CrizaLabs\CLAUDE.md`
- Owner decisions: `E:\CrizaLabs\memory\MEMORY.md`
