# Idempotency on PostgreSQL

`contract.test.mjs` runs `describeIdempotencyStoreContract` against `SqlIdempotencyStore` on a real PostgreSQL database, with a `pg` Pool as the executor.

```sh
docker run --rm -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:17-alpine
npm install
npm test
```

`DATABASE_URL` overrides `postgres://postgres:postgres@localhost:5432/postgres`. The table is in `schema.sql` (the same statements as `SqlIdempotencyScripts.postgres.createTable`), and the test creates it. Earlier versions of this example created `idempotency_records` with other columns; the store does not use that table, so drop it once its records no longer matter. The store reads time from the database, so the suite uses short leases and waits in real time (a few seconds in total).

How to use the store with a business transaction, in webhooks and in `observe` mode: [SQL](../../docs/IDEMPOTENCY.md#sql), [Money and credits: a transactional SQL store](../../docs/IDEMPOTENCY.md#money-and-credits-a-transactional-sql-store) and [Webhooks](../../docs/IDEMPOTENCY.md#webhooks).

## Database time

Every lease and retention comparison uses the database clock, `(extract(epoch from clock_timestamp()) * 1000)::bigint`, so application servers with skewed clocks agree on when a lease ends. The store uses `clock_timestamp()` instead of `now()`, because `now()` is frozen for the whole transaction and a store inside a long business transaction would compare against stale time. `leaseMs` and `retentionMs` are query parameters.

## Transactions

`new SqlIdempotencyStore(client)` with the transaction's client makes the idempotency record commit or roll back with the business work. With a pool, each statement autocommits.

On a transaction's client the store's queries run one at a time, so a heartbeat `extend` can wait behind a slow business query. For long handlers, give the store a separate pool or client.

## Lease extension

`extend` is one `UPDATE` that moves `expires_at` only while the row is live, in flight and holds the caller's token. It never revives an expired lease and never touches a completed record. The engine calls it every `leaseMs / 3` while the handler runs.

On a transaction's client the heartbeat statements run inside that transaction. There the uncommitted row already blocks other reserves until commit. A failed statement aborts the transaction, so the next `extend` fails too, and in `enforce` the handler's signal aborts with `ReservationLost`.

## Observe mode

In `observe` every call runs, so create the store with the pool, not the transaction's client. Each `reserve` and `complete` then autocommits in its own short statement, and a duplicate does not wait on a business transaction. This is not atomic with the business work: a rollback after the handler leaves a completed record, and `enforce` replays completed records. Give observe its own namespace (for example `orders.observe`), and read the mode once per call so the store, the namespace and the mode agree.
