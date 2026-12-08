# Self-host the Kozu sync server

Sync is optional. When it is on, Kozu sends encrypted money records (pages, entries, notes, settings) to a
server so another phone can join the same vault. The server holds only ciphertext and never sees a key.
Cards, IDs, passwords and their photos never sync. Details: [SECURITY.md](../../SECURITY.md).

The server is [`worker/index.js`](../../worker/index.js): a Cloudflare Worker (Hono) with a D1 database. It
fits in Cloudflare's free plan.

## One command

Needs Node.js 20 or newer and a free Cloudflare account. From the repository root:

```bash
bash deploy/sync/deploy.sh              # or: bash deploy/sync/deploy.sh --invite
```

It will:

1. install wrangler (`npm ci` at the root) if needed;
2. sign you in to Cloudflare (`wrangler login`) if needed;
3. find or create a D1 database named `kozu-sync`;
4. write `deploy/sync/wrangler.self.jsonc` with your database id (git-ignored);
5. create the tables from `worker/schema.sql`;
6. deploy the Worker as `kozu-sync`;
7. with `--invite`, ask for an invite code and store it as the secret `INVITE_CODE`;
8. with `KOZU_SYNC_ORIGINS=https://your-web-app.example`, let your own web app call the server.

Change the names with `KOZU_SYNC_NAME=my-sync` (Worker) and `KOZU_SYNC_DB=my-db` (database). The script is
safe to run again after you pull a new version: it reuses the database and redeploys. Pass `KOZU_SYNC_ORIGINS` every
time if you use it; without it the redeploy clears the list.

On Windows, run it in Git Bash or WSL, or follow the manual steps.

## Manual steps

```bash
npm ci                                            # at the repository root
npx wrangler login
npx wrangler d1 create kozu-sync                  # note the database id it prints
```

Copy `wrangler.jsonc` from the root to `deploy/sync/wrangler.self.jsonc`, then change `name`,
`database_name` and `database_id` to yours, and `main` to `../../worker/index.js`. Then:

```bash
npx wrangler d1 execute kozu-sync --remote --file=worker/schema.sql -y -c deploy/sync/wrangler.self.jsonc
npx wrangler deploy -c deploy/sync/wrangler.self.jsonc
npx wrangler secret put INVITE_CODE -c deploy/sync/wrangler.self.jsonc     # optional
```

## What the Worker reads

| Name | Kind | What it is |
| --- | --- | --- |
| `DB` | D1 binding | the database for vaults and encrypted records |
| `API_LIMIT` | rate limit binding | calls per address (120 a minute) |
| `REGISTER_LIMIT` | rate limit binding | new vaults per address (5 a minute) |
| `INVITE_CODE` | secret, optional | when set, only phones that send this code can make a new vault |
| `ALLOWED_ORIGINS` | variable, optional | comma-separated web addresses (for example `https://kozu.example.com`) allowed to call the API from a browser; set with `KOZU_SYNC_ORIGINS=... bash deploy/sync/deploy.sh` |

No other secrets. For local testing, copy `.dev.vars.example` to `deploy/sync/.dev.vars` and run
`npx wrangler dev -c deploy/sync/wrangler.self.jsonc`.

## Connect the app

1. Open `https://<worker-name>.<your-subdomain>.workers.dev/api/v1/health`. It should answer `{"ok":true,...}`.
2. In Kozu: Settings › Sync › server address = `https://<worker-name>.<your-subdomain>.workers.dev`, and the
   invite code if you set one.
3. On a second phone, use the link code from the first phone.

A custom domain works too: add one to the Worker in the Cloudflare dashboard (Workers › your Worker ›
Settings › Domains & Routes).

## Licence note

The sync server is AGPL-3.0. If you change it and let other people use your changed server, you must
offer them its full source (the Worker's `/` page links to the source; point it to your fork).
