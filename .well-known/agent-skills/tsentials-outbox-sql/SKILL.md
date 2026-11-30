---
name: tsentials-outbox-sql
description: Use when the transactional outbox (tsentials/outbox) must live in a PostgreSQL, SQL Server or SQLite table. createSqlOutboxStore({ client, dialect, table?, columns? }) is a ready OutboxStore over a one-method SqlClientLike that you write for your driver; add(messages, { tx }) inserts in your transaction. outboxClaimSql(dialect, request, options) returns the claim statement as { sql, values } with validated, quoted identifiers. Includes the table DDL per dialect. No MySQL.
---

# tsentials/outbox-sql

A SQL `OutboxStore` for `tsentials/outbox`. Import from `tsentials/outbox-sql`; the root `tsentials` entry does not export it. No runtime dependencies: you pass a `SqlClientLike` that runs a statement on your driver. Full guide with the DDL per dialect: `docs/OUTBOX.md#sql-stores`.

## When to use

- You use `saveWithOutbox` and `createOutboxProcessor` with PostgreSQL, SQL Server or SQLite.
- You write your own store and only want the claim statement (`outboxClaimSql`).

Not for MySQL or MariaDB: their `UPDATE` has no `RETURNING`, so a claim cannot be one statement.

## Import

```ts no-run
import { createSqlOutboxStore, outboxClaimSql } from 'tsentials/outbox-sql';
import type { SqlClientLike, SqlOutboxStoreOptions, OutboxSqlDialect, OutboxSqlColumns, OutboxSqlOptions, SqlQuery } from 'tsentials/outbox-sql';
```

## The client

```ts ignore
interface SqlClientLike {
  query(sql: string, values: readonly unknown[], signal?: AbortSignal): Promise<readonly Record<string, unknown>[]>;
}
```

Return the rows as objects keyed by column alias; `[]` for statements without rows. The `tx` of `saveWithOutbox` is also a `SqlClientLike`, bound to the transaction.

## Store on SQLite

```ts
import { DatabaseSync } from 'node:sqlite';
import { createOutboxEvent, createOutboxEventRegistry, createOutboxProcessor, type OutboxEvent, toOutboxMessages } from 'tsentials/outbox';
import { createSqlOutboxStore, type SqlClientLike } from 'tsentials/outbox-sql';
import { Result } from 'tsentials/result';

const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE outbox_messages (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, content TEXT NOT NULL,
  occurred_at TEXT NOT NULL, next_attempt_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  claim_token TEXT, lease_until TEXT, processed_at TEXT, dead_lettered_at TEXT, error TEXT)`);

const client: SqlClientLike = {
  query: async (sql, values) => db.prepare(sql).all(...(values as (string | number | null)[])),
};
const store = createSqlOutboxStore({ client, dialect: 'sqlite' });

type Ping = OutboxEvent<'Ping'>;
const registry = createOutboxEventRegistry<Ping>().add('Ping');
await store.add(toOutboxMessages([createOutboxEvent('Ping', {})], registry), { tx: client }); // tx: your transaction's client

const processor = createOutboxProcessor({ store, registry, handler: async () => Result.ok() });
console.log(await processor.processBatch()); // 1
```

## Claim statement only

```ts
import { outboxClaimSql } from 'tsentials/outbox-sql';

const now = new Date('2026-01-01T00:00:00Z');
const claim = outboxClaimSql('sqlServer', { token: 't', batchSize: 10, now, leaseUntil: new Date(now.getTime() + 60_000) }, {
  table: 'dbo.outbox',
  columns: { occurredAt: 'created_at' },
});
console.log(claim.sql.startsWith('WITH due AS (SELECT TOP (@p1)'), claim.values[0]); // true 10
```

## Rules

- `dialect`: `'postgres'` (`$1` placeholders, `FOR UPDATE SKIP LOCKED`, `RETURNING`), `'sqlServer'` (`@p1`, `UPDLOCK, READPAST`, `OUTPUT inserted.*`), `'sqlite'` (`?`, `RETURNING`, SQLite 3.35+).
- Default table `outbox_messages`; may be `schema.table`. Default columns are snake_case: `id`, `type`, `content`, `occurred_at`, `next_attempt_at`, `attempts`, `claim_token`, `lease_until`, `processed_at`, `dead_lettered_at`, `error`. Rename any with `columns`.
- Names must match `[A-Za-z_][A-Za-z0-9_]*`; otherwise, for an unknown dialect, or for two fields mapped to the same column, `TypeError` at creation. Names are quoted (`"x"`, `[x]`), so PostgreSQL treats them as case-sensitive.
- Dates go to PostgreSQL and SQL Server as `Date`, to SQLite as ISO 8601 text. Rows are read back with `new Date(value)` and `Number(attempts)`.
- Claimed rows come back from the database unordered; the store sorts them by `occurredAt`, then `id`. With `outboxClaimSql` alone, sort them yourself.
- `add` inserts all messages in one statement. SQL Server allows 2 100 parameters, 5 per message: at most 400 messages per `add`. `release` sends one statement per 500 ids.
- The database picks the batch in its collation order, the store re-sorts in JavaScript string order: with custom ids and equal `occurredAt` the two can differ. Lower-case UUIDv7 ids agree everywhere.
- The contract passes on SQLite (test suite), PostgreSQL 17 and SQL Server 2022 (CI, `examples/outbox-sql`). Run `describeOutboxStoreContract` against your own database version.
- An aborted signal rejects before the statement runs; the signal is also passed to `query`.

## Gotchas

| Wrong | Right | Why |
|-------|-------|-----|
| `store.add(messages)` inside a transaction | `store.add(messages, { tx })` | Without `tx` it writes with `client`, outside your transaction |
| One shared SQLite connection with concurrent saves | One connection per transaction (a pool) | Statements of two saves mix across `await` |
| An enabled trigger on the SQL Server outbox table | No triggers on that table | The store uses `OUTPUT` without `INTO` (error 334) |
| `mssql` default binding of a `Date` | Bind dates as `sql.DateTimeOffset` | The default `datetime` rounds milliseconds |
| `dialect: 'mysql'` | Write a store with `SELECT ... FOR UPDATE SKIP LOCKED` then `UPDATE` in one transaction, and check it with `describeOutboxStoreContract` | No `RETURNING` in MySQL |

## Related skills

- `tsentials-outbox`: `saveWithOutbox`, the processor, the store interface and its contract suite.
