# tsentials — Developer Guide

Railway-oriented programming toolkit for TypeScript.  
Modules: `result`, `maybe`, `errors`, `rules`, `entity`, `http`, `time`, `clone`, `union`, `json`, `string`, `uuid`, `function`, `array`, `eq`, `ord`, `predicate`, `these`, `tree`, `record`, `validation`, `resilience`, `pagination`, `enums`, `mediator`, `idempotency`.

**Subpath-only policy:** `validation`, `resilience`, `pagination`, `enums`, `mediator` and `idempotency` are NOT re-exported from the root `tsentials` entry. Import them from `tsentials/validation`, `tsentials/resilience`, `tsentials/pagination`, `tsentials/enums`, `tsentials/mediator`, `tsentials/idempotency`. The time extensions (`nextDayOfWeek`, `getAge`, …) are likewise exported from `tsentials/time` only.

## Commands

| Task | Command |
|------|---------|
| Build | `npm run build` |
| Test | `npm test` |
| Typecheck | `npm run typecheck` |
| Lint | `npm run lint` |
| Lint + fix | `npm run lint:fix` |
| Format | `npm run format` |
| Full check | `npm run check` |
| Publish dry-run | `npm pack --dry-run` |
| Package check | `npm run build && npm run check:package` (publint, attw, and an import of every export from the packed tarball) |
| Bundle size | `npm run size` (min+gzip size of each entry point against `scripts/size-budgets.json`) |
| Docs7 site | `npm run docs7` (CI runs `npm run docs7:check`) |

`docs7/` is generated from README.md, `docs/`, the example READMEs and the agent skills under `.well-known/agent-skills/`. Regenerate it after editing any of them and never edit `docs7/` by hand.

## Architecture

### Module structure
```
src/
  errors/         — AppError, ErrorType, ErrorMetadata, Err factory
  result/         — Result<T>, ResultChain<T>, ResultAsync<T>, fromAsync, maybe-bridge, abort helpers (abort.ts)
  maybe/          — Maybe<T>, maybe-utils (tryFirst, tryLast, tryFind, choose, asMaybe)
  rules/          — Rule<T> type, RuleEngine (linear/and/or/if + async)
  entity/         — createEntityBase(), withSoftDelete(), DomainEvent
  http/           — fetchResult(), RequestBuilder, httpStatusToError
  time/           — DateTimeProvider, SystemDateTimeProvider, createFakeDateTimeProvider, extensions (nextDayOfWeek, getAge, toDateOnly, …)
  clone/          — Cloneable<T>, deepClone(), cloneArray()
  union/          — Union<T> discriminated union utility
  json/           — Json types, isJson/isJsonObject guards, safeJsonParse(), safeJsonStringify(), parseAndValidate()
  string/         — String case conversion (toPascalCase, toCamelCase, toKebabCase, toSnakeCase, toMacroCase, toTrainCase, toTitleCase, toUnderscoreCamelCase)
  uuid/           — RFC 9562 UUIDv7 generators (uuidv7, uuidv7(at), monotonicUuidv7) and name-based UUIDv5 (uuidv5, createUuidv5, UuidNamespaces)
  function/       — pipe, flow, identity, constant, flip — function composition
  array/          — NonEmptyArray<T>, head/tail/last/init, isNonEmpty, asNonEmptyArray
  eq/             — Eq<T> equality type class (strict/string/number/boolean/date, contramap, struct, getArrayEq)
  ord/            — Ord<T> ordering type class (sortBy, min, max, clamp, between, reverse, contramap, struct)
  predicate/      — Predicate<T>, Refinement<A,B> (from, and, or, not, all, any)
  these/          — These<E,A> partial success (Left | Right | Both), Result bridge
  tree/           — Tree<T> recursive hierarchy (map, filter, find, fold, drawTree)
  record/         — Functional object utilities (map, filter, pick, omit, reduce, partition, upsert)
  validation/     — Validator<T>, RuleContext, RuleChain: fluent eager Result-based model validation (subpath-only)
  resilience/     — ResiliencePolicy (retry, circuit breaker, timeout, fallback), retryIfFailed (subpath-only)
  pagination/     — offset paging (paginate) and keyset paging (keysetOrdering, keysetPaginate, cursors) (subpath-only)
  enums/          — defineEnum(): wire names, aliases, fallback, Result-returning parse (subpath-only)
  mediator/       — createMediator(), pipeline(), behaviors (validation, logging, caching, lock, transaction) (subpath-only)
  idempotency/    — idempotent(), idempotencyBehavior(), withIdempotency(), createIdempotency(), InMemory/Redis stores, keys, scopes (subpath-only)
```

### Result<T>
Discriminated union: `{ ok: true; value: T } | { ok: false; errors: AppError[] }`

