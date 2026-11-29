# tsentials agent guide

tsentials is a railway-oriented programming toolkit for TypeScript: errors are values (`Result<T>`), not exceptions. The package is ESM only, needs Node 22 or later, and has no runtime dependencies.

This file is the guide for coding agents working in this repository. For depth on one module, read `.well-known/agent-skills/<skill>/SKILL.md` (for example `tsentials-result`). The master skill `.well-known/agent-skills/tsentials/SKILL.md` maps each problem to a module.

## Repository rules

- Describe behaviour on its own terms. Do not reference or compare with libraries in other languages anywhere in this repository: code, comments, docs, skills, commit messages.
- Docs are read by people and by agents. Write plain, short sentences. Say what a function does and what it returns. No marketing words.
- Every TypeScript example in README.md, `docs/`, `examples/*/README.md` and the agent skills must type-check and run. `npm run check:docs` checks them against the built package. Use ```` ```ts no-run ```` for code that needs a network or a database (type-checked only) and ```` ```ts ignore ```` for fragments and signatures.
- `docs7/` is generated. Never edit it by hand. Run `npm run docs7` after changing README.md, `docs/`, an example README or a skill.
- Do not bump the version or edit CHANGELOG.md by hand. release-please does both.

## Commands

| Task | Command |
|------|---------|
| Build | `npm run build` |
| Test | `npm test` |
| Typecheck (src / tests) | `npm run typecheck` / `npm run typecheck:tests` |
| Lint and format check | `npm run check` (Biome) |
| Lint fix / format | `npm run lint:fix` / `npm run format` |
| Doc examples | `npm run build && npm run check:docs` (pass file paths to check only those) |
| Docs7 site | `npm run docs7` (CI runs `npm run docs7:check`) |
| Package check | `npm run build && npm run check:package` (publint, attw, and an import of every export from the packed tarball) |
| Bundle size | `npm run size` (min+gzip of each entry point against `scripts/size-budgets.json`) |
| Publish dry run | `npm pack --dry-run` |

## Module map

Each module has its own subpath: `import { Result } from 'tsentials/result'`.

```
src/
  result/       Result<T>, ResultChain (chain), ResultAsync (fromAsync), Maybe bridge, abort helpers
  errors/       AppError, Err factories, ErrorType, ErrorMetadata, DomainError, errorTypeToHttpStatus
  maybe/        Maybe<T>, MaybeAsync, tryFirst/tryLast/tryFind/choose/asMaybe
  rules/        Rule<T>, TypedRule, RuleEngine (and/andAll/linear/or/if, typed and async variants)
  entity/       createEntityBase, createEntityBaseWithId, createSoftDeletable, DomainEvent
  http/         fetchResult, RequestBuilder, status mapping, problem+json, ETags, isBlockedAddress, HttpCodes
  time/         DateTimeProvider, SystemDateTimeProvider, createFakeDateTimeProvider, UTC date helpers
  clone/        deepClone, cloneArray, Cloneable<T>
  union/        Union<T> tagged unions with exhaustive match
  json/         safeJsonParse, safeJsonStringify, parseAndValidate, Json types and guards
  string/       case conversion (toPascalCase, toCamelCase, toKebabCase, ...)
  uuid/         uuidv7, monotonicUuidv7, uuidv5, createUuidv5, UuidNamespaces
  function/     pipe, flow, identity, constant, flip
  array/        NonEmptyArray<T> and helpers
  eq/           Eq<T> equality type class
  ord/          Ord<T> ordering type class, sortBy, min/max, clamp, between
  predicate/    Predicate<T>, refinements, toRule
  these/        These<E, A>: Left | Right | Both (partial success)
  tree/         Tree<T> hierarchies
  record/       immutable object/dictionary helpers
  validation/   Validator<T>, RuleContext, CascadeMode           (subpath-only)
  resilience/   ResiliencePolicy, retryIfFailed                  (subpath-only)
  pagination/   paginate, keyset paging, cursors                 (subpath-only)
  enums/        defineEnum                                       (subpath-only)
  mediator/     createMediator, pipeline behaviors               (subpath-only)
  idempotency/  idempotent, withIdempotency, stores, keys        (subpath-only)
```

