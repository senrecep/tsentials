---
name: tsentials-db
description: Use when code writes to a SQL database through Prisma, Drizzle, Kysely or a plain driver and needs after-commit work or Result-based database errors with tsentials/db. createTransactionRunner(adapter) runs work in a transaction or savepoint and runs onCommitted callbacks after the outermost commit only; createCommitCallbacks is the queue on its own. translateSqlState maps SQLSTATE codes (unique, foreign key, check, not null, serialization failure, deadlock) to AppError without copying driver messages; tryDb returns Result<T> and rethrows unknown errors; isTransientDbError is the shouldRetry for retrying deadlocks only.
---

# tsentials/db

Two tools for code that uses a SQL database. Both work with any client and add no dependencies.

- A transaction runner with after-commit callbacks: send the email only when the order is saved.
- SQLSTATE translation: a unique violation becomes a `Conflict` failure instead of an exception.

Subpath-only: import from `tsentials/db`, never from the root `tsentials` entry. Full guide: `docs/DB.md`.

## When to use

- Work must run only after a commit: emails, messages, cache invalidation.
- A handler should return a `Result` for a duplicate key or a missing foreign key row instead of throwing.
- A transaction should be retried on a deadlock or a serialization failure, and only then.

## Import

```ts ignore
import {
  createTransactionRunner, createCommitCallbacks,
  tryDb, translateSqlState, composeDbErrorTranslators, isTransientDbError, SqlState,
} from 'tsentials/db';
import type {
  TransactionAdapter, TransactionRunner, TransactionOptions, TransactionCallbacks,
  CommitCallbacks, CommitCallback, DbErrorTranslator, TryDbOptions,
} from 'tsentials/db';
```

## Transaction runner

```ts
import { createTransactionRunner, type TransactionAdapter } from 'tsentials/db';
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';

// In-memory adapter: a transaction works on a copy and writes it back on commit.
type Tx = { rows: string[] };
const saved: string[] = [];
const memory: TransactionAdapter<Tx> = {
  async transaction(fn) {
    const tx = { rows: [...saved] };
    const value = await fn(tx);
    saved.splice(0, saved.length, ...tx.rows);
    return value;
  },
  async nested(outer, fn) {
    const tx = { rows: [...outer.rows] };
    const value = await fn(tx);
    outer.rows.splice(0, outer.rows.length, ...tx.rows);
    return value;
  },
};

const runner = createTransactionRunner(memory); // one runner per request
const sent: string[] = [];

await runner.execute(async (tx) => {
  tx.rows.push('order-1');
  await runner.onCommitted(() => void sent.push('order-1 email'));

  // A nested unit is a savepoint. A failed Result rolls it back and drops only its callbacks.
  const inner = await runner.execute(async (t) => {
    t.rows.push('order-2');
    await runner.onCommitted(() => void sent.push('order-2 email'));
    return Result.failure<void>(Err.conflict('Order.Duplicate', 'duplicate'));
  });
  console.log(inner.ok, sent); // false []
});

console.log(saved, sent); // [ 'order-1' ] [ 'order-1 email' ]
```

- `execute(work, { shouldCommit?, signal? })`: commits unless `work` throws (rolls back, rejects with the same error) or `shouldCommit(value)` is false. The default `shouldCommit` is false only for a failed `Result`. A rollback by `shouldCommit` still resolves with the value.
- `onCommitted(cb, signal?)`: queued until the outermost commit; with no open unit it runs now with `signal`. Queued callbacks run in order with `undefined` as their signal.
- Every callback runs. If any fail, `execute` (or `complete`) rejects with an `AggregateError` whose message ends with "The transaction is committed.".
- A rollback drops the callbacks of that unit only. When the adapter retries a transaction, the failed attempt's callbacks are dropped.
- `current()` is the innermost transaction; `depth` counts open units.
- `createCommitCallbacks()` is the queue alone: `begin()` returns a mark, `complete(mark, committed)` closes the unit.

## Adapters

```ts no-run
import type { TransactionAdapter } from 'tsentials/db';

type PrismaTx = { user: { create(args: { data: { email: string } }): Promise<unknown> } };
declare const prisma: PrismaTx & { $transaction<T>(fn: (tx: PrismaTx) => Promise<T>): Promise<T> };
// No savepoints in Prisma: an inner execute joins the outer transaction, and its rollback rolls back everything.
export const prismaAdapter: TransactionAdapter<PrismaTx> = { transaction: (fn) => prisma.$transaction(fn) };

type DrizzleTx = { transaction<T>(fn: (tx: DrizzleTx) => Promise<T>): Promise<T> };
declare const db: DrizzleTx;
// tx.transaction() opens a savepoint in Drizzle.
export const drizzleAdapter: TransactionAdapter<DrizzleTx> = {
  transaction: (fn) => db.transaction(fn),
  nested: (tx, fn) => tx.transaction(fn),
};
```

