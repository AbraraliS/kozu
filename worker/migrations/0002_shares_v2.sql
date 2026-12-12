-- Kozu 1.25: private (password) and one-time share links. For servers set up before 1.25:
--   npx wrangler d1 execute kozu --remote --file=worker/migrations/0002_shares_v2.sql -y
ALTER TABLE shares ADD COLUMN mode TEXT NOT NULL DEFAULT 'public';
ALTER TABLE shares ADD COLUMN salt TEXT;
ALTER TABLE shares ADD COLUMN kdf TEXT;
ALTER TABLE shares ADD COLUMN burn INTEGER NOT NULL DEFAULT 0;
ALTER TABLE shares ADD COLUMN claim_hash TEXT;
ALTER TABLE shares ADD COLUMN fails INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS shares_expiry ON shares (expires_at);
