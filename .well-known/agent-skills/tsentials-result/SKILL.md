---
name: tsentials-result
description: Use when an operation can fail and the failure should be a value, not an exception. Covers Result<T> (success or AppError[]), the Result static pipeline (then/map/ensure/match), recovery and extraction, combining results (and/combine/traverse), try/tryAsync with AbortSignal, the fluent ResultChain (bind) and ResultAsync (andThen, one await), and the Maybe bridge.
---

# tsentials/result

`Result<T>` is `{ ok: true; value: T } | { ok: false; errors: readonly AppError[] }`. A failure always carries at least one `AppError`: `failure()` and `failureFrom([])` throw.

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
import { Result, chain, ResultChain, fromAsync, ResultAsync, maybeToResult, resultToMaybe } from 'tsentials/result';
import type { VoidResult } from 'tsentials/result';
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
console.log(Result.firstError(failed).description); // Name is required.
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
console.log(Result.partition(checks).ok); // [ 1 ]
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
console.log(Result.firstError(failed).code); // Error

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

## ResultChain: fluent sync pipeline

Bind is `.bind()`, not `.then()`. A `.then` method would make the chain a thenable, and `await` would call it.

```ts
import { Err } from 'tsentials/errors';
import { chain, Result } from 'tsentials/result';

const half = (n: number): Result<number> =>
  n % 2 === 0 ? Result.success(n / 2) : Result.failure(Err.validation('Odd', `${n} is odd`));

const price = chain(Result.success(100))
  .map((n) => n * 1.2)
  .ensure((n) => n < 200, Err.validation('Price.TooHigh', 'Exceeds limit'))
  .bind(half)
  .map((n) => `$${n.toFixed(2)}`)
  .match((s) => s, () => '$0.00');
console.log(price); // $60.00

// .unwrap() returns the underlying Result, not the value.
console.log(chain(Result.success(5)).unwrap().ok); // true

// *Async methods return a ResultAsync: keep chaining, await once, get a plain Result.
const r = await chain(Result.success(2)).mapAsync(async (n) => n + 1).map((n) => n * 2);
console.log(Result.unwrap(r)); // 6
```

## ResultAsync: async pipeline with one await

`ResultAsync<T>` wraps a `Promise<Result<T>>` and is `PromiseLike<Result<T>>`. Every step returns a `ResultAsync` synchronously. Callbacks may be sync or async. Bind is `.andThen()`, because `.then()` is the `PromiseLike` method.

`fromAsync` takes a `Promise<Result<T>>`. To start from a plain `Result`, use `ResultAsync.fromResult`.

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

const lifted = await ResultAsync.fromResult(Result.success(41)).andThen(async (n) => Result.success(n + 1));
console.log(Result.unwrap(lifted)); // 42

const [user, count] = await ResultAsync.combine(findUser(1), Promise.resolve(Result.success(7))).unwrap();
console.log(user.name, count); // Ada 7
```

## Maybe bridge and JSON

```ts
import { Err } from 'tsentials/errors';
import { Maybe } from 'tsentials/maybe';
import { maybeToResult, Result, resultToMaybe } from 'tsentials/result';

const found = maybeToResult(Maybe.from<string>(null), Err.notFound('User.NotFound', 'User not found'));
console.log(Result.firstError(found).code); // User.NotFound
console.log(Maybe.getOrUndefined(resultToMaybe(Result.success(42)))); // 42
console.log(Maybe.isNone(resultToMaybe(Result.ok()))); // true

