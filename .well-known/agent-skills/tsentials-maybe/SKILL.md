---
name: tsentials-maybe
description: Use when a value may be absent and absence is not an error. Covers Maybe<T> (hasValue discriminant, a Some never holds null/undefined), creation with from/some/none/fromTry/fromTryAsync, map/bind/filter/mapIf chaining, match and getOrDefault/getOrElse/getOrThrow extraction, or/orElse fallbacks, equality, sequence/traverse/partition, toResult, the fluent MaybeAsync chain with AbortSignal, and the collection helpers tryFirst/tryLast/tryFind/choose/asMaybe.
---

# tsentials/maybe

`Maybe<T>` is `{ hasValue: true; value: NonNullable<T> } | { hasValue: false }`. The discriminant is `hasValue`; there is no `kind` field. All functions live on the `Maybe` namespace and take the Maybe first.

## When to use

- A lookup, an optional field or a parse can produce nothing, and the caller only needs to know whether a value exists.
- You want to chain transformations over an optional value without `null` checks.

Use `tsentials-result` when the caller needs to know why the value is missing.

## Import

```sh
npm install tsentials
```

```ts ignore
import { Maybe, MaybeAsync, tryFirst, tryLast, tryFind, choose, asMaybe } from 'tsentials/maybe';
```

## Create and inspect

```ts
import { Maybe } from 'tsentials/maybe';

const nickname: string | null = null;
console.log(Maybe.format(Maybe.from(nickname))); // None
console.log(Maybe.format(Maybe.some('Ada'))); // Some(Ada)
console.log(Maybe.isNone(Maybe.some(null))); // true
console.log(Maybe.format(Maybe.fromTry(() => JSON.parse('{bad')))); // None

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
console.log(Maybe.format(Maybe.mapIf(Maybe.some('ada'), (s) => s.length < 5, (s) => s.toUpperCase()))); // Some(ADA)
console.log(Maybe.format(Maybe.or(city, Maybe.some('Paris')))); // Some(Paris)
console.log(Maybe.format(Maybe.orElse(city, () => Maybe.some('Rome')))); // Some(Rome)
```

## Compare, collect and convert to Result

```ts
import { Maybe } from 'tsentials/maybe';
import { Result } from 'tsentials/result';

console.log(Maybe.equals(Maybe.some(1), Maybe.some(1))); // true
console.log(Maybe.equalsValue(Maybe.none<number>(), 0)); // false
console.log(Maybe.equalsValue(Maybe.none<number>(), null)); // true

console.log(Maybe.format(Maybe.sequence([Maybe.some(1), Maybe.none<number>()]))); // None
console.log(Maybe.getOrDefault(Maybe.traverse(['1', '2'], (s) => Maybe.from(Number(s))), [])); // [ 1, 2 ]
console.log(Maybe.partition([Maybe.some(1), Maybe.none<number>(), Maybe.some(3)])); // { values: [ 1, 3 ], noneCount: 1 }

const missing = Maybe.toResult(Maybe.none<number>());
console.log(Result.firstError(missing).code, Result.firstError(missing).type); // Maybe.Result NotFound
```

## Collection helpers

```ts
import { asMaybe, choose, Maybe, tryFind, tryFirst, tryLast } from 'tsentials/maybe';

const users = [
  { name: 'Ada', role: 'admin', email: 'ada@example.com' as string | null },
  { name: 'Bob', role: 'user', email: null },
];

console.log(Maybe.format(Maybe.map(tryFirst(users, (u) => u.role === 'admin'), (u) => u.name))); // Some(Ada)
console.log(Maybe.format(Maybe.map(tryLast(users), (u) => u.name))); // Some(Bob)
console.log(Maybe.format(tryFind(new Map([['a', 1]]), 'b'))); // None
console.log(Maybe.format(tryFind({ port: 8080 }, 'port'))); // Some(8080)
console.log(choose(users, (u) => Maybe.from(u.email))); // [ 'ada@example.com' ]
console.log(choose([Maybe.some(1), Maybe.none<number>(), Maybe.some(3)])); // [ 1, 3 ]
console.log(Maybe.format(tryFirst([null, 2]))); // None
console.log(Maybe.format(asMaybe(undefined))); // None
```

## Async: Maybe.*Async and MaybeAsync

`Maybe.mapAsync`, `bindAsync`, `filterAsync`, `tapAsync`, `tapNoneAsync`, `matchAsync` and `orAsync` take a plain Maybe and an async callback and return a promise.

`MaybeAsync<T>` wraps a `Promise<Maybe<T>>`. Every step returns a `MaybeAsync` synchronously, callbacks may be sync or async, and you await once at the end. `await` gives a plain `Maybe<T>`.

`map`, `bind`, `filter`, `tap`, `tapNone`, `orElse`, `match` and `getOrElse` take an optional last argument `{ signal }`. `toResult` and `getOrDefault` do not.

- The callback receives the signal as its last parameter.
- If the signal is already aborted when the callback would run, the step rejects with `signal.reason` and the callback does not run.
- If the signal aborts while the callback is pending, the step rejects at once. The callback's own work keeps going unless you pass the signal into it.
- A step whose callback does not run (for example `map` on None) ignores the signal.

