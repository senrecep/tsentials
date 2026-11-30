---
name: tsentials-idempotency
description: Use when an operation must run once per idempotency key (payments, order creation, webhooks, queue consumers). idempotent() wraps functions that return Result<T>, executeIdempotent() runs operations that return plain values (with a codec), processMessage() is an inbox for message consumers, idempotencyBehavior() wraps mediator requests, withIdempotency() wraps Fetch API handlers, and createIdempotency() shares settings. Covers InMemory, Redis and SQL (PostgreSQL, SQLite) stores, key and scope helpers, error codes, leases and the off/observe/enforce rollout modes.
---

# tsentials/idempotency

Runs an operation once per `(namespace, scope, key)`. A later call with the same key gets the stored outcome, and the operation does not run again. Hashing uses the global Web Crypto API; there are no runtime dependencies. Import from `tsentials/idempotency`; the root `tsentials` entry does not export it. Full guide: `docs/IDEMPOTENCY.md`.

## When to use

- A client may retry a write (network timeout, double click) and the write must happen once.
- A queue or webhook delivers the same message more than once.

## Import

```ts no-run
import {
  createIdempotency, idempotent, executeIdempotent, processMessage, idempotencyBehavior, withIdempotency,
  idempotencyKeys, idempotencyScopes, createIdempotencyKeys,
  InMemoryIdempotencyStore, RedisIdempotencyStore, SqlIdempotencyStore, SqlIdempotencyScripts,
  describeIdempotencyStoreContract,
  IdempotencyErrorCodes, IdempotencyEventNames, idempotencyStorePolicies,
} from 'tsentials/idempotency';
import type { IdempotencyStore, RedisLike, SqlExecutor, IdempotencyCodec, IdempotencyMode } from 'tsentials/idempotency';
// client side
import { withIdempotencyKey, idempotentRetryClassifier, RequestBuilder } from 'tsentials/http';
```

## Functions: `idempotent`

```ts
import { idempotencyKeys, idempotencyScopes, idempotent, InMemoryIdempotencyStore } from 'tsentials/idempotency';
import { Result } from 'tsentials/result';

type Capture = { tenantId: string; orderId: string; amount: number };
let runs = 0;
const capturePayment = async (cmd: Capture) => {
  runs++;
  return Result.success(`captured ${cmd.amount}`);
};

const capture = idempotent(capturePayment, {
  store: new InMemoryIdempotencyStore(),
  namespace: 'capture-payment',
  key: (cmd: Capture) => idempotencyKeys.for('capture', cmd.orderId), // may be async
  scope: (cmd) => idempotencyScopes.tenant(cmd.tenantId),
  fingerprint: (cmd) => cmd.amount, // default: all arguments
});

const cmd = { tenantId: 't1', orderId: 'order-42', amount: 100 };
const first = await capture(cmd);
const again = await capture(cmd);
console.log(first.ok && first.value, again.ok && again.value, runs); // captured 100 captured 100 1

const reused = await capture({ ...cmd, amount: 200 });
console.log(!reused.ok && reused.errors[0]?.code); // Idempotency.KeyReused
```

- `key` returning `undefined` runs the function without idempotency. An invalid key throws `TypeError`.
- Failures are stored and replayed too. `storeFailures: false` releases every failure so a retry runs again.
- A key without a scope fails with `Idempotency.ScopeRequired`. `unscopedKeyBehavior` changes that: `'reject'` (default), `'skip'` (run without idempotency) or `'global'`.
- A function that throws keeps the key in flight until the lease ends, and the error propagates.

## Plain values: `executeIdempotent`

For an operation that does not return a `Result`. Key and scope are values. The answer is `{ status: 'executed' | 'replayed', value }` or a rejection `{ status: 'inFlight' | 'keyReused' | 'scopeRequired' | 'reservationLost' | 'resultUnavailable', error }`.

