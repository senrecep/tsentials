CREATE TABLE outbox_messages (
  id               text        PRIMARY KEY,
  type             text        NOT NULL,
  content          text        NOT NULL,
  occurred_at      timestamptz NOT NULL,
  next_attempt_at  timestamptz NOT NULL,
  attempts         integer     NOT NULL DEFAULT 0,
  claim_token      text,
  lease_until      timestamptz,
  processed_at     timestamptz,
  dead_lettered_at timestamptz,
  error            text
);
CREATE INDEX outbox_messages_due ON outbox_messages (occurred_at, id)
  WHERE processed_at IS NULL AND dead_lettered_at IS NULL;
