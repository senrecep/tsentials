---
name: tsentials-result
description: Use when an operation can fail and the failure should be a value, not an exception. Covers Result<T> (success or AppError[]), the Result static pipeline (then/map/ensure/match), recovery and extraction, combining results (and/combine/traverse), try/tryAsync with AbortSignal, the fluent ResultAsync (andThen, one await; ResultChain is deprecated), the Maybe bridge, and TypedResult<T, E> (one error discriminated by its type string: exhaustive match, recover, first-error combine, JSON envelope).
---

# tsentials/result

`Result<T>` is `{ ok: true; value: T } | { ok: false; errors: readonly AppError[] }`. A failure always carries at least one `AppError`: `failure()` and `failure([])` throw.

## When to use

- A function can fail in an expected way (validation, not found, conflict) and the caller must handle it.
- You want to chain steps and stop at the first failure without `try`/`catch`.
- You need to collect every error from several independent checks.

Use `tsentials-maybe` when absence is not an error.

## Import

```sh
npm install tsentials
```

```ts ignore
import { Result, fromAsync, ResultAsync, resultToMaybe } from 'tsentials/result';
import type { VoidResult } from 'tsentials/result';
import { TypedResult, TypedResultUnwrapError } from 'tsentials/result';   // subpath only
import { Err, ErrorType } from 'tsentials/errors';
```

## Create and inspect

```ts
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const ok = Result.success(42);
const failed = Result.failure<number>(
  Err.validation('Name.Empty', 'Name is required.'),
  Err.validation('Email.Invalid', 'Email is invalid.'),
);

if (ok.ok) console.log(ok.value); // 42
if (!failed.ok) console.log(failed.errors.map((e) => e.code)); // [ 'Name.Empty', 'Email.Invalid' ]
console.log(Result.firstError(failed)?.description); // Name is required.
console.log(Result.successIf(17 >= 18, 'adult', Err.validation('Age.Invalid', 'Must be 18+')).ok); // false
console.log(Result.ok().ok); // true
```

## Pipeline

Static functions take the result first. They are not curried.

```ts
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const parsePort = (raw: string): Result<number> => {
  const n = Number(raw);
  return Number.isInteger(n) ? Result.success(n) : Result.failure(Err.validation('Port.NaN', 'Port must be an integer.'));
};

const describe = (raw: string): string => {
  const port = Result.then(Result.success(raw.trim()), parsePort);
  const valid = Result.ensure(port, (n) => n > 0 && n < 65536, (n) => Err.validation('Port.Range', `${n} is out of range.`));
  const text = Result.map(valid, (n) => `port ${n}`);
  return Result.match(text, (t) => t, (errors) => errors.map((e) => e.description).join('; '));
};

console.log(describe('8080')); // port 8080
console.log(describe('99999')); // 99999 is out of range.
console.log(describe('abc')); // Port must be an integer.
```

## Recover and extract

```ts
import { Err, ErrorType } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const missing = Result.failure<string>(Err.notFound('User.NotFound', 'No user 42.'));

console.log(Result.unwrapOr(missing, 'guest')); // guest
console.log(Result.unwrap(Result.recover(missing, ErrorType.NotFound, () => Result.success('created')))); // created
console.log(Result.unwrap(Result.else(missing, (errors) => `fallback after ${errors[0]?.code}`))); // fallback after User.NotFound

try {
  Result.unwrapOrThrow(missing, 'User must exist');
} catch (e) {
  console.log((e as Error).message); // User must exist
}
```

## Combine

```ts
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const pair = Result.combine(Result.success('Ada'), Result.success(36)); // Result<[string, number]>
console.log(Result.unwrap(pair)); // [ 'Ada', 36 ]

const checks = [
  Result.success(1),
  Result.failure<number>(Err.validation('A', 'first')),
  Result.failure<number>(Err.validation('B', 'second')),
];
const codes = (r: Result<number[]>) => Result.match(r, String, (errors) => errors.map((e) => e.code).join(','));
console.log(codes(Result.and(checks))); // A,B
console.log(codes(Result.firstFailureOrSuccesses(checks))); // A
console.log(Result.partition(checks).values); // [ 1 ]
console.log(Result.unwrap(Result.traverse([1, 2, 3], (n) => Result.success(n * 2)))); // [ 2, 4, 6 ]
```