**Subpath-only policy.** `validation`, `resilience`, `pagination`, `enums`, `mediator` and `idempotency` are not re-exported from the root `tsentials` entry. The time helpers (`nextDayOfWeek`, `previousDayOfWeek`, `DayOfWeek`, `getAge`, `toDateOnly`, `toTimeOnly`, `msToDate`) are exported from `tsentials/time` only. Everything else is also available from `tsentials`. Keep this split when adding exports; `npm run size` enforces the budgets.

## Naming rules

These names are deliberate. Getting them wrong compiles in some cases and breaks at runtime.

| API | Bind is called | Why |
|-----|----------------|-----|
| `Result` static namespace | `Result.then(r, fn)` | A plain function on a namespace, so `then` is safe. |
| `ResultChain` (from `chain(r)`) | `.bind(fn)` | A `.then` method would make the object a thenable and `await` would call it. |
| `ResultAsync` (from `fromAsync(p)`) | `.andThen(fn)` | `ResultAsync` is PromiseLike: its own `.then` is the Promise protocol. |
| `Maybe` | `Maybe.bind(m, fn)` | |

- `AppError` has `description`, not `message`.
- `fromAsync` takes `Promise<Result<T>>`, not `Promise<T>`.
- `chain(r).mapAsync(...)` and the other async chain methods return `ResultAsync`; `await` gives a plain `Result<T>`.
- Error codes are dotted strings: `'User.NotFound'`, `'name.NotEmpty'`.

## AbortSignal convention

Operations that take `{ signal }` (`Result.tryAsync`, `Result.traverseAsync`, `Result.sequenceAsync`, `Maybe.fromTryAsync`, `RuleEngine.evaluateAsync`, `fetchResult`, `ResiliencePolicy.execute`) follow one rule:

- The caller's abort propagates: the promise rejects with `signal.reason`. It never becomes a failure.
- Any other error, including an abort-like error while the caller's signal is not aborted, becomes a failure (or `None` for `Maybe`).
- `Validator.validateAsync` differs: a caller abort rejects, and an exception thrown by an async predicate or by `configure` also rejects. A validation failure must come from a predicate that returns `false`.

Helpers in `tsentials/result`: `isAbortError(e)`, `isCallerAbort(e, signal)`, `rethrowIfAborted(e, signal)`, `throwIfAborted(signal)`, `withAbort(promise, signal)`.

## API cheat sheet

Signatures only. These blocks are not run; see the skills for runnable examples.

### Result (`tsentials-result`)

`type Result<T> = { ok: true; value: T } | { ok: false; errors: AppError[] }`; `VoidResult = Result<void>`.

```ts ignore
import { Result, chain, fromAsync } from 'tsentials/result';

// Create
Result.success(value); Result.ok(); Result.failure(err | errs)
Result.successIf(cond, value, err); Result.failIf(cond, value, err)
Result.try(() => JSON.parse(raw), (e) => Err.validation('Json.Invalid', 'Bad JSON'))
await Result.tryAsync((signal) => load(signal), { signal })
Result.fromJSON<T>(json)   // { ok, value } | { ok, errors } or { isSuccess/isFailure, value, errors }; bad shape → 'Result.InvalidJson'

// Inspect
Result.isSuccess(r); Result.isFailure(r); Result.firstError(r); Result.lastError(r)
Result.equals(a, b, eq?)   // successes: eq or ===; failures: same length, Err.equals pairwise in order

// Pipeline (sync; most have an ...Async variant)
Result.then(r, fn)                     // bind
Result.map(r, fn); Result.tap(r, fn); Result.tapError(r, fn)
Result.ensure(r, pred, err | (value) => err)   // a factory runs only when the guard fails
Result.thenEnsure(r, (v) => Result)    // keeps r's value or returns the validator's errors
Result.bindIf(r, cond, fn); Result.tapIf(r, cond, fn); Result.tapErrorIf(r, cond, fn)
Result.match(r, onOk, onErr)

// Recover
Result.compensate(r, (errs) => Result); Result.compensateFirst(r, (e) => Result)
Result.recover(r, ErrorType | pred, fn)       // first matching error among ALL errors
Result.recoverFirst(r, ErrorType | pred, fn)  // only when the FIRST error matches
Result.mapError(r, fn); Result.mapEachError(r, (e) => e2); Result.else(r, fallback)

// Extract
Result.unwrap(r)            // throws ResultUnwrapError on failure
Result.unwrapOr(r, d); Result.unwrapOrElse(r, (errs) => d); Result.deconstruct(r)   // [ok, value, errors]

// Combine
Result.and([r1, r2])        // Result<T[]>, collects all errors
Result.or([r1, r2])         // first success, else all errors
Result.combine(r1, r2, r3)  // Result<[T1, T2, T3]>
Result.traverse(items, fn); Result.sequence(results); Result.partition(results); Result.flatten(rr)
await Result.traverseAsync(items, async (item, signal) => r, { concurrency: 4, signal })  // sequential by default, keeps order
Result.always(r, fn)

// Fluent
chain(r).bind(fn).map(fn).ensure(pred, err).match(onOk, onErr)
await fromAsync(promiseOfResult).andThen(fn).map(fn).tap(fn).match(onOk, onErr)
```

