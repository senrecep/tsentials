# tsentials agent guide

tsentials is a railway-oriented programming toolkit for TypeScript: errors are values (`Result<T>`), not exceptions. The package is ESM only, needs Node 22 or later, and has no runtime dependencies.

This file is the guide for coding agents working in this repository. For depth on one module, read `.well-known/agent-skills/<skill>/SKILL.md` (for example `tsentials-result`). The master skill `.well-known/agent-skills/tsentials/SKILL.md` maps each problem to a module.

## Repository rules

- Describe behaviour on its own terms. Do not reference or compare with libraries in other languages anywhere in this repository: code, comments, docs, skills, commit messages.
- Docs are read by people and by agents. Write plain, short sentences. Say what a function does and what it returns. No marketing words.
- Every TypeScript example in README.md, `docs/`, `examples/*/README.md` and the agent skills must type-check and run. `npm run check:docs` checks them against the built package. Use ```` ```ts no-run ```` for code that needs a network or a database (type-checked only) and ```` ```ts ignore ```` for fragments and signatures.
- `docs7/` is generated. Never edit it by hand. Run `npm run docs7` after changing README.md, `docs/`, an example README or a skill.
- Do not bump the version or edit CHANGELOG.md by hand. release-please does both.
- Deprecated APIs: 5.x deprecates `ResultChain` and `chain()`, `Result.sequence` (use `sequenceAsync`; in 6.0 `sequence` becomes sync), `RuleEngine.andTyped(Async)`, the resilience `maxAttempts`, `exponentialBackoff` and `useJitter` options, the `ok` and `err` names of `Result.partition` / `ResultAsync.partition` (use `values` and `errors`), and the aliases `Result.fromValue`, `fromError`, `failureFrom`, `tapErrorFirst`, `tryCatch(Async)`, `ResultAsync.fromResult`, `maybeToResult`, `observe` (from `tsentials/result`) and the root types `EqType`, `OrdType`, `TreeType`, `NonEmptyArrayType`; 6.0 removes them (except `Result.sequence`). Do not use them in new code, docs or examples; `docs/MIGRATION-6.md` names the replacement for each. Do not bring back an API removed in 5.0 (see [Removed in 5.0](#removed-in-50)). Use its replacement from that list or from `docs/MIGRATION-5.md`. When you deprecate something, add a `@deprecated` JSDoc tag that names the replacement, and add before and after code to the migration guide of the next major version.

## Commands

| Task | Command |
|------|---------|
| Build | `npm run build` |
| Test | `npm test` |
| Typecheck (src / tests and benchmarks) | `npm run typecheck` / `npm run typecheck:tests` |
| Lint and format check | `npm run check` (Biome) |
| Lint fix / format | `npm run lint:fix` / `npm run format` |
| Doc examples | `npm run build && npm run check:docs` (pass file paths to check only those) |
| Docs7 site | `npm run docs7` (CI runs `npm run docs7:check`) |
| Package check | `npm run build && npm run check:package` (publint, attw, and an import of every export from the packed tarball) |
| Bundle size | `npm run size` (min+gzip of each entry point against `scripts/size-budgets.json`) |
| Benchmarks | `npm run bench` (builds, then runs `benchmarks/*.bench.ts`; indicative only, not a CI gate; numbers in BENCHMARKS.md) |
| Database examples | `scripts/check-examples.sh` (needs Redis and PostgreSQL; `REDIS_URL` default `redis://localhost:6379`, `DATABASE_URL` default `postgres://postgres:postgres@localhost:5432/postgres`; set `MSSQL_URL` to also run the SQL Server outbox contract; CI job `examples`) |
| Publish dry run | `npm pack --dry-run` |

## Module map

Each module has its own subpath: `import { Result } from 'tsentials/result'`.

```
src/
  result/       Result<T>, ResultAsync (fromAsync), ResultChain (chain, deprecated), Maybe bridge, abort helpers, jsonResultSerializer, TypedResult (one typed error)
  errors/       AppError, Err factories, ErrorType, ErrorMetadata, DomainError, errorTypeToHttpStatus
  maybe/        Maybe<T>, tryFirst/tryLast/tryFind/choose/asMaybe
  rules/        Rule<T>, TypedRule, RuleEngine (and/andAll/or/if, typed and async variants)
  http/         fetchResult, RequestBuilder, responseToResult, status mapping, problem+json, server handlers
                (withProblemDetails, readJsonBody), ETags and conditional helpers,
                SSRF checks (isBlockedAddress, checkOutboundUrl, guardedFetch), HttpCodes
  time/         DateTimeProvider, SystemDateTimeProvider, createFakeDateTimeProvider
  clone/        deepClone, cloneArray, Cloneable<T>
  json/         safeJsonParse, safeJsonStringify, parseAndValidate, defineDiscriminated, Json types and guards
  string/       case conversion (toPascalCase, toCamelCase, toKebabCase, ...)   (subpath-only)
  uuid/         uuidv7, monotonicUuidv7, uuidv5, createUuidv5, UuidNamespaces, sqlServerUuid, uuidToBase64Url, uuidFromBase64Url   (subpath-only)
  function/     pipe, flow, identity, constant
  array/        NonEmptyArray<T>, head, last, isNonEmpty, asNonEmptyArray
  eq/           Eq<T> equality type class
  ord/          Ord<T> ordering type class, reverse, contramap, struct
  tree/         Tree<T> hierarchies
  validation/   Validator<T>, RuleContext, CascadeMode, fromStandardSchema(Async), StandardSchemaV1   (subpath-only)
  resilience/   ResiliencePolicy, retryIfFailed                  (subpath-only)
  pagination/   paginate, keyset paging, cursors                 (subpath-only)
  enums/        defineEnum                                       (subpath-only)
  mediator/     createMediator, pipeline behaviors               (subpath-only)
  idempotency/  idempotent, executeIdempotent, processMessage, withIdempotency, stores (InMemory, Redis, SQL), keys   (subpath-only)
  outbox/       createOutboxEvent, event registry, saveWithOutbox, createOutboxProcessor, runOutboxProcessor, InMemoryOutboxStore   (subpath-only)
  outbox-sql/   createSqlOutboxStore, outboxClaimSql: SQL OutboxStore for PostgreSQL, SQL Server, SQLite   (subpath-only)
  db/           createTransactionRunner, createCommitCallbacks, tryDb, translateSqlState, SqlState, isTransientDbError   (subpath-only)
  testing/      expectSuccess/Failure/Error, expectSome/None, expectProblem, expectValidationProblem   (subpath-only)
```

**Subpath-only policy.** `string`, `uuid`, `validation`, `resilience`, `pagination`, `enums`, `mediator`, `idempotency`, `outbox`, `outbox-sql`, `db` and `testing` are not re-exported from the root `tsentials` entry. From `http`, the root has only `fetchResult`, `responseToResult`, `RequestBuilder`, `HttpCodes` and the status mappers; the server helpers and the SSRF checks are in `tsentials/http` only. `groupErrorsByField` is in `tsentials/errors` only. `jsonResultSerializer` is in `tsentials/result` only (`tsentials/mediator` re-exports it). `TypedResult` and `TypedResultUnwrapError` are in `tsentials/result` only. Everything else is also available from `tsentials`. Keep this split when adding exports; `npm run size` enforces the budgets.

## Naming rules

These names are deliberate. Getting them wrong compiles in some cases and breaks at runtime.

| API | Bind is called | Why |
|-----|----------------|-----|
| `Result` static namespace | `Result.then(r, fn)` | A plain function on a namespace, so `then` is safe. |
| `ResultChain` (from `chain(r)`, deprecated) | `.bind(fn)` | A `.then` method would make the object a thenable and `await` would call it. |
| `ResultAsync` (from `fromAsync(p)`) | `.andThen(fn)` | `ResultAsync` is PromiseLike: its own `.then` is the Promise protocol. |
| `Maybe` | `Maybe.bind(m, fn)` | |

- `AppError` has `description`, not `message`.
- `fromAsync` takes `PromiseLike<Result<T>>`, not `Promise<T>`. Callbacks of `ResultAsync`, the `Result.*Async` and `Maybe.*Async` functions may return any `PromiseLike` (a thenable), not only a `Promise`.
- `ResultAsync.from(r)` lifts a plain `Result` (or a promise of one) into a fluent pipeline; `await` gives a plain `Result<T>`.
- Error codes are dotted strings: `'User.NotFound'`, `'name.NotEmpty'`.

## AbortSignal convention

Operations that take `{ signal }` (`Result.tryAsync`, `Result.traverseAsync`, `Result.sequenceAsync`, `TypedResult.tryAsync`, `TypedResult.traverseAsync`, `Maybe.fromTryAsync`, `RuleEngine.evaluateAsync`, `fetchResult`, `ResiliencePolicy.execute`, `readJsonBody`, `checkOutboundUrl`, `guardedFetch`, `tryDb`, `saveWithOutbox`, `OutboxProcessor.processBatch`, `runOutboxProcessor`) follow one rule:

- The caller's abort propagates: the promise rejects with `signal.reason`. It never becomes a failure.
- Any other error, including an abort-like error while the caller's signal is not aborted, becomes a failure (or `None` for `Maybe`).
- `Validator.validateAsync` differs: a caller abort rejects, and an exception thrown by an async predicate or by `configure` also rejects. A validation failure must come from a predicate that returns `false`. `fromStandardSchemaAsync` behaves the same way: a caller abort rejects, and an exception thrown by the schema rejects too.
- `runOutboxProcessor` only settles by rejecting: `signal.reason` on stop. `processBatch` on abort releases the messages it has not started and records nothing for the one that was running.
- `TransactionRunner.execute` (`tsentials/db`): an abort before the start rejects with `signal.reason`; after the start it rolls back and rejects with what `work` throws.
- `responseToResult(res, { signal })`: when the signal is aborted and reading the body fails, it rejects with the read error, not `signal.reason`.

Helpers in `tsentials/result`: `isAbortError(e)`, `isCallerAbort(e, signal)`, `rethrowIfAborted(e, signal)`, `throwIfAborted(signal)`, `withAbort(promise, signal)`.

## API cheat sheet

Signatures only. These blocks are not run; see the skills for runnable examples.

### Result (`tsentials-result`)

`type Result<T> = { ok: true; value: T } | { ok: false; errors: AppError[] }`; `VoidResult = Result<void>`.

```ts ignore
import { Result, ResultAsync, fromAsync } from 'tsentials/result';

// Create
Result.success(value); Result.ok(); Result.failure(e1, e2) or Result.failure(errors)
Result.successIf(cond, value, err)
Result.try(() => JSON.parse(raw), Err.validation('Json.Invalid', 'Bad JSON'))   // an AppError or (thrown) => AppError
await Result.tryAsync((signal) => load(signal), { signal })
Result.fromJSON<T>(json)   // { ok, value } | { ok, errors } or { isSuccess/isFailure, value, errors }; bad shape → 'Result.InvalidJson'
Result.toJSON(r)           // ResultJson<T>: { ok: true, value } | { ok: false, errors: Err.toJSON(e)[] }; for Err-made errors, same text as jsonResultSerializer

// Inspect
Result.isSuccess(r); Result.isFailure(r)
Result.firstError(r); Result.lastError(r)   // AppError on a narrowed failure; on a plain Result write ?. (6.0: undefined on success)
Result.equals(a, b, eq?)   // successes: eq or ===; failures: same length, Err.equals pairwise in order

// Pipeline (sync; most have an ...Async variant)
Result.then(r, fn)                     // bind
Result.map(r, fn); Result.tap(r, fn); Result.tapError(r, fn)
Result.ensure(r, pred, err | (value) => err)   // a factory runs only when the guard fails
Result.thenEnsure(r, (v) => Result)    // keeps r's value or returns the validator's errors
Result.bindIf(r, cond, fn)
Result.match(r, onOk, onErr)

// Recover
Result.compensate(r, (errs) => Result)
Result.recover(r, ErrorType | pred, fn)       // first matching error among ALL errors
Result.mapError(r, fn); Result.mapEachError(r, (e) => e2); Result.else(r, fallback)

// Extract
Result.unwrap(r)            // throws ResultUnwrapError on failure; one argument, safe point-free
Result.unwrapOrThrow(r, messageOrError?)   // your message on the ResultUnwrapError, or your Error as is
Result.unwrapOr(r, d); Result.unwrapOrElse(r, (errs) => d); Result.deconstruct(r)   // [ok, value, errors]

// Combine
Result.and([r1, r2])        // Result<T[]>, collects all errors
Result.or([r1, r2])         // first success, else all errors
Result.combine(r1, r2, r3)  // Result<[T1, T2, T3]>
Result.traverse(items, fn); await Result.sequenceAsync(promises); Result.partition(results) /* { values, errors } */; Result.flatten(rr)
await Result.traverseAsync(items, async (item, signal) => r, { concurrency: 4, signal })  // sequential by default, keeps order
Result.always(r, fn)

// Fluent (async only; sync code uses the Result.* calls above, or pipe from tsentials/function)
await fromAsync(promiseOfResult).andThen(fn).map(fn).tap(fn).match(onOk, onErr)
await ResultAsync.from(r).andThen(fn).map(fn).match(onOk, onErr)
// Deprecated, removed in 6.0 (docs/MIGRATION-6.md): chain(r).bind(fn).map(fn).unwrap()
```

`Maybe.toResult(m, err)` and `resultToMaybe(r)` bridge to `Maybe` (`maybeToResult` is deprecated). `jsonResultSerializer` (`serialize(r)` → string, `deserialize(text)` → `Result | undefined`) and the `ResultSerializer` type live in `tsentials/result` (`src/result/serializer.ts`); `tsentials/mediator` re-exports them and idempotency imports them from there.

### TypedResult (`tsentials-result`, `tsentials/result` only)

`type TypedResult<T, E extends { type: string }> = { ok: true; value: T } | { ok: false; error: E }`. One `error`, not `errors`. `E` is a union told apart by `type`; `AppError<K>` fits.

```ts ignore
import { TypedResult, TypedResultUnwrapError } from 'tsentials/result';

TypedResult.success(v); TypedResult.failure(e); isSuccess(r); isFailure(r)
TypedResult.is(r, 'NotFound'); TypedResult.getError(r, 'NotFound')   // narrowed error | undefined
TypedResult.match(r, { ok: (v) => a, NotFound: (e) => b, Conflict: (e) => c })   // a missing handler is a compile error
map / then (E | F) / ensure(r, pred, err | (v) => err) / mapError / tap / tapError
TypedResult.recover(r, 'NotFound', (e) => TypedResult)   // TypedResult<T | U, Exclude<E, NotFound> | F>
TypedResult.try(fn, isErr, toError?)   // catches only values that pass isErr; rethrows the rest
await TypedResult.tryAsync((signal) => p, isErr, toError?, { signal }?)   // same; the caller's abort rejects
unwrap(r) /* throws TypedResultUnwrapError */; unwrapOr(r, d)
combine(...rs); sequence(rs); traverse(items, (item, index) => r)   // STOP at the first error (Result.and collects)
partition(rs)   // { values, errors }
await thenAsync / mapAsync; await traverseAsync(items, async (item, signal) => r, { concurrency, signal })
toResult(r)   // E is an AppError; else toResult(r, (e) => AppError)
toJSON(r, caseOf?)   // { case: 'Success', value } | { case: `${type}Error`, value: error (Err.toJSON for AppError) }
TypedResult.fromJSON<T, E>(json, { Success: (v) => Result<T>, NotFoundError: (v) => Result<E> })   // Result<TypedResult<T, E>>
equals(a, b, { value?: Eq, error?: Eq })   // default ===, Err.equals for two AppErrors
```

- `recover` drops the handled kind only when `type` is one literal; a union or wide `type` keeps every kind (`RecoveredError<E, K>`).
- `match` needs literal error `type` values; `type: string`, or an error type named `ok`, does not compile. Use `TypedResult.is` instead.
- `TypedResult.sequence` takes results; `Result.sequenceAsync` takes promises. `Result.sequence` is a deprecated alias of `sequenceAsync`; in 6.0 it becomes sync and takes results.
- `fromJSON` needs explicit `<T, E>`. A bad envelope, or an error decoder that returns no object with a string `type`, is the Validation failure `TypedResult.InvalidJson`; an unknown case is `TypedResult.UnknownCase`. `success(undefined)` does not survive `JSON.stringify`.
- `traverseAsync` is sequential by default and keeps order. After a failure it starts no new item and answers the earliest failure. A caller abort rejects with `signal.reason`.

### Errors (`tsentials-errors`)

```ts ignore
import { Err, ErrorType, ErrorMetadata, DomainError, errorTypeToHttpStatus, groupErrorsByField, type AppError } from 'tsentials/errors';

// AppError<K extends ErrorType = ErrorType> = { code, description, type: K, metadata?: Map<string, unknown> }
Err.failure / unexpected / validation / conflict / notFound / unauthorized / forbidden / domain / unknown(code?, description?, metadata?)
// Each factory returns a narrowed alias: FailureError, UnexpectedError, ValidationError, ConflictError, NotFoundError,
// UnauthorizedError, ForbiddenError, UnknownError, DomainKindError. Err.with and Err.combine return a plain AppError.
// Annotate a variable `AppError` when it may hold errors of several types.
Err.domain()                                       // a business rule rejected a valid request; 422; not retried. Not the DomainError class
Err.is(e, ErrorType.NotFound); Err.isAnyOf(e, ErrorType.Validation, ErrorType.Domain)   // type guards
Err.notFound()                                     // code defaults to the type name: 'NotFound'
Err.fromException(e, type?, code? | { code?, description? }, metadata?)   // default type Unexpected; code is the constructor name
Err.combine(e1, [e2, e3]); Err.equals(a, b); Err.with(e, patch)
Err.toJSON(e)   // { code, description, type, numericType, metadata? }; JSON.stringify(e) gives the same
Err.fromJSON(j) // an unrecognised type reads as Unknown

// ErrorType: Failure, Unexpected, Validation, Conflict, NotFound, Unauthorized, Forbidden, Unknown (numericType 7), Domain (numericType 8)
errorTypeToHttpStatus(t)   // Validation 400, Unauthorized 401, Forbidden 403, NotFound 404, Conflict 409, Domain 422, Failure/Unexpected/Unknown 500

ErrorMetadata.FIELD_KEY                        // 'field'
ErrorMetadata.forField('address.city')         // Map { field → 'address.city' }
ErrorMetadata.getField(err.metadata)           // string | undefined
groupErrorsByField(errors, { naming? })        // { [field or code]: description[] }; naming renames each path segment, keeps [i]
ErrorMetadata.fromRecord(obj); ErrorMetadata.toRecord(m); ErrorMetadata.combine(base, extra)  // first wins on key collision
// Exception metadata keys: exceptionType, exceptionMessage, exceptionStackTrace, innerException (from error.cause),
// innerExceptions (AggregateError.errors, keyed by index), plus the error's own enumerable string/number/boolean
// fields (code, errno, syscall, ...; never name, message or stack)

throw new DomainError(Err.conflict('Order.Closed', 'Order is closed'))   // a typed exception that carries an AppError
```

### Maybe (`tsentials-maybe`)

`Maybe<T>` is `{ hasValue: true; value: T } | { hasValue: false }`. A Some never holds `null` or `undefined`.

```ts ignore
import { Maybe, tryFirst, tryLast, tryFind, choose, asMaybe } from 'tsentials/maybe';

Maybe.some(v); Maybe.none<T>(); Maybe.from(nullable); Maybe.fromTry(fn)   // fromTry rethrows abort errors
await Maybe.fromTryAsync((signal) => repo.find(id, { signal }), { signal })
Maybe.isSome(m); Maybe.isNone(m)
Maybe.map / bind / filter / tap
Maybe.match(m, onSome, onNone)
Maybe.getOrDefault(m, d); Maybe.getOrElse(m, () => d); Maybe.getOrUndefined(m); Maybe.getOrThrow(m, msg | () => err); Maybe.deconstruct(m)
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
RuleEngine.and(r1, r2)      // all must pass, stops at the first failure
RuleEngine.andAll(r1, r2)   // all must pass, collects every error
RuleEngine.or(r1, r2)
RuleEngine.if(cond, then, else?)   // cond: Rule | boolean; false with no else → ok
RuleEngine.andAllTyped / linearTyped / orTyped / ifTyped   // andAllTyped collects all errors, keeps the FIRST value;
                                                           // linearTyped stops at the first failure, keeps the LAST value
                                                           // andTyped is the deprecated name of andAllTyped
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
await responseToResult<User>(res, { responseType?, allowEmptyBody?, signal? })   // a Response you already have, unread

// Outbound SSRF checks (tsentials/http only)
await checkOutboundUrl(url, { resolve, allowHttp?, allowedPorts?, blockedHosts?, allowedHosts?, blockedNetworks?, allowedNetworks?, signal? })   // Result<URL>
await guardedFetch(url, { ...requestInit, resolve, maxRedirects: 5, timeout: 30_000 })   // Result<Response> for any status

// Server side (tsentials/http only)
export const PUT = withProblemDetails(async (req) => {
  const body = await readJsonBody<Input>(req, { maxBytes: 1_048_576, guard: isInput, signal: req.signal });   // Promise<Result<Input>>
  if (!body.ok) return body;                                    // a Result goes through resultToResponse
  const pre = ifMatches(req, current, { required: true });      // VoidResult (412 / 428 / 400)
  return Result.then(pre, () => save(body.value));
}, { mappers: [], onError: (e, req) => log(e) });
resultToResponse(r, { success: { status, headers } }); resultToCreated(r, (v) => location); resultToNoContent(r)
toProblemDetails(errors, options); toProblemResponse(errors, options)
notModified(req, current) ?? withValidators(res, current)   // 304, or the response with ETag / Last-Modified
```

- Network, HTTP and parse errors become failures. A caller abort rejects. Default timeout 30 s (`timeout: 0` or `Infinity` disables) gives `Http.Timeout` (Unexpected).
- Status to ErrorType: 400/411/413-417/422 Validation; 401/407 Unauthorized; 403 Forbidden; 404/410 NotFound; 409/412/429 Conflict; 408 and 5xx Unexpected; other 4xx Failure. ProblemDetails `errors` become one AppError each. A dictionary key that `errorCodes` does not list gets `field` metadata. No incoming status maps to Domain: a 422 reads as Validation, and only an `errors` entry with `type: 'Domain'` reads as Domain.
- A JSON 2xx with an empty body is a NotFound failure, except `fetchResult.delete`, which succeeds with `undefined`.
- `fetchResult` sets `retryAfterMs` metadata from `Retry-After`; `ResiliencePolicy` retries honour it. An HTTP-date in the asctime form (`Wed Oct 21 07:28:30 2015`) is read as GMT, in `Retry-After` and in the response `Date` header.
- `responseToResult` applies the `fetchResult` rules (status mapping, ProblemDetails, response metadata, body reading) to a `Response` from `fetch` or another client. Pass it unread.
- Problem options: `status`, `statusOf` (default `defaultErrorStatus`: 412/428/415/413 and the idempotency codes, else `errorTypeToHttpStatus(e.type)`), `title`, `detail`, `typeUri`, `extensions`, `request` (adds `instance`, the path or `'methodAndPath'`, and `traceId` from a valid `traceparent`; the query is never written), `errorsShape: 'list' | 'dictionary' | 'byField'` (default `'list'`; `fieldName` renames each field path segment, `'byField'` only), `errorFields: { codes, validationErrors, messages, allErrors }` (`allErrors` writes `Err.toJSON` entries), `exposeExceptionDetails` (default false). An `Idempotency.*` primary error adds a top-level `code`. In `'byField'`, `errorCodes` leaves out the codes of field-keyed Validation errors.
- A body with status >= 500 (after `status`) has `detail` `SERVER_ERROR_DETAIL` (`An unexpected error occurred.`) and no `exception*`, `innerException(s)` or `stackTrace` extensions. Every error whose status is 500 or more (Failure included) loses its description and metadata in `messages` and `allErrors`. Map business failures to a 4xx with `statusOf`; `exposeExceptionDetails: true` keeps everything (development only). Narrow `ProblemDetails.errors` with `Array.isArray`.
- `withProblemDetails(handler, { mappers, onError, ...problemOptions })`: a returned `Response` passes through; a `Result` goes to `resultToResponse`; the request's own abort gives 499 (`CLIENT_CLOSED_REQUEST`); then `onError`, the mappers, a `DomainError`'s errors, else 500 `SERVER_ERROR_DETAIL`. The thrown message is never written.
- `readJsonBody<T = Json>(req, { maxBytes /* 1 MiB; 0 = no limit */, guard, signal })` fails with `Http.UnsupportedMediaType`, `Http.PayloadTooLarge` or `$` `The value is invalid.`, all Validation (415/413/400 by default).
- Conditional: `computeETag`, `formatETag`, `etagFromVersion(v)` (`Promise<string | undefined>`), `ifMatchVersion(req)`, `ifMatches(req, current, { required })` (a `ConditionalErrors` failure), `checkIfMatch` (a Response or undefined), `notModified` (304), `withValidators`. 204, 205 and 304 never have a body.
- SSRF: a refusal is a Forbidden failure `Http.SsrfBlocked` with metadata `reason`: `RequestNotAllowed` | `HostNotAllowed` | `AddressNotAllowed` | `RedirectLimitExceeded`. Without `resolve`, any host name is refused. `allowedHosts` lists exceptions; it is not an allowlist. An invalid CIDR throws `TypeError`. `guardedFetch` follows redirects by hand and checks every hop; a cross-origin hop drops `Authorization`, `Cookie` and `Proxy-Authorization`. Its `timeout` (default 30 s, `0` or `Infinity` disables) gives `Http.Timeout`; a network error is an Unexpected failure. DNS rebinding is not prevented.
- `HttpCodes` has 40 named status constants (`HttpCodes.Ok`, `HttpCodes.TooManyRequests`, ...); `HttpCode` is their union type.

### Validation (`tsentials-validation`, subpath-only)

Eager and Result-based. Default cascade is `Stop`: the first failure on a chain skips the rest of that chain. Built-ins skip `null`/`undefined` except `notNull`, `notEmpty` and `equal`. Error codes are `<path>.<Rule>`.

```ts ignore
import { Validator, CascadeMode, fromStandardSchema, fromStandardSchemaAsync, type RuleContext } from 'tsentials/validation';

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

// Standard Schema (zod, valibot, arktype, ...); StandardSchemaV1 is vendored, no dependency
fromStandardSchema(schema, value)                          // Result<Output>; each issue → Err.validation('<path>.Invalid', message)
await fromStandardSchemaAsync(schema, value, { signal })   // sync or async schemas; the sync form throws TypeError on an async schema
```

Field metadata: failures a chain builds itself (built-ins with the default or a string message, `must`, `mustAsync`, `chain.addError(code, description)`) carry `ErrorMetadata.forField(<path>)`, for example `'address.city'` or `'items[0].sku'`. `setValidator` / `setValidatorAsync` set a nested error's field to `<path>.<nested field>`, or `<path>` when it has none, and keep its other metadata. `addError(error)`, an `AppError` passed as the message, `satisfies` and `addFailure` add no field. A test that compares a whole validation error must expect the field.

Other rules: `must`, `notNull`, `length`, `minLength`, `maxLength`, `matches`, `equal`, `notEqual`, `greaterThan`, `inclusiveBetween`, `minCount`, `isDefinedEnum`, `isOneOf`, `setValidator`, `satisfies(rule)`. `validate()` throws `TypeError` if `configure` returns a promise.

### Resilience (`tsentials-resilience`, subpath-only)

Policies are immutable. Each `with...` returns a new policy and adds the strategy inside the earlier ones (first added is outermost; `withFallback` is always outermost). `execute` only rejects with the caller's abort reason.

```ts ignore
import { ResiliencePolicy, retryIfFailed } from 'tsentials/resilience';

const policy = ResiliencePolicy.create<User>()
  .withRetry({ maxRetries: 3, delay: 200, backoff: 'exponential', jitter: true, maxDelay: 5_000 })
  .withTimeout(5_000);                                   // per attempt → 'Resilience.Timeout'
await policy.execute((signal) => fetchResult.get<User>('/users/42', { signal }), { signal });
await policy.executeValue((signal) => loadPlainValue(signal));
await retryIfFailed((signal) => loadOrder(id, signal), { maxRetries: 2, delay: 100 });
```

- `maxRetries` counts retries (default 3), so the action runs at most `maxRetries + 1` times. `maxAttempts` is its deprecated name; setting both throws `TypeError`. `delay` default 1000 ms. `backoff`: `'constant' | 'linear' | 'exponential'` (default exponential).
- `jitter` (default false) multiplies each backoff by a random factor in [0.75, 1.25). `useJitter` is its deprecated name; setting both throws `TypeError`. `maxDelay` caps the delay after jitter.
- A failure with `retryAfterMs` metadata waits `max(backoff, min(retryAfterMs, maxRetryAfterMs))`; `maxRetryAfterMs` default 30 000. That wait is not jittered.
- Retryable: a failure whose first error is not Validation, NotFound, Unauthorized, Forbidden or Domain, and any thrown value.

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

Wire names default to snake_case lower; values are 0, 1, 2 in declaration order. A definition is also a Standard Schema (`Status['~standard']`, vendor `'tsentials'`): strings go through `parse`, numbers through `parseNumber`.

### Mediator (`tsentials-mediator`, subpath-only)

```ts ignore
import { createMediator, exceptionHandlingBehavior, validationBehavior } from 'tsentials/mediator';

type Requests = { GetUser: { request: { id: number }; response: User } };
const mediator = createMediator<Requests>({ behaviors: [exceptionHandlingBehavior()] })
  .register('GetUser', (req, ctx) => loadUser(req.id, ctx.signal), validationBehavior([idIsPositive]));
await mediator.send('GetUser', { id: 1 }, { signal });   // Promise<Result<User>>
```

Behaviors run global first, then per handler. `send` rejects when no handler is registered; `register` throws on a duplicate name. Also `loggingBehavior`. For caching, locking or transactions write a small `GenericBehavior`; see `docs/MEDIATOR-RECIPES.md`.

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
- `executeIdempotent(op, { store, namespace, key, scope, fingerprint?, codec?, signal? })` / `idem.execute`: for operations that return plain values; `op` gets the lease signal in `enforce`, else `signal`. Answers `{ status: 'executed' | 'replayed', value }` or `{ status: 'inFlight' | 'keyReused' | 'scopeRequired' | 'reservationLost' | 'resultUnavailable', error }`. The default codec is JSON (a `Date` comes back as a string); `codec.classify(v)` is `'store'`, `'storeAsFailure'` or `'release'`. A `serialize` throw answers `resultUnavailable` on later calls.
- `processMessage(handler, { store, consumer, messageId, scope, signal? })` / `idem.processMessage`: inbox for message consumers. `handler` returns a `Result`; a success is stored, a failure released. Namespace `messaging:{consumer}`, key `idempotencyKeys.fromMessage(messageId, consumer)`. A missing scope rejects with `TypeError`. Retention: the call, the `messaging` profile, the instance `retentionMs`, else `DEFAULT_MESSAGING_RETENTION_MS` (7 days). Answers `{ status: 'executed' | 'replayed', result }` or a rejection.
- `RedisLike` needs only `eval`. `new SqlIdempotencyStore(exec, { dialect: 'postgres' | 'sqlite', table? })`: `SqlExecutor` is `{ query(sql, params) => { rows, rowCount? } }` (a `pg` Pool fits); default table `tsentials_idempotency`; DDL in `SqlIdempotencyScripts[dialect].createTable`; uses the database clock; `purgeExpired()` deletes expired rows. Queries are not cancelled mid-run. A custom store must pass `describeIdempotencyStoreContract`.
- `leaseMs` must cover the client's whole retry and timeout budget. Stores with `extend` (InMemory, Redis, SQL) get a heartbeat every `leaseMs / 3` while the handler runs (for at most 15 minutes), so `leaseMs` does not need to cover the run itself. Without `extend`, it must also cover the slowest run.
- A lost lease in `enforce` aborts the handler's signal with `IdempotencyReservationLostError`. The handler gets the signal through mediator `ctx.signal`, `idempotent({ bindSignal })`, or `withIdempotency({ bindRequest })`.

### Outbox (`tsentials-outbox`, subpath-only)

Saves events in the business transaction and publishes them later with a leased processor. Delivery is at least once. Full guide: `docs/OUTBOX.md`.

```ts ignore
import { createOutboxEvent, createOutboxEventRegistry, saveWithOutbox, createOutboxProcessor, runOutboxProcessor,
  InMemoryOutboxStore, describeOutboxStoreContract, type OutboxEvent } from 'tsentials/outbox';

type OrderPlaced = OutboxEvent<'OrderPlaced'> & { orderId: string };   // OutboxEvent = { eventId, type, occurredAt }
createOutboxEvent('OrderPlaced', { orderId }, clock?)                   // eventId: monotonicUuidv7
const registry = createOutboxEventRegistry<OrderPlaced>().add('OrderPlaced', { stringify?, parse? })   // JSON by default

await saveWithOutbox([order], { store, registry, transaction: (work) => db.tx(work), save: (tx) => saveOrder(tx), signal })
// Promise<Result<R>>: in one tx, save(tx) then store.add(messages, { tx }). A failed save or a throw rolls back.

const processor = createOutboxProcessor({ store, registry, handler: (event, { message, signal }) => publish(event) })
await processor.processBatch({ signal })                             // number claimed
await runOutboxProcessor(processor, { pollingIntervalMs: 5_000, signal, onBatchError? })
```

- Sources have `pullEvents()` and optional `restoreEvents(events)` (called on failure). The `transaction` must rethrow the rejection of `work` unchanged. The store's `add` must write with the `tx` it gets.
- Processor defaults: `batchSize` 50, `maxAttempts` 10, `leaseMs` 300 000 (must cover the slowest handler), `retryBaseDelayMs` 5 000 doubling to `retryMaxDelayMs` 600 000, `jitter` true, `maxErrorLength` 2 000. A thrown error is stored by name only; `describeError` changes that.
- Claims are ordered by `occurredAt`, then id. An unknown event type is retried, not dead-lettered. A message whose last attempt crashed is dead-lettered with `OUTBOX_LAST_LEASE_ENDED` without running the handler. Without `onBatchError`, a batch error stops `runOutboxProcessor`.
- `OutboxStore<Tx>`: `add`, `claim` (adds 1 to `attempts`), `complete`, `retry`, `deadLetter`, `release` (gives the attempt back). Every write is fenced by the claim token and returns `false` / 0 when the token does not hold. Custom stores must pass `describeOutboxStoreContract`.
- Codes (Failure): `Outbox.UnknownEventType`, `Outbox.InvalidContent`.

### Outbox SQL (`tsentials-outbox-sql`, subpath-only)

```ts ignore
import { createSqlOutboxStore, outboxClaimSql } from 'tsentials/outbox-sql';

const store = createSqlOutboxStore({ client, dialect: 'postgres' | 'sqlServer' | 'sqlite', table?, columns? })   // OutboxStore<SqlClientLike>
outboxClaimSql(dialect, { token, batchSize, now, leaseUntil }, { table?, columns? })   // { sql, values }
// SqlClientLike = { query(sql, values, signal?) => Promise<rows[]> }, written over your driver; tx is a SqlClientLike bound to the transaction
```

- Default table `outbox_messages`, snake_case columns; DDL per dialect in `docs/OUTBOX.md#sql-stores`. A table or column name that is not a plain identifier (table may be `schema.table`), or two fields mapped to one column, throws `TypeError`.
- One statement per call. PostgreSQL claims with `FOR UPDATE SKIP LOCKED`, SQL Server with `READPAST`. Dates are `Date` on PostgreSQL and SQL Server, ISO text on SQLite. `release` sends 500 ids per statement.
- SQL Server: at most 400 messages per `add`, and no enabled triggers on the table. No MySQL or MariaDB. Only SQLite is contract-tested in vitest; `examples/outbox-sql` runs the contract on PostgreSQL (`npm test`) and SQL Server (`npm run test:mssql`).

### Db (`tsentials-db`, subpath-only)

Transactions with after-commit callbacks, and SQLSTATE errors as `Result` failures. Full guide: `docs/DB.md`.

```ts ignore
import { createTransactionRunner, createCommitCallbacks, tryDb, translateSqlState, composeDbErrorTranslators, isTransientDbError, SqlState } from 'tsentials/db';

const runner = createTransactionRunner<Tx>({ transaction: (fn, signal) => db.tx(fn), nested?: (tx, fn, signal) => savepoint(tx, fn) });   // one per request
await runner.execute(async (tx, signal) => { await runner.onCommitted(() => sendEmail()); return save(tx); }, { shouldCommit?, signal? });
runner.current(); runner.depth
await tryDb((signal) => db.insert(row), { translators?: [translateSqlState], signal })   // Promise<Result<T>>
await retryIfFailed(async () => Result.flatten(await tryDb(() => runner.execute(work))), { shouldRetry: isTransientDbError })
```

- `execute` commits unless `work` throws (rolls back, rejects with that error) or `shouldCommit(value)` is false (rolls back, still resolves). The default `shouldCommit` is false only for a failed `Result`.
- A nested `execute` uses a savepoint when the adapter has `nested`. Without it the unit joins the outer transaction, and a joined unit that rolls back rolls back the whole transaction: the outermost `execute` rejects. Await nested calls one at a time; never `Promise.all`.
- `onCommitted` callbacks run after the outermost commit, in order; a rollback drops them. With no open unit the callback runs at once. A failing callback makes `execute` reject with an `AggregateError`: the data is committed, so never retry it.
- An adapter may call `fn` again only for transient errors and must reject with the thrown value unchanged. Retry only the outermost `execute`, always with `shouldRetry: isTransientDbError` (the default retry also retries unique violations).
- `translateSqlState` reads `sqlState` then `code` along `.cause`: 23505 `Db.UniqueViolation`, 23503 `Db.ForeignKeyViolation` (Conflict); 23514 `Db.CheckViolation`, 23502 `Db.NotNullViolation` (Validation); 40001 `Db.SerializationFailure`, 40P01 `Db.DeadlockDetected` (Conflict, metadata `retryable: true`). Driver messages are never copied. `tryDb` rethrows errors no translator knows; `translators` replaces the default list.

### Testing (`tsentials-testing`, subpath-only)

```ts ignore
import { expectSuccess, expectFailure, expectFailureOf, expectError, expectSome, expectNone, expectProblem, expectValidationProblem, formatErrors, ResultAssertionError } from 'tsentials/testing';

expectSuccess(r)                 // the value (Result or TypedResult), or throws ResultAssertionError listing the errors
expectFailureOf(r, type)         // TypedResult: the error narrowed to that type, or throws ResultAssertionError
expectFailure(r)                 // Result: readonly AppError[]; TypedResult: its one error; throws on a success
expectError(r, 'User.NotFound' | ErrorType.NotFound | (e) => boolean)   // first matching error; a string matches the code, an ErrorType name also the type
expectSome(m); expectNone(m)
await expectProblem(res, { status?, code? })          // status >= 400 and a JSON object body; reads res.clone()
await expectValidationProblem(res, 'name', 'email')   // Validation codes; 'name' matches 'name' and 'name.NotEmpty'
formatErrors(errors)             // '[i] <Type> <code>: <description>' per line
```

No test framework is imported; any runner reports the thrown `ResultAssertionError`.

### Smaller modules

| Module | Main API | Notes |
|--------|----------|-------|
| `time` | `DateTimeProvider` (`utcNow`, `utcNowDate`, `utcNowMs`), `SystemDateTimeProvider`, `createFakeDateTimeProvider(date)` (`advance`, `setTime`) | No calendar helpers; use date-fns or `Temporal`. |
| `uuid` | `uuidv7(at?)`, `monotonicUuidv7()`, `await uuidv5(ns, name)`, `createUuidv5(sha1)`, `UuidNamespaces`, `sqlServerUuid()`, `uuidToBase64Url(uuid, { byteOrder? })`, `uuidFromBase64Url(text, { byteOrder? })` | Subpath-only: import from `tsentials/uuid`. `at` is a `Date`, epoch ms, or a `DateTimeProvider`. `uuidv5` is async (Web Crypto SHA-1); `createUuidv5((d) => createHash('sha1').update(d).digest())` gives a sync version. Namespaces: `dns`, `url`, `oid`, `x500`. `sqlServerUuid()` gives version 8 ids that sort in SQL Server `uniqueidentifier` order, not string order. `byteOrder` is `'guid'` (default) or `'rfc'` (hex order); read with the order you wrote. `uuidToBase64Url` throws `TypeError` for anything but the hyphenated 36-character form. `uuidFromBase64Url` returns `Result<string>`; a bad string is the Validation failure `Uuid.InvalidBase64Url`. |
| `clone` | `deepClone(v)`, `cloneArray(xs)`, `Cloneable<T>` | Own recursive code, never `structuredClone`. Keeps Error subclasses, clones URL/URLSearchParams, handles cycles; Blob/File/Promise/functions by reference; Symbol becomes `undefined`; a `__proto__` own key is dropped. |
| `json` | `safeJsonParse`, `safeJsonStringify`, `parseAndValidate(raw, guard \| standardSchema)`, `isJson`, `isJsonObject`, `isJsonArray`, `isJsonPrimitive`, `defineDiscriminated<T>({ name, property?, variants })` | Codes `Json.SyntaxError`, `Json.ValidationError` (a number that parses to ±Infinity), `Json.StringifyFailed`, `Json.TypeValidationError`; Standard Schema issues are `<path>.Invalid`. `isJsonObject` accepts plain objects only. `defineDiscriminated` gives `{ name, property, wireNames, decode, parse, encode }`; the discriminator defaults to `'$type'`; each variant has `decode(fields) => Result`, plus optional `wire`, `aliases` and `encode`. It decodes to `{ type: K } & T[K]` per variant. Failures (Validation): `Json.NotAnObject`, `Json.MissingDiscriminator`, `Json.UnknownDiscriminator`. Matching is case-sensitive. A repeated wire name or alias, or no variants, throws `TypeError`. Pass `T` explicitly. |
| `string` | `toPascalCase`, `toCamelCase`, `toKebabCase`, `toSnakeCase`, `toMacroCase`, `toTrainCase`, `toTitleCase`, `toUnderscoreCamelCase` | Subpath-only: import from `tsentials/string`. Unicode-aware word splitting; handles runs like `XMLParser`. |
| `function` | `pipe(v, ...fns)`, `flow(...fns)`, `identity`, `constant` | `pipe` is typed for up to 15 functions, `flow` for up to 9. |
| `array` | `NonEmptyArray<T>`, `ReadonlyNonEmptyArray<T>`, `head`, `last`, `isNonEmpty`, `asNonEmptyArray` (Maybe) | `isNonEmpty` narrows a readonly array to `ReadonlyNonEmptyArray<T>`. Use native array methods, then `isNonEmpty` to narrow again. |
| `eq` | `Eq.strict/string/number/boolean/date`, `Eq.struct`, `Eq.contramap`, `Eq.getArrayEq` | `Eq.number` treats `NaN` as equal to `NaN`. |
| `ord` | `Ord.number/string/boolean/date`, `Ord.contramap`, `Ord.struct`, `reverse` | `compare` returns -1, 0 or 1. Sort with `[...xs].sort(ord.compare)`. |
| `tree` | `Tree.of`, `leaf`, `map`, `filter`, `find`, `findAll`, `fold`, `toArray`, `toArrayWithDepth`, `size`, `drawTree` | `Tree<T> = { value; forest }`. Pre-order traversal; safe on deep trees. |

## Removed in 5.0

These were deprecated in 4.3 and are gone in 5.0. Do not use them or add them back. `docs/MIGRATION-5.md` shows before and after code for every one.

- **result** (also on `ResultChain` and `ResultAsync`): `tryGet` → `deconstruct`; `switch`, `switchFirst`, `switchLast` → `match`; `matchFirst`, `matchLast` → `match` with `firstError`/`lastError`; `compensateFirst(Async)` → `compensate(Async)` with `firstError`; `recoverFirst(Async)` → `recover(Async)`; `elseWith` → `unwrapOrElse`; `failIf(c, v, e)` → `successIf(!c, v, e)`; `failWhen` → `ensure` with the negated predicate; `tapIf`, `tapErrorIf` → `tap`/`tapError` with the condition inside.
- **maybe**: `switch` → `match`; `tryGet` → `deconstruct`; `getOrThrowFactory` → `getOrThrow(m, () => err)`; `flatten` → `bind(mm, (m) => m)`; `fromNullable(m)` → `m ?? Maybe.none()`; `mapIf`/`bindIf` → `map`/`bind` with a ternary; `tapNone` → `if (Maybe.isNone(m))`; `format` → `match` or `getOrUndefined`; `equalsValue(m, v, eq)` → `equals(m, Maybe.from(v), eq)`; `MaybeAsync` → `Maybe.fromTryAsync` plus the `Maybe.*Async` functions. `tapNoneAsync` stays.
- **function**: `flip` → `(b, a) => f(a, b)`.
- **ord** (exports and `Ord.*`): `sortBy`, `min`, `max`, `clamp`, `between`, `betweenExclusive` → `ord.compare`.
- **array** (exports and `NonEmptyArray.*`): `tail`, `init`, `prepend`, `append`, `toArray`, `map`, `filter`, `reverse`, `sort` → native array methods, then `isNonEmpty`.
- **enums**: `convertEnumName`, `toCamelCaseName`, `toSeparated` → `defineEnum({ naming })`, `format`, `wireNames`.
- **rules**: `RuleEngine.linear`, `linearAsync` → `and`, `andAsync` (identical). `linearTyped` stays.
- **pagination**: `CursorPaginationRequest`, `NormalizedCursorPaginationRequest`, `normalizeCursorRequest` → keyset paging.
- **validation**: `emailAddress` → `matches(pattern)` or `must(pred, code, message)`.
- **time**: `nextDayOfWeek`, `previousDayOfWeek`, `DayOfWeek`, `getAge`, `toDateOnly`, `toTimeOnly`, `TimeOnly`, `msToDate` → date-fns or `Temporal`; `msToDate(ms)` → `Maybe.map(Maybe.from(ms), (n) => new Date(n))`.
- **resilience**: `withCircuitBreaker`, `CircuitBreakerOptions`, the `circuitBreaker` option → a circuit breaker library such as cockatiel, mapping its open-circuit error to `ResilienceErrorCode.CircuitBroken`.
- **mediator**: `cachingBehavior`, `lockBehavior`, `transactionBehavior`, their types (`CacheSettings`, `CacheStore`, `LockSettings`, `TransactionRunner`, the `*BehaviorOptions`), and every `resource-lock.ts` export (`InProcessResourceLock`, `ResourceLock`, `LockHandle`, `LockTimeoutError`, `formatDuration`) → a small `GenericBehavior` (`docs/MEDIATOR-RECIPES.md`).
- **Whole modules**: `these`, `union`, `predicate`, `record`, `entity` (subpaths and root re-exports).
- **Root entry**: the `string` re-exports → `tsentials/string`. The `uuid` re-exports also left the root in 5.0 (with no 4.3 deprecation) → `tsentials/uuid`.

## TypeScript configuration

- `strict`, `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess` are on. With `exactOptionalPropertyTypes`, optional properties are typed `?: T | undefined` when `undefined` may be passed.
- ESM only (`"type": "module"`), `moduleResolution: "bundler"`, `.js` suffixes in relative imports.
- `"sideEffects": false`: modules must not run code at import time.
- `removeComments: true` strips comments from the JS output. The build then runs `tsc --emitDeclarationOnly --removeComments false`, so JSDoc reaches `dist/*.d.ts`. `npm run check:package` fails if the packed declarations lose their JSDoc.

## Testing

Vitest. `npm test` runs 3912 tests in 117 files: 3905 pass and 7 are skipped by design (the store contract's `extend` scenarios for a store without `extend`). The `node:sqlite` tests (outbox, outbox-sql, db, SQL idempotency store) are skipped below Node 22.13. Test files mirror `src/` under `tests/`. `examples/` (`idempotency-redis`, `idempotency-sql`, `outbox-sql`) is excluded from vitest; each runs against a real server (Redis, PostgreSQL, and SQL Server for `outbox-sql`); the CI `examples` job runs them against Redis 7, PostgreSQL 17 and SQL Server 2022.

`tests/vectors/` holds golden wire vectors: JSON files with fixed inputs and the exact outputs other systems read (ErrorType values, `Err.toJSON`/`fromJSON`, HTTP status mapping, `Retry-After`, enum wire names, `uuidv5`, idempotency keys, problem+json bodies), checked by `tests/vectors/vectors.test.ts`. A vector change is a wire-format change and needs an entry in `docs/BEHAVIOUR-CHANGES.md`. `benchmarks/` imports `tsentials/...` through `benchmarks/tsconfig.json`; `vitest run` does not pick up `*.bench.ts` files.

## Publishing

release-please automates releases. `feat`, `fix`, `perf` and `revert` commits on `main` update a release PR. Merging it bumps `package.json`, writes CHANGELOG.md, tags `vX.Y.Z`, creates the GitHub Release and starts `publish.yml`, which publishes to npm with trusted publishing (no token) and mirrors the package to GitHub Packages as `@senrecep/tsentials`. To republish a tag, run `publish.yml` manually with the `tag` input. Use Conventional Commits.
