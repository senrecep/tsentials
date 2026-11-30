# Idempotency guide

`tsentials/idempotency` runs an operation once per idempotency key. Later calls with the same key get the stored outcome, and the operation does not run again. The module has no runtime dependencies: hashing uses the global Web Crypto API, and stores plug in through a small interface.

- [Where to use it](#where-to-use-it)
- [One entry point: `createIdempotency`](#one-entry-point-createidempotency)
- [Functions: `idempotent`](#functions-idempotent)
- [Operations without a Result: `executeIdempotent`](#operations-without-a-result-executeidempotent)
- [Mediator: `idempotencyBehavior`](#mediator-idempotencybehavior)
- [HTTP handlers: `withIdempotency`](#http-handlers-withidempotency)
- [Keys and scopes](#keys-and-scopes)
- [Client side: sending keys and retrying](#client-side-sending-keys-and-retrying)
- [Lease, retention and the retry budget](#lease-retention-and-the-retry-budget)
- [Stores](#stores)
- [Money and credits: a transactional SQL store](#money-and-credits-a-transactional-sql-store)
- [Webhooks](#webhooks)
- [Message inbox](#message-inbox)
- [Rolling out: off, observe, enforce](#rolling-out-off-observe-enforce)
- [Error codes and events](#error-codes-and-events)

## Where to use it

| You have | Use |
|----------|-----|
| A function that returns `Result<T>` (a job, a command) | `idempotent(fn, options)` |
| An operation that returns a plain value (send an email, call an API) | `executeIdempotent(operation, options)` |
| A queue or broker message consumer | `processMessage(handler, options)` |
| A mediator request | `idempotencyBehavior(options)` |
| A Fetch API handler `(Request) => Response` (Hono, Next.js route handlers, Bun, Deno, Workers) | `withIdempotency(handler, options)` |
| An HTTP client that retries a POST or PATCH | `withIdempotencyKey`, `RequestBuilder.idempotencyKey()`, `idempotentRetryClassifier` (from `tsentials/http`) |

Every wrapper uses the same engine:

1. Resolve the key and the scope. No key: run without idempotency.
2. `reserve` the record `(namespace, scope, key)` with the request fingerprint for `leaseMs`.
3. Reserved: run the operation, then store its outcome for `retentionMs`, or release the key so a retry runs again.
4. Completed with the same fingerprint: replay the stored outcome. Another fingerprint: `Idempotency.KeyReused`. Still running: `Idempotency.InFlight`.

## One entry point: `createIdempotency`

Set the store, mode, durations and observers once. Every wrapper made from the instance (`idem.idempotent`, `idem.execute`, `idem.processMessage`, `idem.idempotencyBehavior`, `idem.withIdempotency`) inherits them. Precedence: call > route or request type > profile > these defaults.

```ts
import { createIdempotency, idempotencyKeys, idempotencyScopes, InMemoryIdempotencyStore } from 'tsentials/idempotency';
import { Result } from 'tsentials/result';

const idem = createIdempotency({
  store: new InMemoryIdempotencyStore(),
  mode: () => 'enforce', // read on every call: 'off' | 'observe' | 'enforce'
  onDecision: (e) => console.log(e.decision, e.source, e.target),
  profiles: { payments: { leaseMs: 120_000, serverErrorRetentionMs: 86_400_000 } },
});

const capture = idem.idempotent((orderId: string) => Result.success(`captured ${orderId}`), {
  namespace: 'capture',
  profile: 'payments',
  key: (orderId) => idempotencyKeys.for('capture', orderId),
  scope: () => idempotencyScopes.tenant('t1'),
});

await capture('order-42'); // reserved function capture, then stored function capture
await capture('order-42'); // replay function capture

try {
  idem.idempotent(() => Result.ok(), { namespace: 'x', profile: 'typo', key: () => 'k', scope: () => idempotencyScopes.global });
} catch (e) {
  console.log((e as Error).message); // idempotency: unknown profile 'typo'
}
```

| Setting | Default | Meaning |
|---------|---------|---------|
| `store` | required | Where records live |
| `mode` | `'enforce'` | `off`, `observe` or `enforce`, or a function read on every call |
| `leaseMs` | 60 000 (1 min) | How long a reservation blocks other calls with the same key. At most `min(retentionMs, 15 min)`. A store with `extend` renews it while the handler runs, for at most 15 min from the reservation |
| `retentionMs` | 86 400 000 (24 h) | How long a completed outcome is replayed |
| `serverErrorRetentionMs` | 600 000 (10 min) | How long a 5xx response or an `Unexpected` failure is replayed. At most `retentionMs` |
| `retryAfterMs` | 1 000 | `Retry-After` of an in-flight rejection; `null` omits it |
| `onDecision` | none | Called for every decision; exceptions are ignored |
| `logger` | none | Receives the fixed-name events and store errors |

Out-of-range values, a missing store and an unknown profile throw at setup, not on the first request.

## Functions: `idempotent`

```ts
import { idempotencyKeys, idempotencyScopes, idempotent, InMemoryIdempotencyStore } from 'tsentials/idempotency';
import { Result } from 'tsentials/result';

type CaptureCommand = { orderId: string; tenantId: string; amount: number };

let runs = 0;
const capturePayment = (cmd: CaptureCommand) => {
  runs++;
  return Result.success(`captured ${cmd.amount}`);
};

const capture = idempotent(capturePayment, {
  store: new InMemoryIdempotencyStore(),
  namespace: 'capture-payment',
  key: (cmd) => idempotencyKeys.for('capture', cmd.orderId),
  scope: (cmd) => idempotencyScopes.tenant(cmd.tenantId),
});

const cmd = { orderId: 'order-42', tenantId: 't1', amount: 100 };
const first = await capture(cmd);
const second = await capture(cmd);
console.log(first.ok && first.value, second.ok && second.value, runs); // captured 100 captured 100 1

const reused = await capture({ ...cmd, amount: 200 });
console.log(reused.ok ? 'ok' : reused.errors[0]?.code); // Idempotency.KeyReused
```

- A running call with the same key gets Conflict `Idempotency.InFlight` (retryable).
- The same key with other arguments gets Validation `Idempotency.KeyReused`. The fingerprint is the arguments by default; `fingerprint: (cmd) => cmd.amount` narrows it.
- Fingerprints are not canonicalized. Key order, whitespace and number formatting change the fingerprint (the same model as Stripe), so a client must resend the identical request.
- A key without a scope gets Validation `Idempotency.ScopeRequired`. `unscopedKeyBehavior: 'skip'` runs without idempotency instead, and `'global'` uses one shared scope.
- Successes are kept for `retentionMs`. Failures whose first error is `Unexpected` are kept for `serverErrorRetentionMs`, other failures for `retentionMs`. `storeFailures: false` releases every failure so a retry runs again.
- A function that throws or is aborted keeps the key in flight until the lease ends, and the error propagates.
- A `reserve` that throws rejects the call in `enforce`. In `observe` it logs `Idempotency.StoreFailed` and the function runs. A `complete` or `release` that throws logs `Idempotency.CompleteFailed`, and the call still returns the function's output.
- `bindSignal: (signal, cmd) => [{ ...cmd, signal }]` hands the function the lease signal, which aborts when the reservation is lost (see [Lease extension](#lease-extension)). Without it the function gets its original arguments.

## Operations without a Result: `executeIdempotent`

`executeIdempotent(operation, options)` runs an operation that returns a plain value or a promise. The key and the scope are values, not functions. The answer tells you what happened:

| `status` | Meaning |
|----------|---------|
| `executed` | The operation ran. `value` is what it returned |
| `replayed` | The key completed before. `value` is the stored value, and the operation did not run |
| `inFlight` | Another call with the key is running. Retry later |
| `keyReused` | The key was used before with another `fingerprint` |
| `scopeRequired` | No scope, and `unscopedKeyBehavior` is `'reject'` (the default) |
| `reservationLost` | The lease was lost while the operation ran and it failed on the abort. The key was released, so a retry runs again |

A rejected status also carries `error`, the matching `AppError` (`Idempotency.InFlight`, ...).

```ts
import { executeIdempotent, idempotencyKeys, idempotencyScopes, InMemoryIdempotencyStore } from 'tsentials/idempotency';

const store = new InMemoryIdempotencyStore();
let sent = 0;
async function sendWelcomeEmail(userId: string, signal?: AbortSignal) {
  signal?.throwIfAborted();
  sent++;
  return { messageId: `msg-${userId}` };
}

for (let i = 0; i < 2; i++) {
  const outcome = await executeIdempotent((signal) => sendWelcomeEmail('u1', signal), {
    store,
    namespace: 'welcome-email',
    key: await idempotencyKeys.for('welcome', 'u1'),
    scope: idempotencyScopes.user('u1'),
  });
  if (outcome.status === 'executed' || outcome.status === 'replayed') {
    console.log(outcome.status, outcome.value.messageId); // executed msg-u1, then replayed msg-u1
  } else {
    console.log('retry later:', outcome.error.code);
  }
}
console.log(sent); // 1
```

- The value is stored as plain JSON by default, so a replay has the JSON shape: a `Date` comes back as a string, a `Map` as `{}` and a class instance as a plain object. `codec: { serialize, deserialize }` stores another form, for example a `Date` as an ISO string.
- A value the codec cannot serialize (a `BigInt`, a cycle) stores a marker instead and logs `Idempotency.ResponseNotReplayable` with `Reason` `serialize_failed`. Later calls answer `resultUnavailable` and do not run the operation again.
- `codec.classify(value)` decides what happens to the record: `'store'` (the default) keeps it for `retentionMs`, `'storeAsFailure'` keeps it for `serverErrorRetentionMs`, and `'release'` deletes it so the next call runs again.
- `fingerprint` is any value whose hash detects a reused key, usually the request. Without it a reused key is never reported.
- The operation gets a signal: the lease signal in `enforce` with a store that has `extend` (it aborts when the reservation is lost), otherwise `options.signal`.
- An operation that throws keeps the key in flight until the lease ends, and the error propagates.
- `off` and `observe` always run the operation and answer `executed`.
- `idem.execute(operation, options)` does the same with the `createIdempotency` defaults and profiles.

```ts
import { executeIdempotent, idempotencyScopes, InMemoryIdempotencyStore, type IdempotencyCodec } from 'tsentials/idempotency';

// An upstream HTTP status: keep a 5xx for a short time, never keep a 429.
const statusCodec: IdempotencyCodec<number> = {
  serialize: String,
  deserialize: Number,
  classify: (status) => (status === 429 ? 'release' : status >= 500 ? 'storeAsFailure' : 'store'),
};

const store = new InMemoryIdempotencyStore();
const options = { store, namespace: 'notify', key: 'n-1', scope: idempotencyScopes.global, codec: statusCodec };
await executeIdempotent(() => 429, options);
const second = await executeIdempotent(() => 202, options);
console.log(second.status, second.status === 'executed' && second.value); // executed 202
```

## Mediator: `idempotencyBehavior`

```ts
import { idempotencyBehavior, idempotencyScopes, InMemoryIdempotencyStore, type IdempotencyScope } from 'tsentials/idempotency';
import { createMediator } from 'tsentials/mediator';
import { Result } from 'tsentials/result';

type CapturePayment = { orderId: string; idempotencyKey: string; idempotencyScope: IdempotencyScope | undefined };
type Requests = { CapturePayment: { request: CapturePayment; response: string } };

let runs = 0;
const mediator = createMediator<Requests>({
  behaviors: [idempotencyBehavior({ store: new InMemoryIdempotencyStore() })],
}).register('CapturePayment', (req) => {
  runs++;
  return Result.success(`captured ${req.orderId}`);
});

const request: CapturePayment = {
  orderId: 'order-42',
  idempotencyKey: 'pay-order-42',
  idempotencyScope: idempotencyScopes.tenant('t1'), // from the authenticated principal
};
await mediator.send('CapturePayment', request);
const again = await mediator.send('CapturePayment', request);
console.log(again.ok && again.value, runs); // captured order-42 1
```

- Place it after `validationBehavior` and before `lockBehavior` and `transactionBehavior`.
- By default it reads `idempotencyKey`, `idempotencyScope`, `idempotencyRetentionMs` and `idempotencyLeaseMs` from the request. These fields are trusted input: set them in server code (the scope from the authenticated principal), never copy them from a client payload. A `settings(request, context)` function can read them from somewhere else.
- The namespace is the request name. A missing scope gives `Idempotency.ScopeRequired`, because the key comes from code and a missing scope is a bug.
- `forRequest: { CapturePayment: { leaseMs: 120_000 } }` sets options per request type. With `idem.idempotencyBehavior` it can also select a profile: `{ profile: 'payments' }`.
- A failure of a request with `transactional: true` is released, since its work rolled back. Other failures are stored.
- With a store that has `extend`, the handler's `ctx.signal` in `enforce` is a new signal. It aborts with the caller's reason or when the reservation is lost (see [Lease extension](#lease-extension)).

The fingerprint is the whole request by default. If a request carries fields that change on every retry (`requestedAt`, a trace id), each retry gets another fingerprint and fails with 422 `Idempotency.KeyReused`. Return an explicit `fingerprint` from `settings` that covers only the business fields:

```ts
import { idempotencyBehavior, InMemoryIdempotencyStore, type IdempotencyScope } from 'tsentials/idempotency';

type CapturePaymentRequest = {
  orderId: string;
  amount: number;
  requestedAt: string;
  idempotencyKey: string;
  idempotencyScope: IdempotencyScope | undefined;
};

const behavior = idempotencyBehavior({
  store: new InMemoryIdempotencyStore(),
  settings: (request) => {
    const r = request as CapturePaymentRequest;
    return {
      key: r.idempotencyKey,
      scope: r.idempotencyScope,
      fingerprint: { orderId: r.orderId, amount: r.amount }, // not requestedAt
    };
  },
});
```

## HTTP handlers: `withIdempotency`

```ts
import { idempotencyScopes, InMemoryIdempotencyStore, withIdempotency } from 'tsentials/idempotency';

let created = 0;
const POST = withIdempotency(
  async (request: Request) => {
    created++;
    const order = (await request.json()) as { item: string };
    return Response.json({ id: created, ...order }, { status: 201 });
  },
  {
    store: new InMemoryIdempotencyStore(),
    scope: (request) => idempotencyScopes.user(request.headers.get('x-user-id')), // use your auth here
    requireKey: true,
  },
);

const send = (body: object, key?: string) =>
  POST(
    new Request('https://api.example/orders', {
      method: 'POST',
      headers: { 'x-user-id': '42', ...(key === undefined ? {} : { 'Idempotency-Key': key }) },
      body: JSON.stringify(body),
    }),
  );

const first = await send({ item: 'book' }, 'k1');
console.log(first.status, await first.json()); // 201 { id: 1, item: 'book' }

const replay = await send({ item: 'book' }, 'k1');
console.log(replay.status, replay.headers.get('Idempotency-Replayed'), await replay.json()); // 201 true { id: 1, item: 'book' }

const reused = await send({ item: 'pen' }, 'k1');
console.log(reused.status, (await reused.json()).code); // 422 Idempotency.KeyReused

const missing = await send({ item: 'pen' });
console.log(missing.status, (await missing.json()).code); // 400 Idempotency.KeyMissing
```

The wrapper guards `POST` and `PATCH` (`methods` changes this) and reads the `Idempotency-Key` header. Other methods pass through.

| Situation | Response |
|-----------|----------|
| No key and `requireKey: true` | 400 `Idempotency.KeyMissing` |
| Malformed key (not 1 to 255 printable ASCII characters without `"` and `\`, or a list) | 400 `Idempotency.KeyInvalid` |
| Key without scope, `unscopedKeyBehavior: 'reject'` (default) | 400 `Idempotency.ScopeRequired` |
| Key without scope, `unscopedKeyBehavior: 'skip'` | Handler runs; event `Idempotency.UnscopedKeySkipped` |
| Same key still running | 409 `Idempotency.InFlight` with `Retry-After` |
| Same key, other method, path, query or body | 422 `Idempotency.KeyReused` |
| Same key, same request, completed with a 2xx that could not be stored | 409 `Idempotency.ResultUnavailable` without `Retry-After`; the handler does not run |
| Same key, same request, completed | The stored status, whitelisted headers and body, plus `Idempotency-Replayed: true` |
| In `enforce`, the reservation was lost and the handler then threw that abort (see [Lease extension](#lease-extension)) | 503 `Idempotency.ReservationLost` with `Retry-After`; the key is released, so a retry runs the handler again |

Errors are `application/problem+json` bodies `{ type, title, status, detail, code, errorCodes }` built with `toProblemResponse` from `tsentials/http`. The `Validation` codes (`KeyMissing`, `KeyInvalid`, `ScopeRequired`, `KeyReused`) also carry `errors: [{ code, description }]`. Clients classify on `code`.

What is stored:

| Handler outcome | Stored? |
|-----------------|---------|
| 503 or 504 (`neverStoreStatuses`) | No. The key stays in flight until the lease ends |
| 4xx (`shouldStore` default) | No. The key is released so the client can fix the request and retry |
| `Content-Encoding` other than identity, or `text/event-stream` | The response cannot be stored. A 2xx stores a marker for `retentionMs`, so a retry gets 409 `Idempotency.ResultUnavailable` instead of running the handler again, and logs `Idempotency.ResponseNotReplayable` with `Reason` `encoded` or `event_stream`. A 4xx is released. Any other status keeps the key in flight until the lease ends |
| Body larger than `maxResponseBodyBytes` (1 MiB) | As above: a marker for a 2xx (`Reason` `too_large`), released for a 4xx, in flight otherwise. A non-2xx logs `Idempotency.ResponseTooLarge` |
| 5xx | Yes, for `serverErrorRetentionMs` |
| Anything else | Yes, for `retentionMs` |
| The handler throws | No. The key stays in flight until the lease ends. If it throws the abort of a lost reservation in `enforce`, the key is released and the client gets 503 `Idempotency.ReservationLost` |

`idempotencyStorePolicies.successOnly` (for `shouldStore`) stores only 2xx and releases every other response, so a retry after a 3xx or 5xx runs the handler again even if its work already happened. Replayed headers default to `content-type`, `content-language`, `location`, `etag`, `cache-control` and `retry-after` (`replayedHeaders`). `set-cookie` is never replayed.

Notes:

- The wrapper buffers the request body to compute the fingerprint, because Web Crypto has no streaming digest. Enforce a body size limit before this wrapper.
- Put rate limiting, timeouts and load shedding outside the wrapper, so their responses are not stored.
- Do not wrap streaming routes.
- The handler receives the original `Request`. To let it see the lease signal, set `bindRequest: (req, signal) => new Request(req, { signal })`. It is called only in `enforce` with a store that has `extend`. The signal aborts with the caller's reason or when the reservation is lost. `new Request(req, ...)` moves the body out of `req`, so the handler must read the request it receives. Properties set on the original object are not copied, and a `Request` subclass needs its own rebuild.

## Keys and scopes

A record is identified by `(namespace, scope, key)`. The same key under another namespace or scope is another record.

Derive keys from the business identity, so a retry produces the same key. Each part is written as `{utf8ByteLength}:{value}` and the parts are joined with `|`. When that string is not a valid key (too long, or with characters outside printable ASCII), the key is `h:` plus the base64url SHA-256 of it. Hashing uses Web Crypto, so `idempotencyKeys` is async. `createIdempotencyKeys({ sha256, sha1 })` gives a synchronous variant with injected hash functions, for example from `node:crypto`.

```ts
import { idempotencyKeys, isValidIdempotencyKey, normalizeIdempotencyKey } from 'tsentials/idempotency';

console.log(await idempotencyKeys.for('capture', 'order-42')); // 7:capture|8:order-42
console.log(await idempotencyKeys.for('refund', 'order-42', 'refund-1')); // 6:refund|8:order-42|8:refund-1
console.log(await idempotencyKeys.fromMessage('evt_1', 'billing')); // 7:message|7:billing|5:evt_1
console.log((await idempotencyKeys.for('note', 'has spaces')).startsWith('h:')); // true

console.log(isValidIdempotencyKey('abc'), isValidIdempotencyKey('a b')); // true false
console.log(normalizeIdempotencyKey(' "abc" ')); // abc
```

A scope says whose key it is, so the same key sent by two users gives two records. Take the scope from the authenticated principal, never from the request body.

```ts
import { idempotencyScopes } from 'tsentials/idempotency';

console.log(String(idempotencyScopes.user('42'))); // user:42
console.log(String(idempotencyScopes.tenant('t1'))); // tenant:t1
console.log(String(idempotencyScopes.userAndTenant('u1', 't1'))); // 9:tenant:t1/user:u1
console.log(String(idempotencyScopes.client('app-7'))); // client:app-7 (an API or OAuth client)
console.log(String(idempotencyScopes.custom('stripe-account', 'acct_1'))); // stripe-account:acct_1
console.log(String(idempotencyScopes.global)); // global (shared by everyone; use on purpose only)
console.log(idempotencyScopes.user(undefined)); // undefined (counts as "no scope")

const json = JSON.stringify(idempotencyScopes.user('42'));
console.log(json); // {"kind":"user","value":"42"}
console.log(String(idempotencyScopes.fromJSON(JSON.parse(json)))); // user:42
```

Scope rules:

- A scope is an `IdempotencyScope`. Only the `idempotencyScopes` builders create one; its constructor is not public and instances are frozen. Any other value, a raw string included, is a compile error. At runtime it throws `TypeError` in `enforce` (in `withIdempotency` the server framework then answers 500) and runs without idempotency in `observe` (`Idempotency.Observe.ResolutionFailed`).
- Owner ids stay apart: a tenant whose id is `global` or `user:42` gets `tenant:global` or `tenant:user:42`, never the shared `global` scope or user 42's records.
- `custom(kind, value)` throws `TypeError` when `kind` is `user`, `tenant`, `client` or `global` (any case), contains `:` or `/`, is all digits, or is empty. A builder also throws `TypeError` for a non-string id or one with a lone surrogate.
- Every builder returns `undefined` for a missing id. Every scope resolver may return `null` or `undefined` for "no scope" (see `unscopedKeyBehavior`).
- The engine reads the storage form from the scope's private state, never through `toString`, so a proxy, a subclass or `Object.create(scope)` is rejected. Build scopes with the same copy of tsentials that runs the engine.
- A scope survives JSON. `toJSON()` gives a tagged form (`{ kind: 'user', value }`, `{ kind: 'global' }`, `{ kind: 'userAndTenant', userId, tenantId }`, `{ kind: 'custom', customKind, value }`). `idempotencyScopes.fromJSON` reads it back and accepts only own fields of a plain object. `structuredClone` drops the private state, so serialize with JSON.
- The mediator's default reader accepts only an `IdempotencyScope`. For requests that are queued or sent across processes, set `reviveScopeJson: true` on `idempotencyBehavior` (or per request type in `forRequest`) and the reader rebuilds the scope with `fromJSON`. Turn it on only for request types whose serialized form your own code writes: with it, any plain object with a valid tagged form, `{ kind: 'global' }` included, selects that scope. A custom `settings` function ignores `reviveScopeJson` and must call `fromJSON` itself.

Stores that need one string use `idempotencyStorageKey(recordKey)`: `idem:v3:` followed by the length-prefixed parts joined with `|`, for example `idem:v3:6:orders|8:tenant:1|3:abc`. Parts that contain `|` or `:` cannot collide.

## Client side: sending keys and retrying

A key belongs to one logical operation:

1. Create the key when the user starts the operation (a click on "Pay"), not per HTTP attempt.
2. Send the same key on every retry of that operation. If the operation must survive a page reload or a process restart, persist the key with the pending operation.
3. Use a new key for a new operation, even when the payload is the same.
4. On 422 `Idempotency.KeyReused`, stop: the key was used for another request. Never retry it with a new payload.
5. On 409 `Idempotency.InFlight`, retry after `Retry-After`; the first attempt is still running.
6. Drop the key once the operation succeeded or failed for good.

```ts no-run
import { fetchResult, idempotentRetryClassifier, RequestBuilder, withIdempotencyKey } from 'tsentials/http';
import { ResiliencePolicy } from 'tsentials/resilience';

type Order = { id: number; item: string };
const order = { item: 'book' };

const init = withIdempotencyKey({ method: 'POST', body: JSON.stringify(order) }); // one key, reused by every retry
const policy = ResiliencePolicy.create<Order>()
  .withRetry({ maxAttempts: 3, shouldRetry: idempotentRetryClassifier('POST', true) })
  .withTimeout(10_000);

const created = await policy.execute((signal) => fetchResult.send<Order>('https://api.example/orders', { ...init, signal }));
console.log(created.ok); // true when the server accepted the order

// The builder generates the key once, so every send() of this builder carries it.
const builder = RequestBuilder.post('https://api.example/orders').json(order).idempotencyKey();
const again = await policy.execute((signal) => builder.signal(signal).send<Order>());
console.log(again.ok); // true
```

`idempotentRetryClassifier(method, hasKey)` decides retries. GET, HEAD, PUT, DELETE and OPTIONS are safe; every other method (POST, PATCH, TRACE, ...) is unsafe.

1. An unsafe method without a key: never retried.
2. A replayed response (`Idempotency-Replayed: true`): not retried.
3. No response (network error or timeout before a response): retried. A response whose body cannot be read or parsed (2xx included) has a status, so the rules below apply to it.
4. 409 `Idempotency.InFlight`: retried only when `hasKey` is `true`. Any other 409, `Idempotency.ResultUnavailable` included: not retried.
5. 408, 429, 503 and 504: retried.
6. Any other 5xx: retried for a safe method only. Anything else: not retried.

Use the classifier. A `withRetry` without `shouldRetry` treats Conflict as retryable, so it would retry `Idempotency.ResultUnavailable` until it runs out of attempts. `withRetry` waits at least the server's `Retry-After` (capped by `maxRetryAfterMs`). The first error of a failed response, a body parse failure included, carries the metadata `httpStatus`, `retryAfterMs`, `idempotencyReplayed` and `problemCode` (`HttpErrorMetadataKeys`). A timeout while reading the body keeps `httpStatus` but has no `problemCode`, so a 409 whose body stalls is not retried.

## Lease, retention and the retry budget

**`leaseMs` must cover the slowest run of the handler plus the client's whole retry and timeout budget. With a store that has `extend`, the heartbeat covers the run (for at most 15 minutes from the reservation), so `leaseMs` must cover only the client's retry and timeout budget.**

The lease is how long a reservation blocks other calls. If it ends while the first call is still running, the next retry takes the key over and the operation runs twice. The first call's `complete` then fails (event `Idempotency.ReservationLost`).

- Budget = attempts × per-attempt timeout + the retry delays. A client with 3 retries, a 10 s timeout and up to 5 s of backoff needs a lease of at least `4 × 10 s + 3 × 5 s = 55 s`.
- Without `extend`, a handler that can run for 2 minutes needs a lease above 2 minutes, whatever the client does.
- The lease is capped at 15 minutes (`MAX_LEASE_MS`). A longer operation should accept the request, return 202 and finish in the background under its own idempotency key.
- A crash or a 503/504 keeps the key in flight until the lease ends, so a long lease also blocks a client that retries after a crash. Pick the shortest lease that satisfies the rule.

`retentionMs` is how long a client may retry and still get the stored outcome. It must cover the longest time a client keeps a pending operation (24 h by default). `serverErrorRetentionMs` keeps a 5xx outcome only briefly, so a client is not locked out of its key for a day after an outage.

### Lease extension

The in-memory and Redis stores have `extend`, and so does the SQL example. With such a store the engine calls `extend(key, token, leaseMs)` every `leaseMs / 3` (at least 1 ms) while the handler runs. The next beat starts only after the previous one settled. A slow handler keeps its key in flight past `leaseMs`, and a crashed process stops beating, so its key frees up one lease after the last beat.

- The heartbeat starts after a reservation and stops when the handler settles. A caller abort does not stop it, because the handler may still be running.
- Its timers are `unref`ed, so they never keep a process alive. Each `extend` gets a signal that aborts when the heartbeat stops.
- `extend` returns `false` (the token no longer holds the record): the lease is lost at once.
- `extend` throws: the next beat tries again. The lease counts as held until `leaseMs` after the start of the last successful `extend` (or of `reserve`). If no `extend` succeeds by then, the lease is lost and the pending `extend` is aborted.
- 15 minutes after the reservation the heartbeat stops and logs `Idempotency.LeaseLimitReached`. In `enforce` the handler's signal aborts as for a lost lease.
- A store without `extend` gets no timer and no new signal; the handler gets the original request and arguments.

A lost lease logs `Idempotency.ReservationLost` once per call, with the last error `extend` threw, if any. What happens next:

- In `enforce`, the handler's signal aborts with an `IdempotencyReservationLostError` (`name` `'ReservationLost'`, `cause` the last error `extend` threw). Pass the signal on to the handler's database and HTTP calls so they stop: `ctx.signal` for the mediator, `bindSignal` for `idempotent`, `bindRequest` for `withIdempotency`.
- If the handler then throws that abort, the engine releases what is left of the reservation and answers Unexpected `Idempotency.ReservationLost`: a failure for `idempotent` and the mediator, 503 with `Retry-After` for `withIdempotency`. Nothing is stored, so a retry runs the operation again. "That abort" means the signal's reason, or an abort-like error (`AbortError`, `TimeoutError`) from a handler that received the signal.
- Any other error is the handler's own and is rethrown. A handler that never got the signal (no `bindSignal` or `bindRequest`) has its own `TimeoutError` rethrown too.
- A caller abort still rejects with the caller's reason, also when the lease was lost first.
- A handler that returns after the loss: if it received the signal, a failure (a failure `Result`, or a 5xx response that would be stored) is released, because the abort may have caused it. A handler that never got the signal has its failure stored. A success is always stored, token-fenced: it is kept only if nobody took the reservation over, and a retry does not repeat the operation.
- With the mediator, `exceptionHandlingBehavior` rethrows the abort of `ctx.signal`, so the engine sees it wherever that behavior sits.
- In `observe`, a lost lease is only logged; the handler keeps running and its error is rethrown.
- A handler that ignores the signal and returns: if the record was taken over, `complete` fails and nothing is stored. If the lease only expired and nobody took it over, `complete` can still store the outcome.

Known limitation: on Node 22, `AbortSignal.any` accepts a caller signal that is not a native `AbortSignal` (a polyfill, or one from another realm) without throwing, and the combined signal does not follow that caller's abort. Pass a native `AbortSignal`.

## Stores

A store implements `IdempotencyStore`: an atomic `reserve`, plus `complete` and `release` that act only when the stored token still matches (compare-and-set). The optional `extend(key, token, leaseMs, signal?)` moves the lease end to now + `leaseMs` and returns `true` only while the record is live, in flight and holds the token. It never revives an expired lease and never touches a completed record. A store without it still works, without [lease extension](#lease-extension).

| Store | Use for |
|-------|---------|
| `InMemoryIdempotencyStore` | Tests and single-process apps. Atomic within one process |
| `RedisIdempotencyStore` | Several processes. Each operation is one Lua script on one key, so it also runs on Redis Cluster |
| `SqlIdempotencyStore` | Several processes on PostgreSQL or SQLite, and records that commit with a business transaction |
| Your own (DynamoDB, MySQL, ...) | Run `describeIdempotencyStoreContract` against it |

### Redis

Bring your own client through `RedisLike`, which only needs `eval`:

```ts no-run
import { RedisIdempotencyStore, type RedisLike } from 'tsentials/idempotency';

// Stand-ins for an ioredis client and a node-redis client.
declare const ioredis: { eval(script: string, numKeys: number, ...args: string[]): Promise<unknown> };
declare const nodeRedis: { eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown> };

const fromIoredis: RedisLike = { eval: (s, keys, args) => ioredis.eval(s, keys.length, ...keys, ...args) };
const fromNodeRedis: RedisLike = { eval: (s, keys, args) => nodeRedis.eval(s, { keys, arguments: args }) };

const store = new RedisIdempotencyStore(fromIoredis, { prefix: 'idem:v3:' });
```

A record is a hash with the fields `t` (token), `f` (fingerprint) and `p` (payload, set once completed). Its TTL is the lease or the retention, so Redis cleans up by itself. `extend` resets the TTL with `PEXPIRE` only while the hash holds the token and no payload; an expired key is already gone, so it is never revived. The scripts are exported as `RedisIdempotencyScripts`. [`examples/idempotency-redis`](../examples/idempotency-redis) runs the contract suite against a real Redis.

Do not use a key-value store without compare-and-set. Cloudflare KV, for example, is eventually consistent and has no atomic insert: two requests can both "reserve" the same key, so the operation runs twice. Use Redis, a SQL database or Durable Objects instead.

### SQL

`SqlIdempotencyStore` keeps one row per record in PostgreSQL (the default dialect) or SQLite. It needs one function from you, `SqlExecutor.query(sql, params)`, which returns `{ rows }`. A `pg` Pool or client already has that shape. Every statement that changes a row has a `RETURNING` clause, so `rows` is all the store reads.

```ts
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { idempotencyScopes, idempotent, SqlIdempotencyScripts, SqlIdempotencyStore, type SqlExecutor } from 'tsentials/idempotency';
import { Result } from 'tsentials/result';

const db = new DatabaseSync(':memory:');
for (const statement of SqlIdempotencyScripts.sqlite.createTable) db.exec(statement);
const exec: SqlExecutor = {
  query: (sql, params) => ({ rows: db.prepare(sql).all(...(params as SQLInputValue[])) }),
};
const store = new SqlIdempotencyStore(exec, { dialect: 'sqlite' });

let runs = 0;
const capture = idempotent(
  (orderId: string) => {
    runs++;
    return Result.success(`captured ${orderId}`);
  },
  { store, namespace: 'capture', key: (orderId) => orderId, scope: () => idempotencyScopes.tenant('t1') },
);
await capture('order-42');
await capture('order-42');
console.log(runs); // 1
console.log(await store.purgeExpired()); // 0: nothing has expired yet
```

```ts no-run
import { SqlIdempotencyScripts, SqlIdempotencyStore, type SqlExecutor } from 'tsentials/idempotency';

declare const pool: SqlExecutor; // a pg Pool: new pg.Pool({ connectionString })
for (const statement of SqlIdempotencyScripts.postgres.createTable) await pool.query(statement, []);
const store = new SqlIdempotencyStore(pool); // dialect 'postgres'
// Optional cleanup. Catch the error, or a database outage becomes an unhandled rejection.
setInterval(() => {
  store.purgeExpired().catch((error) => console.warn('purge failed', error));
}, 3_600_000);
```

- The primary key is the hex SHA-256 of `idempotencyStorageKey(...)`: 64 characters for any namespace, scope and key, and it compares byte for byte under any collation.
- Every lease and retention check reads the database clock (`clock_timestamp()` on PostgreSQL, `julianday('now')` on SQLite), so application servers with skewed clocks agree on when a lease ends.
- `reserve` is one `INSERT ... ON CONFLICT DO UPDATE ... WHERE expired`, so parallel reserves have one winner. A conflict is classified by reading the live row.
- `extend` is one `UPDATE` that moves the lease end only while the row is live, in flight and holds the token, so the engine renews the lease while the handler runs.
- Expired rows are ignored and replaced. `purgeExpired()` deletes them and returns how many it deleted.
- `table` sets another table name: letters, digits and `_`, at most 48 characters. The name is quoted in the SQL, so a reserved word such as `order` works, and on PostgreSQL the name is case-sensitive. `sqlIdempotencyStatements(dialect, table)` gives its statements and its `createTable`. `SqlIdempotencyScripts` holds them for the default table, `tsentials_idempotency`.
- Earlier examples created a table named `idempotency_records` with other columns. The store does not use it. Drop it once its records no longer matter; records still in it are not carried over.
- Queries get no abort signal, so a caller abort does not cancel a running query. Bound slow queries on the database side, for example with `statement_timeout` on PostgreSQL.
- Each statement autocommits. With a client inside your transaction, the record commits or rolls back with the business work (next section). SQLite needs version 3.35 or later (`RETURNING`).

### Your own store

The contract suite works with any test runner that has `describe` and `it`:

```ts no-run
import { describeIdempotencyStoreContract, InMemoryIdempotencyStore } from 'tsentials/idempotency';
import { describe, it } from 'vitest';

// A store that reads the injected clock:
describeIdempotencyStoreContract('InMemoryIdempotencyStore', (clock) => new InMemoryIdempotencyStore({ clock }), { describe, it });

// A store that measures time itself (Redis PX) waits in real time:
describeIdempotencyStoreContract('RealTimeStore', () => new InMemoryIdempotencyStore(), { describe, it }, {
  leaseMs: 100,
  retentionMs: 300,
  advance: (ms) => new Promise((resolve) => setTimeout(resolve, ms + 50)),
});
```

The suite checks that a payload comes back exactly as stored (the empty string and non-ASCII text included), that every reservation gets its own token, and that parallel reserves of an expired key have one winner. It also checks that namespace, scope and key compare byte for byte:

- A case-insensitive or normalizing collation (the MySQL default, for example) merges `tenant:ABC` with `tenant:abc`, so two owners share records.
- A PAD SPACE collation ignores trailing spaces and stores `tenant:a` and `tenant:a ` as one record, so one owner can replay another's outcome.
- Use a binary no-pad collation (`utf8mb4_0900_bin` on MySQL 8, `utf8mb4_nopad_bin` on MariaDB). PostgreSQL `text` and `varchar` already compare without padding; `char(n)` does not.
- Or make the primary key the SHA-256 of `idempotencyStorageKey(...)`, stored as a fixed 32-byte binary (`BINARY(32)`, `bytea`). SQL Server ignores trailing spaces in `=` and unique keys under every collation, `*_BIN2` included, so there the hashed key is the only safe choice.

## Money and credits: a transactional SQL store

For payments, credits and stock, the idempotency record must commit or roll back with the business change. Otherwise a crash between the two either loses the record (the operation runs again) or keeps a record of work that never happened.

Create the [SQL store](#sql) with the client of the transaction that does the business work. On PostgreSQL it reads `clock_timestamp()`, not `now()`, because `now()` is frozen for the whole transaction and a long business transaction would compare against stale time. [`examples/idempotency-sql`](../examples/idempotency-sql) runs the contract suite against a real PostgreSQL.

```ts no-run
import { idempotencyKeys, idempotencyScopes, idempotent, SqlIdempotencyStore, type SqlExecutor } from 'tsentials/idempotency';
import type { Result } from 'tsentials/result';

// A stand-in for a pg Pool and its clients.
type PgClient = SqlExecutor & { release(): void };
declare const pool: SqlExecutor & { connect(): Promise<PgClient> };
type ChargeCommand = { orderId: string; tenantId: string; amount: number };
declare function chargeAccount(client: PgClient, cmd: ChargeCommand): Promise<Result<string>>;

async function charge(cmd: ChargeCommand): Promise<Result<string>> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN', []);
    const run = idempotent((c: ChargeCommand) => chargeAccount(client, c), {
      store: new SqlIdempotencyStore(client),
      namespace: 'charge',
      key: (c) => idempotencyKeys.for('charge', c.orderId),
      scope: (c) => idempotencyScopes.tenant(c.tenantId),
      storeFailures: false,
    });
    const result = await run(cmd);
    await client.query(result.ok ? 'COMMIT' : 'ROLLBACK', []);
    return result;
  } catch (error) {
    await client.query('ROLLBACK', []);
    throw error;
  } finally {
    client.release();
  }
}

console.log(await charge({ orderId: 'order-42', tenantId: 't1', amount: 100 })); // { ok: true, value: ... }
```

The record and the business change commit together. A rollback removes the reservation too, so a retry runs the work again. Under the default `READ COMMITTED` isolation, a parallel call with the same key waits for the first transaction, then sees its committed record.

A store on the transaction's connection runs its queries one at a time, so a heartbeat `extend` can wait behind a slow business query. For long handlers, give the store a separate pool or client (see the observe trade-off in [Webhooks](#webhooks)).

## Webhooks

Webhook providers deliver at least once, so the same event can arrive several times and in parallel. Use the provider's event id as the key:

- Key: `idempotencyKeys.fromMessage(event.id, 'stripe-webhook')`. The consumer name keeps two consumers of the same event apart.
- Scope: the provider account the event belongs to.
- Fingerprint: a constant. The event id already identifies the payload, and a provider may re-serialize the body between deliveries.
- Flow: verify the signature, claim the key, do the work, commit. Verify first, so unsigned requests never touch the store.
- A duplicate gets 2xx, so the provider stops retrying. An error rolls back the transaction (the claim included) and returns 5xx, so the provider retries.

```ts no-run
import { idempotencyKeys, idempotencyScopes, idempotent, SqlIdempotencyStore, type SqlExecutor } from 'tsentials/idempotency';
import type { Result } from 'tsentials/result';

// Stand-ins for a pg Pool and its clients, and for your Stripe code.
type PgClient = SqlExecutor & { release(): void };
declare const pool: SqlExecutor & { connect(): Promise<PgClient> };
type StripeEvent = { id: string; account?: string };
declare function verifyStripeSignature(raw: string, signature: string | null): StripeEvent | undefined;
declare function applyEvent(client: PgClient, event: StripeEvent): Promise<Result<void>>;

export async function stripeWebhook(request: Request): Promise<Response> {
  const event = verifyStripeSignature(await request.text(), request.headers.get('stripe-signature'));
  if (event === undefined) return new Response('Invalid signature', { status: 400 });

  const client = await pool.connect();
  try {
    await client.query('BEGIN', []);
    const handle = idempotent((e: StripeEvent) => applyEvent(client, e), {
      store: new SqlIdempotencyStore(client),
      namespace: 'stripe-webhook',
      key: (e) => idempotencyKeys.fromMessage(e.id, 'stripe-webhook'),
      scope: (e) => idempotencyScopes.custom('stripe-account', e.account ?? 'platform'),
      fingerprint: () => 'stripe-event',
      storeFailures: false,
    });
    const result = await handle(event);
    if (!result.ok) {
      await client.query('ROLLBACK', []);
      return new Response(null, { status: 500 });
    }
    await client.query('COMMIT', []);
    return new Response(null, { status: 200 }); // first delivery and duplicates alike
  } catch (error) {
    await client.query('ROLLBACK', []);
    throw error; // the framework answers 5xx
  } finally {
    client.release();
  }
}

const res = await stripeWebhook(new Request('https://api.example/webhooks/stripe', { method: 'POST', body: '{}' }));
console.log(res.status); // 200, or 400 for a bad signature
```

In `enforce`, a parallel duplicate waits on the row lock of the first delivery's uncommitted insert. After the first commits, the duplicate sees the completed record and gets the stored result. If the first rolls back, the duplicate claims the key and does the work.

**Observe with this store.** In `observe` every call must run, so do not give the store the business transaction: a duplicate would block on the uncommitted row. Create the store with the pool. Each `reserve` and `complete` then autocommits in its own short statement, so a duplicate sees the claim at once and is only reported. While other instances still run `enforce` with the transactional store, an observe reserve can still wait on their uncommitted row.

This is not atomic with the business change: a rollback after the handler leaves a completed record behind, and `enforce` replays completed records. Give observe records their own namespace, and read the flag once per call so the store, the namespace and the mode agree:

```ts ignore
const mode = flags.get('idempotency-mode'); // read once per call
const handle = idempotent((e: StripeEvent) => applyEvent(client, e), {
  store: mode === 'enforce'
    ? new SqlIdempotencyStore(client) // same transaction as the business work
    : new SqlIdempotencyStore(pool), // observe: own short statements
  namespace: mode === 'enforce' ? 'stripe-webhook' : 'stripe-webhook.observe',
  mode: () => mode,
  // key, scope, fingerprint and storeFailures as above
});
```

## Message inbox

Queues and brokers deliver at least once, so a consumer can get the same message twice. When the broker or messaging framework has no inbox of its own, `processMessage(handler, options)` is one: it runs the handler once per `(consumer, scope, messageId)`.

- Namespace `messaging:{consumer}` and key `idempotencyKeys.fromMessage(messageId, consumer)`, so two consumers of the same message do not deduplicate each other.
- `scope` is required: the owner of the message, such as the tenant or the sending account. Use `idempotencyScopes.global` when message ids are unique across owners. A missing scope rejects with `TypeError`.
- The fingerprint is a constant. The message id is authoritative, so a redelivery that serializes the message differently is still a duplicate.
- Retention: `retentionMs` on the call, then the `messaging` profile of `createIdempotency`, then the instance's `retentionMs`, otherwise `DEFAULT_MESSAGING_RETENTION_MS` (7 days), so a message redelivered from a dead-letter queue days later is still recognized.
- A success is stored. A failure is released, so a redelivery runs the handler again. A handler that throws keeps the message in flight until the lease ends.

| `status` | What the consumer does |
|----------|------------------------|
| `executed` or `replayed` | `result` is the handler's `Result`. Acknowledge a success; redeliver a failure |
| `inFlight` | Another delivery is processing the message. Redeliver later |
| `reservationLost` | The lease was lost and the handler failed on the abort. The key was released; redeliver |
| `resultUnavailable` | The handler ran, but its result could not be serialized. Acknowledge: a redelivery does not run it again |
| `keyReused` | Only when a record with another fingerprint sits under the same namespace and key, which `processMessage` never writes |

```ts
import { createIdempotency, idempotencyScopes, InMemoryIdempotencyStore } from 'tsentials/idempotency';
import { Result } from 'tsentials/result';

type InvoiceCreated = { id: string; tenantId: string; total: number };

const idem = createIdempotency({
  store: new InMemoryIdempotencyStore(), // RedisIdempotencyStore or SqlIdempotencyStore across processes
  profiles: { messaging: { retentionMs: 7 * 86_400_000 } },
});

let invoices = 0;
async function onInvoiceCreated(message: InvoiceCreated): Promise<'ack' | 'nack'> {
  const outcome = await idem.processMessage(
    () => {
      invoices++;
      return Result.success(`invoice for ${message.total}`);
    },
    {
      consumer: 'billing.invoice-created',
      messageId: message.id,
      scope: idempotencyScopes.tenant(message.tenantId),
    },
  );
  if (outcome.status === 'executed' || outcome.status === 'replayed') return outcome.result.ok ? 'ack' : 'nack';
  if (outcome.status === 'resultUnavailable') return 'ack'; // it ran; its result could not be stored
  return 'nack'; // inFlight or reservationLost: redeliver later
}

const message = { id: 'evt_1', tenantId: 't1', total: 50 };
console.log(await onInvoiceCreated(message), await onInvoiceCreated({ ...message })); // ack ack
console.log(invoices); // 1
```

## Rolling out: off, observe, enforce

Turning idempotency on in front of live traffic changes answers: retries that used to run again now get replays or 409/422. Roll out in steps:

1. `off`: the wrappers do nothing and the store is not called. Use it as the kill switch.
2. `observe`: keys are reserved and outcomes stored, but every call runs and gets its normal answer. Conflicts are reported through `onDecision` and the logger with fixed event names: `Idempotency.Observe.WouldReplay`, `WouldRejectKeyReused`, `WouldRejectInFlight`, `WouldRejectScopeRequired` and `WouldRejectResultUnavailable` (all under `Idempotency.Observe.`). **`observe` does not prevent duplicates.** A retry still runs the operation again.
3. Watch these events. `WouldRejectKeyReused` usually means a client reuses keys across operations. `WouldRejectScopeRequired` means the scope resolver misses some callers. Fix the clients and resolvers first.
4. `enforce`: replays and rejections take effect. Records written in `observe` are used, so a key completed during `observe` is replayed right away. The SQL setup in [Webhooks](#webhooks) is the exception: its observe records live in a separate namespace, so keys completed during `observe` are not replayed, and a call in flight at the switch can run once more in `enforce`.

In `observe`, nothing in the setup blocks a call. A key, scope or fingerprint resolver that throws, an invalid mediator request key, an out-of-range request `leaseMs` or `retentionMs`, a mediator `settings` or `releaseFailures` function that throws, or an `idempotent()` `signal` resolver that throws: the call runs without idempotency and the logger gets `Idempotency.Observe.ResolutionFailed`. The same error rejects the call in `enforce`.

`mode` accepts a function that is read on every call, so a feature flag can switch modes without a restart. Events report a `keyHash` (16 hex characters of the key's SHA-256), never the key itself. `onDecision` fits any metrics library:

```ts
import { createIdempotency, idempotencyKeys, idempotencyScopes, InMemoryIdempotencyStore } from 'tsentials/idempotency';
import { Result } from 'tsentials/result';

const flags = new Map([['idempotency-mode', 'observe' as const]]);
const counts = new Map<string, number>();

const idem = createIdempotency({
  store: new InMemoryIdempotencyStore(),
  mode: () => flags.get('idempotency-mode') ?? 'off',
  onDecision: (e) => counts.set(e.name, (counts.get(e.name) ?? 0) + 1), // e.g. a metrics counter
});

let runs = 0;
const send = idem.idempotent(
  (to: string) => {
    runs++;
    return Result.success(`sent to ${to}`);
  },
  { namespace: 'send-email', key: (to) => idempotencyKeys.for('welcome', to), scope: () => idempotencyScopes.global },
);

await send('ada@example.com');
await send('ada@example.com');
console.log(runs, counts.get('Idempotency.Observe.WouldReplay')); // 2 1
```

## Error codes and events

| Code | Type | HTTP | Retry? |
|------|------|------|--------|
| `Idempotency.InFlight` | Conflict | 409 + `Retry-After` | Yes, after `Retry-After` |
| `Idempotency.KeyReused` | Validation | 422 | Never |
| `Idempotency.KeyMissing` | Validation | 400 | After adding a key |
| `Idempotency.KeyInvalid` | Validation | 400 | After fixing the key |
| `Idempotency.ScopeRequired` | Validation | 400 | No, a server-side bug |
| `Idempotency.ResultUnavailable` | Conflict | 409, no `Retry-After` | Never. The key completed, but its result could not be stored (a 2xx that is too large, encoded or an event stream), so it cannot be replayed. Use a new key only if repeating the side effect is intended |
| `Idempotency.ReservationLost` | Unexpected | 503 + `Retry-After` | Yes. The lease was lost while the handler ran and the handler threw that abort; the key was released, so the retry runs the operation again |

`onDecision` reports one of the decisions `reserved`, `replay`, `result_unavailable`, `key_reused`, `in_flight`, `unscoped`, `released` and `stored`. The event names are in `IdempotencyEventNames`.

| Event | Level | When |
|-------|-------|------|
| `Idempotency.Decision` | information | Decisions without a fixed name, such as `reserved` and `stored` (through `onDecision` only) |
| `Idempotency.Observe.Would…` | information | `observe` found a conflict (see [Rolling out](#rolling-out-off-observe-enforce)) |
| `Idempotency.Observe.ResolutionFailed` | warning | `observe` setup threw; the call ran without idempotency |
| `Idempotency.UnscopedKeySkipped` | warning | A key without a scope ran without idempotency (`unscopedKeyBehavior: 'skip'`) |
| `Idempotency.StoreFailed` | warning | `reserve` threw in `observe` |
| `Idempotency.CompleteFailed` | warning | `complete` or `release` threw; the handler's output was returned |
| `Idempotency.ReservationLost` | warning | `extend` returned `false`, no `extend` succeeded before the lease deadline, or `complete` found the record taken over. Logged once per call |
| `Idempotency.LeaseLimitReached` | warning | The heartbeat stopped 15 minutes after the reservation |
| `Idempotency.ResponseTooLarge` | warning | A non-2xx HTTP response over `maxResponseBodyBytes` was not stored |
| `Idempotency.ResponseNotReplayable` | warning | A marker was stored for a 2xx HTTP response that could not be stored. Property `Reason`: `too_large`, `encoded` or `event_stream` |
| `Idempotency.StoredResponseUnreadable` | warning | A stored HTTP response could not be read; the call got 500 |
