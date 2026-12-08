#!/usr/bin/env bash
# Deploy the Kozu sync server (worker/) to YOUR Cloudflare account.
# Leaves worker/ and the root wrangler.jsonc alone: it writes its own config, deploy/sync/wrangler.self.jsonc
# (git-ignored), with your D1 database id.
#
#   bash deploy/sync/deploy.sh                    # Worker "kozu-sync", database "kozu-sync"
#   KOZU_SYNC_NAME=my-sync bash deploy/sync/deploy.sh
#   bash deploy/sync/deploy.sh --invite           # also ask for an invite code (stored as a secret)
#   KOZU_SYNC_ORIGINS=https://kozu.example.com bash deploy/sync/deploy.sh   # let your web app call it
#
# Safe to run again: it reuses the database, re-applies the schema (CREATE ... IF NOT EXISTS) and redeploys.
# Works on Linux, macOS, WSL and Git Bash on Windows. Needs Node.js 20 or newer.
set -euo pipefail

NAME="${KOZU_SYNC_NAME:-kozu-sync}"
DB="${KOZU_SYNC_DB:-$NAME}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
CONFIG="$HERE/wrangler.self.jsonc"
ORIGINS="${KOZU_SYNC_ORIGINS:-}"

cd "$ROOT"
say() { printf '\n== %s\n' "$*"; }

say "1/5 Tools"
[ -d node_modules/wrangler ] || npm ci --no-audit --no-fund
WR=(npx --no-install wrangler)

say "2/5 Cloudflare sign-in"
# A CLOUDFLARE_API_TOKEN in the environment also works (for CI); otherwise this opens the browser once.
if "${WR[@]}" whoami 2>&1 | grep -qi "not authenticated"; then
  "${WR[@]}" login
fi

say "3/5 D1 database \"$DB\""
# A first config without the database, so wrangler never touches the root wrangler.jsonc.
[ -f "$CONFIG" ] || printf '{ "name": "%s", "main": "../../worker/index.js", "compatibility_date": "2026-11-01" }
' "$NAME" > "$CONFIG"
db_id() {
  "${WR[@]}" d1 list --json -c "$CONFIG" 2>/dev/null | node -e '
    let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
      const start = s.indexOf("[");
      const list = start < 0 ? [] : JSON.parse(s.slice(start));
      const hit = list.find((d) => d.name === process.argv[1]);
      if (hit) process.stdout.write(hit.uuid);
    });' "$DB"
}
ID="$(db_id)"
if [ -z "$ID" ]; then
  "${WR[@]}" d1 create "$DB" -c "$CONFIG" </dev/null
  ID="$(db_id)"
fi
[ -n "$ID" ] || { echo "Could not find or create the D1 database \"$DB\"." >&2; exit 1; }
echo "Database id: $ID"

cat > "$CONFIG" <<EOF
{
  // Made by deploy/sync/deploy.sh for your own Cloudflare account. Git-ignored; do not commit.
  "\$schema": "../../node_modules/wrangler/config-schema.json",
  "name": "$NAME",
  "main": "../../worker/index.js",
  "compatibility_date": "2026-11-01",
  "d1_databases": [
    { "binding": "DB", "database_name": "$DB", "database_id": "$ID" }
  ],
  "observability": { "enabled": true },
  // Web addresses (comma-separated) allowed to call the API from a browser, for your own web app.
  "vars": { "ALLOWED_ORIGINS": "$ORIGINS" },
  // Per-address limits: all API calls, and making new vaults. Any unused integer ids work.
  "ratelimits": [
    { "name": "API_LIMIT", "namespace_id": "4101", "simple": { "limit": 120, "period": 60 } },
    { "name": "REGISTER_LIMIT", "namespace_id": "4102", "simple": { "limit": 5, "period": 60 } }
  ]
}
EOF

say "4/5 Tables"
"${WR[@]}" d1 execute "$DB" --remote --file=worker/schema.sql -y -c "$CONFIG"

say "5/5 Deploy"
"${WR[@]}" deploy -c "$CONFIG"

if [ "${1:-}" = "--invite" ]; then
  echo
  echo "Type an invite code. Only phones that enter it can start a new vault on this server."
  "${WR[@]}" secret put INVITE_CODE -c "$CONFIG"
fi

cat <<EOF

Done. Check it: open https://$NAME.<your-subdomain>.workers.dev/api/v1/health (the deploy output above shows
the exact address); it should answer {"ok":true,...}.
In Kozu: Settings > Sync > server address = that https address (without /api/...), and the invite code if
you set one.
EOF
