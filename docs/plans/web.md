# Plan: the Kozu web app, next steps

Status: first version built (`web/`, 1.22.0) and, from 1.23.0, published with the website at
`https://abraralis.github.io/kozu/app/`. This file is what is left.

## What works now

- Link like a new phone: link code + master password (+ 2FA code). Argon2id runs in a Web Worker; the vault key
  stays in the tab's memory and is dropped on Lock, reload, idle or a hidden tab.
- Days (with the diary text and moments), Khata, Month, Investments, Notes (read, edit, new, share).
- Shared notes: encrypted in the browser with a fresh key that lives only in the link's `#fragment`.
- Cards, IDs, passwords, wallet photos and SMS items never reach the sync server (`staysOnPhone` in
  `app/src/lib/vault.ts`), so the web app cannot see them, by design. This stays so.
- Sync speed (1.23.0): the phone pushes 1.5 s after an edit and pulls every 20 s while on screen and at once when
  opened; the web app pulls every 12 s. A change shows on the other side within about 20 s.

## To go live (owner, once)

The live sync server still runs the 1.20 code. The agent could not deploy it (deploys to the live Cloudflare
account need the owner's go-ahead). At the repo root, signed in to the first Cloudflare account:

```
npm run db:init     # adds the shares table (CREATE ... IF NOT EXISTS, safe to run again)
npm run deploy      # worker with ALLOWED_ORIGINS=https://abraralis.github.io (wrangler.jsonc vars)
```

Then open `/kozu/app/`, paste the link code (phone: Settings › Sync › Copy link code) and the password.

## Next

1. **Push instead of poll.** A Durable Object per vault that holds open WebSockets; the worker pings it after each
   `/sync` write, and both the phone (while on screen) and the web app pull at once. Free plan: Durable Objects with
   SQLite storage are on the Workers free tier. Payloads stay ciphertext; the socket only says "something changed".
2. **Diary on the web.** Read is there (text copy). Next: the day page with moments and mood, written in the
   phone's record format (`lib/diary.ts` is pure and can be imported like `lib/notes.ts`).
3. **Money entries from the web.** Add and edit entries with the phone's `money.ts` rules (double entry,
   balance fixes), then the phone sees them on the next pull. Needs conflict handling first (below).
4. **Conflicts.** Today the newest `updatedAt` wins per record. For notes and diary days, merge by block: keep both
   sides' new blocks and mark a clash. For entries, last writer wins is fine (each entry is one record).
5. **Faster unlock.** Argon2id in WASM (hash-wasm, MIT) instead of @noble's pure JS in the worker: about 5x faster.
6. **Tests.** Worker tests for `/share` and CORS (Miniflare / `wrangler dev --local`), and one browser end-to-end run
   (Playwright) of link → read → edit note → phone pulls it.
7. **Hardening.** Narrow `connect-src` in `web/vite.config.ts` to the sync server's address for the hosted copy;
   Subresource Integrity is built in by Vite for local files only, so keep everything self-hosted (no CDNs).
