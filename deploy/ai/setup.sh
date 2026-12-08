#!/usr/bin/env bash
# Kozu AI server without Docker: Ollama (systemd) + nginx token check on 127.0.0.1:8090.
# Works on Ubuntu/Debian (apt) and Oracle Linux/RHEL/Fedora (dnf). Run as a user with sudo:
#
#   bash deploy/ai/setup.sh                 # default model gemma4:e4b
#   KOZU_AI_MODEL=qwen3.5:9b bash deploy/ai/setup.sh
#
# Safe to run again: it keeps an existing token and only updates the config.
set -euo pipefail

MODEL="${KOZU_AI_MODEL:-gemma4:e4b}"
TOKEN_FILE=/etc/kozu-ai.token
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

say() { printf '\n== %s\n' "$*"; }

if command -v apt-get >/dev/null 2>&1; then PKG="apt-get"; elif command -v dnf >/dev/null 2>&1; then PKG="dnf"; else
  echo "Needs apt-get or dnf. Install Ollama and nginx yourself and follow docs/AI-SERVER.md." >&2; exit 1
fi

say "1/4 Ollama"
if ! command -v ollama >/dev/null 2>&1; then
  curl -fsSL https://ollama.com/install.sh | sh
fi
sudo mkdir -p /etc/systemd/system/ollama.service.d
sudo tee /etc/systemd/system/ollama.service.d/kozu.conf >/dev/null <<'EOF'
[Service]
Environment="OLLAMA_HOST=127.0.0.1:11434"
Environment="OLLAMA_KEEP_ALIVE=-1"
Environment="OLLAMA_NUM_PARALLEL=1"
Environment="OLLAMA_MAX_LOADED_MODELS=1"
Environment="OLLAMA_FLASH_ATTENTION=1"
Environment="OLLAMA_KV_CACHE_TYPE=q8_0"
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now ollama
sudo systemctl restart ollama
for _ in $(seq 1 30); do curl -fsS http://127.0.0.1:11434/api/version >/dev/null 2>&1 && break; sleep 1; done

say "2/4 Model $MODEL (this can take a while)"
ollama pull "$MODEL"

say "3/4 Token"
if ! sudo test -s "$TOKEN_FILE"; then
  openssl rand -hex 32 | sudo tee "$TOKEN_FILE" >/dev/null
  sudo chmod 600 "$TOKEN_FILE"
fi
TOKEN="$(sudo cat "$TOKEN_FILE")"

say "4/4 nginx on 127.0.0.1:8090"
if ! command -v nginx >/dev/null 2>&1; then
  if [ "$PKG" = "apt-get" ]; then sudo apt-get update -y && sudo apt-get install -y nginx; else sudo dnf install -y nginx; fi
fi
sed "s/KOZU_AI_TOKEN/$TOKEN/" "$HERE/nginx-kozu-ai.conf" | sudo tee /etc/nginx/conf.d/kozu-ai.conf >/dev/null
sudo chmod 600 /etc/nginx/conf.d/kozu-ai.conf
# SELinux (Oracle Linux, RHEL): let nginx connect to Ollama.
if command -v setsebool >/dev/null 2>&1; then sudo setsebool -P httpd_can_network_connect 1 || true; fi
sudo nginx -t
sudo systemctl enable --now nginx
sudo systemctl reload nginx

code="$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8090/api/tags || true)"
bad="$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8090/api/tags || true)"
echo "With token: HTTP $code (want 200). Without: HTTP $bad (want 401)."

cat <<EOF

Done. The server listens on 127.0.0.1:8090 only.
Next:
  1. Give it an HTTPS address, for example with a Cloudflare Tunnel: hostname -> http://127.0.0.1:8090
     (see deploy/ai/README.md). Do not open port 8090 to the internet.
  2. In Kozu: Settings > Your AI > your server address, the token below, model $MODEL.

Token (also in $TOKEN_FILE; keep it in your password manager):
  $TOKEN
EOF
