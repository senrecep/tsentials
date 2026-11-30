# Migration guide: APIs deprecated in 5.x, removed in 6.0

tsentials 6.0 is not released yet. This guide lists the APIs that 5.x deprecates and that 6.0 will remove. On 5.x your editor shows them with a strike-through, and the JSDoc names the replacement. Move off them on 5.x, then upgrade.

Each "before" block shows the old call, which will not compile on 6.0. Each "after" block is runnable code that uses an API that stays in 6.0.

## Contents

- [result: ResultChain and chain](#result-resultchain-and-chain)
- [result: Result.sequence](#result-resultsequence)
- [result: firstError and lastError on a success](#result-firsterror-and-lasterror-on-a-success)
- [rules: andTyped and andTypedAsync](#rules-andtyped-and-andtypedasync)
- [resilience: maxAttempts](#resilience-maxattempts)
- [result: fromValue, fromError and failureFrom](#result-fromvalue-fromerror-and-failurefrom)
- [result: tapErrorFirst](#result-taperrorfirst)
- [result: tryCatch and tryCatchAsync](#result-trycatch-and-trycatchasync)
- [result: ResultAsync.fromResult](#result-resultasyncfromresult)
- [result: maybeToResult](#result-maybetoresult)
- [result: observe](#result-observe)
- [resilience: exponentialBackoff](#resilience-exponentialbackoff)
- [root: EqType, OrdType, TreeType and NonEmptyArrayType](#root-eqtype-ordtype-treetype-and-nonemptyarraytype)
- [result: ok and err of partition](#result-ok-and-err-of-partition)
- [resilience: useJitter](#resilience-usejitter)

## result: ResultChain and chain

Why: `ResultChain` is a second way to write what the `Result.*` functions and `ResultAsync` already do. Every `ResultChain` method calls a `Result.*` function, and every async method returns a `ResultAsync`.

The trade-off: the fluent, dotted form is now `ResultAsync` only, and it is async. Sync code calls the `Result.*` functions one step at a time, or passes the result through `pipe` from `tsentials/function`. To use the fluent form on a plain `Result`, lift it with `ResultAsync.from(r)` and `await` the end of the pipeline.

### Method table

| `ResultChain` | Sync replacement | Async replacement (`ra = ResultAsync.from(r)`) |
|---------------|------------------|-------------------------------------------------------|
| `chain(r)`, `ResultChain.of(r)` | use `r` itself | `ResultAsync.from(r)` |
| `ResultChain.fromPromise(p)` | `await p` | `fromAsync(p)` |
| `.unwrap()` | use `r` itself | `await ra` or `ra.toResult()` |
| `.bind(fn)` | `Result.then(r, fn)` | `ra.andThen(fn)` |
| `.map`, `.ensure`, `.thenEnsure`, `.tap`, `.tapError`, `.mapError`, `.mapEachError`, `.else`, `.compensate`, `.bindIf`, `.recover` | `Result.<same name>(r, ...)` | `ra.<same name>(...)` |
| `.match`, `.always` | `Result.match(r, ...)`, `Result.always(r, fn)` | `await ra.match(...)`, `await ra.always(fn)` |
| `.unwrapOr`, `.unwrapOrElse` | `Result.<same name>(r, ...)` | `await ra.<same name>(...)` |
| `.unwrapOrThrow(messageOrError)` | `Result.unwrapOrThrow(r, messageOrError)` | `await ra.unwrapOrThrow(messageOrError)` |
| `.toAsync()` | | `ResultAsync.from(r)` |
| `.thenAsync(fn)` | `await Result.thenAsync(r, fn)` | `ra.andThen(fn)` |
| `.mapAsync`, `.ensureAsync`, `.thenEnsureAsync`, `.tapAsync`, `.tapErrorAsync`, `.compensateAsync`, `.mapErrorAsync`, `.mapEachErrorAsync`, `.bindIfAsync`, `.recoverAsync`, `.alwaysAsync` | `await Result.<same name>(r, ...)` | `ra.<name without Async>(...)` |
| `.elseAsync(fallback)` | | `ra.else(fallback)` |
| `.matchAsync(onOk, onErr)` | `await Result.match(r, onOk, onErr)` | `await ra.match(onOk, onErr)` |

`ResultAsync` methods accept sync and async callbacks, so one name covers both forms.

Watch `unwrap`. `chain(r).unwrap()` gives back the `Result<T>`. `ResultAsync.unwrap()` resolves to the value `T` and throws on a failure. To get the `Result<T>` out of a `ResultAsync`, `await` it or call `.toResult()`.

### `chain`, `ResultChain.of`, `unwrap`: sync pipeline

```ts ignore
const r = chain(Result.success(5))
  .bind((n) => Result.success(n * 2))
  .ensure((n) => n > 5, Err.validation('Value.TooSmall', 'Too small'))
  .map((n) => `value: ${n}`)
  .unwrap();
```

Step by step:

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const doubled = Result.then(Result.success(5), (n) => Result.success(n * 2));
const checked = Result.ensure(doubled, (n) => n > 5, Err.validation('Value.TooSmall', 'Too small'));
const r = Result.map(checked, (n) => `value: ${n}`);

assert.deepEqual(r, { ok: true, value: 'value: 10' });
```

Through `pipe`:

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { pipe } from 'tsentials/function';
import { Result } from 'tsentials/result';

const r = pipe(
  Result.success(5),
  (x) => Result.then(x, (n) => Result.success(n * 2)),
  (x) => Result.ensure(x, (n) => n > 5, Err.validation('Value.TooSmall', 'Too small')),
  (x) => Result.map(x, (n) => `value: ${n}`),
);

assert.deepEqual(r, { ok: true, value: 'value: 10' });
```

Fluent, with `ResultAsync`:

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { Result, ResultAsync } from 'tsentials/result';

const r = await ResultAsync.from(Result.success(5))
  .andThen((n) => Result.success(n * 2))
  .ensure((n) => n > 5, Err.validation('Value.TooSmall', 'Too small'))
  .map((n) => `value: ${n}`);

assert.deepEqual(r, { ok: true, value: 'value: 10' });
```

### `thenEnsure`, `tap`, `tapError`, `mapError`, `mapEachError`

```ts ignore
const r = chain(result)
  .thenEnsure((n) => Result.successIf(n > 0, n, Err.validation('N.Negative', 'Negative')))
  .tap((n) => log.push(`ok ${n}`))
  .tapError((errors) => log.push(`failed ${errors.length}`))
  .mapError((errors) => [Err.failure('Wrapped', 'Wrapped'), ...errors])
  .mapEachError((e) => Err.with(e, { description: e.description.toUpperCase() }))
  .unwrap();
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const log: string[] = [];
const result = Result.success(-1);

let r = Result.thenEnsure(result, (n) => Result.successIf(n > 0, n, Err.validation('N.Negative', 'Negative')));
r = Result.tap(r, (n) => log.push(`ok ${n}`));
r = Result.tapError(r, (errors) => log.push(`failed ${errors.length}`));
r = Result.mapError(r, (errors) => [Err.failure('Wrapped', 'Wrapped'), ...errors]);
r = Result.mapEachError(r, (e) => Err.with(e, { description: e.description.toUpperCase() }));

assert.deepEqual(log, ['failed 1']);
assert.deepEqual(Result.isFailure(r) && r.errors.map((e) => e.description), ['WRAPPED', 'NEGATIVE']);
```

### `else`, `compensate`, `bindIf`, `recover`

```ts ignore
const a = chain(failed).else(0).unwrap();
const b = chain(failed).else((errors) => errors.length).unwrap();
const c = chain(failed).compensate(() => Result.success(1)).unwrap();
const d = chain(Result.success(2)).bindIf((n) => n > 1, (n) => Result.success(n * 10)).unwrap();
const e = chain(failed).recover(ErrorType.NotFound, () => Result.success(7)).unwrap();
```

```ts
import assert from 'node:assert/strict';
import { Err, ErrorType } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const failed = Result.failure<number>(Err.notFound('Item.NotFound', 'No item'));

assert.deepEqual(Result.else(failed, 0), { ok: true, value: 0 });
assert.deepEqual(Result.else(failed, (errors) => errors.length), { ok: true, value: 1 });
assert.deepEqual(Result.compensate(failed, () => Result.success(1)), { ok: true, value: 1 });
assert.deepEqual(
  Result.bindIf(Result.success(2), (n) => n > 1, (n) => Result.success(n * 10)),
  { ok: true, value: 20 },
);
// recover takes an ErrorType or a predicate, like on ResultChain
assert.deepEqual(Result.recover(failed, ErrorType.NotFound, () => Result.success(7)), { ok: true, value: 7 });
assert.deepEqual(
  Result.recover(failed, (e) => e.code === 'Item.NotFound', () => Result.success(8)),
  { ok: true, value: 8 },
);
```

### `match`, `always`, `unwrapOr`, `unwrapOrElse`, `unwrapOrThrow`

```ts ignore
const text = chain(result).match((n) => `ok ${n}`, (errors) => errors[0].code);
const count = chain(result).always((r) => (r.ok ? 1 : 0));
const a = chain(result).unwrapOr(0);
const b = chain(result).unwrapOrElse((errors) => errors.length);
const c = chain(result).unwrapOrThrow('Config must load');
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const result = Result.failure<number>(Err.notFound('Config.Missing', 'No config'));

assert.equal(Result.match(result, (n) => `ok ${n}`, (errors) => errors[0]?.code), 'Config.Missing');
assert.equal(Result.always(result, (r) => (r.ok ? 1 : 0)), 0);
assert.equal(Result.unwrapOr(result, 0), 0);
assert.equal(Result.unwrapOrElse(result, (errors) => errors.length), 1);
assert.throws(() => Result.unwrapOrThrow(result, 'Config must load'), /Config must load/);
```

### `toAsync`, `fromPromise` and the `*Async` methods

```ts ignore
const a = await chain(Result.success(2)).toAsync().map((n) => n + 1);
const b = await chain(Result.success(2)).thenAsync(async (n) => Result.success(n + 1)).map((n) => n * 2);
const c = await chain(Result.success(2)).mapAsync(async (n) => n + 1).ensureAsync(async (n) => n > 0, err);
const d = await (await ResultChain.fromPromise(load())).map((n) => n + 1).unwrap();
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { fromAsync, Result, ResultAsync } from 'tsentials/result';

const err = Err.validation('N.Negative', 'Negative');
const load = async () => Result.success(2);

const a = await ResultAsync.from(Result.success(2)).map((n) => n + 1);
const b = await ResultAsync.from(Result.success(2))
  .andThen(async (n) => Result.success(n + 1))
  .map((n) => n * 2);
const c = await ResultAsync.from(Result.success(2))
  .map(async (n) => n + 1)
  .ensure(async (n) => n > 0, err);
const d = await fromAsync(load()).map((n) => n + 1);

assert.deepEqual([a, b, c, d], [
  { ok: true, value: 3 },
  { ok: true, value: 6 },
  { ok: true, value: 3 },
  { ok: true, value: 3 },
]);

// One async step on a plain Result: the Result.*Async function
const e = await Result.mapAsync(Result.success(2), async (n) => n + 1);
assert.deepEqual(e, { ok: true, value: 3 });
```

The other `*Async` methods follow the same rule: `thenEnsureAsync`, `tapAsync`, `tapErrorAsync`, `compensateAsync`, `mapErrorAsync`, `mapEachErrorAsync`, `bindIfAsync`, `recoverAsync` and `alwaysAsync` become the `ResultAsync` method without the `Async` suffix, or `await Result.<same name>(r, ...)`.

### `elseAsync`, `matchAsync`

No `Result.*` function has these names. Use `ResultAsync`, or `await` a sync call whose callbacks are async.

```ts ignore
const a = await chain(failed).elseAsync(async (errors) => errors.length).unwrap();
const b = await chain(failed).matchAsync(async (n) => `ok ${n}`, async (errors) => errors[0].code);
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { Result, ResultAsync } from 'tsentials/result';

const failed = Result.failure<number>(Err.notFound('Item.NotFound', 'No item'));

const a = await ResultAsync.from(failed).else(async (errors) => errors.length);
assert.deepEqual(a, { ok: true, value: 1 });

const b = await ResultAsync.from(failed).match(
  async (n) => `ok ${n}`,
  async (errors) => errors[0]?.code,
);
assert.equal(b, 'Item.NotFound');

// Same result without ResultAsync: match returns the callback's promise
const c = await Result.match(failed, async (n) => `ok ${n}`, async (errors) => errors[0]?.code);
assert.equal(c, 'Item.NotFound');
```

## result: Result.sequence

Why: `Result.sequence` takes promises and returns a promise, while `TypedResult.sequence` and `Maybe.sequence` take plain values and return at once. `Result.sequenceAsync` does the same work under a name that says it is async.

In 6.0, `Result.sequence` comes back as a sync function: it takes `Result<T>[]` and returns `Result<T[]>`, like `Result.and`. Code that still passes promises to it will not compile.

```ts ignore
const users = await Result.sequence([loadUser(1), loadUser(2)], { signal });
```

```ts
import assert from 'node:assert/strict';
import { Result } from 'tsentials/result';

const loadUser = async (id: number) => Result.success({ id });

const users = await Result.sequenceAsync([loadUser(1), loadUser(2)]);

assert.deepEqual(users, { ok: true, value: [{ id: 1 }, { id: 2 }] });
```

## result: firstError and lastError on a success

Why: on a success, `Result.firstError` and `Result.lastError` return a made-up Unexpected error (`Result.NoFirstError`, `Result.NoLastError`). That error looks like a real failure.

`firstError` and `lastError` stay in 6.0. Called on a failure (after `if (!r.ok)` or `Result.isFailure(r)`), they return `AppError` in 5.x and in 6.0. Called on a plain `Result<T>`, 6.0 returns `AppError | undefined`, and `undefined` on a success. Narrow first, or read the error with `?.`. Both forms compile on 5.x and on 6.0.

```ts ignore
const code = Result.firstError(result).code;   // a string even on a success: 'Result.NoFirstError'
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const result: Result<number> = Result.failure(Err.notFound('Item.NotFound', 'No item'));

// Narrow first: AppError, in 5.x and 6.0
if (!result.ok) assert.equal(Result.firstError(result).code, 'Item.NotFound');

// Or read with ?.: on 6.0 a success gives undefined
assert.equal(Result.firstError(result)?.code, 'Item.NotFound');
assert.equal(Result.lastError(result)?.code, 'Item.NotFound');
```

## rules: andTyped and andTypedAsync

Why: `RuleEngine.and` stops at the first failure and `andAll` collects every error, but `andTyped` collects every error. The new name `andAllTyped` matches `andAll`. The behaviour is the same: every rule runs, all errors are collected, and on success the value is the FIRST rule's value. `linearTyped` stays; it stops at the first failure and keeps the LAST rule's value.

`andTyped` and `andTypedAsync` are removed in 6.0. They do not come back with a new meaning.

```ts ignore
const rule = RuleEngine.andTyped(toAge, checkAdult);
const asyncRule = RuleEngine.andTypedAsync(toAge, checkAdult);
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';
import { RuleEngine } from 'tsentials/rules';

type Person = { age: number };
const toAge = (p: Person) => Result.success(p.age);
const checkAdult = (p: Person) =>
  Result.successIf(p.age >= 18, p.age, Err.validation('Age.TooYoung', 'Too young'));

const rule = RuleEngine.andAllTyped(toAge, checkAdult);
const asyncRule = RuleEngine.andAllTypedAsync(toAge, checkAdult);

assert.deepEqual(rule({ age: 30 }), { ok: true, value: 30 });
assert.equal((await asyncRule({ age: 10 })).ok, false);
```

## resilience: maxAttempts

Why: in `withRetry` and `retryIfFailed`, `maxAttempts` counts retries, so the action runs `maxAttempts + 1` times. In the outbox processor, `maxAttempts` counts every run. `maxRetries` names what the resilience option counts. The value means the same, so only the name changes.

Setting both `maxRetries` and `maxAttempts` throws a `TypeError` (`retryIfFailed` rejects with it). The outbox `maxAttempts` option does not change.

```ts ignore
const policy = ResiliencePolicy.create<number>().withRetry({ maxAttempts: 2, delay: 10 });
const result = await retryIfFailed(load, { maxAttempts: 2, delay: 10 });
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { ResiliencePolicy, retryIfFailed } from 'tsentials/resilience';
import { Result } from 'tsentials/result';

let runs = 0;
const load = async () => {
  runs++;
  return Result.failure<number>(Err.unexpected('Load.Failed', 'Load failed'));
};

const policy = ResiliencePolicy.create<number>().withRetry({ maxRetries: 2, delay: 10 });
await policy.execute(load);
assert.equal(runs, 3); // the first run and 2 retries

runs = 0;
await retryIfFailed(load, { maxRetries: 2, delay: 10 });
assert.equal(runs, 3);
```

## result: fromValue, fromError and failureFrom

Why: each is a second name for a factory. `Result.failure` now takes one array as well as separate errors, so it covers `failureFrom`. Like `failureFrom`, it throws on an empty array.

```ts ignore
const a = Result.fromValue(5);
const b = Result.fromError<number>(notFound);
const c = Result.failureFrom<number>(validation.errors);
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const notFound = Err.notFound('Item.NotFound', 'No item');
const errors = [Err.validation('name.NotEmpty', 'Name is required'), notFound];

const a = Result.success(5);
const b = Result.failure<number>(notFound);
const c = Result.failure<number>(errors);

assert.deepEqual(a, { ok: true, value: 5 });
assert.deepEqual(b, { ok: false, errors: [notFound] });
assert.deepEqual(c, Result.failure(errors[0]!, notFound));
assert.throws(() => Result.failure([]), /at least one error/);
```

## result: tapErrorFirst

Why: `tapError` gets every error. Take the first one from the array.

```ts ignore
const r = Result.tapErrorFirst(result, (first) => log.push(first.code));
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const log: string[] = [];
const result = Result.failure<number>(Err.notFound('A', 'a'), Err.notFound('B', 'b'));

const r = Result.tapError(result, ([first]) => {
  if (first) log.push(first.code);
});

assert.equal(r, result);
assert.deepEqual(log, ['A']);
```

## result: tryCatch and tryCatchAsync

Why: they are `then` plus `try`. `Result.try` now takes a fixed `AppError` as well as a function of the thrown value. A thrown `DomainError` still keeps its own errors.

`Result.tryAsync` keeps its two forms: a function `(thrown) => AppError`, or `{ signal }`. Wrap a fixed error in a function: `() => error`.

```ts ignore
const parsed = Result.tryCatch(raw, (text) => JSON.parse(text), Err.validation('Json.Invalid', 'Bad JSON'));
const loaded = await Result.tryCatchAsync(id, (n) => load(n), Err.unexpected('Load.Failed', 'Load failed'));
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const invalid = Err.validation('Json.Invalid', 'Bad JSON');
const failed = Err.unexpected('Load.Failed', 'Load failed');
const raw = Result.success('{bad');
const id = Result.success(7);
const load = async (n: number): Promise<number> => {
  throw new Error(`cannot load ${n}`);
};

const parsed = Result.then(raw, (text) => Result.try(() => JSON.parse(text) as unknown, invalid));
const loaded = await Result.thenAsync(id, (n) => Result.tryAsync(() => load(n), () => failed));

assert.deepEqual(parsed, { ok: false, errors: [invalid] });
assert.deepEqual(loaded, { ok: false, errors: [failed] });
```

## result: ResultAsync.fromResult

Why: `ResultAsync.from` now takes a plain `Result` as well as a promise of one.

```ts ignore
const r = await ResultAsync.fromResult(Result.success(2)).map((n) => n * 2);
```

```ts
import assert from 'node:assert/strict';
import { Result, ResultAsync } from 'tsentials/result';

const r = await ResultAsync.from(Result.success(2)).map((n) => n * 2);
const p = await ResultAsync.from(Promise.resolve(Result.success(3))).map((n) => n * 2);

assert.deepEqual([r, p], [
  { ok: true, value: 4 },
  { ok: true, value: 6 },
]);
```

## result: maybeToResult

Why: it is a second name for `Maybe.toResult`. `resultToMaybe` stays.

```ts ignore
const r = maybeToResult(Maybe.from(user), Err.notFound('User.NotFound', 'No user'));
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { Maybe } from 'tsentials/maybe';

const user: string | null = null;
const r = Maybe.toResult(Maybe.from(user), Err.notFound('User.NotFound', 'No user'));

assert.equal(r.ok, false);
```

## result: observe

Why: `observe` is an internal helper that `tsentials/result` exported by mistake. 6.0 removes the export with no replacement. Attach a rejection handler yourself.

```ts ignore
observe(promise);
```

```ts
import assert from 'node:assert/strict';

const promise = Promise.reject(new Error('ignored'));
promise.then(undefined, () => {}); // marks the rejection as handled

await assert.rejects(promise, /ignored/);
```

## resilience: exponentialBackoff

Why: `backoff` names every strategy (`'constant'`, `'linear'`, `'exponential'`); the boolean covers two of them. `exponentialBackoff: true` is `backoff: 'exponential'` (the default), and `false` is `backoff: 'constant'`.

```ts ignore
const policy = ResiliencePolicy.create<number>().withRetry({ maxRetries: 2, delay: 10, exponentialBackoff: false });
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { ResiliencePolicy } from 'tsentials/resilience';
import { Result } from 'tsentials/result';

let runs = 0;
const policy = ResiliencePolicy.create<number>().withRetry({ maxRetries: 2, delay: 10, backoff: 'constant' });
const r = await policy.execute(async () => {
  runs++;
  return Result.failure<number>(Err.unexpected('Load.Failed', 'Load failed'));
});

assert.equal(r.ok, false);
assert.equal(runs, 3);
```

## root: EqType, OrdType, TreeType and NonEmptyArrayType

Why: the root `tsentials` entry exports `Eq`, `Ord`, `Tree` and `NonEmptyArray` as a type and a value under one name. The `...Type` aliases repeat them.

```ts ignore
import type { EqType, NonEmptyArrayType, OrdType, TreeType } from 'tsentials';
```

```ts
import assert from 'node:assert/strict';
import { Eq, type NonEmptyArray, Ord, Tree } from 'tsentials';

const byLength: Eq<string> = { equals: (a, b) => a.length === b.length };
const numbers: Ord<number> = Ord.number;
const tree: Tree<number> = Tree.leaf(1);
const items: NonEmptyArray<number> = [1, 2];

assert.equal(byLength.equals('ab', 'cd'), true);
assert.equal(numbers.compare(1, 2), -1);
assert.equal(tree.value, 1);
assert.equal(Eq.strict.equals(items[0], 1), true);
```

## result: ok and err of partition

Why: `TypedResult.partition` and `Maybe.partition` name the success values `values`. `Result.partition` and `ResultAsync.partition` now return `values` and `errors` too. `ok` and `err` are the same arrays under the old names. In 5.x only `ok` and `err` are enumerable, so deep equality and `JSON.stringify` give the 5.1 output; 6.0 keeps only `values` and `errors`.

```ts ignore
const { ok, err } = Result.partition(results);
const { ok: loaded, err: failed } = await ResultAsync.partition(pending);
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { Result, ResultAsync } from 'tsentials/result';

const notFound = Err.notFound('Item.NotFound', 'No item');
const results = [Result.success(1), Result.failure<number>(notFound)];
const pending = [Promise.resolve(Result.success(2))];

const { values, errors } = Result.partition(results);
const { values: loaded, errors: failed } = await ResultAsync.partition(pending);

assert.deepEqual(values, [1]);
assert.deepEqual(errors, [notFound]);
assert.deepEqual(loaded, [2]);
assert.deepEqual(failed, []);
```

## resilience: useJitter

Why: the outbox processor already calls this option `jitter`; retry now uses the same name. Setting both `jitter` and `useJitter` throws a `TypeError`.

```ts ignore
const policy = ResiliencePolicy.create<number>().withRetry({ maxRetries: 2, delay: 10, useJitter: true });
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { ResiliencePolicy } from 'tsentials/resilience';
import { Result } from 'tsentials/result';

let runs = 0;
const policy = ResiliencePolicy.create<number>().withRetry({ maxRetries: 2, delay: 10, jitter: true });
const r = await policy.execute(async () => {
  runs++;
  return Result.failure<number>(Err.unexpected('Load.Failed', 'Load failed'));
});

assert.equal(r.ok, false);
assert.equal(runs, 3);
```
