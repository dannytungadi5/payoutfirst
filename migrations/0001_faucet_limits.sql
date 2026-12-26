-- The faucet's two limits, in a store that can claim a slot atomically.
-- Apply with: wrangler d1 execute <database> --file migrations/0001_faucet_limits.sql
-- The faucet uses this path only when the DB binding is present; without it the KV path stays, and
-- the response says which one answered.

CREATE TABLE IF NOT EXISTS faucet_address (
  address TEXT PRIMARY KEY,
  at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS faucet_ip (
  ip_hour TEXT PRIMARY KEY,
  n       INTEGER NOT NULL DEFAULT 0
);
