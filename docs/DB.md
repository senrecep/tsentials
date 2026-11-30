# Database guide

`tsentials/db` has two small tools for code that talks to a SQL database:

- A transaction runner that runs work after the commit (send the email only when the order is saved).
- Translation of SQLSTATE error codes to `AppError` values, so a unique violation becomes a `Conflict` failure instead of an exception.

The module has no runtime dependencies and works with any client. You connect your client through a small interface.

- [After-commit callbacks](#after-commit-callbacks)
- [The transaction runner](#the-transaction-runner)
- [Writing an adapter](#writing-an-adapter)
- [Database errors](#database-errors)
- [Retrying deadlocks and serialization failures](#retrying-deadlocks-and-serialization-failures)

## After-commit callbacks

Some work must run only when the transaction commits: sending an email, publishing a message, clearing a cache. `onCommitted(callback)` queues it.

- Callbacks run after the outermost transaction commits, in the order they were added, one at a time.
- A rollback drops the callbacks of the unit that rolled back. A nested unit that rolls back drops only its own callbacks.
- When the adapter retries a transaction, the callbacks of the failed attempt are dropped.
- With no open unit, the callback runs now.
- A queued callback gets `undefined` as its signal: the request that added it may have ended by the time it runs.
- Every callback runs even when one fails. Then the call rejects with an `AggregateError` whose message ends with "The transaction is committed.". The data is saved; only the follow-up work failed.

`createCommitCallbacks()` is the queue on its own, for code that opens and closes transactions itself:

```ts
import { createCommitCallbacks } from 'tsentials/db';

const callbacks = createCommitCallbacks();
const sent: string[] = [];

const mark = callbacks.begin(); // a transaction starts
await callbacks.onCommitted(() => void sent.push('welcome email'));
console.log(sent); // []
await callbacks.complete(mark, true); // the transaction committed
console.log(sent); // [ 'welcome email' ]

const again = callbacks.begin();
await callbacks.onCommitted(() => void sent.push('never sent'));
await callbacks.complete(again, false); // rolled back
console.log(sent, callbacks.depth); // [ 'welcome email' ] 0
```

## The transaction runner

`createTransactionRunner(adapter)` runs work in a transaction and drives the callback queue for you.

- `execute(work, options?)` opens a transaction, runs `work(tx, signal)` and commits.
- When `work` throws, the transaction rolls back and `execute` rejects with the same error.
- `shouldCommit(value)` decides whether to commit. The default commits unless the value is a failed `Result`. On a rollback by `shouldCommit`, `execute` still resolves with the value.
- An `execute` inside `work` opens a nested unit: a savepoint when the adapter has `nested`, otherwise it joins the outer transaction.
- A joined unit cannot roll back alone. When it throws or `shouldCommit` returns false, it marks the whole transaction for rollback: the outermost `execute` rolls back and rejects with an error, even when the outer `work` caught the inner error. Give the adapter `nested` if a unit must roll back on its own.
- `current()` returns the transaction of the innermost open unit. `depth` is the number of open units.
- A signal that is already aborted rejects with `signal.reason` before the transaction starts.
- Create one runner per request. Calls to `execute` on one runner must not run at the same time; nested calls from inside `work` are fine when you await them one at a time (not in `Promise.all`).

This example uses an in-memory adapter: a transaction works on a copy and writes it back on commit.

```ts
import { createTransactionRunner, type TransactionAdapter } from 'tsentials/db';
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';

type Tx = { users: string[] };
const saved: string[] = [];

const memory: TransactionAdapter<Tx> = {
  async transaction(fn) {
    const tx = { users: [...saved] };
    const value = await fn(tx); // a throw skips the write-back: rollback
    saved.splice(0, saved.length, ...tx.users);
    return value;
  },
  async nested(outer, fn) {
    const tx = { users: [...outer.users] };
    const value = await fn(tx);
    outer.users.splice(0, outer.users.length, ...tx.users);
    return value;
  },
};

const runner = createTransactionRunner(memory);
const emails: string[] = [];

const register = (email: string) =>
  runner.execute(async (tx) => {
    if (tx.users.includes(email)) return Result.failure<string>(Err.conflict('User.Exists', 'The user exists.'));
    tx.users.push(email);
    await runner.onCommitted(() => void emails.push(`welcome ${email}`));
    return Result.success(email);
  });

await runner.execute(async () => {
  await register('ada@example.com');
  const second = await register('ada@example.com'); // a savepoint that rolls back
  console.log(second.ok); // false
  await register('alan@example.com');
});

console.log(saved); // [ 'ada@example.com', 'alan@example.com' ]
console.log(emails); // [ 'welcome ada@example.com', 'welcome alan@example.com' ]
```

To use the runner from a mediator handler, create it per request and pass it in through a closure or your DI container.

## Writing an adapter

`TransactionAdapter<Tx>` has two methods:

- `transaction(fn, signal)` opens a transaction, calls `fn(tx)`, commits when `fn` resolves and rolls back when it rejects.
- `nested(tx, fn, signal)` (optional) opens a savepoint inside `tx`, releases it when `fn` resolves and rolls back to it when `fn` rejects.

Rules:

- An adapter may call `fn` again only for transient database errors (deadlock, serialization failure). It must not retry other errors, including the value the runner throws to roll back, and it must reject with the thrown value unchanged.
- Without `nested`, an inner unit joins the outer transaction. When the inner unit throws or `shouldCommit` returns false, the whole transaction rolls back and the outermost `execute` rejects (see above).

Prisma has interactive transactions but no savepoints, so its adapter has no `nested`. A failed inner unit rolls back the whole transaction:

```ts no-run
import { createTransactionRunner, type TransactionAdapter } from 'tsentials/db';

// The parts of a Prisma client this adapter uses.
type PrismaTx = { user: { create(args: { data: { email: string } }): Promise<unknown> } };
declare const prisma: PrismaTx & { $transaction<T>(fn: (tx: PrismaTx) => Promise<T>): Promise<T> };

const prismaAdapter: TransactionAdapter<PrismaTx> = {
  transaction: (fn) => prisma.$transaction(fn),
};

const runner = createTransactionRunner(prismaAdapter);
await runner.execute(async (tx) => {
  await tx.user.create({ data: { email: 'ada@example.com' } });
  await runner.onCommitted(() => console.log('send the welcome email'));
});
```

Drizzle opens a savepoint when you call `transaction` on a transaction:

```ts no-run
import { createTransactionRunner, type TransactionAdapter } from 'tsentials/db';

// The parts of a Drizzle database this adapter uses.
type DrizzleTx = { transaction<T>(fn: (tx: DrizzleTx) => Promise<T>): Promise<T> };
declare const db: DrizzleTx;

const drizzleAdapter: TransactionAdapter<DrizzleTx> = {
  transaction: (fn) => db.transaction(fn),
  nested: (tx, fn) => tx.transaction(fn),
};

const runner = createTransactionRunner(drizzleAdapter);
```

With a plain client, send `BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT name`, `RELEASE name` and `ROLLBACK TO name` yourself. Use one connection for the whole transaction.

## Database errors

Most SQL databases report errors with a five-character SQLSTATE code. `translateSqlState(error)` turns the codes below into an `AppError` and returns `undefined` for anything else.

| SQLSTATE | `SqlState` key | Error code | Type | Retryable |
|----------|----------------|------------|------|-----------|
| 23505 | `UniqueViolation` | `Db.UniqueViolation` | Conflict | no |
| 23503 | `ForeignKeyViolation` | `Db.ForeignKeyViolation` | Conflict | no |
| 23514 | `CheckViolation` | `Db.CheckViolation` | Validation | no |
| 23502 | `NotNullViolation` | `Db.NotNullViolation` | Validation | no |
| 40001 | `SerializationFailure` | `Db.SerializationFailure` | Conflict | yes |
| 40P01 | `DeadlockDetected` | `Db.DeadlockDetected` | Conflict | yes |

- It reads `sqlState` (mysql2) and then `code` (node-postgres, postgres.js), on the error and along its `.cause` chain. Errors wrapped by a query builder still match. A cycle in the chain is safe.
- mysql2 reports a duplicate key (errno 1062) and a missing foreign key row (1452) as SQLSTATE `23000`, which is not translated. On MySQL, put a translator on `errno` in front of `translateSqlState` (see below).
- The description is a fixed text. The driver's message and details are never copied: they can hold row values such as an email address.
- Metadata holds `sqlState`, and `retryable: true` for the two retryable codes.

`tryDb(fn, options?)` runs `fn` and returns a `Result`:

- The value becomes a success.
- An error a translator recognizes becomes a failure.
- Any other error is rethrown unchanged. A lost connection is not an expected outcome.
- A caller abort rejects with `signal.reason`.

```ts
import { SqlState, translateSqlState, tryDb } from 'tsentials/db';

// node-postgres throws errors shaped like this one.
const duplicate = Object.assign(new Error('duplicate key value violates unique constraint "users_email_key"'), {
  code: SqlState.UniqueViolation,
});

const r = await tryDb(async () => {
  throw duplicate;
});
if (!r.ok) console.log(r.errors[0]?.code, r.errors[0]?.type); // Db.UniqueViolation Conflict

const wrapped = new Error('Failed query', { cause: duplicate });
console.log(translateSqlState(wrapped)?.description); // The record already exists.

try {
  await tryDb(async () => {
    throw new Error('connection refused');
  });
} catch (e) {
  console.log((e as Error).message); // connection refused
}
```

`translators` replaces the default list `[translateSqlState]`. `composeDbErrorTranslators(...translators)` combines translators; the first one that returns an error wins. Use it for clients without SQLSTATE codes, such as SQLite or Prisma:

```ts
import { composeDbErrorTranslators, type DbErrorTranslator, translateSqlState, tryDb } from 'tsentials/db';
import { Err } from 'tsentials/errors';

// node:sqlite sets errcode 2067 (SQLITE_CONSTRAINT_UNIQUE); Prisma uses code 'P2002'.
const uniqueViolation: DbErrorTranslator = (e) => {
  const { errcode, code } = (e ?? {}) as { errcode?: unknown; code?: unknown };
  return errcode === 2067 || code === 'P2002' ? Err.conflict('Db.UniqueViolation', 'The record already exists.') : undefined;
};

const translate = composeDbErrorTranslators(uniqueViolation, translateSqlState);
console.log(translate({ code: 'P2002' })?.code); // Db.UniqueViolation
console.log(translate({ code: '40P01' })?.code); // Db.DeadlockDetected

const r = await tryDb(
  async () => {
    throw { errcode: 2067 };
  },
  { translators: [translate] },
);
console.log(r.ok); // false
```

## Retrying deadlocks and serialization failures

A deadlock or a serialization failure means the transaction can succeed when you run it again. `isTransientDbError(error)` is true for those two errors only.

The default retry rule of `tsentials/resilience` retries every `Conflict`, and a unique violation is a `Conflict` too. Running an insert again will not fix a duplicate key, so pass `shouldRetry: isTransientDbError` to `withRetry` or `retryIfFailed`.

Retry the whole transaction: wrap the outermost `runner.execute` in `tryDb`, and `tryDb` in `retryIfFailed`. A deadlock can come from a statement inside `work` or from the `COMMIT`; either way `execute` rejects with the driver error, `tryDb` turns it into a retryable failure, and `retryIfFailed` runs the transaction again. When `work` returns a `Result`, `tryDb` gives a nested `Result`; `Result.flatten` unwraps it.

```ts
import { createTransactionRunner, isTransientDbError, SqlState, type TransactionAdapter, tryDb } from 'tsentials/db';
import { retryIfFailed } from 'tsentials/resilience';
import { Result } from 'tsentials/result';

const saved: string[] = [];
let commits = 0;

// The first COMMIT fails with a serialization failure, as Postgres does under SERIALIZABLE.
const memory: TransactionAdapter<string[]> = {
  async transaction(fn) {
    const tx = [...saved];
    const value = await fn(tx);
    if (++commits === 1) throw Object.assign(new Error('could not serialize access'), { code: SqlState.SerializationFailure });
    saved.splice(0, saved.length, ...tx);
    return value;
  },
};

const runner = createTransactionRunner(memory);
const emails: string[] = [];

const placeOrder = () =>
  runner.execute(async (tx) => {
    tx.push('order-1');
    await runner.onCommitted(() => void emails.push('order-1 email'));
    return Result.success('order-1');
  });

const r = await retryIfFailed(async () => Result.flatten(await tryDb(placeOrder)), {
  maxAttempts: 3,
  delay: 10,
  shouldRetry: isTransientDbError,
});
console.log(r.ok, saved, emails); // true [ 'order-1' ] [ 'order-1 email' ]
```

- Retry only the outermost `execute`. A nested unit runs inside a transaction that the database has already aborted.
- An `AggregateError` from `execute` or `complete` means the data is committed; only after-commit callbacks failed. Never retry it, or the transaction is written twice. With `shouldRetry: isTransientDbError` it is not retried: `tryDb` rethrows it, and the retry turns it into an `Unexpected` failure without `retryable` metadata.
- Never wrap `execute` in `withRetry` or `retryIfFailed` without `shouldRetry`. The default rule retries thrown values, including that `AggregateError`.
- Your own retry loop must check `isTransientDbError` too.

A simpler case: one statement outside a transaction.

```ts
import { isTransientDbError, SqlState, tryDb } from 'tsentials/db';
import { retryIfFailed } from 'tsentials/resilience';

let calls = 0;
const saveOrder = () =>
  tryDb(async () => {
    calls++;
    if (calls < 3) throw Object.assign(new Error('deadlock detected'), { code: SqlState.DeadlockDetected });
    return 'order-1';
  });

const saved = await retryIfFailed(saveOrder, { maxAttempts: 3, delay: 10, shouldRetry: isTransientDbError });
console.log(saved, calls); // { ok: true, value: 'order-1' } 3
```