```typescript
import { Result, chain, fromAsync } from 'tsentials/result';
import { Err } from 'tsentials/errors';

// Factories
Result.success(value)
Result.failure(Err.validation('Code', 'message'))
Result.ok()                                    // void success
Result.successIf(cond, value, err)             // conditional
Result.failIf(cond, value, err)
Result.try(() => JSON.parse(raw), e => Err.validation('JSON.Invalid', 'Bad'))

// Type guards
Result.isSuccess(r) / Result.isFailure(r)
Result.firstError(r) / Result.lastError(r)

// Pipeline (sync)
Result.then(r, fn)              // monadic bind → Result<U>  ← NOT .bind()
Result.map(r, fn)               // transform value
Result.ensure(r, pred, err)     // guard — err can be a factory (value) => AppError; the factory runs only when the guard fails (lazy)
Result.tap(r, fn)               // side effect on success
Result.tapError(r, fn)          // side effect on failure
Result.match(r, onOk, onErr)    // exhaustive exit

// Conditional pipeline
Result.bindIf(r, cond, fn)      // cond: boolean | (value) => boolean
Result.tapIf(r, cond, fn)
Result.tapErrorIf(r, cond, fn)

// Error recovery
Result.compensate(r, fn)                     // recover from any failure
Result.compensateFirst(r, fn)                // recover using first error
Result.recover(r, match, fn)                 // match = ErrorType | (e) => boolean; scans ALL errors, first match goes to fn
Result.recoverFirst(r, match, fn)            // recover only if the FIRST error matches
Result.mapError(r, fn)                       // transform error array
Result.mapEachError(r, e => ...)             // map every error one by one, in order
Result.else(r, fallback)                     // fallback value

// Extraction
Result.unwrap(r)                             // throws ResultUnwrapError if failure
Result.unwrapOr(r, default)
Result.unwrapOrElse(r, errs => ...)
Result.deconstruct(r)                        // [ok, value, errors] tuple

// Combination
Result.and([r1, r2])                         // all succeed → Result<T[]>, collects ALL errors
Result.or([r1, r2])                          // first success, else all errors
Result.combine(r1, r2, r3)                   // heterogeneous → Result<[T1, T2, T3]>
Result.flatten(Result.success(r))            // Result<Result<T>> → Result<T>
Result.equals(a, b, eq?)                     // values with eq (default ===), errors in order with Err.equals
Result.always(r, fn)                         // unconditional — returns fn result
Result.traverse(items, fn)                   // A[] → (A → Result<B>) → Result<B[]>, collects ALL errors
await Result.traverseAsync(items, async (item, signal) => ..., { concurrency: 4, signal })
                                             // sequential by default; results keep item order

// Fluent chain — bind() NOT then()
chain(Result.success(5)).bind(fn).map(fn).ensure(pred, err).match(ok, err)

// Async pipeline — one await at the end, andThen() NOT then()
// fromAsync takes Promise<Result<T>>, NOT Promise<T>
await fromAsync(promiseOfResult)
  .andThen(fn)    // monadic bind
  .map(fn)
  .ensure(pred, err)
  .tap(fn)
  .match(ok, err)

// Fluent chain async methods (thenAsync, mapAsync, ensureAsync, recoverAsync, ...) return ResultAsync,
// so `await` yields a plain Result<T> (NOT a ResultChain) — keep chaining ResultAsync methods, then await once.
await chain(Result.success(2)).mapAsync(async n => n + 1).map(n => n * 2); // Result<number>

// Async variants on Result namespace
await Result.thenAsync(r, async fn)
await Result.mapAsync(r, async fn)
await Result.bindIfAsync(r, cond, async fn)
await Result.recoverAsync(r, pred, async fn)
await Result.compensateAsync(r, async fn)
await Result.alwaysAsync(r, async fn)
```

### Critical naming rules
- `ResultAsync.andThen()` — NOT `.then()` (would break PromiseLike protocol)
- `ResultChain.bind()` — NOT `.then()` (same reason: await treats `.then` as thenable)
- `Result.then()` — sync monadic bind on the static namespace (intentionally named `then`, not `bind`)
- `error.description` — NOT `.message` (AppError uses `description`)

### AbortSignal convention
Operations that accept `{ signal }` (`Result.tryAsync`, `Result.traverseAsync`, `Result.sequenceAsync`, `Maybe.fromTryAsync`, `RuleEngine.evaluateAsync`, `fetchResult`, `ResiliencePolicy.execute`) follow one rule:
- The CALLER's abort propagates: the promise rejects with `signal.reason`. It never becomes a failure.
- Any other error — including an abort-like error while the caller's signal is NOT aborted — becomes a failure (or `None` for Maybe).
- `Validator.validateAsync` is the exception: a caller abort rejects with `signal.reason`, and an exception thrown by an async rule predicate or by `configure` rejects too (it is never turned into a failure). Use `mustAsync` predicates that return `false` for validation failures.

```typescript
import { Result, withAbort, isCallerAbort, rethrowIfAborted, throwIfAborted } from 'tsentials/result';

const ctrl = new AbortController();
await Result.tryAsync((signal) => fetch(url, { signal }), { signal: ctrl.signal });
// ctrl.abort() → rejects; a network error → Result.failure(...)
// Helpers: isAbortError(e), isCallerAbort(e, signal), rethrowIfAborted(e, signal),
//          throwIfAborted(signal), withAbort(promise, signal)
```

### Maybe<T>
Functional namespace: all static methods, no class instantiation.

