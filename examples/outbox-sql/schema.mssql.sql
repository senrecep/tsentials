CREATE TABLE outbox_messages (
  id               nvarchar(64)      NOT NULL PRIMARY KEY,
  type             nvarchar(256)     NOT NULL,
  content          nvarchar(max)     NOT NULL,
  occurred_at      datetimeoffset(3) NOT NULL,
  next_attempt_at  datetimeoffset(3) NOT NULL,
  attempts         int               NOT NULL DEFAULT 0,
  claim_token      nvarchar(64)      NULL,
  lease_until      datetimeoffset(3) NULL,
  processed_at     datetimeoffset(3) NULL,
  dead_lettered_at datetimeoffset(3) NULL,
  error            nvarchar(max)     NULL
);
CREATE INDEX outbox_messages_due ON outbox_messages (occurred_at, id)
  WHERE processed_at IS NULL AND dead_lettered_at IS NULL;
