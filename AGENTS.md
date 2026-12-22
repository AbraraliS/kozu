# Kozu

Android money diary, encrypted wallet, passwords and notes. AGPL-3.0-only for all versions. The owner retains the name and logo. Never commit real personal data, even in tests.

## App

- Expo / React Native with routes under `app/src/app`. See `docs/plans/` for feature plans.
- Crypto lives only in `app/src/lib/crypto.ts` (@noble AES-GCM, Argon2id, HKDF). Only ciphertext is
  stored (`lib/db.ts`) or synced. Never put card/ID numbers in an AI prompt (`lib/askdata.ts`).
- Money logic is pure and tested: `lib/money.ts`, `lib/parse.ts` (Hinglish/Gujarati diary parser),
  `lib/scan.ts` (cards, IDs, Aadhaar QR, screenshots, bills), `lib/sms.ts`.
- Parse offline through `lib/read.ts`. Kozu AI has no active server. Any AI fallback requires review. Save via `applyProposals` with undo. Exclude Balance fix from spending and income.
- Design: Apple HIG feel on Android (skills `apple-hig`, `animate-expo`, `emil-design-eng`). Few
  words on screen, 44 px targets, light and dark, no animation on high-frequency actions.
- Security: leaving the app locks the vault at once (key wiped); wrap pickers, scanners and share sheets that
  Kozu opens in `away()` (lib/vault). Deletes go to the recycle bin (`bin` records, 30 days); secrets keep
  their old values (`withHistory`, lib/bin). Password items never reach the AI (`isSecretType`).
- Keep `OTP_RE` in `lib/redact.ts` aligned with `SmsAlertReceiver.kt`. Run `dropCodes` on every AI request.
- Use glass only on floating surfaces. Respect the appearance setting. Use `ui/theme.ts` tokens and springs and `Toggle` from `ui/kit.tsx` instead of RN Switch.
- Preserve legacy encryption compatibility with `app/tests/fixtures/web-k1.json`.

## Sync and web

- `worker/`: Kozu server (Hono + D1): the sync API and the web app (`web/dist` as Worker assets) in one Worker,
  live at https://k.kozuapp.workers.dev on the owner's personal Cloudflare account (moved 2026-12-12; the old
  kosh.crizatech.workers.dev only forwards there). `WEB_UI=off` serves the API alone. Web login: QR from the phone
  (Settings › Sync › Link a browser, claim secret + QR key, server never sees the key) or link code + password,
  "stay signed in" = rotating HttpOnly cookie + server-sealed key in localStorage (`web_devices`).
  Deploy: `npm run deploy` at the repo root (builds web with KOZU_BASE=/; in Git Bash set MSYS2_ENV_CONV_EXCL=KOZU_BASE).
- Note shares v2 (`lib/share.ts`, shared with the web): public `/s/<id>#k=<key>` or password `/s/<id>`
  (Argon2id), open-once burns via `DELETE…RETURNING`; the server keeps only a claim hash
  (`POST /api/v1/share/:id/open`, 10 wrong tries delete). D1 migration `worker/migrations/0002_shares_v2.sql`.
- Preserve round trips through `web/src/lib/noteAdapter.ts`.
- Web e2e: `web/tests/browser.e2e.test.ts` (playwright-core, against `wrangler dev --local`; needs KOZU_E2E_URL,
  KOZU_INVITE, PW_CORE, PW_CHROME) and `web/tests/live.e2e.test.ts` (KOZU_LIVE_URL). Both skip without them.

## Checks and releases

- In `app/` run `npm test` and `npx tsc --noEmit`. Run `maestro test .maestro` on the kosh emulator before release.
- Release builds: `app/scripts/release-local.sh` on this PC (owner's choice since 22 Dec 2026, the free GitHub minutes were used up; put `[skip ci]` in the commit) or `.github/workflows/android.yml`. Use `emulator: true` for Metro debug builds. Avoid local build tool installs.
- Bump minor per feature batch and patch for fixes. Write plain `release-notes/<version>.md` before tagging `v<version>`. CI publishes the signed APK to GitHub Releases for the updater.
- Owner-only authorship. No AI attribution.