```typescript
import { Maybe, tryFirst, tryLast, tryFind, choose, asMaybe } from 'tsentials/maybe';

// Factory
Maybe.some(value)                      // null/undefined → None: a Some never holds null/undefined
Maybe.none<T>()
Maybe.from(nullableValue)              // null/undefined → None
Maybe.fromTry(() => expr)              // thrown → None, but abort errors are rethrown
await Maybe.fromTryAsync((signal) => repo.find(id, { signal }), { signal })

// Type guards
Maybe.isSome(m) / Maybe.isNone(m)

// Pipeline
Maybe.map(m, fn)
Maybe.bind(m, fn)                      // fn returns Maybe<U>
Maybe.filter(m, predicate)
Maybe.match(m, onSome, onNone)
Maybe.tap(m, fn)
Maybe.tapNone(m, fn)                   // side effect when None

// Conditional
Maybe.mapIf(m, cond, fn)
Maybe.bindIf(m, cond, fn)

// Extraction
Maybe.getOrDefault(m, fallback)
Maybe.getOrElse(m, factory)
Maybe.getOrUndefined(m)                // T | undefined
Maybe.getOrThrow(m, message)
Maybe.deconstruct(m)                   // [true, T] | [false, undefined]

// Fallback chain
Maybe.or(m, fallbackMaybe)
Maybe.orElse(m, () => fallbackMaybe)   // lazy

// Async variants
Maybe.mapAsync / bindAsync / filterAsync / tapAsync / matchAsync / orAsync

// Collection utilities
tryFirst(items, pred?) / tryLast(items, pred?)           // Maybe<T>; a found null/undefined is None
tryFind(items, pred) / tryFind(map, key) / tryFind(record, key)  // array / Map / own-key lookup
choose([Maybe.some(1), Maybe.none(), Maybe.some(3)])     // [1, 3]
choose(users, u => Maybe.from(u.email))                  // map to Maybe, keep Some values
asMaybe(nullableValue)                                   // Maybe<T>
```

### Rule<T>
`type Rule<T> = (ctx: T) => VoidResult` — just a function.

```typescript
import { RuleEngine } from 'tsentials/rules';
import type { Rule } from 'tsentials/rules';

// Define inline
const isActive: Rule<User> = ctx =>
  ctx.isActive ? Result.ok() : Result.failure(Err.validation('User.Inactive', 'Not active'));

// From predicate — static or dynamic error
const isAdult = RuleEngine.fromPredicate<User>(u => u.age >= 18, Err.validation('Age.Invalid', 'Must be 18+'));
const hasBalance = RuleEngine.fromPredicate<Account>(
  a => a.balance > 0,
  a => Err.validation('Account.Insufficient', `Balance ${a.balance} too low`),
);

// Combinators
RuleEngine.and(rule1, rule2)       // ALL must pass — stops at first failure
RuleEngine.andAll(rule1, rule2)    // ALL must pass — collects ALL errors
RuleEngine.linear(rule1, rule2)    // ALL must pass — stops at first failure
RuleEngine.or(rule1, rule2)        // at least one must pass
RuleEngine.if(cond, then, else?)   // cond: Rule | boolean; false without else → ok
RuleEngine.andTyped(r1, r2)        // collects ALL errors; success value = FIRST rule's value
// Empty rule list (and/andAll/or/linear/…Typed, sync + async) → Validation failure 'EMPTY_RULE_ARRAY'

// Async
RuleEngine.fromPredicateAsync<T>(async pred, err)
RuleEngine.andAsync / andAllAsync / linearAsync / orAsync / ifAsync   // accept sync rules too
RuleEngine.ifTyped / ifTypedAsync(cond, then, else?)   // typed; no else → condition's failure

// Evaluation
RuleEngine.evaluate(rule, ctx)            // VoidResult — SYNC, never throws (throw → Rule.EvaluationFailed)
await RuleEngine.evaluateAsync(asyncRule, ctx, { signal })  // Promise<VoidResult>; caller abort rejects

// Every combinator node is guarded: a rule that throws becomes failure 'Rule.EvaluationFailed' (Unexpected),
// so `or` can still succeed on a later child and `if` takes the else branch.
// AsyncRule<T> = (ctx, signal?) => Promise<VoidResult>
```

### Entity (DDD)
Mixin factory pattern instead of deep inheritance.

```typescript
import { createEntityBase, createSoftDeletable } from 'tsentials/entity';
import type { DomainEvent } from 'tsentials/entity';

class Order {
  private readonly _base = createEntityBase();
  private readonly _soft = createSoftDeletable();

  get domainEvents() { return this._base.domainEvents; }
  get createdAt()    { return this._base.createdAt; }
  get updatedAt()    { return this._base.updatedAt; }
  get isDeleted()    { return this._soft.isDeleted; }

  raise(event: DomainEvent)            { this._base.raise(event); }
  clearDomainEvents()                  { return this._base.clearDomainEvents(); }
  setCreatedInfo(at: Date, by: string) { this._base.setCreatedInfo(at, by); }
  setUpdatedInfo(at: Date, by: string) { this._base.setUpdatedInfo(at, by); }
  markAsDeleted(at: Date, by: string)  { this._soft.markAsDeleted(at, by); }
  restore()                            { this._soft.restore(); }
}
```

### HTTP

