---
name: tsentials-maybe
description: Use when a value may be absent and absence is not an error. Covers Maybe<T> (hasValue discriminant, a Some never holds null/undefined), creation with from/some/none/fromTry/fromTryAsync, map/bind/filter chaining, match and getOrDefault/getOrElse/getOrThrow extraction, or/orElse fallbacks, equality, sequence/traverse/partition, toResult, the Maybe.*Async functions, the collection helpers tryFirst/tryLast/tryFind/choose/asMaybe, and the functions removed in 5.0 with their replacements.
---

# tsentials/maybe

`Maybe<T>` is `{ hasValue: true; value: NonNullable<T> } | { hasValue: false }`. The discriminant is `hasValue`; there is no `kind` field. All functions live on the `Maybe` namespace and take the Maybe first.

## When to use

- A lookup, an optional field or a parse can produce nothing, and the caller only needs to know whether a value exists.
- You want to chain transformations over an optional value without `null` checks.

Use `tsentials-result` when the caller needs to know why the value is missing.

## Maybe or T | undefined?

Use `T | undefined` with `?.` and `??` for a local optional value that you read once. Use `Maybe<T>` when you chain steps (`map`, `bind`, `filter`), turn absence into an error with `Maybe.toResult`, or work with lists of optional values (`choose`, `tryFirst`). `Maybe.from(value)` and `Maybe.getOrUndefined(m)` convert between the two.

## Import

```sh
npm install tsentials
```

```ts ignore
import { Maybe, tryFirst, tryLast, tryFind, choose, asMaybe } from 'tsentials/maybe';
```

## Create and inspect

```ts
import { Maybe } from 'tsentials/maybe';

const nickname: string | null = null;
console.log(Maybe.isNone(Maybe.from(nickname))); // true
console.log(Maybe.getOrUndefined(Maybe.some('Ada'))); // Ada
console.log(Maybe.isNone(Maybe.some(null))); // true
console.log(Maybe.isNone(Maybe.fromTry(() => JSON.parse('{bad')))); // true

const count = Maybe.some(5);
if (Maybe.isSome(count)) console.log(count.value + 1); // 6
```

## Transform, extract and fall back

```ts
import { Maybe } from 'tsentials/maybe';

type User = { name: string; email?: string; address?: { city: string } };
const user: User = { name: 'Ada', email: ' ADA@EXAMPLE.COM ' };

const email = Maybe.map(Maybe.from(user.email), (e) => e.trim().toLowerCase());
const city = Maybe.bind(Maybe.some(user), (u) => Maybe.from(u.address?.city));

console.log(Maybe.getOrDefault(email, 'none')); // ada@example.com
console.log(Maybe.getOrElse(city, () => 'unknown city')); // unknown city
console.log(Maybe.getOrUndefined(city)); // undefined
console.log(Maybe.deconstruct(email)); // [ true, 'ada@example.com' ]
console.log(Maybe.match(Maybe.filter(email, (e) => e.endsWith('.org')), (e) => e, () => 'not .org')); // not .org
console.log(Maybe.getOrUndefined(Maybe.map(Maybe.some('ada'), (s) => (s.length < 5 ? s.toUpperCase() : s)))); // ADA
console.log(Maybe.getOrUndefined(Maybe.or(city, Maybe.some('Paris')))); // Paris
console.log(Maybe.getOrUndefined(Maybe.orElse(city, () => Maybe.some('Rome')))); // Rome

try {
  Maybe.getOrThrow(city, () => new RangeError('No city'));
} catch (e) {
  console.log((e as Error).name); // RangeError
}
```

## Compare, collect and convert to Result