## Database errors

```ts
import { composeDbErrorTranslators, type DbErrorTranslator, isTransientDbError, SqlState, translateSqlState, tryDb } from 'tsentials/db';
import { Err } from 'tsentials/errors';
import { retryIfFailed } from 'tsentials/resilience';

const pgError = (code: string) => Object.assign(new Error('driver text with row values'), { code });

const r = await tryDb(async () => {
  throw new Error('Failed query', { cause: pgError(SqlState.UniqueViolation) });
});
if (!r.ok) console.log(r.errors[0]?.code, r.errors[0]?.description); // Db.UniqueViolation The record already exists.

// Clients without SQLSTATE (SQLite, Prisma): add your own translator in front.
const prismaUnique: DbErrorTranslator = (e) =>
  (e as { code?: unknown } | null)?.code === 'P2002' ? Err.conflict('Db.UniqueViolation', 'The record already exists.') : undefined;
const translate = composeDbErrorTranslators(prismaUnique, translateSqlState);
console.log(translate({ code: 'P2002' })?.code); // Db.UniqueViolation

// Retry only deadlocks and serialization failures.
let calls = 0;
const out = await retryIfFailed(
  () =>
    tryDb(async () => {
      if (++calls < 2) throw pgError(SqlState.DeadlockDetected);
      return 'saved';
    }),
  { delay: 1, shouldRetry: isTransientDbError },
);
console.log(out.ok, calls); // true 2
```

| SQLSTATE | Code | Type | `retryable` metadata |
|----------|------|------|-----------|
| 23505 | `Db.UniqueViolation` | Conflict | |
| 23503 | `Db.ForeignKeyViolation` | Conflict | |
| 23514 | `Db.CheckViolation` | Validation | |
| 23502 | `Db.NotNullViolation` | Validation | |
| 40001 | `Db.SerializationFailure` | Conflict | `true` |
| 40P01 | `Db.DeadlockDetected` | Conflict | `true` |

- `translateSqlState` reads `sqlState` then `code` (a five-character `[0-9A-Z]` value) on the error and along `.cause`, with a cycle guard. Other codes return `undefined`. mysql2 reports a duplicate key (errno 1062) and a missing foreign key row (1452) as `23000`, which is not translated: add a translator on `errno` in front of `translateSqlState`.
- Descriptions are fixed texts. Metadata holds only `sqlState` and `retryable`.
- `tryDb(fn, { translators?, signal? })`: `translators` replaces the default `[translateSqlState]`. An untranslated error is rethrown. A caller abort rejects with `signal.reason`.

## Gotchas

- The default retry rule of `tsentials/resilience` retries every `Conflict`, including a unique violation. Always pass `shouldRetry: isTransientDbError` when retrying database work.
- Retry the whole transaction: `retryIfFailed(async () => Result.flatten(await tryDb(() => runner.execute(work))), { shouldRetry: isTransientDbError })`. `Result.flatten` is needed when `work` returns a `Result`. Retry only the outermost `execute`.
- An `AggregateError` from `execute` or `complete` means the data is committed. Never retry it. Never wrap `execute` in a retry without `shouldRetry`: the default rule retries thrown values, so the transaction would be written twice.
- With `shouldRetry`, a thrown value reaches the predicate as `Unexpected` without metadata, so errors `tryDb` rethrows are not retried.
- One runner per request. Concurrent `execute` calls on one runner are not supported; nested calls from inside `work` are, when awaited one at a time (not in `Promise.all`).
- An adapter may call `fn` again only for transient database errors (deadlock, serialization failure). It must not retry other errors, including the value the runner throws to roll back, and must reject with the thrown value unchanged.
- Without `nested`, an inner unit cannot roll back alone. When it throws or `shouldCommit` is false, the whole transaction rolls back and the outermost `execute` rejects, even if the outer `work` caught the inner error.
- Do not use the deprecated mediator `transactionBehavior` for new code. Call `runner.execute` from your handler or a small `GenericBehavior`.

## Related skills

- `tsentials-resilience`: `retryIfFailed`, `withRetry` and `shouldRetry`.
- `tsentials-errors`: `AppError`, `ErrorType` and metadata.
- `tsentials-result`: `Result<T>` and the abort helpers.
