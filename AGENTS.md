# Kosh: agent context

The owner's personal app: an end-to-end encrypted wallet (cards, IDs), money-flow book and notebook,
with free on-device or self-hosted AI. Mobile-first PWA; one Cloudflare Worker serves the app and the
encrypted sync API. Planned to go open source (MIT) and later to work with Crizo.

- Stack: React + Vite + Tailwind 4 + Konsta UI (iOS theme) in `src/`; Hono Worker + D1 in `worker/`.
- Crypto lives only in `src/lib/crypto.js` (AES-256-GCM, Argon2id via hash-wasm, HKDF, WebAuthn PRF in
  `biometric.js`). Never send plaintext or keys to the server; never add card/ID data to AI prompts
  (`src/lib/context.js`).
- Design rules: Apple HIG (skills `apple-hig`, `apple-design`, `emil-design-eng`). Glass only on the
  floating layer (tab bar, nav bars, sheets); content is opaque; follow system light/dark; 17px body,
  44px targets; reduced motion and transparency honoured.

## Commands
- `npm run dev`, `npm test` (unit), `npm run build`.
- Full end-to-end check: see README "Run it" (`tests/e2e.mjs` against `wrangler dev`). Run it before
  every release; it covers onboarding, lock, recovery, every screen, sync between devices, backup,
  fingerprint unlock, offline and the "no plaintext at rest / on server" checks.
- Deploy: `npm run deploy` (needs the D1 id in `wrangler.jsonc`).

## Workspace
- Rules (no AI attribution in commits, owner is the only author): `E:\CrizaLabs\CLAUDE.md`
- Owner decisions: `E:\CrizaLabs\memory\MEMORY.md`