```ts
import { Maybe } from 'tsentials/maybe';
import { Result } from 'tsentials/result';

console.log(Maybe.equals(Maybe.some(1), Maybe.some(1))); // true
console.log(Maybe.equals(Maybe.none<number>(), Maybe.from<number>(null))); // true

console.log(Maybe.isNone(Maybe.sequence([Maybe.some(1), Maybe.none<number>()]))); // true
console.log(Maybe.getOrDefault(Maybe.traverse(['1', '2'], (s) => Maybe.from(Number(s))), [])); // [ 1, 2 ]
console.log(Maybe.partition([Maybe.some(1), Maybe.none<number>(), Maybe.some(3)])); // { values: [ 1, 3 ], noneCount: 1 }

const missing = Maybe.toResult(Maybe.none<number>());
console.log(Result.firstError(missing)?.code, Result.firstError(missing)?.type); // Maybe.Result NotFound
```

## Collection helpers

```ts
import { asMaybe, choose, Maybe, tryFind, tryFirst, tryLast } from 'tsentials/maybe';

const users = [
  { name: 'Ada', role: 'admin', email: 'ada@example.com' as string | null },
  { name: 'Bob', role: 'user', email: null },
];

console.log(Maybe.getOrUndefined(Maybe.map(tryFirst(users, (u) => u.role === 'admin'), (u) => u.name))); // Ada
console.log(Maybe.getOrUndefined(Maybe.map(tryLast(users), (u) => u.name))); // Bob
console.log(Maybe.isNone(tryFind(new Map([['a', 1]]), 'b'))); // true
console.log(Maybe.getOrUndefined(tryFind({ port: 8080 }, 'port'))); // 8080
console.log(choose(users, (u) => Maybe.from(u.email))); // [ 'ada@example.com' ]
console.log(choose([Maybe.some(1), Maybe.none<number>(), Maybe.some(3)])); // [ 1, 3 ]
console.log(Maybe.isNone(tryFirst([null, 2]))); // true
console.log(Maybe.isNone(asMaybe(undefined))); // true
```

## Async

`Maybe.mapAsync`, `bindAsync`, `filterAsync`, `tapAsync`, `matchAsync` and `orAsync` take a plain Maybe and an async callback and return a promise. Await each step.

`Maybe.fromTryAsync(fn, { signal })` turns `null`/`undefined` or a rejection into None. `fn` receives the signal. The caller's abort rejects with `signal.reason` instead.

```ts
import { Err } from 'tsentials/errors';
import { Maybe } from 'tsentials/maybe';
import { Result } from 'tsentials/result';

type User = { id: number; name: string; active: boolean };
const db = new Map<number, User>([[1, { id: 1, name: 'Ada', active: true }]]);
const find = async (id: number): Promise<User | undefined> => db.get(id);

const active = Maybe.filter(await Maybe.fromTryAsync(() => find(1)), (u) => u.active);
console.log(Maybe.getOrElse(Maybe.map(active, (u) => u.name), () => 'anonymous')); // Ada

const missing = Maybe.toResult(await Maybe.fromTryAsync(() => find(2)), Err.notFound('User.NotFound', 'No user 2.'));
console.log(Result.firstError(missing)?.code); // User.NotFound

console.log(Maybe.getOrUndefined(await Maybe.mapAsync(Maybe.some('ada'), async (s) => s.toUpperCase()))); // ADA
console.log(Maybe.isNone(await Maybe.fromTryAsync(async () => Promise.reject(new Error('db down'))))); // true

const ctrl = new AbortController();
ctrl.abort(new Error('cancelled'));
try {
  await Maybe.fromTryAsync(() => find(1), { signal: ctrl.signal });
} catch (e) {
  console.log((e as Error).message); // cancelled
}
```

## API reference

