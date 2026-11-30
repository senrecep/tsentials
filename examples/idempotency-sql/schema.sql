-- The table of SqlIdempotencyStore on PostgreSQL, the same as SqlIdempotencyScripts.postgres.createTable.
-- key_hash is the hex SHA-256 of idempotencyStorageKey(...). expires_at is epoch milliseconds:
-- the lease end while payload is NULL (in flight), the retention end once the payload is stored.
CREATE TABLE IF NOT EXISTS "tsentials_idempotency" (
  key_hash text NOT NULL PRIMARY KEY,
  token text NOT NULL,
  fingerprint text NOT NULL,
  payload text NULL,
  expires_at bigint NOT NULL
);

-- Speeds up store.purgeExpired().
CREATE INDEX IF NOT EXISTS "tsentials_idempotency_expires_at_idx" ON "tsentials_idempotency" (expires_at);