```ts
import { executeIdempotent, idempotencyScopes, InMemoryIdempotencyStore, type IdempotencyCodec } from 'tsentials/idempotency';

const store = new InMemoryIdempotencyStore();
const dateCodec: IdempotencyCodec<Date> = { serialize: (d) => d.toISOString(), deserialize: (s) => new Date(s) };
const options = { store, namespace: 'schedule', key: 'job-1', scope: idempotencyScopes.global, codec: dateCodec };

const first = await executeIdempotent(async () => new Date('2026-01-01T00:00:00Z'), options);
const again = await executeIdempotent(async () => new Date(), options);
if (again.status === 'replayed') console.log(first.status, again.value.toISOString()); // executed 2026-01-01T00:00:00.000Z
```

- Default codec: plain JSON (`undefined` survives; a `Date` replays as a string, a `Map` as `{}`). A value it cannot serialize (`BigInt`, a cycle) stores a marker: later calls answer `resultUnavailable` without running. `codec.classify(value)`: `'store'` (default, `retentionMs`), `'storeAsFailure'` (`serverErrorRetentionMs`; released after a lost lease) or `'release'` (the next call runs again).
- `fingerprint` is any value hashed to detect a reused key; without it `keyReused` never happens.
- The operation gets the lease signal in `enforce` with a store that has `extend`, otherwise `options.signal`. A throw keeps the key in flight until the lease ends and propagates.
- `idem.execute(operation, options)` uses the `createIdempotency` defaults and profiles.

## Message consumers: `processMessage`

```ts
import { idempotencyScopes, InMemoryIdempotencyStore, processMessage } from 'tsentials/idempotency';
import { Result } from 'tsentials/result';

const store = new InMemoryIdempotencyStore();
const deliver = () =>
  processMessage(async () => Result.success('done'), {
    store,
    consumer: 'billing.invoice-created',
    messageId: 'evt_1',
    scope: idempotencyScopes.tenant('t1'),
  });
console.log((await deliver()).status, (await deliver()).status); // executed replayed
```

- Namespace `messaging:{consumer}`, key `idempotencyKeys.fromMessage(messageId, consumer)`, constant fingerprint. `scope` is required (`TypeError` without one).
- A success is stored; a failure is released so a redelivery runs again. Ack on `executed`/`replayed` with `result.ok` and on `resultUnavailable`; redeliver on a failure, `inFlight` or `reservationLost`.
- Retention: call `retentionMs`, then the `messaging` profile (`MESSAGING_PROFILE`) of `createIdempotency`, then the instance `retentionMs`, otherwise `DEFAULT_MESSAGING_RETENTION_MS` (7 days). `idem.processMessage` uses the defaults.

## Settings and defaults

```ts
import { createIdempotency, idempotencyKeys, idempotencyScopes, InMemoryIdempotencyStore } from 'tsentials/idempotency';
import { Result } from 'tsentials/result';

const decisions: string[] = [];
const idem = createIdempotency({
  store: new InMemoryIdempotencyStore(),
  mode: () => 'enforce', // 'off' | 'observe' | 'enforce', read on every call (e.g. from a feature flag)
  onDecision: (e) => decisions.push(e.decision), // e.g. a metrics counter
  profiles: { payments: { leaseMs: 120_000 } },
});

const refund = idem.idempotent(async (orderId: string) => Result.success(`refunded ${orderId}`), {
  namespace: 'refund',
  key: (orderId) => idempotencyKeys.for('refund', orderId),
  scope: () => idempotencyScopes.global,
  profile: 'payments',
});

await refund('order-1');
await refund('order-1');
console.log(decisions); // [ 'reserved', 'stored', 'replay' ]
```

`idem.idempotent`, `idem.idempotencyBehavior` and `idem.withIdempotency` inherit these settings. Precedence: call, then route or request type, then profile, then defaults. Invalid values and unknown profiles throw at setup.

| Setting | Default |
|---------|---------|
| `mode` | `'enforce'` |
| `leaseMs` | 60 000 (at most `min(retentionMs, 15 min)`) |
| `retentionMs` | 86 400 000 (24 h) |
| `serverErrorRetentionMs` | 600 000 (for 5xx responses and `Unexpected` failures) |
| `retryAfterMs` | 1 000 (`null` omits `Retry-After`) |

## Mediator: `idempotencyBehavior`

