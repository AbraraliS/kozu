# Self-host Kozu AI

Kozu reads most things on the phone without AI. When you choose "Your AI" in Settings, it sends unclear
diary lines, bill photos, note tools and questions to an [Ollama](https://ollama.com) server you run.
This folder runs one.

Ollama has no login, so a small proxy sits in front of it and lets a request through only with
`Authorization: Bearer <token>`. Kozu calls two endpoints through it:

| Call | Used for |
| --- | --- |
| `GET /api/tags` | listing your models ("Save and test") |
| `POST /api/chat` | every AI request, streamed as NDJSON |

Pick one way to run it.

## Option A: Docker Compose

Needs Docker with the Compose plugin.

```bash
cd deploy/ai
cp .env.example .env
sed -i "s/^KOZU_AI_TOKEN=.*/KOZU_AI_TOKEN=$(openssl rand -hex 32)/" .env
docker compose up -d
docker compose logs -f pull      # wait for the model download to finish
```

What runs:

- `ollama`: the model server, not reachable from outside the Compose network.
- `pull`: downloads `KOZU_AI_MODEL` once and exits.
- `proxy`: Caddy on `127.0.0.1:8090`, checks the token, streams answers (`Caddyfile`).
- `tunnel` (optional): cloudflared, see below.

Check it:

```bash
TOKEN=$(grep ^KOZU_AI_TOKEN .env | cut -d= -f2)
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8090/api/tags   # 200 and your models
curl -i http://127.0.0.1:8090/api/tags                                  # 401
```

## Option B: one script, no Docker (systemd)

For a plain Linux VM (Ubuntu, Debian, Oracle Linux). It installs Ollama as a systemd service, pulls the
model, makes a token in `/etc/kozu-ai.token` and puts nginx on `127.0.0.1:8090` (`nginx-kozu-ai.conf`).

```bash
bash deploy/ai/setup.sh
```

It prints the token at the end. Run it again any time; it keeps the token. The longer story, with
timings on a free Oracle Cloud VM, is in [docs/AI-SERVER.md](../../docs/AI-SERVER.md).

## Give it an HTTPS address

The phone needs an `https://` address. Do not open port 8090 to the internet. A Cloudflare Tunnel works
without open ports and is free:

1. Cloudflare dashboard: Zero Trust › Networks › Tunnels › Create a tunnel (cloudflared).
2. Add a public hostname, for example `ai.example.com`, pointing to:
   - Option A with the `tunnel` profile: `http://proxy:8090`
   - Option B, or cloudflared installed on the host: `http://127.0.0.1:8090`
3. Option A: put the tunnel token in `.env` as `CLOUDFLARE_TUNNEL_TOKEN` and run
   `docker compose --profile tunnel up -d`.
   Option B: install cloudflared with the command the dashboard shows.

Any other HTTPS reverse proxy (Caddy with a domain, Tailscale Funnel, your own nginx) works the same way.

## In the app

Settings › Your AI: server address (`https://ai.example.com`), the token, model `gemma4:e4b`. Tap
"Save and test".

## Models

- Default `gemma4:e4b`: quick, reads photos too.
- `qwen3.5:9b`: more accurate, slower, needs more RAM.
- Swap: set `KOZU_AI_MODEL` in `.env` and run `docker compose up -d` again (Option A), or run
  `ollama pull <model>` (Option B). Then pick the model in the app.
- Remove one you no longer use: `docker compose exec ollama ollama rm <model>` or `ollama rm <model>`.

## Memory and speed

- `OLLAMA_KEEP_ALIVE=-1` keeps the model loaded, so answers start at once. Set a time such as `10m` to
  free RAM when the server is idle; the first request after that is slower. The app also asks Ollama to
  keep the model loaded.
- One request at a time (`OLLAMA_NUM_PARALLEL=1`) suits small machines. On a CPU-only VM a full diary
  paragraph can take a minute or more; the app reads offline first and waits for the AI in the background.
- With an NVIDIA GPU, uncomment the `deploy` block in `docker-compose.yml`.

## Keep it safe

- The token is the only lock. Use a long random one and keep it in a password manager.
- Never commit `.env` or the token. Change the token if it leaks (edit `.env` and `docker compose up -d`,
  or replace `/etc/kozu-ai.token` and run `setup.sh` again).
- Your own server gets your text unmasked, because it is yours. Passwords, card and ID numbers are never
  sent to any AI.