```typescript
import { fetchResult, RequestBuilder } from 'tsentials/http';

// Network/HTTP/parse errors → Result<T>. Caller `signal` abort REJECTS with the abort reason (not a Result).
// Default timeout 30 s (init.timeout; 0/Infinity disables) → failure code 'Http.Timeout' (Unexpected).
await fetchResult.get<User>('/users/42')
await fetchResult.post('/users', body)
await fetchResult.put('/users/1', body)
await fetchResult.patch('/users/1', partial)
await fetchResult.delete('/users/1')
await fetchResult.get<User>('/users/42', { signal, timeout: 5_000 })

// Fluent builder
await RequestBuilder.get('/users')
  .header('Authorization', `Bearer ${token}`)   // header() adds a value; Content-Type is replaced
  .query('page', '1')
  .query({ limit: 10, q: undefined })      // record form; null/undefined skipped
  .timeout(5_000).signal(signal)
  .send<User[]>();                         // relative URLs stay relative

await RequestBuilder.post('/users').json({ name: 'Alice' }).send<User>();

// Status → ErrorType: 400/411/413-417/422→Validation, 401/407→Unauthorized, 403→Forbidden,
//   404/410→NotFound, 409/412/429→Conflict, 408/≥500→Unexpected, other (402/405/406…)→Failure
// ProblemDetails `errors` (list or dictionary) → one AppError per entry (problemDetailsToErrors);
//   `type` is a name (any case) or ordinal; entries without a known `type` are Validation (an untyped `errors` list carries validation errors)
// JSON 2xx with an empty/null body → NotFound (code 'NotFound'), except fetchResult.delete → success(undefined)

import { HttpCodes } from 'tsentials/http';
import type { HttpCode } from 'tsentials/http';

// Type-safe HTTP status constants
HttpCodes.Ok           // 200
HttpCodes.Created      // 201
HttpCodes.NoContent    // 204
HttpCodes.BadRequest   // 400
HttpCodes.Unauthorized // 401
HttpCodes.Forbidden    // 403
HttpCodes.NotFound     // 404
HttpCodes.Conflict     // 409
// ... 40 total constants (all CSharpEssentials HttpCodes)
```

### Union\<T\>

```typescript
import { Union } from 'tsentials/union';

type Shape = Union<{ circle: { radius: number }; rect: { w: number; h: number } }>;

// NOTE: use `as Shape` (not `: Shape`) for fresh literals — assignment narrowing
// would otherwise narrow the value to one member and break exhaustive match.
const s = { tag: 'circle', value: { radius: 5 } } as Shape;
Union.match(s, { circle: ({ radius }) => radius * 2, rect: ({ w, h }) => w * h });
Union.is(s, 'circle')    // type guard — narrows to the tagged member
Union.get(s, 'circle')   // value or throws

// Collection utilities
Union.partition(items, 'leftTag', 'rightTag')  // → { lefts: Left[], rights: Right[] }
Union.groupBy(items)                           // → { [tag]: value[] }
```

### Json
Safe JSON parsing that returns `Result<T>` instead of throwing.

```typescript
import { safeJsonParse, safeJsonStringify, parseAndValidate } from 'tsentials/json';
import { isJson, isJsonObject, isJsonArray, isJsonPrimitive } from 'tsentials/json';
import type { Json, JsonObject } from 'tsentials/json';

// Parse — Result<Json>
const result = safeJsonParse('{"name":"Alice","age":30}');
if (result.ok) console.log(result.value);            // { name: "Alice", age: 30 }
else console.error(result.errors[0].code);           // 'Json.SyntaxError' | 'Json.ValidationError'

// Stringify — Result<string>, catches circular refs
safeJsonStringify({ id: 1, tags: ['a'] })            // Result<string> — 'Json.StringifyFailed' on error

// Parse + validate to domain type
function isUser(v: unknown): v is User {
  return isJsonObject(v) && typeof v.name === 'string' && typeof v.age === 'number';
}
parseAndValidate<User>(raw, isUser)                  // Result<User> — 'Json.TypeValidationError' on guard failure

// Type guards
isJsonPrimitive('hello')   // true  — string | number | boolean | null
isJsonArray([1, 2])        // true
isJsonObject({ a: 1 })     // true  — plain objects only
isJsonObject(new Date())   // false — rejects Date, Map, class instances
isJson({ nested: [null] }) // true  — recursive validation
isJson({ fn: () => {} })   // false — functions not valid JSON

// Pipeline integration
const processed = Result.then(safeJsonParse(rawInput), data => validatePayload(data));
```

### String

```typescript
import { toPascalCase, toCamelCase, toKebabCase, toSnakeCase, toMacroCase, toTrainCase, toTitleCase, toUnderscoreCamelCase } from 'tsentials/string';

// Case conversion utilities
toPascalCase('hello-world')          // "HelloWorld"
toCamelCase('hello-world')           // "helloWorld"
toKebabCase('helloWorld')            // "hello-world"
toSnakeCase('helloWorld')            // "hello_world"
toMacroCase('helloWorld')            // "HELLO_WORLD"
toTrainCase('hello_world')           // "Hello-World"
toTitleCase('helloWorld')            // "Hello World"
toUnderscoreCamelCase('helloWorld')  // "_helloWorld"
```

### UUID

