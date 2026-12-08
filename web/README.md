# Kozu web

A personal web view of your Kozu vault: day pages, khata (places and people), monthly summary, investments and
notes (read, edit, create, share). Cards, IDs, passwords and SMS reviews never reach the sync server, so they are
never here.

- Static app (Vite + React + TypeScript). No server of its own: it talks to **your** Kozu sync server (`worker/`).
- Links like a new phone: paste the link code (phone: Settings › Sync › Copy link code), type your master password,
  and the authenticator code if 2FA is on. Argon2id runs in a Web Worker in your browser; the password and keys never
  leave it. It uses the phone's own crypto (`app/src/lib/crypto.ts`, imported directly).
- Owner only: the vault key lives in this tab's memory. Reload, close, **Lock**, 5/10/30 min idle, or 5 min hidden
  locks it. Nothing secret is written to browser storage (only the theme and idle setting).
- Edits to notes sync back in the phone's record format; changes from the phone appear within about 12 seconds.
- **Share a note**: encrypted in the browser with a fresh key that sits only in the link's `#fragment`; the server
  stores ciphertext, with an expiry (1/7/30 days). Stop links in Notes › Shared links. Photos are not shared.

## Develop

```
cd web
npm install
npm run dev      # http://localhost:5173
npm test         # crypto compatibility (app fixture), records, sharing
npm run build    # dist/
```

## Deploy (any static host)

1. `npm run build` and publish `web/dist/`.
   - **Cloudflare Pages**: build command `cd web && npm ci && npm run build`, output `web/dist`. `public/_headers`
     adds the security headers. Note: the build reads `../app/src/lib`, so build from the full repo.
   - **GitHub Pages / any host**: upload `dist/`. Paths are relative, so a sub-folder works.
2. On the sync server, allow the web address (CORS is off by default):
   add `"vars": { "ALLOWED_ORIGINS": "https://your-web-address" }` to `wrangler.jsonc` (comma-separated for several).
3. For sharing, create the new table once: `npm run db:init` at the repo root (safe to run again; all
   `CREATE ... IF NOT EXISTS`). Without it, sharing says it is not set up; everything else works.
4. Deploy the worker: `npm run deploy` at the repo root.

Optional hardening: in `vite.config.ts`, change `connect-src 'self' https:` to your sync server's address only.