`Maybe.fromTryAsync(fn, { signal })` and `MaybeAsync.try` turn `null`/`undefined` or a rejection into None. The caller's abort rejects instead.

```ts
import { Err } from 'tsentials/errors';
import { Maybe, MaybeAsync } from 'tsentials/maybe';
import { Result } from 'tsentials/result';

type User = { id: number; name: string; active: boolean };
const db = new Map<number, User>([[1, { id: 1, name: 'Ada', active: true }]]);
const find = async (id: number): Promise<User | undefined> => db.get(id);

const name = await MaybeAsync.try(() => find(1))
  .filter((u) => u.active)
  .map((u) => u.name)
  .getOrElse(() => 'anonymous');
console.log(name); // Ada

const missing = await MaybeAsync.try(() => find(2)).toResult(Err.notFound('User.NotFound', 'No user 2.'));
console.log(Result.firstError(missing).code); // User.NotFound

console.log(Maybe.format(await Maybe.mapAsync(Maybe.some('ada'), async (s) => s.toUpperCase()))); // Some(ADA)
console.log(Maybe.isNone(await Maybe.fromTryAsync(async () => Promise.reject(new Error('db down'))))); // true

const ctrl = new AbortController();
ctrl.abort(new Error('cancelled'));
try {
  await MaybeAsync.some(1).map((n) => n + 1, { signal: ctrl.signal });
} catch (e) {
  console.log((e as Error).message); // cancelled
}
```

## API reference

| Group | Functions |
|-------|-----------|
| Create | `some(v)`, `none()`, `from(v)`, `fromTry(fn)`, `fromTryAsync(fn, { signal }?)`, `fromNullable(maybeOrNull)` (a `null`/`undefined` Maybe becomes None) |
| Guards | `isSome(m)` (narrows `value` to `NonNullable<T>`), `isNone(m)` |
| Transform | `map(m, fn)`, `bind(m, fn)` (`fn` returns a Maybe), `filter(m, pred)`, `flatten(m)`, `toArray(m)` |
| Conditional | `mapIf(m, cond, fn)` and `bindIf(m, cond, fn)`: `cond` is `boolean \| (v) => boolean`; `fn` keeps the type `T` |
| Side effects | `tap(m, fn)`, `tapNone(m, fn)` |
| Exit | `match(m, onSome, onNone)`, `switch(m, onSome, onNone)` (void) |
| Extract | `getOrDefault(m, v)`, `getOrElse(m, fn)`, `getOrUndefined(m)`, `getOrThrow(m, message?)`, `getOrThrowFactory(m, () => Error)`, `deconstruct(m)` and `tryGet(m)` (both `[hasValue, value \| undefined]`) |
| Fallback | `or(m, fallback)`, `orElse(m, () => Maybe)` (lazy) |
| Compare, format | `equals(a, b, eq?)`, `equalsValue(m, value, eq?)`, `format(m)` (`Some(value)` / `None`, nested Maybes formatted recursively) |
| Collections | `sequence(maybes)` (all or None), `traverse(items, fn)`, `partition(maybes)` → `{ values, noneCount }` |
| Result bridge | `toResult(m, error?)`, `toUnitResult(m, error?)`. Default error: NotFound, code `Maybe.Result` |
| Async | `mapAsync`, `bindAsync`, `filterAsync`, `tapAsync`, `tapNoneAsync`, `matchAsync`, `orAsync` |
| `MaybeAsync` | Factories `from` (Maybe, promise or MaybeAsync), `some`, `none`, `try(fn, { signal }?)`. Steps `map`, `bind`, `filter`, `tap`, `tapNone`, `orElse`, `toResult(error?)` → `ResultAsync<T>`. Terminals `match`, `getOrElse`, `getOrDefault` |
| Helpers | `tryFirst(items, pred?)`, `tryLast(items, pred?)`, `tryFind(array, pred)` / `tryFind(map, key)` / `tryFind(record, ownKey)`, `choose(maybes)` / `choose(items, selector)`, `asMaybe(v)` (same as `from`) |

## Gotchas

- A Some never holds `null` or `undefined`. `some(null)` is None, and a `null`/`undefined` result from `map`, `mapIf`, `mapAsync`, `bind`, `bindIf` or `bindAsync` becomes None.
- `fromTry` returns None for a thrown error, but rethrows an abort error.
- `getOrThrow` throws a plain `Error`, with the message `Maybe has no value.` by default.
- `tryFirst`, `tryLast` and `tryFind` return None when the found element is `null`/`undefined`. They do not keep searching past it. `tryLast` reads a non-array iterable to the end.
- `equalsValue(None, value)` is `true` only when `value` is `null` or `undefined`.
- `Maybe.partition` returns `{ values, noneCount }`. `Result.partition` returns `{ ok, err }`.
- Use `Maybe.format(m)` for display. The namespace has no `toString`, so `String(Maybe)` keeps working.

## Related skills

- `tsentials-result`: failures with errors; `maybeToResult` and `resultToMaybe`.
- `tsentials-errors`: the `AppError` passed to `toResult`.
- `tsentials-eq`: `Eq<T>` instances for `Maybe.equals`.
- `tsentials-array`: `asNonEmptyArray` returns a Maybe.