`maybeToResult(m, err)` and `resultToMaybe(r)` bridge to `Maybe`.

### Errors (`tsentials-errors`)

```ts ignore
import { Err, ErrorType, ErrorMetadata, DomainError, errorTypeToHttpStatus } from 'tsentials/errors';

// AppError = { code, description, type: ErrorType, metadata?: Map<string, unknown> }
Err.failure / unexpected / validation / conflict / notFound / unauthorized / forbidden / unknown(code?, description?, metadata?)
Err.notFound()                                     // code defaults to the type name: 'NotFound'
Err.fromException(e, ErrorType.Unexpected?, code?) // default type Failure, code 'Error'
Err.combine(e1, [e2, e3]); Err.equals(a, b); Err.with(e, patch)
Err.toJSON(e)   // { code, description, type, numericType, metadata? }; JSON.stringify(e) gives the same
Err.fromJSON(j) // an unrecognised type reads as Unknown

// ErrorType: Failure, Unexpected, Validation, Conflict, NotFound, Unauthorized, Forbidden, Unknown (numericType 7)
errorTypeToHttpStatus(t)   // Validation 400, Unauthorized 401, Forbidden 403, NotFound 404, Conflict 409, Failure/Unexpected/Unknown 500

ErrorMetadata.FIELD_KEY                        // 'field'
ErrorMetadata.forField('address.city')         // Map { field → 'address.city' }
ErrorMetadata.getField(err.metadata)           // string | undefined
ErrorMetadata.fromRecord(obj); ErrorMetadata.toRecord(m); ErrorMetadata.combine(base, extra)  // first wins on key collision
// Exception metadata keys: exceptionType, exceptionMessage, exceptionStackTrace, innerException (from error.cause)

throw new DomainError(Err.conflict('Order.Closed', 'Order is closed'))   // a typed exception that carries an AppError
```

### Maybe (`tsentials-maybe`)

`Maybe<T>` is `{ hasValue: true; value: T } | { hasValue: false }`. A Some never holds `null` or `undefined`.

```ts ignore
import { Maybe, MaybeAsync, tryFirst, tryLast, tryFind, choose, asMaybe } from 'tsentials/maybe';

Maybe.some(v); Maybe.none<T>(); Maybe.from(nullable); Maybe.fromTry(fn)   // fromTry rethrows abort errors
await Maybe.fromTryAsync((signal) => repo.find(id, { signal }), { signal })
Maybe.isSome(m); Maybe.isNone(m)
Maybe.map / bind / filter / tap / tapNone / mapIf / bindIf
Maybe.match(m, onSome, onNone)
Maybe.getOrDefault(m, d); Maybe.getOrElse(m, () => d); Maybe.getOrUndefined(m); Maybe.getOrThrow(m, msg); Maybe.deconstruct(m)
Maybe.or(m, other); Maybe.orElse(m, () => other)
Maybe.equals(a, b); Maybe.toResult(m, err); Maybe.sequence(ms); Maybe.traverse(items, fn); Maybe.partition(ms)
Maybe.mapAsync / bindAsync / filterAsync / tapAsync / matchAsync / orAsync
tryFirst(items, pred?); tryLast(items, pred?); tryFind(arrayOrMapOrRecord, predOrKey)
choose(maybes); choose(items, (x) => Maybe); asMaybe(nullable)
```

