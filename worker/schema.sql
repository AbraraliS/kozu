-- Kosh sync server. Stores only ciphertext; see README "Security".
CREATE TABLE IF NOT EXISTS vaults (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  keyinfo TEXT NOT NULL,
  keyinfo_changed INTEGER NOT NULL DEFAULT 0,
  seq INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  join_hash TEXT,   -- hash of the join secret in link codes
  reset_hash TEXT,  -- hash of a proof only a vault-key holder can make
  totp TEXT         -- 2FA: {"s": key, "last": step, "fails": n, "until": ms}
);
-- Existing servers: ALTER TABLE vaults ADD COLUMN join_hash TEXT; ... reset_hash TEXT; ... totp TEXT;

CREATE TABLE IF NOT EXISTS records (
  vault_id TEXT NOT NULL,
  id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  blob TEXT NOT NULL,
  PRIMARY KEY (vault_id, id)
);
CREATE INDEX IF NOT EXISTS records_seq ON records (vault_id, seq);

-- Read-only note links made by the Kozu web app (web/). Ciphertext only: the key is in the link's #fragment.
CREATE TABLE IF NOT EXISTS shares (
  id TEXT PRIMARY KEY,
  vault_id TEXT NOT NULL,
  blob TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  mode TEXT NOT NULL DEFAULT 'public', -- public (key in the link) or private (password)
  salt TEXT,                           -- private: Argon2id salt (public value)
  kdf TEXT,                            -- private: Argon2id settings (JSON)
  burn INTEGER NOT NULL DEFAULT 0,     -- 1: opened once, then deleted
  claim_hash TEXT,                     -- private/burn: hash of the claim token derived from the key
  fails INTEGER NOT NULL DEFAULT 0     -- wrong passwords so far
);
CREATE INDEX IF NOT EXISTS shares_vault ON shares (vault_id, expires_at);

-- One-time slots for linking a browser from the phone's camera (QR). Ciphertext only, 3 minutes.
CREATE TABLE IF NOT EXISTS pairs (
  id TEXT PRIMARY KEY,
  claim_hash TEXT NOT NULL, -- hash of the browser's claim secret (never in the QR)
  blob TEXT,
  expires_at INTEGER NOT NULL
);

-- Browsers that chose "Stay signed in". secret seals the browser's stored session; refresh_hash is the hash of the
-- current sign-in cookie (it changes on every use).
CREATE TABLE IF NOT EXISTS web_devices (
  id TEXT PRIMARY KEY,
  vault_id TEXT NOT NULL,
  label TEXT NOT NULL,
  secret TEXT NOT NULL,
  refresh_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS web_devices_vault ON web_devices (vault_id, expires_at);
