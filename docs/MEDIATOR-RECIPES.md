# Mediator recipes: cache, lock and transaction

tsentials has no built-in cache, lock or transaction behavior (`cachingBehavior`, `lockBehavior` and `transactionBehavior` were removed in 5.0). A `GenericBehavior` of about 15 lines does the job on top of the library you already use, and you control its details. This page gives one recipe for each.

A `GenericBehavior` receives the request, `next` (the rest of the pipeline) and the request context. Pass it to `createMediator({ behaviors: [...] })` for every request, or to `register` for one request type.

## Cache

This recipe caches successful results by a key that the request carries. The example uses a `Map`. In production, replace the `Map` with keyv, lru-cache or another store with expiry; keep the same `get` and `set` calls.

```ts
import { createMediator, type GenericBehavior, type NextHandler } from 'tsentials/mediator';
import { Result } from 'tsentials/result';

const cache = new Map<string, Result<unknown>>(); // swap for keyv or lru-cache

const cacheBehavior: GenericBehavior = async <TReq, TRes>(
  request: TReq,
  next: NextHandler<TReq, TRes>,
): Promise<Result<TRes>> => {
  const key = (request as { cacheKey?: string }).cacheKey;
  if (key === undefined) return next();
  const hit = cache.get(key);
  if (hit !== undefined) return hit as Result<TRes>;
  const result = await next();
  if (result.ok) cache.set(key, result); // failures are not cached
  return result;
};

type Requests = { GetPrice: { request: { sku: string; cacheKey: string }; response: number } };
let calls = 0;
const mediator = createMediator<Requests>({ behaviors: [cacheBehavior] }).register('GetPrice', () => {
  calls++;
  return Result.success(42);
});

await mediator.send('GetPrice', { sku: 'A1', cacheKey: 'price:A1' });
console.log(await mediator.send('GetPrice', { sku: 'A1', cacheKey: 'price:A1' }), calls); // { ok: true, value: 42 } 1
```

A store that holds strings needs a serializer. `JSON.stringify(result)` writes a `Result`, and `Result.fromJSON(JSON.parse(text))` reads it back.

## Lock

This recipe runs one request per key at a time. In one process, use a mutex per key from async-mutex. Across several processes, use a distributed lock such as redlock, or `pg_advisory_xact_lock` inside the request's transaction.

```ts no-run
import type { GenericBehavior, NextHandler } from 'tsentials/mediator';
import type { Result } from 'tsentials/result';

// Stand-in for: import { Mutex } from 'async-mutex';
declare class Mutex {
  runExclusive<T>(callback: () => Promise<T>): Promise<T>;
}

const mutexes = new Map<string, Mutex>(); // shortcut: entries are never removed

const lockBehavior: GenericBehavior = async <TReq, TRes>(
  request: TReq,
  next: NextHandler<TReq, TRes>,
): Promise<Result<TRes>> => {
  const key = (request as { lockKey?: string }).lockKey;
  if (key === undefined) return next();
  let mutex = mutexes.get(key);
  if (mutex === undefined) mutexes.set(key, (mutex = new Mutex()));
  return mutex.runExclusive(() => next());
};
```

## Transaction

This recipe runs transactional requests inside a database transaction. Prisma `$transaction` and Drizzle `db.transaction` roll back only when the callback throws. A handler that returns a failure `Result` does not throw, so the recipe throws on failure inside the transaction and turns it back into the failure outside.

```ts no-run
import type { GenericBehavior, NextHandler } from 'tsentials/mediator';
import type { Result } from 'tsentials/result';

// Stand-in for a PrismaClient; Drizzle's db.transaction has the same shape.
declare const prisma: { $transaction<T>(work: (tx: unknown) => Promise<T>): Promise<T> };

class Rollback extends Error {
  constructor(readonly result: Result<unknown>) {
    super('Rolled back because the request failed.');
  }
}

const transactionBehavior: GenericBehavior = async <TReq, TRes>(
  request: TReq,
  next: NextHandler<TReq, TRes>,
): Promise<Result<TRes>> => {
  if ((request as { transactional?: boolean }).transactional !== true) return next();
  try {
    return await prisma.$transaction(async () => {
      const result = await next();
      if (!result.ok) throw new Rollback(result);
      return result;
    });
  } catch (error) {
    if (error instanceof Rollback) return error.result as Result<TRes>;
    throw error;
  }
};
```

The handlers must use the transaction client (`tx`). Pass it to them with `AsyncLocalStorage` from `node:async_hooks`, or open the transaction in the handler itself.