```typescript
import { uuidv7, monotonicUuidv7, uuidv5, createUuidv5, UuidNamespaces } from 'tsentials/uuid';

uuidv7()                       // random UUIDv7, timestamp = Date.now()
uuidv7(at)                     // at: Date | Unix ms | { utcNowMs() } (DateTimeProvider); RangeError if out of 0..2^48-1
monotonicUuidv7()              // sorts after every earlier call in this process
await uuidv5(UuidNamespaces.dns, 'python.org')  // Web Crypto SHA-1; bad namespace / lone surrogate → rejects TypeError
createUuidv5((d) => createHash('sha1').update(d).digest())(UuidNamespaces.url, name)  // sync; throws TypeError
```

v5 ids are deterministic (anyone with namespace + name can compute them) and v7 ids leak their timestamp: never use either as a secret.

### Function (pipe & flow)

```typescript
import { pipe, flow, identity, constant, flip } from 'tsentials/function';

pipe(5, n => n * 2, n => n + 1, n => String(n))  // "11" — value through unary fns (up to 15 steps)
const f = flow((n: number) => n * 2, n => String(n)); f(5)  // "10" — reusable composition
identity(42)                       // 42
constant(true)()                   // true — always returns the captured value
flip((a: number, b: number) => a - b)(3, 10)  // 7 — reverses binary fn args
```

### Eq\<T\> & Ord\<T\>

Type classes: `Eq<A> = { equals(a, b) }`, `Ord<A> extends Eq<A>` adds `compare(a, b): -1 | 0 | 1`.

```typescript
import { Eq } from 'tsentials/eq';
import { Ord, sortBy, min, max, clamp, between, reverse } from 'tsentials/ord';

// Primitive instances: Eq.strict/string/number/boolean/date, Ord.number/string/boolean/date
const eqUser = Eq.struct({ id: Eq.number, name: Eq.string });   // structural equality
Eq.contramap(Eq.number, (u: User) => u.id)                      // compare by projection
Eq.getArrayEq(Eq.number)                                        // element-wise array equality

const byAge = Ord.contramap(Ord.number, (u: User) => u.age);
sortBy(users, byAge)               // sorted copy (ascending)
sortBy(users, reverse(byAge))      // descending
min(byAge, a, b) / max(byAge, a, b)
clamp(Ord.number, 0, 100, 150)     // 100 — throws if lower > upper
between(Ord.number, 0, 100, 42)    // true
Ord.struct({ name: Ord.string, age: Ord.number })  // field-by-field, short-circuits
```

### Predicate\<T\>

`Predicate<A> = { test(value): boolean }` — composable boolean logic.

```typescript
import { Predicate } from 'tsentials/predicate';

const isAdult = Predicate.from((u: User) => u.age >= 18);
Predicate.and(p1, p2) / Predicate.or(p1, p2) / Predicate.not(p)
Predicate.all(p1, p2, p3)          // every predicate must pass
Predicate.any(p1, p2, p3)          // at least one must pass
Predicate.refinement((v: unknown): v is string => typeof v === 'string')  // narrows on .test()
```

### NonEmptyArray\<T\>

```typescript
import { NonEmptyArray, isNonEmpty, prepend, append, head, tail, last, init, asNonEmptyArray } from 'tsentials/array';

const items: NonEmptyArray<string> = ['a', 'b', 'c'];
head(items) / last(items)          // safe — no Maybe, no null check
tail(items) / init(items)          // plain arrays
isNonEmpty(plainArray)             // type guard, narrows to NonEmptyArray<T>
prepend(0, [1, 2]) / append([1, 2], 3)  // construct NonEmptyArray
asNonEmptyArray([])                // Maybe.none — safe conversion
NonEmptyArray.map(items, fn)       // preserves non-empty guarantee (also: reverse, sort)
NonEmptyArray.filter(items, fn)    // plain array — filtering may empty it
```

### These\<E, A\>

Partial success: `Left` (errors only) | `Right` (value only) | `Both` (value AND errors).
For the `Result` bridge, use `These<AppError[], A>`, since `toResult` expects the error side to be an array.

```typescript
import { These } from 'tsentials/these';
import { Err, type AppError } from 'tsentials/errors';

const parseAge = (raw: string): These<AppError[], number> => {
  const age = Number(raw);
  if (Number.isNaN(age)) return These.left([Err.validation('Age.NaN', 'Not a number')]);
  if (age < 0) return These.both([Err.validation('Age.Negative', 'Clamped to 0')], 0);
  return These.right(age);
};

These.isLeft(t) / These.isRight(t) / These.isBoth(t)   // type guards — narrow
These.map(t, fn) / These.mapLeft(t, fn) / These.flatMap(t, fn)
// flatMap from Both: f's Left is returned as is; Right/Both give Both(original left, new value)
These.tap(t, fn) / These.tapLeft(t, fn)
These.match(t, onLeft, onRight, onBoth)                // exhaustive
These.getRight(t) / These.getLeft(t)                   // value | undefined
These.toResult(t)          // Both → failure (errors win)
These.toResultLenient(t)   // Both → success (errors discarded)
These.fromResult(r)        // Result<T> → These<readonly AppError[], T>
These.partition(theses)    // { lefts: E[], rights: A[], boths: {error, value}[] }
```

### Tree\<T\>