| Group | Functions |
|-------|-----------|
| Create | `some(v)`, `none()`, `from(v)`, `fromTry(fn)`, `fromTryAsync(fn, { signal }?)` |
| Guards | `isSome(m)` (narrows `value` to `NonNullable<T>`), `isNone(m)` |
| Transform | `map(m, fn)`, `bind(m, fn)` (`fn` returns a Maybe), `filter(m, pred)`, `toArray(m)` |
| Side effects | `tap(m, fn)` |
| Exit | `match(m, onSome, onNone)` |
| Extract | `getOrDefault(m, v)`, `getOrElse(m, fn)`, `getOrUndefined(m)`, `getOrThrow(m, message? \| () => Error)`, `deconstruct(m)` (`[hasValue, value \| undefined]`) |
| Fallback | `or(m, fallback)`, `orElse(m, () => Maybe)` (lazy) |
| Compare | `equals(a, b, eq?)` |
| Collections | `sequence(maybes)` (all or None), `traverse(items, fn)`, `partition(maybes)` → `{ values, noneCount }` |
| Result bridge | `toResult(m, error?)`, `toUnitResult(m, error?)`. Default error: NotFound, code `Maybe.Result` |
| Async | `mapAsync`, `bindAsync`, `filterAsync`, `tapAsync`, `matchAsync`, `orAsync` |
| Helpers | `tryFirst(items, pred?)`, `tryLast(items, pred?)`, `tryFind(array, pred)` / `tryFind(map, key)` / `tryFind(record, ownKey)`, `choose(maybes)` / `choose(items, selector)`, `asMaybe(v)` (same as `from`) |

## Removed in 5.0

These were deprecated in 4.3 and removed in 5.0. See `docs/MIGRATION-5.md`.

| Removed | Use instead |
|------------|-------------|
| `Maybe.switch(m, onSome, onNone)` | `Maybe.match(m, onSome, onNone)` |
| `Maybe.tryGet(m)` | `Maybe.deconstruct(m)` |
| `Maybe.getOrThrowFactory(m, () => err)` | `Maybe.getOrThrow(m, () => err)` |
| `Maybe.fromNullable(maybeOrNull)` | `maybeOrNull ?? Maybe.none()` |
| `Maybe.mapIf(m, cond, fn)` | `Maybe.map(m, (v) => (pred(v) ? fn(v) : v))`, or `cond ? Maybe.map(m, fn) : m` for a boolean |
| `Maybe.bindIf(m, cond, fn)` | `Maybe.bind(m, (v) => (pred(v) ? fn(v) : Maybe.some(v)))`, or `cond ? Maybe.bind(m, fn) : m` for a boolean |
| `Maybe.tapNone(m, fn)` | `if (Maybe.isNone(m)) fn()` |
| `Maybe.format(m)` | `Maybe.match(m, onSome, onNone)` or `Maybe.getOrUndefined(m)` |
| `Maybe.equalsValue(m, value, eq?)` | `Maybe.equals(m, Maybe.from(value), eq)` |
| `Maybe.flatten(mm)` | `Maybe.bind(mm, (inner) => inner)` |
| `MaybeAsync` (the fluent class) | `Maybe.fromTryAsync` and the `Maybe.*Async` functions |

The `Maybe.*Async` functions take no `signal`. Pass your signal into your own callbacks, or call `signal.throwIfAborted()` between steps.

## Gotchas

- A Some never holds `null` or `undefined`. `some(null)` is None, and a `null`/`undefined` result from `map`, `mapAsync`, `bind` or `bindAsync` becomes None.
- `fromTry` returns None for a thrown error, but rethrows an abort error.
- `getOrThrow(m, message)` throws a plain `Error`, with the message `Maybe has no value.` by default. `getOrThrow(m, () => error)` throws the factory's error.
- `tryFirst`, `tryLast` and `tryFind` return None when the found element is `null`/`undefined`. They do not keep searching past it. `tryLast` reads a non-array iterable to the end.
- `Maybe.partition` returns `{ values, noneCount }`. `Result.partition` returns `{ values, errors }`.

## Related skills

- `tsentials-result`: failures with errors; `Maybe.toResult` and `resultToMaybe`.
- `tsentials-errors`: the `AppError` passed to `toResult`.
- `tsentials-eq`: `Eq<T>` instances for `Maybe.equals`.
- `tsentials-array`: `asNonEmptyArray` returns a Maybe.