### Rules (`tsentials-rules`)

`type Rule<T> = (ctx: T) => VoidResult`. `TypedRule<T, R> = (ctx: T) => Result<R>`. `AsyncRule<T> = (ctx, signal?) => Promise<VoidResult>`.

```ts ignore
import { RuleEngine, type Rule } from 'tsentials/rules';

RuleEngine.fromPredicate<T>(pred, err | (ctx) => err); RuleEngine.fromPredicateAsync<T>(asyncPred, err)
RuleEngine.and(r1, r2)      // all must pass, stops at the first failure (same as linear)
RuleEngine.andAll(r1, r2)   // all must pass, collects every error
RuleEngine.linear(r1, r2); RuleEngine.or(r1, r2)
RuleEngine.if(cond, then, else?)   // cond: Rule | boolean; false with no else → ok
RuleEngine.andTyped / linearTyped / orTyped / ifTyped   // typed: success value comes from the rules
// ...Async variants of each accept sync rules too
RuleEngine.evaluate(rule, ctx)                      // Result<TResult> (VoidResult for a plain Rule); never throws
await RuleEngine.evaluateAsync(rule, ctx, { signal })
```

An empty rule list fails with `EMPTY_RULE_ARRAY`. A rule that throws becomes the failure `Rule.EvaluationFailed` (type Unexpected) at that node, so `or` can still pass on a later child.

### HTTP (`tsentials-http`)

```ts ignore
import { fetchResult, RequestBuilder, HttpCodes } from 'tsentials/http';

await fetchResult.get<User>('/users/42', { signal, timeout: 5_000 })   // also post/put/patch/delete/send
await RequestBuilder.get('/users/{id}').route('id', 42).header('Authorization', `Bearer ${t}`)
  .query({ limit: 10, q: undefined }).timeout(5_000).signal(signal).send<User[]>()
await RequestBuilder.post('/orders').json(body).idempotencyKey(key).send<Order>()
```

- Network, HTTP and parse errors become failures. A caller abort rejects. Default timeout 30 s (`timeout: 0` or `Infinity` disables) gives `Http.Timeout` (Unexpected).
- Status to ErrorType: 400/411/413-417/422 Validation; 401/407 Unauthorized; 403 Forbidden; 404/410 NotFound; 409/412/429 Conflict; 408 and 5xx Unexpected; other 4xx Failure. ProblemDetails `errors` become one AppError each.
- A JSON 2xx with an empty body is a NotFound failure, except `fetchResult.delete`, which succeeds with `undefined`.
- `fetchResult` sets `retryAfterMs` metadata from `Retry-After`; `ResiliencePolicy` retries honour it.
- Server side: `toProblemDetails`, `toProblemResponse`, `resultToResponse`, `computeETag`, `formatETag`, `notModified` (304), `checkIfMatch` (412/428), `isBlockedAddress` (SSRF check).
- `HttpCodes` has 40 named status constants (`HttpCodes.Ok`, `HttpCodes.TooManyRequests`, ...); `HttpCode` is their union type.

### Validation (`tsentials-validation`, subpath-only)

Eager and Result-based. Default cascade is `Stop`: the first failure on a chain skips the rest of that chain. Built-ins skip `null`/`undefined` except `notNull`, `notEmpty` and `equal`. Error codes are `<path>.<Rule>`.

```ts ignore
import { Validator, CascadeMode, type RuleContext } from 'tsentials/validation';

Validator.validate(user, (rules) => {
  rules.for('name').notEmpty().maxLength(50);
  rules.for('address.city').notEmpty();
  rules.forEach('items', (item) => { item.for('sku').notEmpty(); });
});   // Result<User>; codes 'name.NotEmpty', 'items[0].sku.NotEmpty'

class UserValidator extends Validator<User> {
  protected configure(rules: RuleContext<User>) { rules.for('name').notEmpty().cascade(CascadeMode.Continue).minLength(3); }
}
new UserValidator().validate(user); new UserValidator().toRule()
await Validator.validateAsync(user, async (rules, _model, signal) => {
  await rules.for('email').mustAsync(async (e) => isFree(e, signal), 'Email.Taken', 'Already used');
}, { signal });
Validator.validateWith(result, configure)   // railway step
```

