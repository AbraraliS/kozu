# Self-host Kozu

Kozu works fully offline on the phone. Each server below is optional; run only the parts you want.

| Part | What it does | Runs on | Guide |
| --- | --- | --- | --- |
| Sync server | keeps encrypted money records in step between your phones | Cloudflare Workers + D1 (free plan) | [sync/](sync/README.md) |
| AI server | Kozu AI on your own machine, with no cloud provider | Docker, or any Linux VM | [ai/](ai/README.md) |
| Web app | Kozu in a browser, talking to your sync server | Cloudflare or GitHub Pages | [web/](web/README.md) |

Building the Android app yourself: [docs/BUILDING.md](../docs/BUILDING.md).

Never commit your `.env`, `.dev.vars`, `wrangler.self.jsonc`, tokens or keys. They are git-ignored.