const revived = Result.fromJSON<number>(JSON.parse('{"ok":true,"value":3}'));
console.log(Result.equals(revived, Result.success(3))); // true
console.log(Result.firstError(Result.fromJSON(JSON.parse('{"value":3}'))).code); // Result.InvalidJson
```

## API reference

### Result: create and inspect

| Function | Notes |
|----------|-------|
| `success(value)`, `ok()`, `failure(...errors)`, `failureFrom(errors)` | `fromValue` and `fromError` are aliases |
| `successIf(cond, value, err)` | Conditional creation |
| `try(fn, onError?)`, `tryAsync(fn, onError?, { signal }?)` | Thrown value → failure; `fn` gets the signal |
| `fromJSON<T>(json)` | Accepts `{ ok, value }` / `{ ok: false, errors }` and also `{ isSuccess, isFailure, value, errors }` with keys in any case. A bad shape is a Validation failure `Result.InvalidJson` (`AppError.InvalidJson` per bad error entry). `value` is not validated |
| `isSuccess(r)`, `isFailure(r)` | Type guards |
| `firstError(r)`, `lastError(r)` | On a success they return a synthetic `Unexpected` error (`Result.NoFirstError` / `Result.NoLastError`) |
| `equals(a, b, eq?)` | Values with `eq` (default `===`); errors in order with `Err.equals`; success never equals failure |

### Result: sync pipeline

| Function | Notes |
|----------|-------|
| `then(r, fn)` | Bind: `fn` returns a `Result<U>` |
| `map(r, fn)` | Transform the value |
| `ensure(r, pred, err)` | Guard. `err` may be `(value) => AppError`, called only when the guard fails |
| `thenEnsure(r, check)` | `check` returns a `Result`; keeps the original value, returns the check's errors on failure |
| `ensureNotNull(r, err)` | Fails on `null`/`undefined`, narrows the type |
| `tap`, `tapError`, `tapErrorFirst` | Side effects |
| `bindIf(r, cond, fn)` | `cond: boolean \| (value) => boolean` |
| `mapError(r, fn)`, `mapEachError(r, fn)` | Transform the error array, or each error in order |
| `tryCatch(r, fn, err?)` | Apply a throwing `fn` to the value |
| `match` | Exit with a value |
| `always(r, fn)` | Returns `fn(result)` |

### Result: recover and extract

| Function | Notes |
|----------|-------|
| `compensate(r, fn)` | `fn` gets all errors and returns a new `Result` |
| `recover(r, match, fn)` | `match` is an `ErrorType` or a predicate. Scans ALL errors; the first match goes to `fn` |
| `else(r, fallback)` | `fallback: T \| (errors) => T`, returns a success |
| `unwrap(r)` | Value, or throws `ResultUnwrapError` (a `DomainError` carrying the errors) |
| `unwrapOr(r, default)`, `unwrapOrElse(r, fn)` | Value or fallback |
| `unwrapOrThrow(r, messageOrError?)` | A string becomes the `ResultUnwrapError` message; an `Error` is thrown as is |
| `deconstruct(r)` | `[ok, value, errors]`; `null` for the missing parts |

### Result: combine

| Function | Notes |
|----------|-------|
| `and(results)` | All succeed → `Result<T[]>`; collects ALL errors, also for void results |
| `firstFailureOrSuccesses(results)` | Like `and`, but stops at the first failure |
| `or(results)` | First success, else all errors. `or([])` is Validation failure `Result.Or.Empty` |
| `combine(r1, r2, ...)` | Different types → `Result<[T1, T2, ...]>`; collects ALL errors |
| `traverse(items, fn)` | `fn` returns a `Result`; collects ALL errors |
| `partition(results)` | `{ ok: T[], err: AppError[] }`, never fails |
| `flatten(r)`, `ap(fab, fa)` | Nested result; applicative apply |
| `traverseAsync(items, fn, { concurrency?, signal? })` | Sequential by default; results keep item order. If `fn` throws, no new items start and the call rejects. `concurrency` must be an integer ≥ 1 or `Infinity`, else `RangeError` |
| `sequenceAsync(promises, { signal? })`, `sequence` | Awaits every promise in order; collects ALL errors; rethrows the first rejection after all settle |

### Result: async variants

`thenAsync`, `mapAsync`, `ensureAsync`, `thenEnsureAsync`, `tapAsync`, `tapErrorAsync`, `mapErrorAsync`, `mapEachErrorAsync`, `compensateAsync`, `recoverAsync`, `bindIfAsync`, `alwaysAsync`, `tryCatchAsync`. Each takes a sync `Result` and an async callback and returns a `Promise<Result>` (`alwaysAsync` returns `Promise<U>`).

### ResultChain

Entry: `chain(result)` or `ResultChain.of(result)`. `ResultChain.fromPromise(promise)` returns `Promise<ResultChain<T>>`.

| Kind | Methods |
|------|---------|
| Sync, return `ResultChain` | `bind`, `map`, `ensure`, `thenEnsure`, `tap`, `tapError`, `mapError`, `mapEachError`, `else`, `compensate`, `recover` (all errors), `bindIf` |
| Exit | `match`, `always`, `unwrap()` (the `Result`), `unwrapOr`, `unwrapOrElse`, `unwrapOrThrow` |
| Async, return `ResultAsync` | `toAsync`, `thenAsync`, `mapAsync`, `ensureAsync`, `thenEnsureAsync`, `tapAsync`, `tapErrorAsync`, `mapErrorAsync`, `mapEachErrorAsync`, `compensateAsync`, `recoverAsync`, `bindIfAsync`, `elseAsync` |
| Async exit, return `Promise<U>` | `matchAsync`, `alwaysAsync` |

### ResultAsync

| Kind | Members |
|------|---------|
| Factories | `fromAsync(promise)`, `ResultAsync.from(promise)`, `success`, `ok`, `failure`, `fromResult(result)`, `try(fn, onError?, { signal }?)`, `fromThrowable(fn, onError?)` (reusable wrapper) |
| Steps, return `ResultAsync` | `andThen`, `map`, `ensure`, `thenEnsure`, `ensureNotNull`, `tap`, `tapError`, `mapError`, `mapEachError`, `compensate`, `recover` (all errors), `else`, `bindIf` |
| Exit, return a `Promise` | `match`, `always`, `unwrap`, `unwrapOr`, `unwrapOrElse`, `unwrapOrThrow`, `toResult()` (`Promise<Result<T>>`), or `await` it |
| Static | `sequence(items, { signal }?)` → `ResultAsync<T[]>`, `partition(items, { signal }?)` → `Promise<{ ok, err }>`, `combine(...items)` → tuple |

### Serializer

`jsonResultSerializer` turns a `Result` into JSON text and back (`ResultSerializer` is its interface). `deserialize` returns `undefined` when the text is not a serialized result, and revives errors the way `Err.fromJSON` reads them. It is exported from `tsentials/result`; `tsentials/mediator` re-exports it.

### Deprecated

These still work and are removed in 5.0. Do not use them in new code. The same names on `ResultChain` and `ResultAsync` are deprecated too.

| Deprecated | Use instead |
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

- Bind has three names. `Result.then(r, fn)` (static), `ResultChain.bind(fn)`, `ResultAsync.andThen(fn)`. Never call `.then()` on a chain or a `ResultAsync` to bind.
- Errors use `error.description`, not `.message`. With `noUncheckedIndexedAccess`, read `errors[0]?.code`.
- `Result.try` exists. `Result.trySync` does not.
- `ResultChain` has no `.toResult()` and no `.getOrElse()`. `ResultAsync` has no `.getOrElse()`; use `.unwrapOr()` or `.unwrapOrElse()`.
- `fromAsync(Result.success(1))` is a type error. Use `ResultAsync.fromResult(...)`.
- `else(fallback)` calls a function-typed `fallback` with the errors. To fall back to a function value, wrap it: `Result.else(r, () => fn)`.
- `Result.and` collects every error, also for void results. Use `firstFailureOrSuccesses` to stop at the first failure.
- `recover` scans all errors on `Result`, `ResultChain` and `ResultAsync`. To act on the first error only, use `compensate` and check `Result.firstError(r)`.
- The sync `tap`, `tapError` and `tapErrorFirst` (and the deprecated `tapIf`, `tapErrorIf` and `switch*`) do not await `fn`. A returned promise is dropped, and its rejection surfaces as an unhandled `TypeError` that names the method, with the original error as `cause`. Use `tapAsync`, a `ResultAsync` chain, or `await Result.match(...)`.
- `resultToMaybe` turns a `null`/`undefined` success, including `Result.ok()`, into None.

## Related skills

- `tsentials-errors`: `AppError`, `Err` factories, `ErrorType`, `DomainError`.
- `tsentials-maybe`: optional values; `Maybe.toResult`.
- `tsentials-http`: `fetchResult` returns `Result`; HTTP status to `ErrorType` mapping.
- `tsentials-rules` and `tsentials-validation`: rules and validators that return `Result`.
- `tsentials-these`: partial success (value and errors together).