`Tree<T> = { value: T; forest: Tree<T>[] }` — recursive hierarchies.

```typescript
import { Tree, drawTree } from 'tsentials/tree';

const t = Tree.of('Electronics', [
  Tree.of('Phones', [Tree.leaf('iPhone'), Tree.leaf('Android')]),
  Tree.leaf('Laptops'),
]);

Tree.toArray(t)            // ['Electronics', 'Phones', 'iPhone', 'Android', 'Laptops'] (pre-order)
Tree.toArrayWithDepth(t)   // [{ value, depth }, ...]
Tree.size(t)               // 5
Tree.map(t, fn)            // preserves structure
Tree.filter(t, pred)       // Tree<T> | null — parent kept if any descendant matches
Tree.find(t, pred)         // first matching node (depth-first) | null
Tree.findAll(t, pred)      // all matching nodes
Tree.fold(t, (value, childResults) => ...)  // post-order reduction
drawTree(t)                // pretty-printed with ├── └── lines
```

### Record utilities

Functional operations on plain objects. NOTE: `upsert`'s key must belong to the record's key union.

```typescript
import { Record as R } from 'tsentials/record';

R.keys(rec) / R.values(rec) / R.entries(rec)   // typed arrays
R.has(rec, key) / R.size(rec) / R.isEmpty(rec)
R.map(rec, (v, k) => ...)                      // preserves keys
R.mapWithKey(rec, (k, v) => [newKey, v])       // can rename keys
R.filter(rec, pred)                            // Partial<Record<K, V>>
R.filterMap(rec, v => mappedOrNull)            // map + drop nullish results
R.upsert(rec, key, value)                      // immutable insert/update
R.remove(rec, key) / R.pick(rec, ...keys) / R.omit(rec, ...keys)
R.reduce(rec, initial, (acc, v, k) => ...)
R.partition(rec, pred)                         // { pass, fail }
```

### Errors (Err)

```typescript
import { Err, ErrorType, ErrorMetadata } from 'tsentials/errors';

Err.notFound()                                           // default code = type name: 'NotFound' ('Failure', 'Validation', …)
Err.fromException(new Error('boom'))                     // type Failure (default), code 'Error'
Err.fromException(e, ErrorType.Unexpected, 'Net.Failed') // explicit type + code
Err.combine(e1, [e2, e3], e4)                            // flat array
Err.equals(a, b)                                         // code + description + type + metadata (Object.is per key)
JSON.stringify(err)                                      // toJSON: { code, description, type, numericType, metadata? }
Err.fromJSON(json)                                       // Result<AppError>; a type name/ordinal it does not know → Unknown;
                                                         // both type and numericType missing/wrong-shaped → 'AppError.InvalidJson'

// Exception metadata keys: exceptionType, exceptionMessage, exceptionStackTrace (NOT exceptionStack),
// plus nested innerException map when error.cause is an Error.
ErrorMetadata.combine(base, extra)                       // first wins on key collision
ErrorMetadata.forField('email')                          // Map { 'field' => 'email' } — key is ErrorMetadata.FIELD_KEY
ErrorMetadata.getField(err.metadata)                     // string | undefined (missing or non-string → undefined)
```

### Time extensions

```typescript
import { nextDayOfWeek, previousDayOfWeek, DayOfWeek, getAge, toDateOnly, toTimeOnly, msToDate } from 'tsentials/time';

nextDayOfWeek(new Date('2024-06-15T10:00:00Z'), DayOfWeek.Monday)  // 2024-06-17T10:00:00Z (UTC; same day → +7 unless includeCurrent)
getAge(new Date('2000-06-15'), new Date('2024-06-14'))             // 23 (2nd arg: Date or DateTimeProvider; throws RangeError if birth > ref)
toDateOnly(new Date('2024-06-15T10:30:00Z'))                       // 2024-06-15T00:00:00Z
toTimeOnly(new Date('2024-06-15T10:30:15.250Z'))                   // { hour: 10, minute: 30, second: 15, millisecond: 250 }
msToDate(1609459200000)                                            // Maybe<Date> — Some; msToDate(null) → None
```

### Clone

`deepClone` is self-contained and recursive — it never calls native `structuredClone`, so behaviour is identical on every runtime. Error subclasses keep prototype/`name`/custom props; `URL`/`URLSearchParams` are cloned; `Blob`/`File`/`Promise`/functions are returned by reference; `Symbol` → `undefined`; a `__proto__` own key is dropped; circular refs are supported.

### Validation (`tsentials/validation`)

Eager, Result-based. Default cascade is `Stop` (first failure on a chain skips the rest); `cascade(CascadeMode.Continue)` accumulates. `null`/`undefined` are skipped by every built-in except `notNull`, `notEmpty`, `equal` — guard with `notEmpty()` first. Error code is `<path>.<Rule>`.

