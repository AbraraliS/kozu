# Your own AI server for Kozu (Oracle Cloud Always Free)

Kozu reads most things on the phone without AI. It asks your own [Ollama](https://ollama.com)
server only for unclear diary lines, photos of bills, note tidying and questions. Nothing goes to a
paid service.

In a hurry? [deploy/ai](../deploy/ai/README.md) has a Docker Compose setup and a one-command Linux
script that do the steps below for you.

## The machine

An Oracle Cloud Always Free Ampere VM (ARM). Kozu's reference server has 2 cores and 12 GB RAM.
On 2 CPU cores a 4–9B model answers a full diary paragraph in about 1.5–4 minutes, so the app
always tries its offline parser first and the AI works in the background.

Measured on 2 OCPU / 12 GB, one 5-entry Hinglish paragraph:

| Model | Time | Entries right |
| --- | --- | --- |
| `gemma4:e4b` (default) | 98 s | 3/5, reads images too |
| `qwen3.5:4b` | 102 s | 3/5 |
| `qwen3.5:9b` | 260 s | 5/5 |

Pick `qwen3.5:9b` in Settings when accuracy matters more than speed.

## 1. Ollama, listening only on localhost

```bash
curl -fsSL https://ollama.com/install.sh | sh
sudo systemctl edit ollama
```

```ini
[Service]
Environment="OLLAMA_HOST=127.0.0.1:11434"
Environment="OLLAMA_KEEP_ALIVE=-1"
Environment="OLLAMA_NUM_PARALLEL=1"
Environment="OLLAMA_MAX_LOADED_MODELS=1"
Environment="OLLAMA_FLASH_ATTENTION=1"
Environment="OLLAMA_KV_CACHE_TYPE=q8_0"
```

```bash
sudo systemctl restart ollama
ollama pull gemma4:e4b
```

## 2. A token in front of it (nginx)

Ollama has no login. `app/server/nginx-kosh-ai.conf` is an nginx site on `127.0.0.1:8090` that
lets a request through only with `Authorization: Bearer <token>`. Make a long random token, keep it
in a root-only file on the server and in your password manager, put it in the config in place of
`KOSH_AI_TOKEN`, and reload nginx. Never commit the real token.

```bash
openssl rand -hex 32 | sudo tee /etc/kosh-ai.token
sudo chmod 600 /etc/kosh-ai.token
```

## 3. HTTPS without open ports (Cloudflare Tunnel)

Add a hostname to the tunnel, for example `ai.example.com → http://127.0.0.1:8090`, and route its
DNS through the tunnel. No firewall ports need opening.

## 4. In the app

Settings → Your AI: server address `https://ai.example.com`, the token, model `gemma4:e4b`.
"Save and test" checks the connection.
