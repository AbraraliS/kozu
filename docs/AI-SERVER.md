# Your own AI server for Kosh (Oracle Cloud Always Free)

Kosh's "My server" option talks to [Ollama](https://ollama.com). Ollama has no login of its own, so
it is put behind Caddy, which adds HTTPS, an access token and the CORS headers the app needs.

## 1. A machine

Oracle Cloud Always Free gives 4 Ampere (ARM) cores and 24 GB RAM in total across your VMs. A 4B
model needs about 4 GB of RAM and answers at a few words per second on 2 to 4 cores.

If the free allowance already runs something else (for example ERPNext), either give the AI its own
small VM from what is left, or keep the model small (`qwen3:1.7b`, `gemma3:1b`) so the other app
keeps its memory.

Open ports 80 and 443 in the VM's security list and in its firewall:

```bash
sudo iptables -I INPUT -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

Point a DNS name at the VM's public IP, for example `ai.example.com`. (A Cloudflare Tunnel works
too and needs no open ports; then skip Caddy's TLS and let the tunnel serve HTTPS.)

## 2. Ollama

```bash
curl -fsSL https://ollama.com/install.sh | sh
ollama pull qwen3:4b          # or gemma3:4b, llama3.2:3b, qwen3:1.7b
```

Ollama listens on 127.0.0.1:11434 only, which is what we want: Caddy is the only way in.

## 3. Caddy with a token

```bash
sudo apt install -y caddy
openssl rand -hex 24          # this is your token; paste it into Kosh later
```

`/etc/caddy/Caddyfile` (replace the two addresses and the token):

```
ai.example.com {
	@preflight method OPTIONS
	header {
		Access-Control-Allow-Origin "https://kosh.example.com"
		Access-Control-Allow-Headers "authorization, content-type"
		Access-Control-Allow-Methods "GET, POST, OPTIONS"
		Access-Control-Max-Age "86400"
		-Server
	}
	respond @preflight 204

	@denied not header Authorization "Bearer PASTE_YOUR_TOKEN_HERE"
	respond @denied 401

	reverse_proxy 127.0.0.1:11434 {
		header_up Host localhost:11434
	}
}
```

```bash
sudo systemctl reload caddy
curl -H "Authorization: Bearer PASTE_YOUR_TOKEN_HERE" https://ai.example.com/api/tags
```

## 4. In Kosh

Home › Settings › AI › My server: address `https://ai.example.com`, model `qwen3:4b`, token as
above, then Test connection.

What reaches the server: your question, recent chat lines, and a summary of balances, recent
entries and notes. Card numbers, ID numbers, CVVs, PINs and photos are never included. Ollama keeps
nothing after answering unless you turn on its logging.