```typescript
import { Validator, CascadeMode, type RuleContext } from 'tsentials/validation';

type User = { name: string; email: string; address: { city: string }; items: { sku: string }[] };

const r = Validator.validate(user, (rules) => {
  rules.for('name').notEmpty().maxLength(50);
  rules.for('email').notEmpty().emailAddress();
  rules.for('address.city').notEmpty();
  rules.forEach('items', (item) => { item.for('sku').notEmpty(); });
});
// failure codes: 'name.NotEmpty', 'email.EmailAddress', 'address.city.NotEmpty', 'items[0].sku.NotEmpty'
// success carries the validated instance: Result<User>

class UserValidator extends Validator<User> {
  protected configure(rules: RuleContext<User>) {
    rules.for('name').notEmpty().cascade(CascadeMode.Continue).minLength(3).maxLength(50);
  }
}
new UserValidator().validate(user);                       // Result<User>
RuleEngine.evaluate(new UserValidator().toRule(), user);  // as a Rule<User>

// Async: await every async rule inside the callback; caller abort rejects, never a validation error
await Validator.validateAsync(user, async (rules, _model, signal) => {
  await rules.for('email').mustAsync(async (e) => await isFree(e, signal), 'Email.Taken', 'Already used');
}, { signal });

Validator.validateWith(Result.success(user), (rules) => { rules.for('name').notEmpty(); }); // railway step
```

Also: `must(pred)`, `must(pred, code, msg)`, `notNull`, `length`, `matches`, `greaterThan`, `inclusiveBetween`, `minCount`, `isDefinedEnum`, `isOneOf`, `setValidator`, `satisfies(rule)`. `validate()` throws `TypeError` if `configure` returns a promise or leaves an async rule un-awaited.

### Resilience (`tsentials/resilience`)

Immutable policy; each `with…` returns a new policy and appends the strategy INSIDE the previous ones (first added = outermost; `withFallback` is always outermost). `execute` never rejects except with the caller's abort reason. Retryable = failures whose FIRST error is not Validation/NotFound/Unauthorized/Forbidden, plus thrown values.

```typescript
import { ResiliencePolicy, retryIfFailed } from 'tsentials/resilience';

const policy = ResiliencePolicy.create()
  .withRetry({ maxAttempts: 3, delay: 200 })   // defaults: 3 retries, 1000 ms, exponential
  .withCircuitBreaker()                        // defaults: minimumThroughput 10, 60 s window, 30 s break, ratio 0.5
  .withTimeout(5_000);                         // per attempt; failure code 'Resilience.Timeout'

ResiliencePolicy.create().withRetry({ maxAttempts: 5, delay: 200, useJitter: true, maxDelay: 5_000 });
// useJitter (default false): each backoff delay is scaled by a random factor in [0.75, 1.25); Retry-After waits are not jittered
// maxDelay (0 … 1 day, default none): caps the backoff delay after jitter

const user = await policy.execute((signal) => fetchResult.get<User>('/users/42', { signal }), { signal });
// open circuit → failure 'Resilience.CircuitBroken'

const cached = await ResiliencePolicy.create<string>().withTimeout(10_000).withFallback(() => 'cached')
  .execute(async () => Result.failure<string>(Err.failure('X', 'down')));   // success('cached')

await retryIfFailed((signal) => loadOrder(id, signal), { maxAttempts: 2, delay: 100 });
```

`maxAttempts` counts RETRIES: the action runs at most `maxAttempts + 1` times `executeValue(fn)` wraps a plain value as success.

### Pagination (`tsentials/pagination`)

```typescript
import { paginate, keysetOrdering, keysetPaginate } from 'tsentials/pagination';

// Offset (in-memory): pageNumber/pageSize clamped (pageSize max 100); totalCount = -1 with includeTotalCount: false
const page = paginate(items, { pageNumber: 2, pageSize: 10 });
page.items; page.totalPages; page.hasNextPage; page.hasPreviousPage;

// Keyset: last key must be unique; cursors are bound to the ordering fingerprint
const byNewest = keysetOrdering<Order>('Order').descending('createdAt', 'date').ascending('id', 'number');
const first = keysetPaginate(orders, { limit: 10 }, byNewest);              // Result<KeysetPaginationResponse<Order>>
if (first.ok) {
  const next = keysetPaginate(orders, { limit: 10, after: first.value.nextCursor }, byNewest);
}
// bad cursor → failure 'KeysetPagination.InvalidCursor'; after + before → 'KeysetPagination.AfterAndBefore'
```

For database queries use `planKeysetPage` + `createKeysetPageResponse` (see `src/pagination/keyset.ts`); `encodeCursor`/`decodeCursor` and a `CursorProtector` (e.g. HMAC) are exported. `keysetPredicate` builds the cursor filter as plain data and `keysetPredicateToSql` renders it as a parameterised `WHERE` fragment.

### Enums (`tsentials/enums`)

```typescript
import { defineEnum, type EnumMember } from 'tsentials/enums';

const Status = defineEnum('Status', {
  Pending: {},                          // wire name 'pending' (default naming snake_case_lower), value 0
  Active: 'on',                         // string = explicit wire name, value 1
  Disabled: { aliases: ['off'] },
  Unknown: { fallback: true },
});
type Status = EnumMember<typeof Status>;   // 'Pending' | 'Active' | 'Disabled' | 'Unknown'

Status.parse('on')                      // Result<Status> → success('Active'); also 'ACTIVE'/'Active' (case-insensitive), 'off', '2'
Status.parse('nope')                    // failure 'Enum.InvalidValue' (Validation; lists allowed values)
Status.parse('nope', { mode: 'data' })  // success('Unknown') — data mode uses the fallback member
Status.format('Active')                 // 'on'; format('Active', 'number') → '1'
Status.parseNumber(1)                   // success('Active')
Status.is('Active'); Status.wireNames; Status.numberOf('Disabled'); // true; [...]; 2
```

