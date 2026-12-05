# Contributing to Kozu

Thanks for helping. A few rules keep the app safe and simple:

- **Crypto stays in `app/src/lib/crypto.ts`.** Only ciphertext is stored or synced.
- **No secrets in AI prompts.** Passwords, card numbers and ID numbers never go to the AI.
- **Money logic is pure and tested** (`lib/money.ts`, `lib/parse.ts`, `lib/scan.ts`, `lib/sms.ts`): add a
  test with every change.
- **Few words on screen**, 44 px touch targets, light and dark themes.
- **Never commit real personal data**, even in tests. Use made-up names and numbers.

Before a pull request:

```bash
cd app
npm test
npx tsc --noEmit
```

By contributing you agree that your work is released under the GNU AGPL 3.0 (AGPL-3.0-only), and you
grant AbrarAli S. permission to also license your contribution under other terms. The name "Kozu" and its
logo stay with the project owner.
