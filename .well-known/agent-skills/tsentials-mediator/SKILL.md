---
name: tsentials-mediator
description: Use when you need typed in-process request/response dispatch without a DI container. createMediator<RequestMap>() with register/send, handlers that return Result<T>, and pipeline behaviors for exception handling, validation and logging, with AbortSignal propagation. cachingBehavior, lockBehavior and transactionBehavior are deprecated (removed in 5.0); write a small GenericBehavior instead.
---

# tsentials/mediator

A typed in-process mediator. Handlers return `Result`, and behaviors wrap them as a pipeline. Import from `tsentials/mediator`; the root `tsentials` entry does not export it.

## When to use

- Several entry points (HTTP, queue, CLI) call the same use cases.
- Validation, logging or your own cross-cutting code (cache, lock, transaction) should wrap every handler in one place.

## Import

```ts no-run
import {
  createMediator, pipeline,
  exceptionHandlingBehavior, validationBehavior, loggingBehavior,
} from 'tsentials/mediator';
import type { Behavior, GenericBehavior, RequestHandler, RequestContext } from 'tsentials/mediator';
```

## Register and send

```ts
import { Err } from 'tsentials/errors';
import { createMediator, exceptionHandlingBehavior, validationBehavior } from 'tsentials/mediator';
import { Result } from 'tsentials/result';

type User = { id: number; name: string };
type Requests = { GetUser: { request: { id: number }; response: User } };

const users = new Map<number, User>([[1, { id: 1, name: 'Ada' }]]);

const mediator = createMediator<Requests>({ behaviors: [exceptionHandlingBehavior()] }).register(
  'GetUser',
  ({ id }) => {
    const user = users.get(id);
    return user ? Result.success(user) : Result.failure(Err.notFound('User.NotFound', 'No user'));
  },
  validationBehavior<{ id: number }>([
    (req) => (req.id > 0 ? Result.ok() : Result.failure(Err.validation('Id.Invalid', 'Id must be positive'))),
  ]),
);

const found = await mediator.send('GetUser', { id: 1 });
console.log(found.ok && found.value.name); // Ada

const invalid = await mediator.send('GetUser', { id: 0 });
console.log(!invalid.ok && invalid.errors[0]?.code); // Id.Invalid

console.log(mediator.has('GetUser')); // true
```

- The `RequestMap` type maps each request name to `{ request; response }`. `send` and `register` take their types from it.
- A handler may be sync or async. It receives `(request, { requestName, signal })`.
- `register` returns the mediator, so calls chain.
- Pipeline order, outermost first: mediator-wide behaviors, then the behaviors passed to `register`, then the handler.

## Behaviors

| Behavior | What it does |
|----------|--------------|
| `exceptionHandlingBehavior()` | A thrown error becomes `Err.fromException(e)` (type `Unexpected`). A thrown `DomainError` becomes a failure with its own errors. Abort errors are rethrown. |
| `validationBehavior(validators, { defaultMode, observers })` | Runs validators before the handler. A validator is a function, a `Rule<T>`, an `{ order, validate }` object or a `Validator<T>` instance (its `validateAsync` gets the signal). Lower `order` runs first; the same order runs concurrently. A throwing validator gives code `Validator.Exception`. Mode comes from `request.validationMode`: `'enforce'` (default), `'logOnly'` or `'off'`. |
| `loggingBehavior({ logger })` | Logs request and response through a `MediatorLogger` (`log(level, message, properties)`). |
| `cachingBehavior({ cache })` (deprecated) | Caches results by `request.cacheKey` in a `CacheStore` (string `get`/`set`). Failures are not cached unless `cacheFailures: true`. An unreadable entry logs a warning and counts as a miss. |
| `lockBehavior(new InProcessResourceLock())` (deprecated) | Serializes requests with the same `request.lockKey` (wait limit: `lockTimeoutMs`). A timeout throws `LockTimeoutError`. |
| `transactionBehavior(runner)` (deprecated) | Runs requests with `transactional: true` through a `TransactionRunner`. It commits unless the result is a failure or the pipeline throws. |

`cachingBehavior`, `lockBehavior`, `transactionBehavior` and the `resource-lock` exports (`InProcessResourceLock`, `ResourceLock`, `LockHandle`, `LockTimeoutError`, `formatDuration`) and their option types are deprecated and will be removed in 5.0. Write a `GenericBehavior` of about 15 lines over keyv or lru-cache (cache), async-mutex, redlock or `pg_advisory_xact_lock` (lock), or Prisma `$transaction` or Drizzle `db.transaction` (transaction). `docs/MEDIATOR-RECIPES.md` has one recipe for each. In a transaction recipe, throw on a failed result inside the transaction callback, or the ORM commits it.

A custom behavior is a function that calls `next()`:

```ts
import { createMediator, type GenericBehavior } from 'tsentials/mediator';
import { Result } from 'tsentials/result';

const calls: string[] = [];
const audit: GenericBehavior = async (_request, next, ctx) => {
  calls.push(ctx.requestName);
  return next();
};

const mediator = createMediator<{ Ping: { request: object; response: string } }>({ behaviors: [audit] })
  .register('Ping', () => Result.success('pong'));

const result = await mediator.send('Ping', {});
console.log(result.ok && result.value, calls); // pong [ 'Ping' ]
```

`next(request?, signal?)` can replace the request or the signal for the rest of the pipeline. `pipeline(handler, ...behaviors)` composes a handler with behaviors without a mediator.

## Gotchas

- `send` rejects when no handler is registered for the name. `register` throws `TypeError` on a duplicate name.
- Pass `{ signal }` to `send`. A caller abort rejects with `signal.reason`; it never becomes a failure.
- Put `exceptionHandlingBehavior()` first in the mediator-wide behaviors so it also covers the other behaviors.
- A lock behavior before a transaction behavior gives a process-wide lock; after it gives a transaction-scoped lock.
- A cache key comes from the caller. Put the tenant or user in it for per-user data.
- An in-process lock (the deprecated `InProcessResourceLock`, or async-mutex) works in one process only.
- Handlers return `Result<T>`, never bare values.

## Related skills

- `tsentials-result`: the `Result` type handlers return.
- `tsentials-validation`: `Validator<T>` classes for `validationBehavior`.
- `tsentials-idempotency`: `idempotencyBehavior()` for run-once requests.