## Exceptions, async and AbortSignal

`Result.try` and `Result.tryAsync` turn a thrown value into a failure (`Err.fromException`, code = the error's class name, unless you pass `onError`). A thrown `DomainError` keeps its own errors, even with `onError`.

With `{ signal }`, the caller's abort rejects with `signal.reason`. It never becomes a failure. Any other error, including an abort-like error while the caller's signal is not aborted, becomes a failure. The same rule applies to `Result.traverseAsync`, `Result.sequenceAsync` and `ResultAsync.try`.

```ts
import { Result } from 'tsentials/result';

const failed = await Result.tryAsync(async () => {
  throw new Error('disk full');
});
console.log(Result.firstError(failed)?.code); // Error

const ctrl = new AbortController();
ctrl.abort(new Error('user cancelled'));
try {
  await Result.tryAsync(async (signal) => (signal?.aborted ? 'aborted' : 'loaded'), { signal: ctrl.signal });
} catch (e) {
  console.log('rejected:', (e as Error).message); // rejected: user cancelled
}

const scaled = await Result.traverseAsync([1, 2, 3], async (n) => Result.success(n * 10), { concurrency: 2 });
console.log(Result.unwrap(scaled)); // [ 10, 20, 30 ]
```

Abort helpers, also exported from `tsentials/result`: `isAbortError(e)`, `isCallerAbort(e, signal)`, `rethrowIfAborted(e, signal)`, `throwIfAborted(signal)`, `withAbort(promise, signal)`.

## Sync pipeline with pipe

For sync code, call the `Result.*` functions one step at a time, or pass the result through `pipe` from `tsentials/function`. Each `Result.*` function takes the result first, so wrap it in an arrow.

```ts
import { Err } from 'tsentials/errors';
import { pipe } from 'tsentials/function';
import { Result } from 'tsentials/result';

const half = (n: number): Result<number> =>
  n % 2 === 0 ? Result.success(n / 2) : Result.failure(Err.validation('Odd', `${n} is odd`));

const price = pipe(
  Result.success(100),
  (r) => Result.map(r, (n) => n * 1.2),
  (r) => Result.ensure(r, (n) => n < 200, Err.validation('Price.TooHigh', 'Exceeds limit')),
  (r) => Result.then(r, half),
  (r) => Result.match(r, (n) => `$${n.toFixed(2)}`, () => '$0.00'),
);
console.log(price); // $60.00
```

`ResultChain` and `chain(r)` are deprecated and will be removed in 6.0. Do not use them in new code. `docs/MIGRATION-6.md` names the replacement for every method: the `Result.*` function of the same name (`bind` is `Result.then`), or the `ResultAsync` method on `ResultAsync.from(r)`. `chain(r).unwrap()` returned the `Result`; `ResultAsync.unwrap()` resolves to the value and throws on a failure.

## ResultAsync: async pipeline with one await

`ResultAsync<T>` wraps a `Promise<Result<T>>` and is `PromiseLike<Result<T>>`. Every step returns a `ResultAsync` synchronously. Callbacks may be sync or async. Bind is `.andThen()`, because `.then()` is the `PromiseLike` method.

`fromAsync` takes a `PromiseLike<Result<T>>` (a promise or any thenable). `ResultAsync.from` takes a plain `Result` or a promise of one.

```ts
import { Err } from 'tsentials/errors';
import { fromAsync, Result, ResultAsync } from 'tsentials/result';

type User = { id: number; name: string; active: boolean };
const users = new Map<number, User>([
  [1, { id: 1, name: 'Ada', active: true }],
  [2, { id: 2, name: 'Bob', active: false }],
]);
const findUser = async (id: number): Promise<Result<User>> => {
  const user = users.get(id);
  return user ? Result.success(user) : Result.failure(Err.notFound('User.NotFound', `No user ${id}.`));
};

const greet = (id: number) =>
  fromAsync(findUser(id))
    .ensure((u) => u.active, Err.validation('User.Inactive', 'Not active'))
    .map((u) => u.name)
    .match((name) => `Hello, ${name}`, (errors) => errors[0]?.code ?? 'unknown');

console.log(await greet(1)); // Hello, Ada
console.log(await greet(2)); // User.Inactive
console.log(await greet(3)); // User.NotFound

const lifted = await ResultAsync.from(Result.success(41)).andThen(async (n) => Result.success(n + 1));
console.log(Result.unwrap(lifted)); // 42

const [user, count] = await ResultAsync.combine(findUser(1), Promise.resolve(Result.success(7))).unwrap();
console.log(user.name, count); // Ada 7
```

## Maybe bridge and JSON

```ts
import { Err } from 'tsentials/errors';
import { Maybe } from 'tsentials/maybe';
import { Result, resultToMaybe } from 'tsentials/result';

const found = Maybe.toResult(Maybe.from<string>(null), Err.notFound('User.NotFound', 'User not found'));
console.log(Result.firstError(found)?.code); // User.NotFound
console.log(Maybe.getOrUndefined(resultToMaybe(Result.success(42)))); // 42
console.log(Maybe.isNone(resultToMaybe(Result.ok()))); // true

const revived = Result.fromJSON<number>(JSON.parse('{"ok":true,"value":3}'));
console.log(Result.equals(revived, Result.success(3))); // true
console.log(Result.firstError(Result.fromJSON(JSON.parse('{"value":3}')))?.code); // Result.InvalidJson
console.log(JSON.stringify(Result.toJSON(Result.success(3)))); // {"ok":true,"value":3}
```

## TypedResult: one typed error

`TypedResult<T, E>` is `{ ok: true; value: T } | { ok: false; error: E }`. It holds ONE error. `E` must have a string `type`; a union of such types is told apart by `type`. `AppError<K>` fits (`NotFoundError | ConflictError`), and so does a plain object like `{ type: 'OutOfStock'; sku: string }`. Use it when the caller must handle each known error kind. Use `Result<T>` when a failure can carry several errors (validation).

`TypedResult` and `TypedResultUnwrapError` are exported from `tsentials/result` only, not from `tsentials`.

```ts
import { type ConflictError, Err, type NotFoundError } from 'tsentials/errors';
import { Result, TypedResult } from 'tsentials/result';

type OutOfStock = { type: 'OutOfStock'; sku: string };
type OrderError = NotFoundError | ConflictError | OutOfStock;

const place = (sku: string): TypedResult<string, OrderError> => {
  if (sku === 'gone') return TypedResult.failure(Err.notFound('Product.NotFound', 'No such product'));
  if (sku === 'dup') return TypedResult.failure(Err.conflict('Order.Duplicate', 'Already placed'));
  if (sku === 'empty') return TypedResult.failure({ type: 'OutOfStock', sku });
  return TypedResult.success(`order-${sku}`);
};

// match needs a handler for every error type; a missing one is a compile error.
const status = (sku: string): number =>
  TypedResult.match(place(sku), { ok: () => 201, NotFound: () => 404, Conflict: () => 409, OutOfStock: () => 409 });
console.log(status('a1'), status('gone')); // 201 404

// is / getError narrow to one kind.
const r = place('empty');
console.log(TypedResult.getError(r, 'OutOfStock')?.sku); // empty
console.log(TypedResult.is(r, 'NotFound')); // false

// then adds the step's errors to the union; recover removes the handled kind.
const charged = TypedResult.then(place('a1'), (id) => TypedResult.success(`${id}-paid`));
console.log(charged); // { ok: true, value: 'order-a1-paid' }
const recovered = TypedResult.recover(r, 'OutOfStock', (e) => TypedResult.success(`backorder-${e.sku}`));
// recovered: TypedResult<string, NotFoundError | ConflictError>
console.log(recovered); // { ok: true, value: 'backorder-empty' }

// ensure, mapError, tap, tapError, unwrapOr, unwrap
const small = TypedResult.ensure(TypedResult.success<number, OutOfStock>(12), (n) => n < 10, { type: 'TooMany' as const });
console.log(TypedResult.unwrapOr(small, 0)); // 0

// try catches only the thrown values the guard accepts; everything else is rethrown.
class StockError extends Error {
  constructor(readonly sku: string) { super('out of stock'); }
}
const reserved = TypedResult.try(
  () => { throw new StockError('b2'); },
  (e): e is StockError => e instanceof StockError,
  (e): OutOfStock => ({ type: 'OutOfStock', sku: e.sku }),
);
console.log(reserved); // { ok: false, error: { type: 'OutOfStock', sku: 'b2' } }

// tryAsync does the same for a promise; fn gets the signal, and the caller's abort rejects.
const reservedLater = await TypedResult.tryAsync(
  async () => { throw new StockError('c3'); },
  (e): e is StockError => e instanceof StockError,
  (e): OutOfStock => ({ type: 'OutOfStock', sku: e.sku }),
);
console.log(reservedLater); // { ok: false, error: { type: 'OutOfStock', sku: 'c3' } }

// To a Result: an AppError is kept as is; other errors need a mapper.
console.log(Result.firstError(TypedResult.toResult(place('gone'), (e) => (e.type === 'OutOfStock' ? Err.conflict('Stock', e.sku) : e)))?.code); // Product.NotFound
```

### Combine and async

`combine`, `sequence`, `traverse` and `traverseAsync` stop at the FIRST error, because a `TypedResult` has one error. `Result.and`, `Result.combine` and `Result.traverse` collect every error. `partition` keeps them all.

```ts
import { TypedResult } from 'tsentials/result';

type Bad = { type: 'Bad'; n: number };
const check = (n: number): TypedResult<number, Bad> => (n > 0 ? TypedResult.success(n) : TypedResult.failure({ type: 'Bad', n }));

console.log(TypedResult.combine(check(1), TypedResult.success('x'))); // { ok: true, value: [ 1, 'x' ] }
console.log(TypedResult.traverse([1, -2, -3], check)); // { ok: false, error: { type: 'Bad', n: -2 } }
console.log(TypedResult.partition([check(1), check(-2), check(-3)]).errors.length); // 2

// Sequential by default; with concurrency, no new item starts after a failure, and the
// answer is the failure of the earliest item. The caller's abort rejects with signal.reason.
const all = await TypedResult.traverseAsync([1, 2, 3], async (n, signal) => check(n), { concurrency: 2 });
console.log(all); // { ok: true, value: [ 1, 2, 3 ] }
console.log(await TypedResult.mapAsync(check(2), async (n) => n * 10)); // { ok: true, value: 20 }
```

### JSON envelope and equality

`toJSON(r, caseOf?)` writes `{ case, value }`: `{ case: 'Success', value }`, or for a failure `` `${error.type}Error` `` with the error as the value (an AppError goes through `Err.toJSON`). `fromJSON<T, E>(json, cases)` reads it back as `Result<TypedResult<T, E>>`. `cases.Success` decodes the value; every other key decodes the error of that case. Pass `T` and `E` explicitly.

```ts
import { Err, type NotFoundError } from 'tsentials/errors';
import { Result, TypedResult } from 'tsentials/result';

const r: TypedResult<number, NotFoundError> = TypedResult.failure(Err.notFound('User.NotFound', 'No user'));
const text = JSON.stringify(TypedResult.toJSON(r));
console.log(text); // {"case":"NotFoundError","value":{"code":"User.NotFound","description":"No user","type":"NotFound","numericType":4}}

const back = TypedResult.fromJSON<number, NotFoundError>(JSON.parse(text), {
  Success: (v) => (typeof v === 'number' ? Result.success(v) : Result.failure(Err.validation('Value.Invalid', 'Not a number'))),
  NotFoundError: (v) => Result.map(Err.fromJSON(v), (e) => e as NotFoundError),
});
console.log(back.ok && TypedResult.equals(back.value, r)); // true
console.log(Result.firstError(TypedResult.fromJSON({ case: 'Nope', value: 1 }, { Success: Result.success }))?.code); // TypedResult.UnknownCase
```

- Not an object with exactly the keys `case` (a string) and `value`: Validation failure `TypedResult.InvalidJson`. A case with no decoder: `TypedResult.UnknownCase`. A decoder failure is returned as is.
- `JSON.stringify` drops an `undefined` value, so `TypedResult.success(undefined)` does not read back.
- `equals(a, b, { value?, error? })`: values with the `Eq` or `===`; errors with the `Eq`, else `Err.equals` when both look like an AppError, else `===`.

## API reference

### Result: create and inspect

| Function | Notes |
|----------|-------|
| `success(value)`, `ok()`, `failure(...errors)`, `failure(errors)` | `failure` takes errors or one array. `fromValue`, `fromError` and `failureFrom` are deprecated aliases |
| `successIf(cond, value, err)` | Conditional creation |
| `try(fn, onError?)`, `tryAsync(fn, onError?, { signal }?)` | Thrown value → failure. `try` takes an `AppError` or `(thrown) => AppError`; `tryAsync` takes the function. `fn` gets the signal |
| `toJSON(r)` | `{ ok: true, value }` or `{ ok: false, errors }`, each error through `Err.toJSON`. For errors made by `Err`, `JSON.stringify` of it is the text `jsonResultSerializer.serialize(r)` writes. `fromJSON` reads it back |
| `fromJSON<T>(json)` | Accepts `{ ok, value }` / `{ ok: false, errors }` and also `{ isSuccess, isFailure, value, errors }` with keys in any case. A bad shape is a Validation failure `Result.InvalidJson` (`AppError.InvalidJson` per bad error entry). `value` is not validated |
| `isSuccess(r)`, `isFailure(r)` | Type guards |
| `firstError(r)`, `lastError(r)` | `AppError` on a narrowed failure. On a plain `Result`, read with `?.`: today a success gives a synthetic `Unexpected` error (`Result.NoFirstError` / `Result.NoLastError`), in 6.0 `undefined` |
| `equals(a, b, eq?)` | Values with `eq` (default `===`); errors in order with `Err.equals`; success never equals failure |

### Result: sync pipeline

| Function | Notes |
|----------|-------|
| `then(r, fn)` | Bind: `fn` returns a `Result<U>` |
| `map(r, fn)` | Transform the value |
| `ensure(r, pred, err)` | Guard. `err` may be `(value) => AppError`, called only when the guard fails |
| `thenEnsure(r, check)` | `check` returns a `Result`; keeps the original value, returns the check's errors on failure |
| `ensureNotNull(r, err)` | Fails on `null`/`undefined`, narrows the type |
| `tap`, `tapError` | Side effects. `tapErrorFirst` is deprecated: `tapError(r, ([first]) => ...)` |
| `bindIf(r, cond, fn)` | `cond: boolean \| (value) => boolean` |
| `mapError(r, fn)`, `mapEachError(r, fn)` | Transform the error array, or each error in order |
| `then(r, (v) => Result.try(() => fn(v), err))` | Apply a throwing `fn` to the value (`tryCatch` is deprecated) |
| `match` | Exit with a value |
| `always(r, fn)` | Returns `fn(result)` |

### Result: recover and extract

| Function | Notes |
|----------|-------|
| `compensate(r, fn)` | `fn` gets all errors and returns a new `Result` |
| `recover(r, match, fn)` | `match` is an `ErrorType` or a predicate. Scans ALL errors; the first match goes to `fn` |
| `else(r, fallback)` | `fallback: T \| (errors) => T`, returns a success |
| `unwrap(r)` | Value, or throws `ResultUnwrapError` (a `DomainError` carrying the errors). One argument, so `rs.map(Result.unwrap)` works |
| `unwrapOrThrow(r, messageOrError?)` | Like `unwrap`; a string becomes the `ResultUnwrapError` message, an `Error` is thrown as is |
| `unwrapOr(r, default)`, `unwrapOrElse(r, fn)` | Value or fallback |
| `deconstruct(r)` | `[ok, value, errors]`; `null` for the missing parts |

### Result: combine

| Function | Notes |
|----------|-------|
| `and(results)` | All succeed → `Result<T[]>`; collects ALL errors, also for void results |
| `firstFailureOrSuccesses(results)` | Like `and`, but stops at the first failure |
| `or(results)` | First success, else all errors. `or([])` is Validation failure `Result.Or.Empty` |
| `combine(r1, r2, ...)` | Different types → `Result<[T1, T2, ...]>`; collects ALL errors |
| `traverse(items, fn)` | `fn` returns a `Result`; collects ALL errors |
| `partition(results)` | `{ values: T[], errors: AppError[] }`, never fails. `ok` and `err` are deprecated names for the same arrays |
| `flatten(r)`, `ap(fab, fa)` | Nested result; applicative apply |
| `traverseAsync(items, fn, { concurrency?, signal? })` | Sequential by default; results keep item order. If `fn` throws, no new items start and the call rejects. `concurrency` must be an integer ≥ 1 or `Infinity`, else `RangeError` |
| `sequenceAsync(promises, { signal? })`, `sequence` | Awaits every promise in order; collects ALL errors; rethrows the first rejection after all settle |

### Result: async variants

`thenAsync`, `mapAsync`, `ensureAsync`, `thenEnsureAsync`, `tapAsync`, `tapErrorAsync`, `mapErrorAsync`, `mapEachErrorAsync`, `compensateAsync`, `recoverAsync`, `bindIfAsync`, `alwaysAsync` (`tryCatchAsync` is deprecated). Each takes a sync `Result` and an async callback and returns a `Promise<Result>` (`alwaysAsync` returns `Promise<U>`).

### ResultChain (deprecated)

`chain(result)`, `ResultChain.of(result)` and `ResultChain.fromPromise(promise)` are deprecated and will be removed in 6.0. See `docs/MIGRATION-6.md` for the replacement of every method.

### ResultAsync

| Kind | Members |
|------|---------|
| Factories | `fromAsync(promise)`, `ResultAsync.from(resultOrPromise)`, `success`, `ok`, `failure`, `try(fn, onError?, { signal }?)`, `fromThrowable(fn, onError?)` (reusable wrapper) |
| Steps, return `ResultAsync` | `andThen`, `map`, `ensure`, `thenEnsure`, `ensureNotNull`, `tap`, `tapError`, `mapError`, `mapEachError`, `compensate`, `recover` (all errors), `else`, `bindIf` |
| Exit, return a `Promise` | `match`, `always`, `unwrap(messageOrError?)`, `unwrapOr`, `unwrapOrElse`, `toResult()` (`Promise<Result<T>>`), or `await` it |
| Static | `sequence(items, { signal }?)` → `ResultAsync<T[]>`, `partition(items, { signal }?)` → `Promise<{ values, errors }>`, `combine(...items)` → tuple |

### Serializer

`jsonResultSerializer` turns a `Result` into JSON text and back (`ResultSerializer` is its interface). `deserialize` returns `undefined` when the text is not a serialized result, and revives errors the way `Err.fromJSON` reads them. It is exported from `tsentials/result`; `tsentials/mediator` re-exports it.

### TypedResult

| Function | Notes |
|----------|-------|
| `success(value)`, `failure(error)` | Frozen results |
| `isSuccess(r)`, `isFailure(r)`, `is(r, type)` | Type guards; `is` narrows the error to that kind |
| `getError(r, type)` | The error of that kind, else `undefined` |
| `match(r, { ok, [type]: fn })` | A handler per error `type`, checked at compile time. The `type` values must be string literals. At run time an error type with no own handler throws `TypeError` |
| `map`, `then`, `ensure(r, pred, err \| (v) => err)`, `mapError`, `tap`, `tapError` | `then` and `ensure` add their errors to the union |
| `recover(r, type, fn)` | `fn` returns a `TypedResult`; the result type drops the handled kind and adds `fn`'s errors. A union or wide `type` drops nothing |
| `try(fn, isError, toError?)` | Catches only thrown values that pass `isError`; rethrows the rest |
| `tryAsync(fn, isError, toError?, { signal }?)` | Async `try`; `fn` gets the signal. The caller's abort rejects with `signal.reason`, even when `isError` accepts it |
| `unwrap(r)`, `unwrapOr(r, fallback)` | `unwrap` throws `TypedResultUnwrapError` (`error` holds the error; the message names its type) |
| `combine(...rs)`, `sequence(rs)`, `traverse(items, fn)` | Stop at the first error |
| `partition(rs)` | `{ values, errors }`, never fails |
| `thenAsync`, `mapAsync`, `traverseAsync(items, fn, { concurrency?, signal? })` | `traverseAsync` keeps order, starts no new item after a failure, rejects with `signal.reason` on the caller's abort and `RangeError` on a bad `concurrency` |
| `toResult(r, toAppError?)` | `Result<T>`; `toAppError` is required unless `E` is an AppError |
| `toJSON(r, caseOf?)`, `fromJSON<T, E>(json, cases)` | `{ case, value }` envelope; `TypedResult.InvalidJson` (also when an error decoder returns no object with a string `type`), `TypedResult.UnknownCase` |
| `equals(a, b, { value?, error? })` | `Eq` options; default `===`, `Err.equals` for two AppErrors |

Types: `TypedError` (`{ type: string }`), `ErrorOfType<E, K>`, `TypedResultHandlers`, `TypedResultJson`, `TypedResultJsonCases`, `TypedResultEqualsOptions`. Test helpers: `expectSuccess(r)`, `expectFailure(r)` (the one error) and `expectFailureOf(r, type)` in `tsentials/testing`.

### Removed in 5.0

These were deprecated in 4.3 and removed in 5.0, also from `ResultChain` and `ResultAsync`. See `docs/MIGRATION-5.md`.

| Removed | Use instead |
|------------|-------------|
| `failIf(cond, value, err)` | `successIf(!cond, value, err)` |
| `failWhen(r, pred, err)` | `ensure(r, (v) => !pred(v), err)` |
| `tapIf`, `tapErrorIf` | `tap` / `tapError` with the condition inside the callback |
| `switch`, `switchFirst`, `switchLast` | `match` (`await` it when a callback is async) |
| `matchFirst`, `matchLast` | `match` with `Result.firstError(r)` / `Result.lastError(r)` in the error branch |
| `compensateFirst`, `compensateFirstAsync` | `compensate` / `compensateAsync` with `Result.firstError(r)` |
| `recoverFirst`, `recoverFirstAsync` | `recover` / `recoverAsync` (they scan every error), or `compensate` with a check of the first error |
| `elseWith(r, fn)` | `unwrapOrElse(r, fn)` |
| `tryGet(r)` | `deconstruct(r)` (missing parts are `null`, not `undefined`) |

## Gotchas

- `TypedResult` holds one `error`, not `errors`, and its collection functions stop at the first error. Do not pass a `TypedResult` to `Result.*` functions; convert with `TypedResult.toResult`.
- `TypedResult.match` needs literal error `type` values. With `type: string`, or with an error type named `ok`, the handlers do not compile; use `TypedResult.is` or `isFailure` instead.
- `TypedResult.sequence` takes results; `Result.sequenceAsync` takes promises (`Result.sequence` is its deprecated alias). `TypedResult.traverse` passes `(item, index)` to `fn`; `traverseAsync` passes `(item, signal)`.
- Bind is `Result.then(r, fn)` (static) and `ResultAsync.andThen(fn)` (the deprecated `ResultChain` uses `.bind(fn)`). Never call `.then()` on a `ResultAsync` to bind.
- Errors use `error.description`, not `.message`. With `noUncheckedIndexedAccess`, read `errors[0]?.code`.
- `Result.try` exists. `Result.trySync` does not.
- `ResultAsync` has no `.getOrElse()`; use `.unwrapOr()` or `.unwrapOrElse()`.
- `fromAsync(Result.success(1))` is a type error. Use `ResultAsync.from(...)`.
- `else(fallback)` calls a function-typed `fallback` with the errors. To fall back to a function value, wrap it: `Result.else(r, () => fn)`.
- `Result.and` collects every error, also for void results. Use `firstFailureOrSuccesses` to stop at the first failure.
- `recover` scans all errors on `Result` and `ResultAsync`. To act on the first error only, use `compensate` and check `Result.firstError(r)`.
- The sync `tap` and `tapError` do not await `fn`. A returned promise is dropped, and its rejection surfaces as an unhandled `TypeError` that names the method, with the original error as `cause`. Use `tapAsync`, a `ResultAsync` chain, or `await Result.match(...)`.
- `resultToMaybe` turns a `null`/`undefined` success, including `Result.ok()`, into None.

## Related skills

- `tsentials-errors`: `AppError`, `Err` factories, `ErrorType`, `DomainError`.
- `tsentials-maybe`: optional values; `Maybe.toResult`.
- `tsentials-http`: `fetchResult` returns `Result`; HTTP status to `ErrorType` mapping.
- `tsentials-rules` and `tsentials-validation`: rules and validators that return `Result`.