### Mediator (`tsentials/mediator`)

Typed in-process request/response with a behavior pipeline. Handlers return `Result`; behaviors wrap them (outermost first: global, then per-handler).

```typescript
import { createMediator, exceptionHandlingBehavior, validationBehavior } from 'tsentials/mediator';

type Requests = { GetUser: { request: { id: number }; response: User } };

const mediator = createMediator<Requests>({ behaviors: [exceptionHandlingBehavior()] })
  .register('GetUser',
    ({ id }, ctx) => id > 0 ? Result.success(loadUser(id)) : Result.failure(Err.notFound('User.NotFound', 'No user')),
    validationBehavior<{ id: number }>([(req) => (req.id > 0 ? Result.ok() : Result.failure(Err.validation('Id.Invalid', 'bad')))]),
  );

const result = await mediator.send('GetUser', { id: 1 }, { signal }); // Promise<Result<User>>
```

`exceptionHandlingBehavior()` turns a thrown handler error into `Err.fromException(e)` (Failure); caller abort still propagates. `send` rejects when no handler is registered; `register` throws on a duplicate name. Other behaviors: `loggingBehavior`, `cachingBehavior`, `lockBehavior` (`InProcessResourceLock`), `transactionBehavior`.

### Idempotency (`tsentials/idempotency`)

Runs an operation once per `(namespace, scope, key)`; later calls get the stored outcome. Full guide: `docs/IDEMPOTENCY.md`.

```typescript
import { createIdempotency, idempotencyKeys, idempotencyScopes, RedisIdempotencyStore } from 'tsentials/idempotency';

const idem = createIdempotency({ store: new RedisIdempotencyStore(redis), mode: () => flags.mode }); // 'off' | 'observe' | 'enforce'
const capture = idem.idempotent(capturePayment, {
  namespace: 'capture-payment',
  key: (cmd: CaptureCommand) => idempotencyKeys.for('capture', cmd.orderId),
  scope: (cmd) => idempotencyScopes.tenant(cmd.tenantId),
});
export const POST = idem.withIdempotency(createOrder, { scope: (req) => idempotencyScopes.user(userIdOf(req)) });
// mediator: idem.idempotencyBehavior() reads idempotencyKey / idempotencyScope from the request
```

Codes: `Idempotency.InFlight` (Conflict, 409 + Retry-After), `Idempotency.KeyReused` (Validation, 422), `KeyMissing` / `KeyInvalid` / `ScopeRequired` (Validation, 400), `Idempotency.ResultUnavailable` (Conflict, 409, no Retry-After), `Idempotency.ReservationLost` (Unexpected, 503 + Retry-After; the key is released). `RedisLike` needs only `eval`; the Lua scripts are `RedisIdempotencyScripts`. Custom stores must pass `describeIdempotencyStoreContract`. `leaseMs` must cover the slowest handler run plus the client's whole retry and timeout budget; with a store that has `extend`, the heartbeat covers the run (for at most 15 minutes from the reservation), so `leaseMs` must still cover the client's retry and timeout budget, but not the run. Stores with the optional `extend(key, token, leaseMs, signal?)` (InMemory, Redis) get a heartbeat every `leaseMs / 3` while the handler runs; a lost lease logs `Idempotency.ReservationLost` and in `enforce` aborts the handler's signal with `IdempotencyReservationLostError` (name `ReservationLost`), and a handler that then throws that abort (its reason, or an abort-like error when it received the signal) answers `Idempotency.ReservationLost`; other errors are rethrown, and a failure returned after the loss by a handler that received the signal is released. The signal reaches the handler through mediator `ctx.signal`, `idempotent({ bindSignal })`, `withIdempotency({ bindRequest: (req, signal) => new Request(req, { signal }) })` (opt-in; the original request otherwise). `examples/idempotency-*` are excluded from vitest and run against real servers.

## TypeScript configuration
- `strict: true`, `exactOptionalPropertyTypes: true`, `noUncheckedIndexedAccess: true`
- ESM only (`"type": "module"`), `moduleResolution: "bundler"`
- `"sideEffects": false` in package.json for full tree-shaking

## Testing
Vitest. `npm test` runs all 3680 tests across 96 test files (7 skipped by design: the store contract's `extend` scenarios for a store without `extend`).
Test files mirror src/ structure under `tests/`.

## Publishing
Releases are automated with release-please. `feat`, `fix`, `perf` and `revert` commits on `main` update a release PR; merging it bumps `package.json`, writes CHANGELOG.md, tags `vX.Y.Z`, creates the GitHub Release and starts `publish.yml`. That workflow publishes to npm with trusted publishing (no token) and mirrors the package to GitHub Packages as `@senrecep/tsentials`. Do not bump the version by hand. To republish a tag, run `publish.yml` manually with the `tag` input.

## Lint (Biome)
`npm run check` — lints and checks formatting.
`npm run lint:fix` — auto-fix lint issues.
`npm run format` — auto-format.
