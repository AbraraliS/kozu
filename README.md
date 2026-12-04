# Kozu

A private money diary, wallet and notebook for Android. Write or say your day the way you would in a
notebook ("salary 50,000 in bank, petrol 500 cash, Rahul ko 2000 udhar diye"), and Kozu books each
line into the right khata page: cash, bank, UPI, cards, and the people whose money you hold or who
owe you. Cards and government IDs sit in a wallet you can scan into. Everything is encrypted on the
phone; AI is free and runs on your own server.

Kozu (कोश) means treasury.

## What it does

**Today: the day page**
- Type or speak (English, Hindi, Gujarati) in plain words. Kozu splits it into entries offline;
  your own AI server is asked only when a line is unclear. You check and add them with one tap.
- "In hand" shows how much money you have right now and whose it is (yours, held for others).
- Opening and closing balance for the day, and a cash count by notes (₹500 × 3 …) that shows the
  difference from the book and can book it.
- Bank and UPI SMS are read on the phone and wait in an inbox for one tap. OTPs are skipped.
- Scan a bill or pick a payment screenshot (GPay, PhonePe, Paytm…): amount, person and date are filled in.

**Khata: places and people**
- A page for each place money sits (cash, bank, UPI, card, loan, investment, gold) and each person
  or business. Running balance on every page, "settle in cash" for people.
- What is mine after dues and others' money, what others owe me, what I owe.
- The month: in, out, kept, where it went, and how money moved between pages.

**Wallet**
- A card stack. One "Scan" button reads bank cards (number check, network, expiry), Aadhaar
  (including the secure QR), PAN, driving licence, passport (MRZ), voter ID, RC, bank accounts.
- Loyalty cards, tickets, insurance, warranty and anything else, with photos and barcodes shown
  full-screen for the shop scanner. Expiry list. Copied numbers clear from the clipboard after 45 s.

**Notes**: checklists, colours, pins, search. AI turns a messy note into a checklist or summary.

**Ask**: chat with your own AI about your money and notes. Card and ID numbers never go into a prompt.

## Privacy and security

- Every record is encrypted with AES-256-GCM under a random vault key before it is written to the
  phone's database. The vault key is wrapped by your password (Argon2id) and by a recovery code.
- Fingerprint unlock keeps the vault key in the Android Keystore behind biometric authentication.
- Screenshots and screen recording are blocked; the app locks itself after a minute in the background.
- Optional sync uses your own Cloudflare Worker (`worker/`), which stores only ciphertext.
- AI: your own Ollama server (see `docs/AI-SERVER.md`). No paid or third-party AI service.

## Layout

```
app/       the Android app (Expo SDK 58, React Native, TypeScript)
worker/    the sync server (Hono on Cloudflare Workers + D1), stores only ciphertext; deploy your own with `npm run deploy`
docs/      AI server setup
```

## Run it

```bash
cd app
npm install
npm test                 # unit tests: diary parser, money maths, scanners, SMS, crypto
npx tsc --noEmit         # typecheck
npx expo prebuild -p android
cd android && ./gradlew assembleRelease   # APK in android/app/build/outputs/apk/release
```

End-to-end tests drive the real app on an emulator with [Maestro](https://maestro.mobile.dev):
`maestro test app/.maestro` (setup, diary to entries, khata and settle, cash count, wallet, notes, lock).

## Licence

Apache License 2.0. See `LICENSE`, `NOTICE` and `THIRD-PARTY-LICENSES.md`.

The name "Kozu" and its logo are not covered by the licence: forks must use their own name and icon.