Other rules: `must`, `notNull`, `length`, `minLength`, `maxLength`, `matches`, `emailAddress`, `equal`, `notEqual`, `greaterThan`, `inclusiveBetween`, `minCount`, `isDefinedEnum`, `isOneOf`, `setValidator`, `satisfies(rule)`. `validate()` throws `TypeError` if `configure` returns a promise.

### Resilience (`tsentials-resilience`, subpath-only)

Policies are immutable. Each `with...` returns a new policy and adds the strategy inside the earlier ones (first added is outermost; `withFallback` is always outermost). `execute` only rejects with the caller's abort reason.

```ts ignore
import { ResiliencePolicy, retryIfFailed } from 'tsentials/resilience';

const policy = ResiliencePolicy.create<User>()
  .withRetry({ maxAttempts: 3, delay: 200, backoff: 'exponential', useJitter: true, maxDelay: 5_000 })
  .withCircuitBreaker({ minimumThroughput: 10, samplingDuration: 60_000, breakDuration: 30_000, failureRatio: 0.5 })
  .withTimeout(5_000);                                   // per attempt → 'Resilience.Timeout'
await policy.execute((signal) => fetchResult.get<User>('/users/42', { signal }), { signal });
await policy.executeValue((signal) => loadPlainValue(signal));
await retryIfFailed((signal) => loadOrder(id, signal), { maxAttempts: 2, delay: 100 });
```

- `maxAttempts` counts retries (default 3), so the action runs at most `maxAttempts + 1` times. `delay` default 1000 ms. `backoff`: `'constant' | 'linear' | 'exponential'` (default exponential).
- `useJitter` (default false) multiplies each backoff by a random factor in [0.75, 1.25). `maxDelay` caps the delay after jitter.
- A failure with `retryAfterMs` metadata waits `max(backoff, min(retryAfterMs, maxRetryAfterMs))`; `maxRetryAfterMs` default 30 000. That wait is not jittered.
- Retryable: a failure whose first error is not Validation, NotFound, Unauthorized or Forbidden, and any thrown value. An open circuit fails with `Resilience.CircuitBroken`.

### Pagination (`tsentials-pagination`, subpath-only)

```ts ignore
import { paginate, keysetOrdering, keysetPaginate } from 'tsentials/pagination';

paginate(items, { pageNumber: 2, pageSize: 10 })   // pageSize clamped to 100; totalCount -1 with includeTotalCount: false
const byNewest = keysetOrdering<Order>('Order').descending('createdAt', 'date').ascending('id', 'number');
keysetPaginate(orders, { limit: 10, after: cursor }, byNewest)   // Result<KeysetPaginationResponse<Order>>
```

The last ordering key must be unique. Cursors are bound to the ordering. Bad cursor: `KeysetPagination.InvalidCursor`; `after` and `before` together: `KeysetPagination.AfterAndBefore`. For databases use `planKeysetPage` + `createKeysetPageResponse`, and `keysetPredicate` / `keysetPredicateToSql` for the `WHERE` fragment. `encodeCursor`, `decodeCursor` and a `CursorProtector` (for example HMAC) handle cursors.

### Enums (`tsentials-enums`, subpath-only)

```ts ignore
import { defineEnum, type EnumMember } from 'tsentials/enums';

const Status = defineEnum('Status', { Pending: {}, Active: 'on', Disabled: { aliases: ['off'] }, Unknown: { fallback: true } });
type Status = EnumMember<typeof Status>;
Status.parse('on')                      // success('Active'); case-insensitive; also aliases and numbers like '2'
Status.parse('nope')                    // failure 'Enum.InvalidValue' (Validation)
Status.parse('nope', { mode: 'data' })  // success('Unknown') via the fallback member
Status.format('Active'); Status.format('Active', 'number'); Status.parseNumber(1); Status.is(x)
```

Wire names default to snake_case lower; values are 0, 1, 2 in declaration order.