```ts
import { idempotencyBehavior, idempotencyScopes, InMemoryIdempotencyStore } from 'tsentials/idempotency';
import { createMediator } from 'tsentials/mediator';
import { Result } from 'tsentials/result';
import type { IdempotencyScope } from 'tsentials/idempotency';

type CapturePayment = { orderId: string; idempotencyKey: string; idempotencyScope: IdempotencyScope | undefined };
let runs = 0;

const mediator = createMediator<{ CapturePayment: { request: CapturePayment; response: string } }>({
  behaviors: [idempotencyBehavior({ store: new InMemoryIdempotencyStore() })],
}).register('CapturePayment', (req) => {
  runs++;
  return Result.success(`captured ${req.orderId}`);
});

const request = { orderId: 'o-1', idempotencyKey: 'key-1', idempotencyScope: idempotencyScopes.tenant('t1') };
await mediator.send('CapturePayment', request);
const replay = await mediator.send('CapturePayment', request);
console.log(replay.ok && replay.value, runs); // captured o-1 1
```

- Reads `idempotencyKey`, `idempotencyScope`, `idempotencyRetentionMs` and `idempotencyLeaseMs` from the request, or from a `settings(request, ctx)` function. These fields are trusted: set them in server code.
- The namespace is the request name. `forRequest: { Name: { profile, namespace, mode, … } }` sets per-type settings.
- The fingerprint is the whole request. If it has per-retry fields (`requestedAt`, a trace id), return an explicit `fingerprint` of the business fields from `settings`, or retries fail with `KeyReused`. Fingerprints are not canonicalized: key order and number formatting matter.
- A failure of a `transactional: true` request is released, since its transaction rolled back.
- Place it after `validationBehavior` and before `lockBehavior` and `transactionBehavior`.
- Options and `forRequest` are copied at setup. Changing those objects later has no effect.

## Fetch API handlers: `withIdempotency`

```ts
import { idempotencyScopes, InMemoryIdempotencyStore, withIdempotency } from 'tsentials/idempotency';

let created = 0;
const createOrder = async (_req: Request) => Response.json({ id: ++created }, { status: 201 });

const POST = withIdempotency(createOrder, {
  store: new InMemoryIdempotencyStore(),
  scope: (req) => idempotencyScopes.user(req.headers.get('x-user-id')), // use the authenticated user
  requireKey: true,
});

const send = () =>
  POST(new Request('https://shop.test/orders', {
    method: 'POST',
    headers: { 'Idempotency-Key': 'abc-123', 'x-user-id': '42' },
    body: '{"sku":"A1"}',
  }));

const first = await send();
const second = await send();
console.log(first.status, second.status, second.headers.get('Idempotency-Replayed'), await second.json()); // 201 201 true { id: 1 }
```

| Situation | Response |
|-----------|----------|
| No key, `requireKey: true` | 400 `Idempotency.KeyMissing` |
| Malformed key, or several keys | 400 `Idempotency.KeyInvalid` |
| Key without scope (`unscopedKeyBehavior: 'reject'`, the default) | 400 `Idempotency.ScopeRequired` |
| Same key still running | 409 `Idempotency.InFlight` + `Retry-After` |
| Same key, other method, path, query or body | 422 `Idempotency.KeyReused` |
| Same key, a 2xx that could not be stored | 409 `Idempotency.ResultUnavailable`, no `Retry-After`; never runs again |
| Reservation lost and the handler then threw that abort (`enforce`) | 503 `Idempotency.ReservationLost` + `Retry-After`; the key is released |
| Same key, completed | stored status, replayed headers and body, plus `Idempotency-Replayed: true` |

- Errors are `application/problem+json` with a top-level `code`.
- Guards POST and PATCH by default (`methods`).
- What is kept: 2xx and 3xx for `retentionMs`, 5xx for `serverErrorRetentionMs`. 4xx is released. 503, 504 and a thrown handler keep the key in flight until the lease ends.
- Bodies over 1 MiB, compressed bodies and event streams are not stored: a 2xx stores a marker (a retry gets 409 `Idempotency.ResultUnavailable`), a 4xx is released, other statuses stay in flight.
- Replayed headers: `content-type`, `content-language`, `location`, `etag`, `cache-control`, `retry-after`. `Set-Cookie` is never stored.
- The request body is buffered to fingerprint it. Limit the body size before this wrapper, and do not wrap streaming routes.

