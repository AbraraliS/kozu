# Contributing to Kozu

Thanks for helping. Bug reports, fixes, tests, translations of parser words and docs are all welcome.
Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Security problems

Do not open a public issue. Report privately as [SECURITY.md](SECURITY.md) explains.

## Set up

You need Node.js 24 and npm.

```bash
git clone https://github.com/<you>/kozu
cd kozu/app
npm ci
npm test             # unit tests (vitest)
npx tsc --noEmit     # typecheck
```

Native Android builds run on GitHub Actions (`.github/workflows/android.yml`). You do not need Android
tools to work on the app's logic. To build an APK yourself, see [docs/BUILDING.md](docs/BUILDING.md).

Other parts:

- `worker/`: the sync server. `npm ci` at the root, then `npx wrangler dev` for a local run.
- `site/`: the website. `cd site && npm install && npm run dev`.
- `deploy/`: self-hosting files for the sync server, AI server and web app.

## Rules

- **Crypto stays in `app/src/lib/crypto.ts`.** Only ciphertext is stored or synced.
- **No secrets in AI prompts.** Passwords, card numbers and ID numbers never go to the AI.
- **Money logic is pure and tested** (`lib/money.ts`, `lib/parse.ts`, `lib/scan.ts`, `lib/sms.ts`): add a
  test with every change.
- **Never commit real personal data**, in code, tests, fixtures or screenshots. Use made-up names and
  numbers (for example `example.com`, `1234`).
- **Never commit secrets**: keys, tokens, `.env`, `.dev.vars`, keystores.
- **Few words on screen**, 44 px touch targets, light and dark themes, no animation on actions people
  repeat many times.
- Keep changes small and focused. Match the style of the code around you.

## Commits and pull requests

- One topic per pull request. Say what changed and why, in plain words.
- Short commit subjects in the present tense, for example `Fix split rounding for three people`.
- `npm test` and `npx tsc --noEmit` must pass. The CI workflow runs both on every pull request.
- For UI changes, add a screenshot or short clip made with made-up data.
- Big changes or new features: open an issue first so we can agree on the idea.

## Licence of contributions

By contributing you agree that your work is released under the GNU AGPL 3.0 (AGPL-3.0-only), and you
grant AbrarAli S. permission to also license your contribution under other terms. The name "Kozu" and its
logo stay with the project owner.