### Mediator (`tsentials-mediator`, subpath-only)

```ts ignore
import { createMediator, exceptionHandlingBehavior, validationBehavior } from 'tsentials/mediator';

type Requests = { GetUser: { request: { id: number }; response: User } };
const mediator = createMediator<Requests>({ behaviors: [exceptionHandlingBehavior()] })
  .register('GetUser', (req, ctx) => loadUser(req.id, ctx.signal), validationBehavior([idIsPositive]));
await mediator.send('GetUser', { id: 1 }, { signal });   // Promise<Result<User>>
```

Behaviors run global first, then per handler. `send` rejects when no handler is registered; `register` throws on a duplicate name. Others: `loggingBehavior`, `cachingBehavior`, `lockBehavior` (`InProcessResourceLock`), `transactionBehavior`.

### Idempotency (`tsentials-idempotency`, subpath-only)

Runs an operation once per `(namespace, scope, key)`; later calls get the stored outcome. Full guide: `docs/IDEMPOTENCY.md`.

```ts ignore
import { createIdempotency, idempotencyKeys, idempotencyScopes, RedisIdempotencyStore } from 'tsentials/idempotency';

const idem = createIdempotency({ store: new RedisIdempotencyStore(redis), mode: () => flags.mode });   // 'off' | 'observe' | 'enforce'
const capture = idem.idempotent(capturePayment, {
  namespace: 'capture-payment',
  key: (cmd) => idempotencyKeys.for('capture', cmd.orderId),
  scope: (cmd) => idempotencyScopes.tenant(cmd.tenantId),
});
export const POST = idem.withIdempotency(createOrder, { scope: (req) => idempotencyScopes.user(userIdOf(req)) });
// mediator: idem.idempotencyBehavior() reads idempotencyKey / idempotencyScope from the request
```

- Codes: `Idempotency.InFlight` (Conflict, 409 + Retry-After), `Idempotency.KeyReused` (Validation, 422), `KeyMissing` / `KeyInvalid` / `ScopeRequired` (Validation, 400), `Idempotency.ResultUnavailable` (Conflict, 409), `Idempotency.ReservationLost` (Unexpected, 503 + Retry-After; the key is released).
- `RedisLike` needs only `eval`. A custom store must pass `describeIdempotencyStoreContract`.
- `leaseMs` must cover the client's whole retry and timeout budget. Stores with `extend` (InMemory, Redis) get a heartbeat every `leaseMs / 3` while the handler runs (for at most 15 minutes), so `leaseMs` does not need to cover the run itself. Without `extend`, it must also cover the slowest run.
- A lost lease in `enforce` aborts the handler's signal with `IdempotencyReservationLostError`. The handler gets the signal through mediator `ctx.signal`, `idempotent({ bindSignal })`, or `withIdempotency({ bindRequest })`.

### Smaller modules