## Keys and scopes

```ts
import { idempotencyKeys, idempotencyScopes } from 'tsentials/idempotency';

console.log(await idempotencyKeys.for('capture', 'order-42')); // 7:capture|8:order-42
console.log(await idempotencyKeys.fromMessage('msg-1', 'billing')); // 7:message|7:billing|5:msg-1
console.log(String(idempotencyScopes.user('42')), String(idempotencyScopes.tenant('t1'))); // user:42 tenant:t1
console.log(idempotencyScopes.user(undefined)); // undefined
```

- `idempotencyKeys.for` builds a deterministic key from business identity. Long keys become `h:` plus a SHA-256 hash. `createIdempotencyKeys({ sha256, sha1 })` is a synchronous variant.
- Scope builders: `user`, `tenant`, `userAndTenant`, `client`, `custom(kind, id)` and `global`. They return `undefined` for a missing id. A scope resolver may also return `null` for no scope.
- A scope is an `IdempotencyScope` that only these builders create. A raw string such as `'user:42'` is a compile error. At runtime it throws in `enforce` and runs without idempotency in `observe`.
- `custom(kind, id)` rejects the built-in kinds (`user`, `tenant`, `client`, `global`, in any case), kinds with `:` or `/`, and all-digit kinds. Ids and kinds with a lone surrogate throw.
- `toJSON()` and `idempotencyScopes.fromJSON(json)` carry a scope through JSON. The mediator's default reader calls `fromJSON` only with `reviveScopeJson: true`. A custom `settings` function must call `idempotencyScopes.fromJSON` itself.
- Storage key: `idem:v3:{len}:{namespace}|{len}:{scope}|{len}:{key}` (`idempotencyStorageKey`).

## Stores

- `InMemoryIdempotencyStore`: tests and a single process.
- `RedisIdempotencyStore(redis, { prefix })`: `RedisLike` needs only `eval(script, keys, args)`. The Lua scripts are in `RedisIdempotencyScripts`.

```ts no-run
import { RedisIdempotencyStore, type RedisLike } from 'tsentials/idempotency';

// Stand-ins for an ioredis client and a node-redis client.
declare const ioredis: { eval(script: string, numKeys: number, ...args: string[]): Promise<unknown> };
declare const nodeRedis: { eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown> };

const fromIoredis: RedisLike = { eval: (s, keys, args) => ioredis.eval(s, keys.length, ...keys, ...args) };
const fromNodeRedis: RedisLike = { eval: (s, keys, args) => nodeRedis.eval(s, { keys, arguments: args }) };

const store = new RedisIdempotencyStore(fromIoredis, { prefix: 'idem:' });
console.log(typeof store.reserve, typeof fromNodeRedis.eval); // function function
```

- `SqlIdempotencyStore(exec, { dialect: 'postgres' | 'sqlite', table? })`: `SqlExecutor` needs only `query(sql, params)` returning `{ rows }`; a `pg` Pool fits as is. Create the table with `SqlIdempotencyScripts[dialect].createTable` (or `sqlIdempotencyStatements(dialect, table)`). Default table `tsentials_idempotency`; `table` is quoted, at most 48 characters. Queries get no abort signal; use `statement_timeout`. Catch `purgeExpired()` errors in a timer. The primary key is the hex SHA-256 of `idempotencyStorageKey`, every time check uses the database clock, it has `extend`, and `purgeExpired()` deletes expired rows. With a client inside your transaction the record commits with the business work. SQLite needs 3.35+.

```ts
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { SqlIdempotencyScripts, SqlIdempotencyStore } from 'tsentials/idempotency';

const db = new DatabaseSync(':memory:');
for (const statement of SqlIdempotencyScripts.sqlite.createTable) db.exec(statement);
const store = new SqlIdempotencyStore(
  { query: (sql, params) => ({ rows: db.prepare(sql).all(...(params as SQLInputValue[])) }) },
  { dialect: 'sqlite' },
);
const r = await store.reserve({ namespace: 'n', scope: 'global', key: 'k' }, 'fp', 60_000);
console.log(r.status); // reserved
```

