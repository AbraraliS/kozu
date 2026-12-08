# Self-host the Kozu web app

The personal web app lives in [`web/`](../../web/). Full steps: [web/README.md](../../web/README.md).

Short version:

1. Build: `cd web && npm ci && npm run build`, then publish `web/dist/` on Cloudflare Pages, GitHub Pages or any
   static host (build from the full repo: it reads `app/src/lib`).
2. On your [sync server](../sync/README.md), set `ALLOWED_ORIGINS` to the web app's address, run `npm run db:init`
   once (adds the `shares` table for shared notes), then `npm run deploy`.
3. Open the web app, paste the link code from the phone (Settings › Sync › Copy link code) and your master password.
