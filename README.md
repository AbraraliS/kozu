# Kosh

A private wallet, money-flow book and notebook for your phone. Cards, government IDs, notes and every
rupee's movement live in one place, encrypted on your device. Optional free AI runs on the phone itself
or on your own server, and optional sync goes through your own Cloudflare Worker, which only ever sees
ciphertext.

Kosh (कोश) means treasury.

## What it does

**Wallet**
- Card stack like a phone wallet; the card you used last sits in front.
- Bank cards (number check, VISA/Mastercard/RuPay/AMEX detection, CVV and PIN hidden until asked),
  Aadhaar, PAN, driving licence, passport, voter ID, vehicle RC, insurance, loyalty and membership
  cards, tickets, and anything else with custom fields.
- Front and back photos (shrunk, then encrypted), barcodes and QR codes (scan from a photo, show
  full-screen for the shop scanner), expiry reminders on Wallet and Home.
- Tap any field to copy it; the clipboard is cleared after 45 seconds.

**Money flows** (where money is and how it moves, not a budget app)
- Accounts for banks, cash, UPI wallets, credit cards, loans, investments, gold, a business till and
  people. Each can say who holds it ("with Mom", "shop counter") and which group it belongs to
  (Personal, Family, Business).
- Three kinds of entry: Spent, Received, Moved. Lending to a person, paying a card bill or putting
  money into an FD is a Moved entry, so balances and "who owes whom" stay right.
- Net worth, what others owe you, cards and loans, month in/out, spending by category, a Sankey
  money-flow chart, search, filters and CSV export.

**Notes**
- Rich notes with checklists, headings, pins and colours (TipTap editor). AI can tidy a note, turn
  it into a checklist or add a summary, with Undo.

**Ask**
- Type like you talk: `450 petrol from hdfc`, `got 25k salary in sbi`, `lent 2000 to rahul`,
  `note: call the bank`, `todo renew insurance`. Entries are understood offline, no AI needed.
- Questions ("where did my money go this month?", "who owes me?") go to your free AI with a
  summary of your money and notes. Card numbers and ID numbers are never sent to any model.

**Everywhere**
- Installs as an app (PWA), works offline, follows the phone's light/dark setting, privacy mode
  hides all amounts, global search across cards, notes and money.

## Security

| Piece | How |
| --- | --- |
| Encryption | AES-256-GCM per record with a fresh IV; the record id is bound as additional data |
| Vault key | Random 256-bit key made on the device; never leaves it unwrapped |
| Master password | Argon2id (64 MiB, 3 passes) turns it into the key that wraps the vault key |
| Recovery key | 200 random bits, shown once, wraps the vault key a second way |
| Fingerprint unlock | A passkey with the WebAuthn PRF extension wraps the vault key for one device |
| At rest | IndexedDB holds only ciphertext; locking drops the key from memory; auto-lock |
| Sync | The server stores ciphertext, change times and the wrapped key; it never sees a key |
| AI | On-device model, or your own Ollama server; wallet secrets are excluded from prompts |

What the sync server can see: how many records you have, their sizes, when they change, and which
ones are photos (ids start with `p_`). It cannot read any of them. Lose the master password and the
recovery key and the data is gone: there is no reset, by design.

## Run it

```bash
npm install
npm run dev          # http://localhost:5173 (no sync)
npm test             # crypto, money and card unit tests
```

Full check (all flows, two extra devices, sync, backup, fingerprint unlock, offline, light/dark):

```bash
npm run build
npx wrangler d1 execute kosh --local --file=worker/schema.sql -y
npx wrangler dev --port 8787            # app + sync API
node tests/e2e.mjs http://localhost:8787 test-results
```

Set `PW_CHANNEL=msedge` or `PW_CHANNEL=chrome` to use an installed browser.

## Host your own (free)

Kosh is one Cloudflare Worker (static app + sync API) with one D1 database. The free plan is plenty
for one person or a family.

```bash
npx wrangler login
npx wrangler d1 create kosh             # copy the database_id into wrangler.jsonc
npm run db:init
npx wrangler secret put INVITE_CODE     # optional: only people with this code can create a vault
npm run deploy
```

Open the Worker's address on your phone, add it to the home screen, then Settings › Sync › Turn on
sync. To add another device, open Settings › Sync › Link another device and paste the link code on
the new device.

## Free AI

Settings › AI has three choices:

- **Off.** Quick entries and notes still work.
- **This phone.** A small model (Qwen 2.5 1.5B by default, about 1 GB) runs in the browser on the
  phone's GPU through WebLLM. It needs Chrome on Android 12+ (WebGPU). Downloaded once over Wi-Fi,
  then fully offline.
- **My server.** Your own [Ollama](https://ollama.com) server, for example on Oracle Cloud's Always
  Free Ampere VM. See [docs/AI-SERVER.md](docs/AI-SERVER.md).

## Stack

React 18, Vite, Tailwind CSS 4, Konsta UI (iOS components), Motion, Dexie (IndexedDB), hash-wasm
(Argon2id), WebCrypto, Recharts, TipTap, Fuse.js, uqr, JsBarcode, barcode-detector (ZXing), WebLLM,
Sonner, Lucide icons, Inter; Hono on Cloudflare Workers with D1. Licences in
[THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md).

## Licence

MIT. See [LICENSE](LICENSE).