- Your own store implements `IdempotencyStore`: `reserve`, `complete` and `release` with a token compare-and-set, plus an optional `extend` that never revives an expired lease. Payloads, empty or non-ASCII, must come back unchanged. Run `describeIdempotencyStoreContract(name, (clock) => store, { describe, it })` in your test suite.
- Compare keys byte for byte. A PAD SPACE collation treats `a` and `a ` as one key; use a binary collation, or key the row by the SHA-256 of `idempotencyStorageKey` (the only option on SQL Server, which pads under every collation).
- Cloudflare KV, and any store without an atomic insert, is not safe as an idempotency store or lock.
- For SQL in the same transaction as the business change, see `docs/IDEMPOTENCY.md` and `examples/idempotency-sql` (the contract suite on a real PostgreSQL). With the SQL store, `observe` uses the pool and its own `<ns>.observe` namespace, not the business transaction.

## Client side

```ts no-run
import { idempotentRetryClassifier, RequestBuilder } from 'tsentials/http';
import { ResiliencePolicy } from 'tsentials/resilience';

type Order = { id: number };
const builder = RequestBuilder.post('https://shop.test/orders').json({ sku: 'A1' }).idempotencyKey(); // one key for every send()
const order = await ResiliencePolicy.create()
  .withRetry({ shouldRetry: idempotentRetryClassifier('POST', true) })
  .execute((signal) => builder.signal(signal).send<Order>());
console.log(order.ok); // true
```

`withIdempotencyKey(init, key?)` adds the `Idempotency-Key` header to a plain `RequestInit`.

## Gotchas

- `leaseMs` must cover the slowest handler run plus the client's whole retry and timeout budget. Otherwise a retry takes the key over and the operation runs twice. With a store that has `extend` (InMemory, Redis, SQL), a heartbeat extends the lease every `leaseMs / 3` while the handler runs, for at most 15 minutes from the reservation. In that case `leaseMs` must still cover the client's retry and timeout budget, but not the run. `leaseMs` also bounds how long a crashed run blocks the key.
- An `extend` that throws is retried on the next beat and does not count as a loss. If `extend` returns `false` or never succeeds before the deadline, `Idempotency.ReservationLost` is logged once (after 15 minutes, `Idempotency.LeaseLimitReached` instead). In `enforce` the handler's signal aborts with an `IdempotencyReservationLostError` (name `ReservationLost`). If the handler then throws that abort, the key is released and the call answers `Idempotency.ReservationLost` (Unexpected, HTTP 503 + `Retry-After`). Other errors are rethrown. A failure returned after the loss is released when the handler received the signal; a success is still stored (token-fenced).
- The handler receives the lease signal only when you pass it on: mediator `ctx.signal`, `idempotent({ bindSignal: (signal, cmd) => [{ ...cmd, signal }] })`, or `withIdempotency({ bindRequest: (req, signal) => new Request(req, { signal }) })`. Without `bindRequest` the handler gets the original request.
- Take the scope from the authenticated principal, never from the request body.
- One key per logical operation. Create it when the user starts the operation, reuse it on every retry, and never reuse it for another payload (422 `KeyReused` is final).
- Roll out with `observe` before `enforce`. `observe` answers like `off`, so it does not prevent duplicates; it only reports `Idempotency.Observe.Would…` events. A resolver or setup error in `observe` runs the call without idempotency (`Idempotency.Observe.ResolutionFailed`). The mode is read once per call.
- A store that throws rejects the call in `enforce`; `observe` logs it and runs the operation.
- Webhooks: key `idempotencyKeys.fromMessage(event.id, 'stripe-webhook')`, scope the provider account, constant fingerprint. Verify the signature, claim, work, commit. Duplicates get 2xx; errors roll back and return 5xx.
- Queue consumers: use `processMessage`. Ack on success and on `resultUnavailable`; redeliver on failure, `inFlight` or `reservationLost`.
- Events carry `keyHash` (16 hex characters), never the raw key.

## Related skills

- `tsentials-mediator`: the pipeline `idempotencyBehavior` plugs into.
- `tsentials-http`: `RequestBuilder.idempotencyKey()` and `idempotentRetryClassifier`.
- `tsentials-resilience`: client retries that reuse one key.