| Module | Main API | Notes |
|--------|----------|-------|
| `entity` | `createEntityBase()`, `createEntityBaseWithId(id)`, `createSoftDeletable()`, `DomainEvent` | Compose as private fields; no base class. `raise`, `clearDomainEvents`, `setCreatedInfo`, `setUpdatedInfo`, `markAsDeleted`, `restore`. |
| `time` | `DateTimeProvider` (`utcNow`, `utcNowDate`, `utcNowMs`), `SystemDateTimeProvider`, `createFakeDateTimeProvider(date)` (`advance`, `setTime`) | UTC helpers: `nextDayOfWeek(d, DayOfWeek.Monday, includeCurrent?)`, `previousDayOfWeek`, `getAge(birth, dateOrProvider)` (RangeError if birth is later), `toDateOnly`, `toTimeOnly`, `msToDate` (Maybe). |
| `uuid` | `uuidv7(at?)`, `monotonicUuidv7()`, `await uuidv5(ns, name)`, `createUuidv5(sha1)`, `UuidNamespaces` | `at` is a `Date`, epoch ms, or a `DateTimeProvider`. `uuidv5` is async (Web Crypto SHA-1); `createUuidv5((d) => createHash('sha1').update(d).digest())` gives a sync version. Namespaces: `dns`, `url`, `oid`, `x500`. |
| `clone` | `deepClone(v)`, `cloneArray(xs)`, `Cloneable<T>` | Own recursive code, never `structuredClone`. Keeps Error subclasses, clones URL/URLSearchParams, handles cycles; Blob/File/Promise/functions by reference; Symbol becomes `undefined`; a `__proto__` own key is dropped. |
| `union` | `Union<{ tag: Data }>`, `Union.of`, `match`, `is`, `get`, `partition`, `groupBy` | Annotate fresh literals with `as Shape`, not `: Shape`, or narrowing breaks exhaustive `match`. |
| `json` | `safeJsonParse`, `safeJsonStringify`, `parseAndValidate(raw, guard)`, `isJson`, `isJsonObject`, `isJsonArray`, `isJsonPrimitive` | Codes `Json.SyntaxError`, `Json.ValidationError`, `Json.StringifyFailed`, `Json.TypeValidationError`. `isJsonObject` accepts plain objects only. |
| `string` | `toPascalCase`, `toCamelCase`, `toKebabCase`, `toSnakeCase`, `toMacroCase`, `toTrainCase`, `toTitleCase`, `toUnderscoreCamelCase` | Unicode-aware word splitting; handles runs like `XMLParser`. |
| `function` | `pipe(v, ...fns)`, `flow(...fns)`, `identity`, `constant`, `flip` | Up to 15 steps. |
| `array` | `NonEmptyArray<T>`, `head`, `tail`, `last`, `init`, `isNonEmpty`, `asNonEmptyArray` (Maybe), `prepend`, `append` | `NonEmptyArray.map/sort/reverse` keep the guarantee; `filter` returns a plain array. |
| `eq` | `Eq.strict/string/number/boolean/date`, `Eq.struct`, `Eq.contramap`, `Eq.getArrayEq` | `Eq.number` treats `NaN` as equal to `NaN`. |
| `ord` | `Ord.number/string/boolean/date`, `Ord.contramap`, `Ord.struct`, `sortBy`, `min`, `max`, `clamp`, `between`, `betweenExclusive`, `reverse` | `compare` returns -1, 0 or 1. `clamp` throws if lower > upper. |
| `predicate` | `Predicate.from`, `and`, `or`, `not`, `all`, `any`, `refinement`, `andRefinement`, `toRule(p, err)` | `Predicate<A> = { test(a): boolean }`. |
| `these` | `These.left/right/both`, `map`, `mapLeft`, `flatMap`, `match`, `toResult` (Both fails), `toResultLenient` (Both succeeds), `fromResult`, `partition` | Use `These<AppError[], A>` for the Result bridge. |
| `tree` | `Tree.of`, `leaf`, `map`, `filter`, `find`, `findAll`, `fold`, `toArray`, `toArrayWithDepth`, `size`, `drawTree` | `Tree<T> = { value; forest }`. Pre-order traversal; safe on deep trees. |
| `record` | `Record.keys/values/entries`, `map`, `mapWithKey`, `filter`, `filterMap`, `upsert`, `remove`, `pick`, `omit`, `reduce`, `partition` | Immutable. `upsert`'s key must be in the record's key union. |

## TypeScript configuration

- `strict`, `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess` are on. With `exactOptionalPropertyTypes`, optional properties are typed `?: T | undefined` when `undefined` may be passed.
- ESM only (`"type": "module"`), `moduleResolution: "bundler"`, `.js` suffixes in relative imports.
- `"sideEffects": false`: modules must not run code at import time.

## Testing

Vitest. `npm test` runs 3736 tests in 98 files: 3729 pass and 7 are skipped by design (the store contract's `extend` scenarios for a store without `extend`). Test files mirror `src/` under `tests/`. `examples/idempotency-*` are excluded from vitest; they run against real servers.

## Publishing

release-please automates releases. `feat`, `fix`, `perf` and `revert` commits on `main` update a release PR. Merging it bumps `package.json`, writes CHANGELOG.md, tags `vX.Y.Z`, creates the GitHub Release and starts `publish.yml`, which publishes to npm with trusted publishing (no token) and mirrors the package to GitHub Packages as `@senrecep/tsentials`. To republish a tag, run `publish.yml` manually with the `tag` input. Use Conventional Commits.
