<p align="center">
  <img src="assets/logo-256.png" alt="tsentials logo" width="256" height="256" />
</p>

# tsentials

[![npm version](https://img.shields.io/npm/v/tsentials?style=flat-square&color=blue)](https://www.npmjs.com/package/tsentials)
[![npm downloads](https://img.shields.io/npm/dm/tsentials?style=flat-square)](https://www.npmjs.com/package/tsentials)
[![bundle size](https://img.shields.io/bundlephobia/minzip/tsentials?style=flat-square&label=gzip)](https://bundlephobia.com/package/tsentials)
[![tests](https://img.shields.io/badge/tests-3729%20passing-brightgreen?style=flat-square)](./tests)
[![CI](https://img.shields.io/github/actions/workflow/status/senrecep/tsentials/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/senrecep/tsentials/actions)
[![license](https://img.shields.io/github/license/senrecep/tsentials?style=flat-square)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0%2B-blue?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22-339933?style=flat-square&logo=node.js)](https://nodejs.org)

Railway-oriented programming for TypeScript. Functions return `Result<T>` or `Maybe<T>` instead of throwing, and you chain steps that run only while everything succeeds. The package also has a rule engine, an HTTP client that returns results, validation, resilience policies, pagination, enums, a mediator, idempotency and test assertions.

> **[Your Function Signature Is Lying →](https://www.senrecep.com/en/blog/your-function-signature-is-lying)**
> Why `try/catch` falls short in TypeScript, and the design decisions behind `tsentials`.

Upgrading to 5.0? Read [Deprecated in 4.3, removed in 5.0](docs/MIGRATION-5.md) for every deprecated API and what to use instead.

## Contents

- [Install](#install)
- [Modules](#modules)
- [Result\<T\>](#resultt)
- [Maybe\<T\>](#maybet)
- [Result and Maybe bridge](#result-and-maybe-bridge)
- [Rule Engine](#rule-engine)
- [Errors](#errors)
- [Entity base (DDD)](#entity-base-ddd)
- [HTTP](#http)
- [Union\<T\>](#uniont)
- [Time](#time)
- [Clone](#clone)
- [Cancellation (AbortSignal)](#cancellation-abortsignal)
- [JSON](#json)
- [pipe and flow](#pipe-and-flow)
- [NonEmptyArray\<T\>](#nonemptyarrayt)
- [Eq\<T\> and Ord\<T\>](#eqt-and-ordt)
- [Predicate\<T\>](#predicatet)
- [These\<E, A\>](#these-e-a)
- [Tree\<T\>](#treet)
- [Record](#record)
- [String](#string)
- [UUID](#uuid)
- [Validation](#validation)
- [Resilience](#resilience)
- [Pagination](#pagination)
- [Enums](#enums)
- [Mediator](#mediator)
- [Idempotency](#idempotency)
- [Outbox](#outbox)
- [Testing](#testing)
- [Database](#database)
- [Design notes](#design-notes)
- [AI skills](#ai-skills)

## Install

```sh
npm install tsentials
```

Requires Node.js 22 or later and TypeScript 5.0 or later. The package is ESM only.

## Modules

| Import | Contents |
|--------|----------|
| `tsentials/result` | `Result<T>`, `ResultAsync<T>`, `ResultChain<T>`, `fromAsync`, `maybeToResult`, `resultToMaybe`, abort helpers |
| `tsentials/maybe` | `Maybe<T>`, `MaybeAsync<T>` (deprecated), `tryFirst`, `tryLast`, `tryFind`, `choose`, `asMaybe` |
| `tsentials/errors` | `AppError`, `ErrorType`, `Err`, `ErrorMetadata`, `DomainError` |
| `tsentials/rules` | `Rule<T>`, `RuleEngine` |
| `tsentials/entity` | Deprecated, removed in 5.0: `createEntityBase`, `createEntityBaseWithId`, `createSoftDeletable`, `DomainEvent` |
| `tsentials/http` | `fetchResult`, `RequestBuilder`, `responseToResult`, `HttpCodes`, problem responses, conditional requests, SSRF checks (`isBlockedAddress`, `checkOutboundUrl`, `guardedFetch`) |
| `tsentials/time` | `DateTimeProvider`, `SystemDateTimeProvider`, `createFakeDateTimeProvider`, date helpers (deprecated) |
| `tsentials/clone` | `Cloneable<T>`, `deepClone`, `cloneArray` |
| `tsentials/union` | Deprecated, removed in 5.0: `Union<T>` |
| `tsentials/json` | `Json`, `JsonObject`, `JsonArray`, `JsonPrimitive`, `safeJsonParse`, `safeJsonStringify`, `parseAndValidate`, type guards |
| `tsentials/function` | `pipe`, `flow`, `identity`, `constant` |
| `tsentials/array` | `NonEmptyArray<T>`, `head`, `last`, `isNonEmpty`, `asNonEmptyArray` |
| `tsentials/eq` | `Eq<T>` |
| `tsentials/ord` | `Ord<T>`, `reverse`, `contramap`, `struct` |
| `tsentials/predicate` | Deprecated, removed in 5.0: `Predicate<T>`, `Refinement<A, B>` |
| `tsentials/these` | Deprecated, removed in 5.0: `These<E, A>` |
| `tsentials/tree` | `Tree<T>`, `drawTree` |
| `tsentials/record` | Deprecated, removed in 5.0: `Record` utilities |
| `tsentials/string` | Case conversion (`toPascalCase`, `toCamelCase`, `toKebabCase`, …) |
| `tsentials/uuid` | `uuidv7`, `monotonicUuidv7`, `uuidv5`, `createUuidv5`, `UuidNamespaces`, `sqlServerUuid`, `uuidToBase64Url`, `uuidFromBase64Url` |
| `tsentials/validation` | `Validator<T>`, `RuleContext`, `RuleChain`, `CascadeMode` |
| `tsentials/resilience` | `ResiliencePolicy`, `retryIfFailed` |
| `tsentials/pagination` | `paginate`, `keysetOrdering`, `keysetPaginate`, cursor helpers |
| `tsentials/enums` | `defineEnum` |
| `tsentials/mediator` | `createMediator`, `pipeline`, behaviors |
| `tsentials/idempotency` | `createIdempotency`, `idempotent`, `executeIdempotent`, `processMessage`, `idempotencyBehavior`, `withIdempotency`, stores, keys, scopes |
| `tsentials/outbox` | `saveWithOutbox`, `createOutboxProcessor`, `runOutboxProcessor`, `createOutboxEventRegistry`, `createOutboxEvent`, `InMemoryOutboxStore` |
| `tsentials/outbox-sql` | `createSqlOutboxStore`, `outboxClaimSql` (PostgreSQL, SQL Server, SQLite) |
| `tsentials/testing` | `expectSuccess`, `expectFailure`, `expectError`, `expectSome`, `expectNone`, `expectProblem`, `expectValidationProblem` |
| `tsentials/db` | `createTransactionRunner`, `createCommitCallbacks`, `tryDb`, `translateSqlState`, `SqlState`, `isTransientDbError` |

The root `tsentials` entry does not re-export `validation`, `resilience`, `pagination`, `enums`, `mediator`, `idempotency`, `outbox`, `outbox-sql`, `testing` or `db`. Import them from their subpath, such as `tsentials/validation`. The deprecated date helpers (`nextDayOfWeek`, `getAge`, …) are exported from `tsentials/time` only.

---

## Result\<T\>

A `Result<T>` is the plain object `{ ok: true; value: T }` or `{ ok: false; errors: AppError[] }`. Errors are values, not exceptions.

Naming rules:

- `Result.then(r, fn)` is the sync bind on the static namespace.
- `ResultChain` binds with `.bind()` and `ResultAsync` binds with `.andThen()`. Neither has a `.then()` method, because `await` would treat it as a promise.
- An `AppError` has `description`, not `message`.

### Creating results

```ts
import { Result } from 'tsentials/result';
import { Err } from 'tsentials/errors';

function divide(a: number, b: number): Result<number> {
  if (b === 0) return Result.failure(Err.validation('Math.DivideByZero', 'Cannot divide by zero'));
  return Result.success(a / b);
}

const ok = divide(10, 2);
if (Result.isSuccess(ok)) console.log(ok.value); // 5

const bad = divide(1, 0);
if (Result.isFailure(bad)) console.log(Result.firstError(bad).code); // Math.DivideByZero

const age = 17;
const adult = Result.successIf(age >= 18, age, Err.validation('User.Underage', 'Must be 18+'));
console.log(adult.ok); // false

const parsed = Result.try(
  () => JSON.parse('{bad'),
  () => Err.validation('Json.Invalid', 'Malformed JSON'),
);
console.log(parsed.ok); // false

console.log(Result.ok()); // { ok: true, value: undefined }
```

`Result.failureFrom(errors)` builds a failure from an array of at least one error.

### Sync pipeline

```ts
import { Result } from 'tsentials/result';
import { Err } from 'tsentials/errors';

const tooHigh = Err.validation('Price.TooHigh', 'Exceeds limit');

const price = Result.map(
  Result.ensure(Result.map(Result.success(100), (n) => n * 1.2), (n) => n < 200, tooHigh),
  (n) => `$${n.toFixed(2)}`,
);
console.log(price); // { ok: true, value: '$120.00' }

// The error factory runs only when the guard fails.
const small = Result.ensure(
  Result.success(3),
  (n) => n > 5,
  (n) => Err.validation('Value.TooSmall', `Value ${n} is too small`),
);
console.log(Result.firstError(small).description); // Value 3 is too small

// thenEnsure runs a Result-returning check and keeps the original value.
const checkQuota = (n: number) => (n < 10 ? Result.ok() : Result.failure(Err.conflict('Quota.Full', 'Full')));
console.log(Result.thenEnsure(Result.success(4), checkQuota)); // { ok: true, value: 4 }

const doubled = Result.then(Result.success(4), (n) => Result.success(n * 2));
Result.tap(doubled, (v) => console.log('value', v)); // value 8
Result.tapError(small, (errs) => console.log('failed', errs[0]?.code)); // failed Value.TooSmall
console.log(Result.match(doubled, (v) => `ok ${v}`, (errs) => `${errs.length} errors`)); // ok 8
```

The sync `tap`, `tapError` and `tapErrorFirst` methods (and the deprecated `tapIf`, `tapErrorIf` and `switch*`) do not await their callback. A promise returned to them is dropped, and if it rejects, the unhandled rejection is a `TypeError` that names the method and carries the original error as `cause`. For async work use `Result.tapAsync`, `Result.tapErrorAsync` or a `ResultAsync` chain. The typescript-eslint rule [`no-misused-promises`](https://typescript-eslint.io/rules/no-misused-promises/) catches this at lint time.

### Conditional steps

```ts
import { Result } from 'tsentials/result';
import { Err } from 'tsentials/errors';

// The condition is a boolean or a predicate on the value.
console.log(Result.bindIf(Result.success(5), true, (n) => Result.success(n * 2))); // { ok: true, value: 10 }
console.log(Result.bindIf(Result.success(2), (n) => n > 3, (n) => Result.success(n * 2))); // { ok: true, value: 2 }

// For a conditional side effect, put the condition inside tap or tapError.
Result.tap(Result.success(42), (v) => {
  if (v > 10) console.log('big', v); // big 42
});

Result.tapError(Result.failure(Err.unexpected('Db.Down', 'Database is down')), (errs) => {
  if (errs.length > 0) console.log('track', errs[0]?.code); // track Db.Down
});
```

### Error recovery and extraction

```ts
import { Result } from 'tsentials/result';
import { Err, ErrorType } from 'tsentials/errors';

const invalid = Err.validation('Name.Empty', 'Name is empty');
const missing = Err.notFound('User.NotFound', 'No user');

// compensate recovers from any failure and receives all errors.
console.log(Result.compensate(Result.failure<number>(invalid), () => Result.success(-1))); // { ok: true, value: -1 }
const both = Result.failureFrom<string>([invalid, missing]);
console.log(Result.compensate(both, () => Result.success(Result.firstError(both).code)));
// { ok: true, value: 'Name.Empty' }

// recover scans ALL errors; the first error matching the ErrorType or predicate goes to fn.
const guest = Result.recover(Result.failureFrom<string>([invalid, missing]), ErrorType.NotFound, () => Result.success('guest'));
console.log(guest); // { ok: true, value: 'guest' }

// mapEachError maps every error in order; mapError maps the whole array.
const wrapped = Result.mapEachError(Result.failure(missing), (e) => Err.with(e, { code: `Api.${e.code}` }));
console.log(Result.firstError(wrapped).code); // Api.User.NotFound

console.log(Result.unwrapOr(Result.failure<number>(missing), 0)); // 0
console.log(Result.unwrapOrElse(Result.failure<number>(missing), (errs) => errs.length)); // 1

// else with a function fallback calls it with the errors.
// To fall back to a function VALUE, wrap it in a factory.
const fallbackFn = Result.else(Result.failure<() => number>(missing), () => () => 0);
console.log(Result.unwrap(fallbackFn)()); // 0

const [isOk, value, errors] = Result.deconstruct(Result.success(42));
console.log(isOk, value, errors); // true 42 null

try {
  Result.unwrapOrThrow(Result.failure(missing), 'Config must load before startup');
} catch (e) {
  console.log((e as Error).name, (e as Error).message); // ResultUnwrapError Config must load before startup
}
```

`Result.unwrap(r)` throws a `ResultUnwrapError` carrying the errors when `r` is a failure. `unwrapOrThrow` takes your own message or your own `Error` instance, which it throws as is.

### Deprecated Result methods

These methods still work but are deprecated and will be removed in 5.0. The same names on `ResultChain` and `ResultAsync` are deprecated too.

| Deprecated | Use instead |
|---|---|
| `failIf(cond, value, err)` | `successIf(!cond, value, err)` |
| `failWhen(r, pred, err)` | `ensure(r, (v) => !pred(v), err)` |
| `tapIf(r, cond, fn)`, `tapErrorIf(r, cond, fn)` | `tap` / `tapError` with the condition inside the callback |
| `switch`, `switchFirst`, `switchLast` | `match` (`await` it when a callback is async) |
| `matchFirst`, `matchLast` | `match` with `Result.firstError(r)` / `Result.lastError(r)` in the error branch |
| `compensateFirst`, `compensateFirstAsync` | `compensate` / `compensateAsync` with `Result.firstError(r)` |
| `recoverFirst`, `recoverFirstAsync` | `recover` / `recoverAsync` (scan every error), or `compensate` with a check of the first error |
| `elseWith(r, fn)` | `unwrapOrElse(r, fn)` |
| `tryGet(r)` | `deconstruct(r)` (missing parts are `null`, not `undefined`) |

### Async pipeline: ResultAsync\<T\>

`fromAsync` takes a `Promise<Result<T>>`, not a `Promise<T>`. The chain is built synchronously and you `await` it once at the end.

```ts
import { Result, fromAsync } from 'tsentials/result';
import { Err } from 'tsentials/errors';

type User = { id: number; name: string; isActive: boolean };

async function fetchUser(id: number): Promise<Result<User>> {
  return id === 1
    ? Result.success({ id, name: 'Alice', isActive: true })
    : Result.failure(Err.notFound('User.NotFound', `No user ${id}`));
}

const name = await fromAsync(fetchUser(1))
  .ensure((u) => u.isActive, Err.validation('User.Inactive', 'Not active'))
  .andThen(async (u) => Result.success(u.name.toUpperCase()))
  .tap((n) => console.log('fetched', n)) // fetched ALICE
  .match(
    (n) => n,
    (errs) => `error: ${errs[0]?.code}`,
  );
console.log(name); // ALICE

const missing = await fromAsync(fetchUser(2)).map((u) => u.name);
console.log(Result.firstError(missing).code); // User.NotFound

// Async variants on the namespace
const loaded = await Result.thenAsync(Result.success(1), fetchUser);
console.log(loaded.ok); // true
const recovered = await Result.recoverAsync(
  await fetchUser(2),
  (e) => e.code === 'User.NotFound',
  async () => fetchUser(1),
);
console.log(Result.unwrap(recovered).name); // Alice
```

The namespace also has `mapAsync`, `ensureAsync`, `thenEnsureAsync`, `tapAsync`, `tapErrorAsync`, `bindIfAsync`, `compensateAsync`, `mapErrorAsync` and `alwaysAsync`.

### ResultChain\<T\>

`chain(r)` wraps a result in a fluent sync API. Its async methods (`thenAsync`, `mapAsync`, `ensureAsync`, `recoverAsync`, …) return a `ResultAsync`, so `await` gives a plain `Result<T>`, not a `ResultChain`.

```ts
import { Result, chain } from 'tsentials/result';
import { Err } from 'tsentials/errors';

const r = chain(Result.success(5))
  .bind((n) => Result.success(n * 2))
  .ensure((n) => n > 5, Err.validation('Value.TooSmall', 'Too small'))
  .map((n) => `value: ${n}`)
  .unwrap(); // the wrapped Result
console.log(r); // { ok: true, value: 'value: 10' }

const doubled = await chain(Result.success(2)).mapAsync(async (n) => n + 1).map((n) => n * 2);
console.log(doubled); // { ok: true, value: 6 }
```

### Combining results

```ts
import { Result } from 'tsentials/result';
import { Err } from 'tsentials/errors';
import { Eq } from 'tsentials/eq';

const e1 = Err.validation('A', 'first');
const e2 = Err.validation('B', 'second');

// and: all must succeed; collects ALL errors, also for void results.
console.log(Result.and([Result.success(1), Result.success(2)])); // { ok: true, value: [ 1, 2 ] }
console.log(Result.and([Result.failure(e1), Result.failure(e2)]).ok); // false

// or: the first success, else all errors.
console.log(Result.or([Result.failure<number>(e1), Result.success(99)])); // { ok: true, value: 99 }

// combine keeps heterogeneous types: Result<[number, string, boolean]>
console.log(Result.combine(Result.success(1), Result.success('hi'), Result.success(true))); // { ok: true, value: [ 1, 'hi', true ] }

console.log(Result.flatten(Result.success(Result.success(42)))); // { ok: true, value: 42 }

// traverse maps items through a Result-returning function and collects ALL errors.
const positive = (n: number) => (n > 0 ? Result.success(n * 2) : Result.failure<number>(Err.validation('Neg', `${n}`)));
console.log(Result.traverse([1, 2, 3], positive)); // { ok: true, value: [ 2, 4, 6 ] }
console.log(Result.traverse([1, -2, -3], positive).ok); // false

// traverseAsync is sequential by default; results keep item order.
const ids = await Result.traverseAsync([1, 2, 3], async (id, signal) => Result.success(id * 10), { concurrency: 2 });
console.log(ids); // { ok: true, value: [ 10, 20, 30 ] }

// equals compares values with === (or an Eq) and errors in order with Err.equals.
console.log(Result.equals(Result.success(1), Result.success(1))); // true
const byId = Eq.contramap(Eq.number, (u: { id: number }) => u.id);
console.log(Result.equals(Result.success({ id: 1 }), Result.success({ id: 1 }), byId)); // true

// always runs on success and failure and returns fn's value.
console.log(Result.always(Result.failure(e1), (r) => (r.ok ? 'success' : 'failure'))); // failure
```

---

## Maybe\<T\>

`Maybe<T>` is an explicit optional value. All operations are static functions on the `Maybe` namespace. A `Some` never holds `null` or `undefined`.

```ts
import { Maybe } from 'tsentials/maybe';

type User = { name: string; nickname?: string | null };
const user: User = { name: 'Alice', nickname: '  ali  ' };

console.log(Maybe.getOrUndefined(Maybe.some(42))); // 42
console.log(Maybe.isNone(Maybe.some(null))); // true
console.log(Maybe.isNone(Maybe.from(undefined))); // true
console.log(Maybe.isNone(Maybe.fromTry(() => JSON.parse('{bad')))); // true

const display = Maybe.getOrElse(
  Maybe.filter(
    Maybe.map(Maybe.from(user.nickname), (s) => s.trim()),
    (s) => s.length > 0,
  ),
  () => 'Anonymous',
);
console.log(display); // ali

// map returns None when the mapper returns null/undefined.
console.log(Maybe.isNone(Maybe.map(Maybe.some<User>({ name: 'Bob' }), (u) => u.nickname))); // true

const m = Maybe.some(5);
console.log(Maybe.getOrUndefined(m)); // 5
console.log(Maybe.deconstruct(Maybe.none<number>())); // [ false, undefined ]
console.log(Maybe.match(m, (n) => `got ${n}`, () => 'nothing')); // got 5

// Conditional step: put the condition inside map
console.log(Maybe.getOrUndefined(Maybe.map(m, (n) => (n > 3 ? n * 2 : n)))); // 10

// Fallbacks
console.log(Maybe.getOrUndefined(Maybe.or(Maybe.none<number>(), Maybe.some(99)))); // 99
console.log(Maybe.getOrUndefined(Maybe.orElse(Maybe.none<number>(), () => Maybe.some(7)))); // 7

try {
  Maybe.getOrThrow(Maybe.none<number>(), 'Missing!');
} catch (e) {
  console.log((e as Error).message); // Missing!
}

// getOrThrow also takes an error factory
try {
  Maybe.getOrThrow(Maybe.none<number>(), () => new RangeError('No number'));
} catch (e) {
  console.log((e as Error).name); // RangeError
}
```

### Maybe or T | undefined?

Use `T | undefined` with `?.` and `??` for a local optional value that you read once. Use `Maybe<T>` when you chain steps (`map`, `bind`, `filter`), turn absence into an error with `Maybe.toResult`, or work with lists of optional values (`choose`, `tryFirst`). `Maybe.from(value)` and `Maybe.getOrUndefined(m)` convert between the two.

### Deprecated Maybe functions

These still work and are removed in 5.0:

| Deprecated | Use instead |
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
| `MaybeAsync` | `Maybe.fromTryAsync` and the `Maybe.*Async` functions |

The `Maybe.*Async` functions take no `signal`. Pass your signal into your own callbacks, or call `signal.throwIfAborted()` between steps.

### Async Maybe

`Maybe.mapAsync`, `bindAsync`, `filterAsync`, `tapAsync`, `matchAsync` and `orAsync` take async callbacks. Await each step.

```ts
import { Maybe } from 'tsentials/maybe';
import { Err } from 'tsentials/errors';

type User = { id: number; name: string; isActive: boolean };
const users = new Map<number, User>([[1, { id: 1, name: 'Alice', isActive: true }]]);
const find = async (id: number): Promise<Maybe<User>> => Maybe.from(users.get(id));

const upper = await Maybe.mapAsync(Maybe.some('alice'), async (s) => s.toUpperCase());
console.log(Maybe.getOrUndefined(upper)); // ALICE
const user = await Maybe.bindAsync(Maybe.some(1), find);
console.log(Maybe.isSome(user)); // true

const active = Maybe.filter(await find(1), (u) => u.isActive);
const name = await Maybe.mapAsync(active, async (u) => u.name);
console.log(Maybe.getOrElse(name, () => 'anonymous')); // Alice

const r = Maybe.toResult(await find(2), Err.notFound('User.NotFound', 'No user'));
console.log(r.ok ? r.value : r.errors[0]?.code); // User.NotFound

// A throw becomes None, but an abort error is rethrown.
const found = await Maybe.fromTryAsync(async () => {
  throw new Error('db down');
});
console.log(Maybe.isNone(found)); // true
```

### Collection helpers

```ts
import { Maybe, tryFirst, tryLast, tryFind, choose, asMaybe } from 'tsentials/maybe';

type User = { id: number; isAdmin: boolean; email?: string };
const users: User[] = [
  { id: 1, isAdmin: false, email: 'a@x.io' },
  { id: 2, isAdmin: true },
  { id: 3, isAdmin: true, email: 'c@x.io' },
];

console.log(Maybe.getOrUndefined(tryFirst(users, (u) => u.isAdmin))?.id); // 2
console.log(Maybe.getOrUndefined(tryLast(users, (u) => u.isAdmin))?.id); // 3
console.log(Maybe.isNone(tryFind(users, (u) => u.id === 9))); // true
console.log(Maybe.getOrUndefined(tryFind(new Map([['theme', 'dark']]), 'theme'))); // dark
console.log(Maybe.getOrUndefined(tryFind({ theme: 'dark' }, 'theme'))); // dark

console.log(choose([Maybe.some(1), Maybe.none<number>(), Maybe.some(3)])); // [ 1, 3 ]
console.log(choose(users, (u) => Maybe.from(u.email))); // [ 'a@x.io', 'c@x.io' ]

// A found null/undefined element is None.
console.log(Maybe.isNone(tryFirst([null, 1]))); // true
console.log(Maybe.getOrUndefined(asMaybe('x'))); // x
```

`tryFind(record, key)` reads own keys only.

---

## Result and Maybe bridge

```ts
import { Result, maybeToResult, resultToMaybe } from 'tsentials/result';
import { Maybe } from 'tsentials/maybe';
import { Err } from 'tsentials/errors';

const missing = Err.notFound('User.NotFound', 'Missing');

// Maybe → Result (same as Maybe.toResult)
console.log(maybeToResult(Maybe.some('Alice'), missing)); // { ok: true, value: 'Alice' }
console.log(maybeToResult(Maybe.none<string>(), missing).ok); // false

// Result → Maybe: errors are dropped
console.log(Maybe.getOrUndefined(resultToMaybe(Result.success(42)))); // 42
console.log(Maybe.isNone(resultToMaybe(Result.failure(missing)))); // true
console.log(Maybe.isNone(resultToMaybe(Result.ok()))); // true
```

`resultToMaybe(Result.ok())` is `None`, because `undefined` is never a `Some` value.

---

## Rule Engine

A `Rule<T>` is a function `(ctx: T) => VoidResult`. `RuleEngine` builds and combines rules.

```ts
import { RuleEngine, type Rule } from 'tsentials/rules';
import { Result } from 'tsentials/result';
import { Err } from 'tsentials/errors';

type User = { age: number; balance: number; isActive: boolean };

const isAdult = RuleEngine.fromPredicate<User>((u) => u.age >= 18, Err.validation('User.Underage', 'Must be 18+'));
const hasBalance = RuleEngine.fromPredicate<User>(
  (u) => u.balance > 0,
  (u) => Err.validation('Account.Insufficient', `Balance ${u.balance} is too low`),
);
const isActive: Rule<User> = (u) =>
  u.isActive ? Result.ok() : Result.failure(Err.validation('User.Inactive', 'Not active'));

const minor: User = { age: 15, balance: 0, isActive: false };
const codes = (r: Result<unknown>) => (r.ok ? 'ok' : r.errors.map((e) => e.code).join(', '));

console.log(codes(RuleEngine.evaluate(RuleEngine.and(isAdult, hasBalance), minor))); // User.Underage
console.log(codes(RuleEngine.evaluate(RuleEngine.andAll(isAdult, hasBalance), minor))); // User.Underage, Account.Insufficient
console.log(codes(RuleEngine.evaluate(RuleEngine.or(isAdult, isActive), { ...minor, isActive: true }))); // ok
console.log(codes(RuleEngine.evaluate(RuleEngine.and<User>(), minor))); // EMPTY_RULE_ARRAY

// if: when the condition passes run `then`, else run `else` (or succeed when there is none).
console.log(codes(RuleEngine.evaluate(RuleEngine.if(isAdult, hasBalance), minor))); // ok
console.log(codes(RuleEngine.evaluate(RuleEngine.if(true, hasBalance), minor))); // Account.Insufficient

// A rule that throws becomes a failure; evaluate never throws.
const broken: Rule<User> = () => {
  throw new Error('boom');
};
console.log(codes(RuleEngine.evaluate(broken, minor))); // Rule.EvaluationFailed

// Async rules; async combinators accept sync rules too.
const notBanned = RuleEngine.fromPredicateAsync<User>(async (u) => u.age < 100, Err.forbidden('User.Banned', 'Banned'));
const asyncResult = await RuleEngine.evaluateAsync(RuleEngine.andAsync(notBanned, isActive), minor);
console.log(codes(asyncResult)); // User.Inactive
```

- `and` stops at the first failure. `andAll` collects all errors. `or` needs one pass. `linear` and `linearAsync` are deprecated: use `and` and `andAsync`, which behave the same.
- An empty rule list fails with the `Validation` code `EMPTY_RULE_ARRAY`, in every combinator, sync and async.
- Every combinator node is guarded: a throwing rule becomes `Rule.EvaluationFailed` (`Unexpected`), so `or` can still pass on a later child and `if` takes the else branch.
- Async: `andAsync`, `andAllAsync`, `orAsync`, `ifAsync`. `AsyncRule<T>` is `(ctx, signal?) => Promise<VoidResult>`. With `{ signal }`, a caller abort rejects `evaluateAsync` (see [Cancellation](#cancellation-abortsignal)).
- Typed rules return a value. `andTyped` runs every rule, collects all errors and keeps the first rule's value. `linearTyped` stops at the first failure and keeps the last rule's value. `ifTyped(cond, then, else?)` and `ifTypedAsync` return the condition's failure when there is no else. `evaluate` on a typed rule returns its `Result<T>`.

---

## Errors

An `AppError` has `code`, `description`, `type` (an `ErrorType`) and optional `metadata`. Errors are frozen.

```ts
import { Err, ErrorType, DomainError } from 'tsentials/errors';
import type { AppError } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const e = Err.notFound('User.NotFound', 'User does not exist');
console.log(e.code, e.description, e.type === ErrorType.NotFound); // User.NotFound User does not exist true

// Other factories: validation, domain, unexpected, conflict, unauthorized, forbidden, failure.
// Without arguments the code is the type name.
console.log(Err.notFound().code); // NotFound

// From an exception: type Unexpected by default, code from the constructor name
const thrown = Err.fromException(new TypeError('bad'));
console.log(thrown.code, thrown.type); // TypeError Unexpected
const net = Err.fromException(new Error('timeout'), ErrorType.Unexpected, 'Network.Timeout');
console.log(net.code, net.type === ErrorType.Unexpected); // Network.Timeout true
const db = Err.fromException(new Error('ECONNREFUSED'), ErrorType.Unexpected, { code: 'Db.Down', description: 'Database is unreachable' });
console.log(db.description); // Database is unreachable

// Copy with overrides. It stays frozen and keeps toJSON, unlike { ...err }.
console.log(Err.with(e, { code: `Api.${e.code}` }).code); // Api.User.NotFound

console.log(Err.equals(e, Err.notFound('User.NotFound', 'User does not exist'))); // true
console.log(Err.combine(e, [net, db]).length); // 3

// A business rule rejected an otherwise valid request: type Domain, HTTP 422.
const shipped = Err.domain('Order.Shipped', 'A shipped order cannot be cancelled');
console.log(shipped.type); // Domain

// Each factory returns a narrowed type (Err.notFound() is a NotFoundError); annotate AppError to mix types.
// Err.is and Err.isAnyOf narrow an AppError by type.
const some: AppError = shipped;
console.log(Err.is(some, ErrorType.Domain), Err.isAnyOf(some, ErrorType.Validation, ErrorType.NotFound)); // true false

// JSON wire shape: { code, description, type, numericType, metadata? }
const json = JSON.stringify(Err.validation('Field.Required', 'Name is required'));
console.log(json); // {"code":"Field.Required","description":"Name is required","type":"Validation","numericType":2}

// Revive with validation. A bad shape is a Validation failure 'AppError.InvalidJson'.
const revived = Err.fromJSON(JSON.parse(json));
console.log(revived.ok && revived.value.code); // Field.Required
console.log(Err.fromJSON({ nope: 1 }).ok); // false

// Revive a whole Result. A bad shape is a 'Result.InvalidJson' failure; the value is not validated.
console.log(Result.fromJSON<number>({ ok: true, value: 5 })); // { ok: true, value: 5 }

// Throw a typed error when you must throw. Result.try, tryAsync, tryCatch, tryCatchAsync and
// the mediator's exceptionHandlingBehavior return the carried errors as they are.
const r = Result.try(() => {
  throw new DomainError(Err.conflict('Order.Shipped', 'Order is already shipped'));
});
console.log(Result.firstError(r).code); // Order.Shipped
```

`ErrorType.Domain` (from `Err.domain`) is an error type; the `DomainError` class is an `Error` you throw to carry errors of any type. `AppError<K>` takes the type as a parameter: `NotFoundError`, `ValidationError`, `DomainKindError` and the other aliases are `AppError<'NotFound'>` and so on (the Domain alias is not called `DomainError`, which is the class). `Err.with` and `Err.combine` return the wide `AppError`.

`Err.equals` compares code, description, type and metadata (same keys; nested maps and errors by value, other values with `Object.is`). `Err.fromJSON` and `Result.fromJSON` accept any key case and the type as a name or a number, so payloads from other versions still parse. An unknown type name or number reads as `ErrorType.Unknown`. `Result.fromJSON` also reads the `{ isSuccess, value, errors }` shape.

### Error metadata

```ts
import { Err, ErrorMetadata, groupErrorsByField } from 'tsentials/errors';

const meta = ErrorMetadata.fromRecord({ field: 'email', constraint: 'unique' });
const err = Err.validation('Email.Taken', 'Email is taken', meta);
console.log(ErrorMetadata.toRecord(err.metadata!)); // { field: 'email', constraint: 'unique' }

// On a key collision the base (first) value wins.
const combined = ErrorMetadata.combine(meta, ErrorMetadata.fromRecord({ field: 'other', retry: false }));
console.log(ErrorMetadata.toRecord(combined)); // { field: 'email', constraint: 'unique', retry: false }

const fromEx = ErrorMetadata.toRecord(ErrorMetadata.fromException(new TypeError('fail')));
console.log(fromEx['exceptionType'], fromEx['exceptionMessage']); // TypeError fail

// Own primitive fields such as code, errno and syscall are copied too.
const sysErr = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED', syscall: 'connect' });
console.log(ErrorMetadata.fromException(sysErr).get('code')); // ECONNREFUSED

// The field an error belongs to, under ErrorMetadata.FIELD_KEY ('field')
const fieldErr = Err.validation('Email.Invalid', 'Invalid format', ErrorMetadata.forField('email'));
console.log(ErrorMetadata.getField(fieldErr.metadata)); // email

// Descriptions grouped by field; an error without a field is grouped by its code
console.log(groupErrorsByField([fieldErr, Err.conflict('User.Exists', 'Taken')]));
// { email: [ 'Invalid format' ], 'User.Exists': [ 'Taken' ] }
```

`ErrorMetadata.fromException` sets `exceptionType`, `exceptionMessage` and `exceptionStackTrace` (not `exceptionStack`), plus a nested `innerException` map when `error.cause` is an `Error`. It also copies the error's own enumerable string, number and boolean fields, such as `code`, `errno`, `syscall` and `detail`, without replacing those keys. For an `AggregateError` it adds `innerExceptions`, a map from each index of `errors` to that error's details (a non-Error entry becomes a string). `ErrorMetadata.withStackTrace()` captures the current call stack under `stackTrace`. `getField` returns `undefined` when the field is missing or not a string. `groupErrorsByField(errors, { naming? })` groups the descriptions by `field` metadata, else by code; `naming` renames each segment of a field path (such as `toCamelCase` from `tsentials/string`) and keeps `[i]`.

---

## Entity base (DDD)

> **Deprecated, removed in 5.0.** `tsentials/entity` (`createEntityBase`, `createEntityBaseWithId`, `createSoftDeletable`, `DomainEvent` and the audit types) is deprecated. Declare the fields on your class instead. That is shorter than the forwarding getters the factories need, and ORMs can persist plain fields but not closure-backed getters. For audit and soft delete, use your ORM: TypeORM `@CreateDateColumn` and `@DeleteDateColumn`, MikroORM filters, Prisma `@updatedAt`, Drizzle `$onUpdate`.

```ts
interface DomainEvent {
  readonly occurredOn: Date;
}

interface OrderPlaced extends DomainEvent {
  readonly orderId: string;
}

class Order {
  readonly events: DomainEvent[] = [];

  constructor(readonly id: string) {}

  place(at: Date) {
    const placed: OrderPlaced = { orderId: this.id, occurredOn: at };
    this.events.push(placed);
  }

  pullEvents() {
    return this.events.splice(0);
  }
}

const order = new Order('o-1');
order.place(new Date('2024-06-01T00:00:00Z'));
const events = order.pullEvents();
console.log(events.length, order.events.length); // 1 0
```

Known issues that are not fixed before removal: `markAsDeleted` does not check that its date is valid (the audit setters throw `RangeError`), and nothing in tsentials reads `DomainEvent.timing`.

---

## HTTP

`fetchResult` returns network errors, parse errors and HTTP error responses as a failed `Result<T>`.

- The only rejection is the caller's own abort (`signal`), which rejects with the abort reason.
- The default timeout is 30 s. Set `timeout` to change it; `0` or `Infinity` disables it. On expiry the failure code is `Http.Timeout` (`Unexpected`).
- A 2xx JSON response with an empty or `null` body is a `NotFound` failure (code `NotFound`). `fetchResult.delete` treats it as a void success. 204, 205 and non-JSON responses are void successes.
- `responseType: 'text' | 'blob' | 'arrayBuffer'` reads a 2xx body in that form whatever its content type.
- A 2xx JSON body that does not parse is a `Validation` failure (code `SyntaxError`). A JSON request body that cannot be serialized (cycle, BigInt) is a `Validation` failure (code `TypeError`) and no request is sent. `RequestBuilder.json()` serializes in `send()` and never throws.
- An error status gives code `Http.<status>`, such as `Http.404`.

```ts no-run
import { fetchResult, RequestBuilder } from 'tsentials/http';

type User = { id: number; name: string };
const signal = AbortSignal.timeout(10_000);

const user = await fetchResult.get<User>('https://api.example.com/users/42', { signal, timeout: 5_000 });
console.log(user.ok ? user.value.name : user.errors[0]?.code); // Alice, or e.g. Http.404

await fetchResult.post('https://api.example.com/users', { name: 'Alice' });
await fetchResult.put('https://api.example.com/users/1', { name: 'Bob' });
await fetchResult.patch('https://api.example.com/users/1', { active: true });
await fetchResult.delete('https://api.example.com/users/1');
const csv = await fetchResult.get<string>('https://api.example.com/export.csv', { responseType: 'text' });
console.log(csv.ok); // true

const users = await RequestBuilder.get('https://api.example.com/users')
  .header('Authorization', 'Bearer token') // adds a value; Content-Type is replaced instead
  .query('page', '1')
  .query({ sort: 'name', q: undefined }) // record form; null/undefined are skipped
  .query('tag', ['a', 'b']) // tag=a&tag=b; a Date is sent as ISO 8601
  .timeout(5_000)
  .signal(signal)
  .send<User[]>();
console.log(users.ok); // true

// Every {id} placeholder is replaced with the URL-encoded value.
await RequestBuilder.get('https://api.example.com/users/{id}').route('id', 42).send<User>();

// Idempotency-Key: a fresh UUID when no key is given; every send() of this builder reuses it.
const created = await RequestBuilder.post('https://api.example.com/users')
  .idempotencyKey()
  .json({ name: 'Alice' })
  .send<User>();
console.log(created.ok); // true
```

Relative URLs stay relative and resolve as they do with plain `fetch`. `RequestBuilder.responseType()` sets the body type on a builder.

Failures carry response metadata under `HttpErrorMetadataKeys`: status, `Retry-After`, the ProblemDetails `code` and the replay flag. `withIdempotencyKey(init, key?)` adds the header to a plain `RequestInit`. Both `idempotencyKey()` and `withIdempotencyKey()` accept `{ idempotencyKeyGenerator }`, a `() => string` used instead of `crypto.randomUUID()`; it runs once per call and an invalid key throws `TypeError`. `idempotentRetryClassifier(method, hasKey)` is a `shouldRetry` for `ResiliencePolicy.withRetry` that never retries an unsafe method (anything but GET, HEAD, PUT, DELETE and OPTIONS) without a key.

### Response to Result

`responseToResult(response, options?)` turns a `Response` you already have into a `Result<T>` with the same rules as `fetchResult`: status mapping, problem+json errors, response metadata and body reading. Use it with native `fetch` or with any client that gives you the unread `Response`, such as ky with `throwHttpErrors: false`.

```ts
import { responseToResult } from 'tsentials/http';

const ok = new Response(JSON.stringify({ id: 7, name: 'Alice' }), {
  headers: { 'content-type': 'application/json' },
});
const user = await responseToResult<{ id: number; name: string }>(ok);
console.log(user.ok && user.value.name); // Alice

const problem = new Response(JSON.stringify({ detail: 'User 8 was not found.', errorCodes: ['User.NotFound'] }), {
  status: 404,
  headers: { 'content-type': 'application/problem+json' },
});
const missing = await responseToResult(problem);
console.log(missing.ok ? '' : missing.errors[0]?.code); // User.NotFound

const text = await responseToResult<string>(new Response('a,b'), { responseType: 'text' });
console.log(text.ok && text.value); // a,b
```

Options: `responseType` (as on `fetchResult`), `allowEmptyBody` (an empty JSON body is a void success, as for `fetchResult.delete`) and `signal` (when it is aborted, a failed body read rejects instead of becoming a failure).

### Status mapping

```ts
import { httpStatusToErrorType, HttpCodes } from 'tsentials/http';
import { ErrorType, errorTypeToHttpStatus } from 'tsentials/errors';

console.log(ErrorType[httpStatusToErrorType(422)]); // Validation
console.log(ErrorType[httpStatusToErrorType(HttpCodes.InternalServerError)]); // Unexpected
console.log(errorTypeToHttpStatus(ErrorType.Failure)); // 500
console.log(HttpCodes.TooEarly); // 425
```

| Status | ErrorType |
|--------|-----------|
| 400, 411, 413, 414, 415, 416, 417, 422 | `Validation` (no status maps to `Domain`) |
| 401, 407 | `Unauthorized` |
| 403 | `Forbidden` |
| 404, 410 | `NotFound` |
| 409, 412, 429 | `Conflict` |
| 408, ≥500 | `Unexpected` |
| anything else (402, 405, 406, other 4xx, 1xx to 3xx) | `Failure` |

The mapping is not the inverse of `errorTypeToHttpStatus`: 500 maps to `Unexpected`, while `Failure` maps back to 500. `HttpCodes` holds 40 typed status constants from 2xx to 5xx.

Error responses in `application/problem+json` (RFC 9457) are read by `problemDetailsToErrors`. An `errors` extension (list or dictionary) gives one `AppError` per entry; entries without a valid `type` are `Validation`. A dictionary key that `errorCodes` does not list is a field name: the error gets it as `field` metadata. An `errorCodes` extension keeps the server's domain codes, such as `User.NotFound` instead of `Http.404`. Otherwise `detail`, then `title`, becomes the description.

### Problem responses

Server side, these helpers write problem+json that `problemDetailsToErrors` and `fetchResult` read back.

```ts
import { resultToResponse, toProblemDetails, toProblemResponse } from 'tsentials/http';
import { Result } from 'tsentials/result';
import { Err } from 'tsentials/errors';

console.log(toProblemDetails([Err.notFound('User.NotFound', 'User 7 was not found.')]));
// {
//   type: 'https://tools.ietf.org/html/rfc9110#section-15.5.5',
//   title: 'Not Found',
//   status: 404,
//   detail: 'User 7 was not found.',
//   errorCodes: [ 'User.NotFound' ]
// }

console.log(resultToResponse(Result.success({ id: 7 })).status); // 200
console.log(resultToResponse(Result.ok()).status); // 204

const res = toProblemResponse([Err.validation('Name.Empty', 'Name is required')], {
  extensions: { traceId: 'abc' },
  headers: { 'cache-control': 'no-store' },
});
console.log(res.status, res.headers.get('content-type')); // 400 application/problem+json
```

The primary error is the one with the highest status (the first on a tie). It gives `status`, `title` and `detail`. `errorCodes` lists every code once, in order, and `errors` lists the `Validation` errors as `{ code, description }`. Options: `status`, `title`, `detail`, `typeUri`, `extensions` and, for responses, `headers`.

A body with a status of 500 or more hides exception details: `detail` is `SERVER_ERROR_DETAIL` (`An unexpected error occurred.`, also over the `detail` option), and the `extensions` members `exception`, `exceptionType`, `exceptionMessage`, `exceptionStackTrace`, `innerException`, `innerExceptions` and `stackTrace` are left out. `title`, `type` and `errorCodes` stay. This covers every error whose status is 500 or more, so a `Failure` error such as `Err.failure('Order.Locked', 'The order is locked.')` loses its description too; give such business errors a 4xx status with `statusOf`, or pass `exposeExceptionDetails: true` to keep everything, for example in development.

More options and helpers:

- `statusOf` gives the status of each error. The default is `defaultErrorStatus`: a `Conflict` `Http.PreconditionFailed` 412, `Http.PreconditionRequired` 428, `Http.UnsupportedMediaType` 415, `Http.PayloadTooLarge` 413, `Idempotency.KeyReused` 422, `Idempotency.InFlight` 409, the other key errors 400, and `errorTypeToHttpStatus(e.type)` for any other error. Pass `(e) => errorTypeToHttpStatus(e.type)` to use the type alone.
- `errorsShape` sets the shape of the `Validation` errors in `errors`: `'list'` (default) `[{ code, description }]`, `'dictionary'` `{ [code]: description[] }`, or `'byField'` `{ [field]: description[] }`. `byField` groups by the `field` metadata, else by the code (`groupErrorsByField` from `tsentials/errors`), and leaves the codes of the errors written under a field key out of `errorCodes`; `fieldName` renames each segment of a field path and keeps `[i]` (it applies only to `byField`). Each shape reads back with `problemDetailsToErrors`; `byField` gives one error per message with the field as code and `field` metadata, and every other error once. A `dictionary` written with `errorFields: { codes: false }` reads back with each code also as `field` metadata, since only `errorCodes` tells codes from fields.
- `errorFields: { codes, validationErrors, messages, allErrors }` picks the error members. `codes: false` leaves out `errorCodes`, `validationErrors: false` leaves out `errors` (whatever `errorsShape` is), `messages: true` adds the description of every error, and `allErrors: true` writes every error in `errors` as `Err.toJSON` gives it, which reads back exactly. In a body with exception details hidden, an error whose own status is 500 or more, and the primary error, are written in `allErrors` and `messages` with the description `SERVER_ERROR_DETAIL` and no metadata.
- `request` adds `instance` (the URL path, or `PUT /items/7` with `instance: 'methodAndPath'`) and `traceId` (from a valid `traceparent` header). The query string is never written.
- An `Idempotency.*` primary error adds a top-level `code`, and `Idempotency.InFlight` with finite, non-negative `retryAfterMs` metadata adds `retry-after`.
- `resultToResponse(result, { success: { status, headers } })` changes the success response. `resultToCreated(result, (v) => location)` answers 201 with `Location`. `resultToNoContent(result)` answers 204.

```ts
import { resultToCreated, toProblemDetails } from 'tsentials/http';
import { Result } from 'tsentials/result';
import { Err, ErrorMetadata } from 'tsentials/errors';
import { toCamelCase } from 'tsentials/string';

const request = new Request('https://example.com/items/7?page=2', {
  headers: { traceparent: '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01' },
});
const body = toProblemDetails([Err.validation('Http.PayloadTooLarge', 'Too big.')], { request });
console.log(body.status, body.title, body.instance, body['traceId']);
// 413 Payload Too Large /items/7 0af7651916cd43dd8448eb211c80319c

const crash = Err.unexpected('Db.Down', 'password authentication failed');
console.log(toProblemDetails([crash], { extensions: { exceptionMessage: 'secret' } }).detail);
// An unexpected error occurred.

const invalid = [
  Err.validation('Sku.Empty', 'Sku is required.', ErrorMetadata.forField('Items[0].Sku')),
  Err.validation('Order.Empty', 'The order has no items.'),
];
console.log(toProblemDetails(invalid, { errorsShape: 'byField', fieldName: toCamelCase }).errors);
// { 'items[0].sku': [ 'Sku is required.' ], 'Order.Empty': [ 'The order has no items.' ] }

const created = resultToCreated(Result.success({ id: 7 }), (item) => `/items/${item.id}`);
console.log(created.status, created.headers.get('location')); // 201 /items/7
```

### Server handlers

`withProblemDetails(handler, options?)` wraps a fetch-style handler `(request, ...rest)` so it always answers a `Response`. A returned `Response` is sent as is and a returned `Result` goes through `resultToResponse`. A throw caused by the request's own abort answers 499. Any other throw goes to `onError`, then to the first of `mappers` that returns a problem, then a `DomainError` answers its errors, and anything else answers 500 `An unexpected error occurred.` without the thrown message.

`readJsonBody(request, { maxBytes?, guard?, signal? })` reads a JSON body as a `Result`. A content type that is not JSON fails with `Http.UnsupportedMediaType`. A body over `maxBytes` (default 1 MiB; `0` or `Infinity` turns it off; NaN or a negative value rejects with a `RangeError`) fails with `Http.PayloadTooLarge`, and reading stops there. An empty or malformed body, or a value the `guard` rejects, fails with code `$`. All three are `Validation`; the problem helpers answer them with 415, 413 and 400. The caller's abort rejects.

```ts
import { readJsonBody, withProblemDetails } from 'tsentials/http';
import { Result } from 'tsentials/result';

const echo = withProblemDetails(async (request: Request) => {
  const body = await readJsonBody(request, { maxBytes: 100 });
  if (!body.ok) return body;
  if (body.value === 'crash') throw new Error('secret detail');
  return Result.success({ received: body.value });
});

const post = (body: string, type = 'application/json') =>
  new Request('https://example.com/echo', { method: 'POST', body, headers: { 'content-type': type } });

console.log((await echo(post('{"a":1}'))).status); // 200
console.log((await echo(post('a=1', 'application/x-www-form-urlencoded'))).status); // 415
console.log((await echo(post(`"${'x'.repeat(200)}"`))).status); // 413
const crashed = await echo(post('"crash"'));
console.log(crashed.status, ((await crashed.json()) as { detail: string }).detail);
// 500 An unexpected error occurred.
```

### Conditional requests

Helpers for RFC 9110 conditional requests on the standard `Request` and `Response` types.

```ts
import { checkIfMatch, formatETag, notModified } from 'tsentials/http';

const item = { id: 1, version: 7, updatedAt: new Date('2024-06-01T00:00:00Z') };
const etag = formatETag(item.version);
console.log(etag); // "7"

// GET: 304 when If-None-Match (weak comparison, * matches) or If-Modified-Since matches; otherwise undefined.
const get = new Request('https://example.com/items/1', { headers: { 'if-none-match': '"7"' } });
const cached = notModified(get, { etag, lastModified: item.updatedAt }, { 'cache-control': 'max-age=60' });
console.log(cached?.status); // 304

// PUT/PATCH/DELETE/POST: If-Match with strong comparison
const put = new Request('https://example.com/items/1', { method: 'PUT', headers: { 'if-match': '"6"' } });
const rejected = checkIfMatch(put, { etag }, { required: true });
console.log(rejected?.status); // 412
```

`checkIfMatch` answers 412 `Http.PreconditionFailed`, 428 `Http.PreconditionRequired` (with `required: true` and no header) or 400 `Http.InvalidIfMatch`, as problem+json with a `code` member, and returns `undefined` when the request may proceed. `ifMatches(request, current, options?)` runs the same check and returns a `VoidResult` whose failure is one of `ConditionalErrors`. `ifMatchVersion(request)` returns the value of a single strong `If-Match` tag (`"7"` gives `'7'`); for a version that `etagFromVersion` hashes it returns the hash, so compare with `ifMatches` against `etagFromVersion(version)` instead. `etagFromVersion(version)` returns a promise of `formatETag(version)`, a hash tag for a value that is not a valid opaque tag, or `undefined` for `null`, `undefined` and `''`. `withValidators(response, current)` copies a response and sets `ETag` and `Last-Modified`: `notModified(req, current) ?? withValidators(res, current)`. `computeETag(body)` makes a SHA-256 tag. `parseETagList` and `compareETags` expose the parsing and comparison. The `If-Match` check is not atomic with the write, so also pass the version as a concurrency token to the update.

### Blocked addresses (SSRF checks)

`isBlockedAddress` tells whether an IP literal is loopback, private, link-local, unique local, CGNAT, multicast, reserved or a documentation range.

```ts
import { isBlockedAddress } from 'tsentials/http';

console.log(isBlockedAddress('127.0.0.1')); // true
console.log(isBlockedAddress('10.1.2.3')); // true
console.log(isBlockedAddress('::1')); // true
console.log(isBlockedAddress('8.8.8.8')); // false
console.log(isBlockedAddress('127.1')); // true
```

Parsing is strict: anything that is not a plain IPv4 or IPv6 literal (`127.1`, `0177.0.0.1`, a host name) counts as blocked.

`checkOutboundUrl(url, options?)` checks a whole URL before a server-side request. It returns the parsed `URL`, or a `Forbidden` failure with code `Http.SsrfBlocked` and a `reason` in its metadata:

- `RequestNotAllowed`: not an absolute URL, not `https:` (`http:` too with `allowHttp`), or a port outside `allowedPorts`.
- `HostNotAllowed`: the host is in `blockedHosts`, or a host name cannot be resolved. Without a `resolve` option every host name is refused.
- `AddressNotAllowed`: an address is blocked by `isBlockedAddress` or `blockedNetworks` and is not in `allowedNetworks`.

`allowedHosts` lists host names that skip the address checks, such as an internal service. It is an exception list, not an allowlist. Host names in `blockedHosts` and `allowedHosts` compare case-insensitively, without a trailing dot, and an internationalized name matches its punycode form (`'bücher.example'` matches `xn--bcher-kva.example`).

```ts
import { checkOutboundUrl } from 'tsentials/http';

const resolve = async (host: string) => (host === 'internal.example' ? ['10.0.0.7'] : ['93.184.215.14']);

const pub = await checkOutboundUrl('https://api.example/data', { resolve });
console.log(pub.ok && pub.value.hostname); // api.example

const internal = await checkOutboundUrl('https://internal.example/', { resolve });
console.log(internal.ok ? '' : internal.errors[0]?.metadata?.get('reason')); // AddressNotAllowed

const plain = await checkOutboundUrl('http://8.8.8.8/');
console.log(plain.ok ? '' : plain.errors[0]?.metadata?.get('reason')); // RequestNotAllowed

const allowed = await checkOutboundUrl('https://10.1.2.3/', { allowedNetworks: ['10.1.0.0/16'] });
console.log(allowed.ok); // true
```

`guardedFetch(url, init?)` runs the check, calls `fetch` with `redirect: 'manual'`, and checks every redirect target again. It follows at most `maxRedirects` (default 5) redirects, then fails with `RedirectLimitExceeded`. A 303, or a 301/302 after a POST, switches to GET without a body. A redirect to another origin drops `Authorization`, `Cookie` and `Proxy-Authorization`. It returns the final `Response` whatever its status, so pass it to `responseToResult`. A network error is an `Unexpected` failure and a caller abort rejects. `timeout` (default 30 s, `0` or `Infinity` turns it off) covers `resolve` and every hop up to the final response headers. When it runs out the result is an `Unexpected` failure with code `Http.Timeout`, the same as `fetchResult`. Use it instead of `AbortSignal.timeout(...)` in `signal`, which would reject like a caller abort. An invalid CIDR throws a `TypeError` before any request.

```ts no-run
import { lookup } from 'node:dns/promises';
import { guardedFetch, responseToResult } from 'tsentials/http';
import { fromAsync } from 'tsentials/result';

const resolve = async (host: string) => (await lookup(host, { all: true })).map((a) => a.address);

const preview = await fromAsync(guardedFetch('https://example.com/page', { resolve }))
  .andThen((res) => responseToResult<string>(res, { responseType: 'text' }));
console.log(preview.ok); // true
```

DNS rebinding is not prevented: `fetch` resolves the host again, and that answer can differ from the checked one. Closing that gap needs a DNS lookup hook in the HTTP client itself.

---

## Union\<T\>

> **Deprecated, removed in 5.0.** `tsentials/union` (`Union<T>` and `Union.of`, `match`, `is`, `get`, `partition`, `groupBy`) is deprecated. Use a native discriminated union and a `switch` on `tag` with a `never` check, or ts-pattern `match(...).exhaustive()`. Replace `Union.groupBy` with `Object.groupBy(items, (i) => i.tag)` and `Union.partition` with `items.filter((i) => i.tag === tag)`, then `.map((i) => i.value)` to unwrap the values, because the old helpers returned values, not items.

```ts
type Shape =
  | { tag: 'circle'; value: { radius: number } }
  | { tag: 'rect'; value: { w: number; h: number } };

function area(shape: Shape): number {
  switch (shape.tag) {
    case 'circle':
      return Math.PI * shape.value.radius ** 2;
    case 'rect':
      return shape.value.w * shape.value.h;
    default: {
      const unhandled: never = shape; // a compile error when a tag is not handled
      throw new Error(`Unhandled tag: ${JSON.stringify(unhandled)}`);
    }
  }
}

const shapes: Shape[] = [
  { tag: 'circle', value: { radius: 1 } },
  { tag: 'rect', value: { w: 2, h: 3 } },
];
console.log(area(shapes[1]!)); // 6

const groups = Object.groupBy(shapes, (s) => s.tag);
console.log(groups.circle?.length, groups.rect?.length); // 1 1
```

---

## Time

Inject a `DateTimeProvider` instead of calling `new Date()`, and use the fake provider in tests.

```ts
import { SystemDateTimeProvider, createFakeDateTimeProvider } from 'tsentials/time';

console.log(SystemDateTimeProvider.utcNow() instanceof Date); // true
console.log(typeof SystemDateTimeProvider.utcNowMs()); // number

const fake = createFakeDateTimeProvider(new Date('2024-06-01T12:00:00Z'));
console.log(fake.utcNow().toISOString()); // 2024-06-01T12:00:00.000Z
fake.advance(1000);
console.log(fake.utcNow().toISOString()); // 2024-06-01T12:00:01.000Z
fake.setTime(new Date('2025-01-01T08:30:00Z'));
console.log(fake.utcNowDate().toISOString()); // 2025-01-01T00:00:00.000Z
```

The date helpers below are deprecated and will be removed in 5.0. They only work on the UTC calendar, and `getAge` reads "today" differently for a `Date` and for a provider. Use a date library instead:

| Deprecated | Use instead |
|------------|-------------|
| `nextDayOfWeek`, `previousDayOfWeek` | date-fns `nextDay`, `previousDay`; for `includeCurrent`, `date.getUTCDay() === day ? date : nextDay(date, day)` (likewise `previousDay`) |
| `toDateOnly` | date-fns `startOfDay` with `@date-fns/tz`, or `Temporal.PlainDate` |
| `toTimeOnly`, `TimeOnly` | `Temporal.PlainTime` |
| `getAge` | date-fns `differenceInYears`, or `Temporal.PlainDate` `until(other, { largestUnit: 'years' })` |
| `msToDate` | `Maybe.map(Maybe.from(ms), (n) => new Date(n))`; with a default, `Maybe.or(Maybe.map(Maybe.from(ms), (n) => new Date(n)), Maybe.some(defaultValue))` |
| `DayOfWeek` | `Date.getUTCDay()` numbers (Sunday = 0), or the date-fns `Day` type |

`DateTimeProvider`, `SystemDateTimeProvider` and `createFakeDateTimeProvider` stay.

```ts
import { Maybe } from 'tsentials/maybe';

const toDate = (ms: number | null | undefined) => Maybe.map(Maybe.from(ms), (n) => new Date(n));
console.log(Maybe.format(Maybe.map(toDate(1609459200000), (d) => d.toISOString()))); // Some(2021-01-01T00:00:00.000Z)
console.log(Maybe.isNone(toDate(null))); // true
```

The deprecated helpers still work in 4.x. They read dates on the UTC calendar and return new `Date` values.

```ts
import { nextDayOfWeek, DayOfWeek, getAge, toDateOnly, toTimeOnly, msToDate } from 'tsentials/time';
import { Maybe } from 'tsentials/maybe';

console.log(nextDayOfWeek(new Date('2024-06-15T10:00:00Z'), DayOfWeek.Monday).toISOString()); // 2024-06-17T10:00:00.000Z
console.log(getAge(new Date('2000-06-15'), new Date('2024-06-14'))); // 23
console.log(toDateOnly(new Date('2024-06-15T10:30:00Z')).toISOString()); // 2024-06-15T00:00:00.000Z
console.log(toTimeOnly(new Date('2024-06-15T10:30:15.250Z'))); // { hour: 10, minute: 30, second: 15, millisecond: 250 }
console.log(Maybe.getOrUndefined(Maybe.map(msToDate(1609459200000), (d) => d.toISOString()))); // 2021-01-01T00:00:00.000Z
console.log(Maybe.isNone(msToDate(null))); // true
```

- `nextDayOfWeek` and `previousDayOfWeek` move a full week when the date is already on that weekday, unless you pass `includeCurrent`.
- `getAge(birth, reference)` takes a `Date` or a `DateTimeProvider` as the reference and throws `RangeError` when the birth date is later. With a provider, "today" is in the provider's time zone (the system provider uses the host zone, the fake one UTC).

---

## Clone

`deepClone` is a recursive copy that never calls the native `structuredClone`, so it behaves the same on every runtime (Node, browsers, React Native/Hermes). It does not throw on functions or symbols.

```ts
import { deepClone, cloneArray, type Cloneable } from 'tsentials/clone';

const source = { user: { id: 1, tags: ['a', 'b'] }, at: new Date(0), lookup: new Map([['k', 'v']]) };
const copy = deepClone(source);
copy.user.tags.push('c');
console.log(source.user.tags); // [ 'a', 'b' ]
console.log(copy.at instanceof Date, copy.lookup.get('k')); // true v

// Circular references are kept.
const node: { self?: unknown } = {};
node.self = node;
const cyclic = deepClone(node);
console.log(cyclic.self === cyclic); // true

// Error subclasses keep their prototype, name and custom properties.
const err = deepClone(Object.assign(new TypeError('fail'), { code: 'ERR_X' }));
console.log(err instanceof TypeError, err.code); // true ERR_X

const fn = () => 42;
console.log(deepClone({ fn }).fn === fn); // true (functions by reference)
console.log(deepClone({ sym: Symbol('x') })); // { sym: undefined }

class Product implements Cloneable<Product> {
  constructor(readonly id: number) {}
  clone() {
    return new Product(this.id);
  }
}
console.log(cloneArray([new Product(1), new Product(2)]).map((p) => p.id)); // [ 1, 2 ]
```

`Set`, `URL`, `URLSearchParams` and typed arrays (with their buffer) are cloned. A `WeakMap` or `WeakSet` cannot be iterated, so it becomes an empty instance. `Blob`, `File`, `Promise` and functions are returned by reference. A symbol becomes `undefined`, and a `__proto__` own key (for example from `JSON.parse`) is dropped.

---

## Cancellation (AbortSignal)

Every operation that takes `{ signal }` follows one rule:

- The caller's abort propagates: the promise rejects with `signal.reason`. It never becomes a failure.
- Any other error, including an abort-like error while the caller's signal is not aborted, becomes a failure (`None` for `Maybe`).

This applies to `Result.tryAsync`, `Result.traverseAsync`, `Result.sequenceAsync`, `Maybe.fromTryAsync`, `RuleEngine.evaluateAsync`, `fetchResult` and `ResiliencePolicy.execute`.

`Validator.validateAsync` differs: a caller abort rejects with `signal.reason`, and an exception thrown by an async rule predicate or by `configure` rejects too. It is never turned into a failure. Use `mustAsync` predicates that return `false` for validation failures.

`fromStandardSchemaAsync` differs the same way: a caller abort rejects with `signal.reason`, and an exception thrown by the schema's `validate` rejects too. Only the schema's issues become a failure.

```ts
import { Result, isCallerAbort } from 'tsentials/result';

const slow = (signal?: AbortSignal) =>
  new Promise<string>((resolve, reject) => {
    const t = setTimeout(() => resolve('done'), 1_000);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(signal.reason);
    });
  });

const ctrl = new AbortController();
const pending = Result.tryAsync(slow, { signal: ctrl.signal });
ctrl.abort();
try {
  await pending;
} catch (e) {
  console.log(isCallerAbort(e, ctrl.signal)); // true
}

// Any other error is a failure.
const failed = await Result.tryAsync(async () => {
  throw new Error('network down');
});
console.log(failed.ok); // false
```

Helpers: `isAbortError(e)`, `isCallerAbort(e, signal)`, `rethrowIfAborted(e, signal)`, `throwIfAborted(signal)`, `withAbort(promise, signal)`.

---

## JSON

JSON parsing and stringifying that return `Result<T>` instead of throwing.

```ts
import { Result } from 'tsentials/result';
import { safeJsonParse, safeJsonStringify, parseAndValidate, isJson, isJsonObject, isJsonArray, isJsonPrimitive, type Json } from 'tsentials/json';

const parsed = safeJsonParse('{"name":"Alice","age":30}');
console.log(parsed); // { ok: true, value: { name: 'Alice', age: 30 } }
console.log(Result.firstError(safeJsonParse('{bad')).code); // Json.SyntaxError

console.log(safeJsonStringify({ id: 1, tags: ['a'] })); // { ok: true, value: '{"id":1,"tags":["a"]}' }
const cyclic: { [key: string]: Json } = {};
cyclic['self'] = cyclic;
console.log(Result.firstError(safeJsonStringify(cyclic)).code); // Json.StringifyFailed

interface User {
  name: string;
  age: number;
}
const isUser = (v: unknown): v is User => isJsonObject(v) && typeof v['name'] === 'string' && typeof v['age'] === 'number';

const user = parseAndValidate<User>('{"name":"Alice","age":30}', isUser);
console.log(user.ok && user.value.name); // Alice
console.log(Result.firstError(parseAndValidate<User>('{"name":1}', isUser)).code); // Json.TypeValidationError

console.log(isJsonPrimitive('hello'), isJsonArray([1, 2])); // true true
console.log(isJsonObject({ a: 1 }), isJsonObject(new Date())); // true false
console.log(isJson({ nested: [1, null] })); // true
console.log(isJson({ fn: () => {} }), isJson({ key: undefined }), isJson({ n: NaN })); // false false false
console.log(isJson(cyclic)); // false (a cycle returns false instead of throwing)
```

| Code | Cause |
|------|-------|
| `Json.SyntaxError` | `JSON.parse` failed on malformed input |
| `Json.ValidationError` | `safeJsonParse`: a number is too large to represent, such as `1e400` (it parses to `Infinity`) |
| `Json.TypeValidationError` | `parseAndValidate`: the type guard returned `false` |
| `<path>.Invalid` | `parseAndValidate` with a Standard Schema: one error per issue |
| `Json.StringifyFailed` | `JSON.stringify` failed, for example on a cycle |

`parseAndValidate` also takes a Standard Schema (zod, valibot, ...) in place of the guard. Each issue becomes `Err.validation('<path>.Invalid', message)`, as in [`fromStandardSchema`](#standard-schema).

```ts
import { parseAndValidate } from 'tsentials/json';
import type { StandardSchemaV1 } from 'tsentials/validation';

const idSchema: StandardSchemaV1<unknown, { id: number }> = {
  '~standard': {
    version: 1,
    vendor: 'example',
    validate: (v) =>
      typeof (v as { id?: unknown }).id === 'number'
        ? { value: v as { id: number } }
        : { issues: [{ message: 'id must be a number', path: ['id'] }] },
  },
};

console.log(parseAndValidate('{"id":7}', idSchema)); // { ok: true, value: { id: 7 } }
const wrong = parseAndValidate('{"id":"x"}', idSchema);
console.log(!wrong.ok && wrong.errors[0]?.code); // id.Invalid
```

`isJsonObject` accepts plain objects only and rejects `Date`, `Map`, `RegExp` and class instances.

### Polymorphic JSON with `defineDiscriminated`

`defineDiscriminated<T>(spec)` reads and writes JSON objects that name their variant in a discriminator property (default `'$type'`). `T` maps each variant name to its fields. The decoded value is a plain TypeScript discriminated union, `Discriminated<T>`: each member is `{ type: K } & T[K]`, so `switch (value.type)` narrows it and a missing case is a compile error.

```ts
import { Result } from 'tsentials/result';
import { Err } from 'tsentials/errors';
import { defineDiscriminated, type Discriminated, type JsonObject } from 'tsentials/json';

type Shapes = { circle: { radius: number }; rect: { w: number; h: number } };
type Shape = Discriminated<Shapes>;

const num = (fields: JsonObject, key: string): Result<number> => {
  const v = fields[key];
  return typeof v === 'number' ? Result.success(v) : Result.failure(Err.validation(`Shape.${key}`, `${key} must be a number.`));
};

const ShapeJson = defineDiscriminated<Shapes>({
  name: 'Shape',
  variants: {
    circle: { aliases: ['round'], decode: (f) => Result.map(num(f, 'radius'), (radius) => ({ radius })) },
    rect: { wire: 'rectangle', decode: (f) => Result.map(Result.combine(num(f, 'w'), num(f, 'h')), ([w, h]) => ({ w, h })) },
  },
});

const area = (s: Shape): number => {
  switch (s.type) {
    case 'circle':
      return Math.round(Math.PI * s.radius ** 2);
    case 'rect':
      return s.w * s.h;
  }
};

const parsed = ShapeJson.parse('{"$type":"rectangle","w":2,"h":3}');
console.log(parsed.ok && parsed.value); // { w: 2, h: 3, type: 'rect' }
console.log(parsed.ok && area(parsed.value)); // 6
console.log(ShapeJson.encode({ type: 'circle', radius: 1 })); // { '$type': 'circle', radius: 1 }
console.log(Result.firstError(ShapeJson.decode({ $type: 'hexagon' })).description);
// Unknown Shape '$type' value 'hexagon'. Allowed: circle, rectangle.
```

| Code | Cause |
|------|-------|
| `Json.NotAnObject` | The value is not a plain object |
| `Json.MissingDiscriminator` | The discriminator property is missing or not a string |
| `Json.UnknownDiscriminator` | No variant has that wire name or alias (matching is case-sensitive); the description lists the allowed values |

Each variant has `decode(fields)` returning `Result`, and optional `wire` (default: the variant name), `aliases` (also accepted by `decode`) and `encode`. `decode` gets the fields without the discriminator property. `encode` writes the discriminator first; without a variant `encode` it copies the value's own fields except `type`. A repeated wire name or alias, or an empty `variants`, throws `TypeError` at definition time. Variant types must not have their own `type` field (a compile error). Return plain objects from `decode`: the decoded value copies their own fields, so a class instance loses its prototype. The default `encode` suits JSON-shaped fields only; give an `encode` for a variant with a `Date`, `bigint`, `undefined` or class field. Variant names that are numbers become strings: `{ 1: ... }` gives `type: '1'`. `encode` throws `TypeError` for a value whose `type` is not a variant. Pass `T` explicitly: inference fails when a variant has an `encode` with an untyped parameter.

---

## pipe and flow

```ts
import { pipe, flow, identity, constant } from 'tsentials/function';

// pipe threads a value through unary functions (up to 15 steps, fully typed).
console.log(pipe(5, (n) => n * 2, (n) => n + 1, (n) => String(n))); // 11

// flow composes functions into a reusable one (up to 9 steps, fully typed).
const doubleAndStringify = flow((n: number) => n * 2, (n) => String(n));
console.log(doubleAndStringify(5)); // 10

console.log(identity(42)); // 42
console.log(constant(true)()); // true
```

`pipe` is typed for up to 15 functions and `flow` for up to 9. Split a longer `pipe` into two calls, or nest one `flow` in another. `flip` is deprecated: write the swap inline, such as `(b, a) => f(a, b)`.

---

## NonEmptyArray\<T\>

An array type with at least one element, so `head` and `last` need no null check.

```ts
import { type NonEmptyArray, asNonEmptyArray, isNonEmpty, head, last } from 'tsentials/array';
import { Maybe } from 'tsentials/maybe';

const items: NonEmptyArray<string> = ['a', 'b', 'c'];
console.log(head(items), last(items)); // a c
console.log(items.slice(1), items.slice(0, -1)); // [ 'b', 'c' ] [ 'a', 'b' ]

console.log(Maybe.isNone(asNonEmptyArray([]))); // true
console.log(Maybe.getOrUndefined(asNonEmptyArray([1, 2]))); // [ 1, 2 ]

const values: number[] = [1, 2, 3];
if (isNonEmpty(values)) console.log(head(values)); // 1

// A readonly array narrows to ReadonlyNonEmptyArray and stays readonly.
const frozen: readonly number[] = [4, 5];
if (isNonEmpty(frozen)) console.log(last(frozen)); // 5

// Build one with an annotated literal; narrow the result of map with isNonEmpty.
const withZero: NonEmptyArray<number> = [0, ...values];
const upper = items.map((s) => s.toUpperCase());
if (isNonEmpty(upper)) console.log(head(upper), withZero); // A [ 0, 1, 2, 3 ]
```

`tail`, `init`, `prepend`, `append`, `toArray` and `NonEmptyArray.map`, `filter`, `reverse` and `sort` are deprecated. Use the array methods (`slice(1)`, `slice(0, -1)`, `map`, `filter`, `[...xs].reverse()`, `[...xs].sort(compare)`) and narrow with `isNonEmpty` when you need a `NonEmptyArray` again.

---

## Eq\<T\> and Ord\<T\>

`Eq<A>` has `equals(a, b)`. `Ord<A>` extends it with `compare(a, b)`, which returns `-1 | 0 | 1`.

```ts
import { Eq } from 'tsentials/eq';
import { Ord, reverse } from 'tsentials/ord';

interface User {
  readonly id: number;
  readonly name: string;
  readonly age: number;
}

// Instances: Eq.strict, Eq.string, Eq.number, Eq.boolean, Eq.date; Ord.number, Ord.string, Ord.boolean, Ord.date
const eqUser = Eq.struct<User>({ id: Eq.number, name: Eq.string, age: Eq.number });
console.log(eqUser.equals({ id: 1, name: 'A', age: 30 }, { id: 1, name: 'A', age: 30 })); // true

const eqById = Eq.contramap(Eq.number, (u: User) => u.id);
console.log(eqById.equals({ id: 1, name: 'A', age: 30 }, { id: 1, name: 'B', age: 9 })); // true
console.log(Eq.getArrayEq(Eq.number).equals([1, 2], [1, 2])); // true

const carol: User = { id: 1, name: 'Carol', age: 35 };
const alice: User = { id: 2, name: 'Alice', age: 30 };
const byAge = Ord.contramap(Ord.number, (u: User) => u.age);

console.log([carol, alice].sort(byAge.compare).map((u) => u.name)); // [ 'Alice', 'Carol' ]
console.log([alice, carol].sort(reverse(byAge).compare).map((u) => u.name)); // [ 'Carol', 'Alice' ]
console.log(byAge.compare(carol, alice) <= 0 ? carol.name : alice.name); // Alice (the younger)

// Field by field, stops at the first difference.
const byNameThenAge = Ord.struct({ name: Ord.string, age: Ord.number });
console.log(byNameThenAge.compare(alice, carol)); // -1
```

Pass `ord.compare` to `Array.prototype.sort`; copy the array first (`[...xs]`) to keep the original. `sortBy`, `min`, `max`, `clamp`, `between` and `betweenExclusive` are deprecated: write the comparison with `ord.compare` instead.

---

## Predicate\<T\>

> **Deprecated, removed in 5.0.** `tsentials/predicate` (`Predicate<T>`, `Refinement<A, B>` and `Predicate.from`, `refinement`, `and`, `or`, `not`, `all`, `any`, `andRefinement`, `toRule`) is deprecated. Use plain functions: `p(x)` replaces `p.test(x)`, and `&&`, `||`, `!`, `every` and `some` replace the combinators. Replace `toRule(p, err)` with `RuleEngine.fromPredicate(p, err)`.

```ts
import { Err } from 'tsentials/errors';
import { RuleEngine } from 'tsentials/rules';

interface User {
  readonly age: number;
  readonly isActive: boolean;
}

const isAdult = (u: User) => u.age >= 18;
const isActive = (u: User) => u.isActive;
const user: User = { age: 20, isActive: true };

console.log(isAdult(user) && isActive(user)); // true
console.log([isAdult, isActive].every((p) => p(user))); // true

// A refinement is a plain type guard.
const isString = (v: unknown): v is string => typeof v === 'string';
const input: unknown = 'hello';
if (isString(input)) console.log(input.toUpperCase()); // HELLO

const adultRule = RuleEngine.fromPredicate(isAdult, Err.validation('User.Minor', 'Must be 18 or older'));
console.log(RuleEngine.evaluate(adultRule, user).ok); // true
```

---

## These\<E, A\>

> **Deprecated, removed in 5.0.** `tsentials/these` is deprecated. For a value with warnings, return `Result<{ value: T; warnings: AppError[] }>`. If you need lawful These semantics, use `These` from fp-ts. Known issue, not fixed before removal: `These.flatMap` on a `Both` drops a left side, the original one when the function returns a `Left` and the new one when it returns a `Both`.

```ts
import { Err, type AppError } from 'tsentials/errors';
import { Result } from 'tsentials/result';

type WithWarnings<T> = { value: T; warnings: AppError[] };

const parseAge = (raw: string): Result<WithWarnings<number>> => {
  const age = Number(raw);
  if (Number.isNaN(age)) return Result.failure(Err.validation('Age.NaN', 'Not a number'));
  if (age < 0) return Result.success({ value: 0, warnings: [Err.validation('Age.Negative', 'Clamped to 0')] });
  return Result.success({ value: age, warnings: [] });
};

const parsed = parseAge('-5');
if (parsed.ok) console.log(parsed.value.value, parsed.value.warnings[0]?.code); // 0 Age.Negative
```

---

## Tree\<T\>

`Tree<T>` is `{ value: T; forest: Tree<T>[] }`.

```ts
import { Tree, drawTree } from 'tsentials/tree';

const tree = Tree.of('Electronics', [
  Tree.of('Phones', [Tree.leaf('iPhone'), Tree.leaf('Android')]),
  Tree.leaf('Laptops'),
]);

console.log(Tree.toArray(tree)); // [ 'Electronics', 'Phones', 'iPhone', 'Android', 'Laptops' ]
console.log(Tree.size(tree)); // 5
console.log(Tree.toArray(Tree.map(tree, (s) => s.length))); // [ 11, 6, 6, 7, 7 ]
console.log(Tree.find(tree, (v) => v === 'iPhone')?.value); // iPhone
console.log(Tree.findAll(tree, (v) => v.length > 6).map((n) => n.value)); // [ 'Electronics', 'Android', 'Laptops' ]
// filter keeps a parent when any descendant matches; null when nothing matches.
console.log(Tree.toArray(Tree.filter(tree, (v) => v === 'Android')!)); // [ 'Electronics', 'Phones', 'Android' ]

// fold is a post-order reduction.
console.log(Tree.fold(tree, (_value, children: readonly number[]) => 1 + children.reduce((a, b) => a + b, 0))); // 5

console.log(drawTree(tree));
// Electronics
// ├── Phones
// │   ├── iPhone
// │   └── Android
// └── Laptops
```

`Tree.toArray` is pre-order, and `Tree.toArrayWithDepth` adds each node's depth. Every function walks the tree with an explicit stack, so a tree 100k levels deep does not overflow the call stack.

---

## Record

> **Deprecated, removed in 5.0.** `tsentials/record` is deprecated. Use the native `Object` functions and spread syntax: `Object.keys`, `Object.values` and `Object.entries`; `Object.hasOwn` for `has`; `Object.fromEntries` over mapped or filtered entries for `map`, `filter` and `filterMap`; `{ ...r, [k]: v }` for `upsert`; rest destructuring for `remove` and `omit`; `Object.groupBy` for `partition`. `pick`, `omit`, `mapValues` and `pickBy` from remeda or es-toolkit also work. `Object.fromEntries` creates a `__proto__` key as an own property, so it is as safe as the old helpers.

```ts
const users = { a: { name: 'Alice' }, b: { name: 'Bob' } };
console.log(Object.fromEntries(Object.entries(users).map(([k, u]) => [k, u.name]))); // { a: 'Alice', b: 'Bob' }
console.log(Object.fromEntries(Object.entries(users).filter(([, u]) => u.name !== 'Bob'))); // { a: { name: 'Alice' } }

const scores = { math: 90, art: 40, science: 75 };
console.log({ ...scores, art: 55 }); // { math: 90, art: 55, science: 75 }
const { art: _art, ...withoutArt } = scores;
console.log(withoutArt); // { math: 90, science: 75 }
console.log(Object.hasOwn(scores, 'math'), Object.keys(scores).length); // true 3

const { pass = [], fail = [] } = Object.groupBy(Object.entries(scores), ([, v]) => (v >= 60 ? 'pass' : 'fail'));
console.log(Object.fromEntries(pass), Object.fromEntries(fail)); // { math: 90, science: 75 } { art: 40 }
```

---

## String

```ts
import { toPascalCase, toCamelCase, toKebabCase, toSnakeCase, toMacroCase, toTrainCase, toTitleCase, toUnderscoreCamelCase } from 'tsentials/string';

console.log(toPascalCase('hello world')); // HelloWorld
console.log(toCamelCase('hello-world')); // helloWorld
console.log(toKebabCase('HelloWorld')); // hello-world
console.log(toSnakeCase('helloWorld')); // hello_world
console.log(toMacroCase('hello world')); // HELLO_WORLD
console.log(toTrainCase('hello world')); // Hello-World
console.log(toTitleCase('hello world foo')); // Hello World Foo
console.log(toUnderscoreCamelCase('helloWorld')); // _helloWorld
console.log(toSnakeCase('Hello123World')); // hello_123_world
```

The functions split camelCase, PascalCase and mixed input in any script. Any character that is not a letter, combining mark or digit separates words, and a run of digits is its own word.

Import them from `tsentials/string`. The copies exported from the root `tsentials` entry are deprecated and will be removed in 5.0.

---

## UUID

Version 7 ids (RFC 9562) start with a 48-bit Unix millisecond timestamp, followed by random bits from `crypto.getRandomValues`. They sort by creation time, which keeps database indexes compact.

```ts
import { uuidv7, monotonicUuidv7, uuidv5, createUuidv5, UuidNamespaces } from 'tsentials/uuid';
import { createHash } from 'node:crypto';

console.log(uuidv7().length); // 36
console.log(uuidv7(new Date('2024-06-01T00:00:00Z')).slice(0, 13)); // 018fd118-9400

const a = monotonicUuidv7();
const b = monotonicUuidv7();
console.log(a < b); // true

// Version 5 ids are deterministic: the same namespace and name give the same id.
console.log(await uuidv5(UuidNamespaces.dns, 'python.org')); // 886313e1-3b8a-5372-9b90-0c9aee199e5d

// A sync variant with your own SHA-1
const uuidv5Sync = createUuidv5((d) => createHash('sha1').update(d).digest());
console.log(uuidv5Sync(UuidNamespaces.dns, 'python.org')); // 886313e1-3b8a-5372-9b90-0c9aee199e5d
```

- `uuidv7(at)` takes a `Date`, Unix milliseconds or a clock with `utcNowMs()` (such as a `DateTimeProvider`). It floors the milliseconds, throws `RangeError` when they are NaN (an Invalid Date included) or outside `0..2^48 - 1`, and does not touch the `monotonicUuidv7` state.
- `monotonicUuidv7` always sorts after the previous `monotonicUuidv7()` in the same process. It puts an 18-bit counter in `rand_a` and the 6 bits after the variant. The counter restarts at zero on each new millisecond. When it overflows, or the clock goes back, the timestamp moves one millisecond ahead so order holds. Use `uuidv7` when ids only need to be unique and roughly ordered.
- `uuidv5` hashes with Web Crypto SHA-1 and returns a promise. The name is a string (hashed as UTF-8) or a `Uint8Array`. An invalid namespace or a string with a lone surrogate makes `uuidv5` reject and the `createUuidv5` function throw, both with `TypeError`. `UuidNamespaces` holds the RFC `dns`, `url`, `oid` and `x500` namespaces.

### SQL Server ids and short base64url ids

`sqlServerUuid()` makes a version 8 id for a SQL Server `uniqueidentifier` key. SQL Server compares the last 6 bytes first, so the timestamp goes there. Each id sorts after the previous one in SQL Server order. It does not sort in string order.

`uuidToBase64Url` writes the 16 bytes of a UUID as 22 base64url characters. `uuidFromBase64Url` reads them back and returns a `Result<string>`.

```ts
import { sqlServerUuid, uuidFromBase64Url, uuidToBase64Url } from 'tsentials/uuid';

const id = sqlServerUuid();
console.log(id[14]); // 8

const uuid = '0198c5a1-2f3b-7c4d-8e5f-6a7b8c9d0e1f';
console.log(uuidToBase64Url(uuid)); // ocWYATsvTXyOX2p7jJ0OHw
console.log(uuidToBase64Url(uuid, { byteOrder: 'rfc' })); // AZjFoS87fE2OX2p7jJ0OHw

const back = uuidFromBase64Url('ocWYATsvTXyOX2p7jJ0OHw');
console.log(back.ok && back.value); // 0198c5a1-2f3b-7c4d-8e5f-6a7b8c9d0e1f

const bad = uuidFromBase64Url('not-an-id');
console.log(!bad.ok && bad.errors[0]?.code); // Uuid.InvalidBase64Url
```

- `byteOrder: 'guid'` (the default) uses the Microsoft GUID byte layout: bytes 0-3, 4-5 and 6-7 are reversed. `'rfc'` keeps the bytes in the order of the hex string. Read an id back with the order it was written in.
- `uuidToBase64Url` takes only the hyphenated 36-character form, in any case. Anything else throws `TypeError`.
- `uuidFromBase64Url` takes exactly 22 base64url characters, without padding, and returns a lowercase id. Anything else is a Validation failure `Uuid.InvalidBase64Url`. The 4 unused low bits of the last character are ignored.
- `sqlServerUuid` uses an 18-bit counter like `monotonicUuidv7`, with its own state. Order holds within one process.

---

## Validation

Eager, `Result`-based model validation (`tsentials/validation`).

- The default cascade is `Stop`: the first failure on a chain skips the rest of that chain. `cascade(CascadeMode.Continue)` collects every failure.
- Every built-in rule skips `null` and `undefined` except `notNull`, `notEmpty` and `equal`. Put `notEmpty()` first to require a value.
- The error code is `<path>.<Rule>`, such as `address.city.NotEmpty`.
- `emailAddress` is deprecated. Check the shape with `matches(pattern)` or `must(predicate, code, message)`, and confirm the address by sending mail to it.

```ts
import { Validator, CascadeMode, type RuleContext } from 'tsentials/validation';
import { RuleEngine } from 'tsentials/rules';
import { Result } from 'tsentials/result';

type User = { name: string; email: string; address: { city: string }; items: { sku: string }[] };
const user: User = { name: '', email: 'nope', address: { city: '' }, items: [{ sku: '' }] };
const codes = (r: Result<unknown>) => (r.ok ? 'ok' : r.errors.map((e) => e.code).join(', '));

const r = Validator.validate(user, (rules) => {
  rules.for('name').notEmpty().maxLength(50);
  rules.for('email').notEmpty().matches(/^[^@\s]+@[^@\s]+\.[^@\s]+$/);
  rules.for('address.city').notEmpty();
  rules.forEach('items', (item) => {
    item.for('sku').notEmpty();
  });
});
console.log(codes(r)); // name.NotEmpty, email.Matches, address.city.NotEmpty, items[0].sku.NotEmpty

class UserValidator extends Validator<User> {
  protected configure(rules: RuleContext<User>) {
    rules.for('name').notEmpty().cascade(CascadeMode.Continue).minLength(3).maxLength(5);
  }
}
const valid = new UserValidator().validate({ ...user, name: 'Alice' });
console.log(valid.ok && valid.value.name); // Alice (success carries the instance)
console.log(codes(new UserValidator().validate({ ...user, name: 'Al' }))); // name.MinLength
console.log(codes(RuleEngine.evaluate(new UserValidator().toRule(), user))); // name.NotEmpty

// Async: await every async rule inside the callback.
const taken = new Set(['a@x.io']);
const asyncResult = await Validator.validateAsync({ ...user, email: 'a@x.io' }, async (rules, _model, signal) => {
  await rules.for('email').mustAsync(async (e) => !taken.has(e), 'Email.Taken', 'Already used');
});
console.log(codes(asyncResult)); // Email.Taken

// As a railway step
console.log(codes(Validator.validateWith(Result.success(user), (rules) => rules.for('name').notEmpty()))); // name.NotEmpty
```

Other rules: `must(pred)`, `must(pred, code, message)`, `notNull`, `length`, `matches`, `greaterThan`, `inclusiveBetween`, `minCount`, `isDefinedEnum`, `isOneOf`, `setValidator`, `satisfies(rule)`. `validate()` throws `TypeError` when `configure` returns a promise or leaves an async rule un-awaited. `validateAsync` rejects on a caller abort and on an exception in an async predicate (see [Cancellation](#cancellation-abortsignal)).

### Field metadata

A failure recorded by a rule on `rules.for(path)` carries `field` metadata: the property path. Read it with `ErrorMetadata.getField(error.metadata)`. This holds for built-in rules (with the default or a string message), `must`, `mustAsync` and `addError(code, description)`. An `AppError` you pass in (as a message or to `addError(error)`), the errors of `satisfies`, and `rules.addFailure` are recorded as they are, without a field. `setValidator` qualifies the nested field (`city` becomes `address.city`) and sets the parent path on a nested error that has none; other metadata keys are kept.

```ts
import assert from 'node:assert/strict';
import { ErrorMetadata } from 'tsentials/errors';
import { Validator } from 'tsentials/validation';

const order = { email: 'ann', address: { city: '' } };

const result = Validator.validate(order, (rules) => {
  rules.for('email').must((e) => e.includes('@'), 'Email.Invalid', 'Invalid email.');
  rules.for('address.city').addError('City.Unknown', 'We do not ship there.');
  rules.addFailure('Order.Closed', 'Orders are closed.');
});

assert.equal(result.ok, false);
if (!result.ok) {
  assert.deepEqual(
    result.errors.map((e) => ErrorMetadata.getField(e.metadata)),
    ['email', 'address.city', undefined],
  );
}
```

`Err.equals` and `toEqual` compare metadata, so a test that compares a whole validation error must include the field: `Err.validation(code, description, ErrorMetadata.forField('email'))`.

### Standard Schema

`fromStandardSchema(schema, value)` validates with any [Standard Schema](https://standardschema.dev) (zod, valibot, arktype, effect Schema) and returns a `Result`. Each issue becomes `Err.validation('<path>.Invalid', message)`. The path has the same format as `Validator` codes (`address.city`, `items[0].sku`). An issue without a path has the code `Invalid`.

```ts
import { fromStandardSchema, fromStandardSchemaAsync, type StandardSchemaV1 } from 'tsentials/validation';

// A hand-written schema. A zod or valibot schema works the same way.
const userSchema: StandardSchemaV1<unknown, { name: string }> = {
  '~standard': {
    version: 1,
    vendor: 'example',
    validate: (value) => {
      const name = (value as { name?: unknown }).name;
      return typeof name === 'string' && name !== ''
        ? { value: { name } }
        : { issues: [{ message: 'Name is required.', path: ['name'] }] };
    },
  },
};

console.log(fromStandardSchema(userSchema, { name: 'Ada' })); // { ok: true, value: { name: 'Ada' } }
const bad = fromStandardSchema(userSchema, {});
console.log(!bad.ok && bad.errors[0]?.code, !bad.ok && bad.errors[0]?.description); // name.Invalid Name is required.

const checked = await fromStandardSchemaAsync(userSchema, { name: 'Bo' }, { signal: AbortSignal.timeout(1_000) });
console.log(checked.ok); // true
```

`fromStandardSchema` throws a `TypeError` when the schema validates asynchronously; use `fromStandardSchemaAsync` for those. `fromStandardSchemaAsync` rejects on a caller abort and when the schema throws.

---

## Resilience

`ResiliencePolicy` (`tsentials/resilience`) adds retry, timeout and fallback around a `Result`-returning action.

- A policy is immutable. Each `with…` returns a new policy and adds its strategy inside the previous ones, so the first one added is the outermost. `withFallback` is always outermost.
- `execute` never rejects, except with the caller's abort reason.
- A failure is retried when its first error is not `Validation`, `Domain`, `NotFound`, `Unauthorized` or `Forbidden`. Thrown values are retried too.
- `maxAttempts` counts retries, so the action runs at most `maxAttempts + 1` times.

```ts
import { ResiliencePolicy, retryIfFailed } from 'tsentials/resilience';
import { Result } from 'tsentials/result';
import { Err } from 'tsentials/errors';

let calls = 0;
const flaky = async (signal: AbortSignal) => {
  calls++;
  return calls < 3 ? Result.failure<string>(Err.unexpected('Net.Down', 'down')) : Result.success('data');
};

const policy = ResiliencePolicy.create<string>()
  .withRetry({ maxAttempts: 3, delay: 10 }) // defaults: 3 retries, 1000 ms, exponential
  .withTimeout(5_000); // per attempt; failure code 'Resilience.Timeout'

console.log(await policy.execute(flaky), calls); // { ok: true, value: 'data' } 3

const cached = await ResiliencePolicy.create<string>()
  .withFallback(() => 'cached')
  .execute(async () => Result.failure<string>(Err.failure('Api.Down', 'down')));
console.log(cached); // { ok: true, value: 'cached' }

// Not retried: the first error is Validation.
let validationCalls = 0;
await retryIfFailed(
  async () => {
    validationCalls++;
    return Result.failure(Err.validation('Bad.Input', 'bad'));
  },
  { maxAttempts: 2, delay: 10 },
);
console.log(validationCalls); // 1
```

- `executeValue(fn)` wraps a plain return value as a success.
- `withRetry({ shouldRetry })` replaces the retryable check; a predicate that throws stops retrying.
- A failure with `retryAfterMs` metadata (set by `fetchResult` from a `Retry-After` header) waits at least that long, capped at `maxRetryAfterMs` (default 30 s).
- `useJitter: true` multiplies each backoff delay by `0.75 + 0.5 * Math.random()`. `maxDelay` (0 to 1 day) caps the backoff after jitter. Neither applies to the `retryAfterMs` wait, and both work with `retryIfFailed`.

### Circuit breaker

`withCircuitBreaker`, `CircuitBreakerOptions` and the `circuitBreaker` option of `ResiliencePolicy.create` are deprecated and will be removed in 5.0. In 4.x an open circuit still fails with `Resilience.CircuitBroken`. Use the circuit breaker of a dedicated library such as cockatiel. The breaker counts thrown errors, so throw on a retryable failure inside it and map cockatiel's `BrokenCircuitError` to `ResilienceErrorCode.CircuitBroken`:

```ts no-run
import { isRetryable, ResilienceErrorCode, ResiliencePolicy } from 'tsentials/resilience';
import { Result } from 'tsentials/result';
import { Err } from 'tsentials/errors';
import { fetchResult } from 'tsentials/http';

// Stand-ins for: import { circuitBreaker, handleAll, ConsecutiveBreaker, BrokenCircuitError } from 'cockatiel';
// const breaker = circuitBreaker(handleAll, { halfOpenAfter: 30_000, breaker: new ConsecutiveBreaker(5) });
declare class BrokenCircuitError extends Error {}
declare const breaker: { execute<T>(fn: (context: { signal: AbortSignal }) => Promise<T>, signal?: AbortSignal): Promise<T> };

class FailedCall extends Error {
  constructor(readonly result: Result<never>) {
    super('The call failed.');
  }
}

async function throughBreaker<T>(action: (signal: AbortSignal) => Promise<Result<T>>, signal: AbortSignal): Promise<Result<T>> {
  try {
    return await breaker.execute(async (context) => {
      const result = await action(context.signal);
      if (!result.ok && isRetryable(result)) throw new FailedCall(result); // counts as a breaker failure
      return result;
    }, signal);
  } catch (error) {
    if (error instanceof FailedCall) return error.result;
    if (error instanceof BrokenCircuitError) return Result.failure<T>(Err.failure(ResilienceErrorCode.CircuitBroken, 'The circuit is open.'));
    throw error;
  }
}

const user = await ResiliencePolicy.create()
  .withRetry({ maxAttempts: 3, delay: 200 })
  .execute((signal) => throughBreaker((s) => fetchResult.get<{ id: number }>('/users/42', { signal: s }), signal));
```

---

## Pagination

Offset paging and keyset (cursor) paging (`tsentials/pagination`).

```ts
import { paginate, keysetOrdering, keysetPaginate } from 'tsentials/pagination';
import { Result } from 'tsentials/result';

const items = Array.from({ length: 25 }, (_, i) => i + 1);
const page = paginate(items, { pageNumber: 2, pageSize: 10 });
console.log(page.items.join(' '), page.totalPages, page.hasNextPage, page.hasPreviousPage); // 11 12 13 14 15 16 17 18 19 20 3 true true

type Order = { id: number; createdAt: Date };
const orders: Order[] = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, createdAt: new Date(Date.UTC(2024, 0, i + 1)) }));

// The last key must be unique. Cursors are bound to the ordering's fingerprint.
const byNewest = keysetOrdering<Order>('Order').descending('createdAt', 'date').ascending('id', 'number');
const first = Result.unwrap(keysetPaginate(orders, { limit: 2 }, byNewest));
console.log(first.items.map((o) => o.id)); // [ 5, 4 ]

const next = Result.unwrap(keysetPaginate(orders, { limit: 2, after: first.nextCursor! }, byNewest));
console.log(next.items.map((o) => o.id)); // [ 3, 2 ]

console.log(Result.firstError(keysetPaginate(orders, { limit: 2, after: 'garbage' }, byNewest)).code); // KeysetPagination.InvalidCursor
```

- `paginate` clamps `pageNumber` and `pageSize` (`pageSize` at most 100). With `includeTotalCount: false`, `totalCount` is `-1`.
- Passing both `after` and `before` fails with `KeysetPagination.AfterAndBefore`.
- For database queries use `planKeysetPage` and `createKeysetPageResponse`. `keysetPredicate` builds the cursor filter as plain data, and `keysetPredicateToSql` renders it as a parameterised `WHERE` fragment. `encodeCursor`, `decodeCursor` and a `CursorProtector` (for example HMAC) are exported.

---

## Enums

`defineEnum` (`tsentials/enums`) defines an enum with wire names, aliases, a fallback and parsing that returns a `Result`.

```ts
import { defineEnum, type EnumMember } from 'tsentials/enums';

const Status = defineEnum('Status', {
  Pending: {}, // wire name 'pending' (default naming snake_case_lower), value 0
  Active: 'on', // a string sets the wire name, value 1
  Disabled: { aliases: ['off'] },
  Unknown: { fallback: true },
});
type Status = EnumMember<typeof Status>; // 'Pending' | 'Active' | 'Disabled' | 'Unknown'

console.log(Status.parse('on')); // { ok: true, value: 'Active' }
console.log(Status.parse('ACTIVE').ok, Status.parse('off').ok, Status.parse('2').ok); // true true true
const bad = Status.parse('nope');
console.log(!bad.ok && bad.errors[0]?.code); // Enum.InvalidValue
console.log(Status.parse('nope', { mode: 'data' })); // { ok: true, value: 'Unknown' }
console.log(Status.format('Active'), Status.format('Active', 'number')); // on 1
console.log(Status.parseNumber(1)); // { ok: true, value: 'Active' }
console.log(Status.is('Active'), Status.numberOf('Disabled')); // true 2
console.log(Status.wireNames); // [ 'pending', 'on', 'disabled', 'unknown' ]
```

Parsing is case-insensitive and accepts wire names, member names, aliases and numbers. An invalid value is a `Validation` failure that lists the allowed values. `mode: 'data'` returns the fallback member instead. An enum has at most one fallback, and a duplicate wire name or alias throws `TypeError`.

An enum definition is also a Standard Schema (vendor `tsentials`). Pass it where a Standard Schema is expected. Strings go through `parse` and numbers through `parseNumber`. Other values are rejected. Through the bridge, the error code is `Invalid`, not `Enum.InvalidValue`, and the enum metadata is dropped: only the message is kept. Call `parse` when you need the specific code.

```ts
import { defineEnum } from 'tsentials/enums';
import { fromStandardSchema } from 'tsentials/validation';

const Color = defineEnum('Color', { Red: {}, Green: {} });
console.log(Color['~standard'].validate('green')); // { value: 'Green' }
console.log(fromStandardSchema(Color, 0)); // { ok: true, value: 'Red' }
const nope = fromStandardSchema(Color, 'blue');
console.log(!nope.ok && nope.errors[0]?.description); // 'blue' is not a valid Color. Allowed values: red, green.
```

---

## Mediator

Typed in-process request/response (`tsentials/mediator`). Handlers return a `Result`. Behaviors wrap handlers: global behaviors run outermost, then per-handler ones.

```ts
import { createMediator, exceptionHandlingBehavior, validationBehavior } from 'tsentials/mediator';
import { Result } from 'tsentials/result';
import { Err } from 'tsentials/errors';

type User = { id: number; name: string };
type Requests = { GetUser: { request: { id: number }; response: User } };

const mediator = createMediator<Requests>({ behaviors: [exceptionHandlingBehavior()] }).register(
  'GetUser',
  ({ id }, ctx) => (id === 1 ? Result.success({ id, name: 'Alice' }) : Result.failure(Err.notFound('User.NotFound', 'No user'))),
  validationBehavior<{ id: number }>([(req) => (req.id > 0 ? Result.ok() : Result.failure(Err.validation('Id.Invalid', 'bad')))]),
);

console.log(await mediator.send('GetUser', { id: 1 })); // { ok: true, value: { id: 1, name: 'Alice' } }
const missing = await mediator.send('GetUser', { id: 2 });
console.log(Result.firstError(missing).code); // User.NotFound
const invalid = await mediator.send('GetUser', { id: -1 });
console.log(Result.firstError(invalid).code); // Id.Invalid
```

- `send(name, request, { signal })` returns a `Promise<Result<T>>`. It rejects when no handler is registered, and `register` throws on a duplicate name.
- `exceptionHandlingBehavior()` turns a thrown handler error into `Err.fromException(e)` (`Unexpected`). Abort-like errors (`AbortError`, `TimeoutError`) still propagate, whoever aborted, so a cancellation never becomes an error result.
- `loggingBehavior` logs each request and how long it took.
- `cachingBehavior`, `lockBehavior` (with `InProcessResourceLock`, `ResourceLock`, `LockHandle`, `LockTimeoutError`, `formatDuration`), `transactionBehavior` and their option types are deprecated and will be removed in 5.0. Write a small `GenericBehavior` on top of your cache, lock or database library instead. The [mediator recipes](./docs/MEDIATOR-RECIPES.md) have one for each.

---

## Idempotency

Runs an operation once per idempotency key (`tsentials/idempotency`). A later call with the same key gets the stored outcome and the operation does not run again. There are wrappers for functions (`idempotent`), mediator requests (`idempotencyBehavior`) and Fetch API handlers (`withIdempotency`), plus `executeIdempotent` for operations that do not return a `Result` and `processMessage` for message consumers. They share one engine and one store contract.

```ts
import { createIdempotency, idempotencyKeys, idempotencyScopes, InMemoryIdempotencyStore } from 'tsentials/idempotency';
import { Result } from 'tsentials/result';

type CaptureCommand = { tenantId: string; orderId: string; amount: number };

let charges = 0;
const capturePayment = async (cmd: CaptureCommand) => {
  charges++;
  return Result.success({ paymentId: `pay_${cmd.orderId}` });
};

const idem = createIdempotency({
  store: new InMemoryIdempotencyStore(), // RedisIdempotencyStore for more than one process
  mode: 'enforce', // 'off' | 'observe' | 'enforce', or a function read on every call
});

const capture = idem.idempotent(capturePayment, {
  namespace: 'capture-payment',
  key: (cmd: CaptureCommand) => idempotencyKeys.for('capture', cmd.orderId),
  scope: (cmd) => idempotencyScopes.tenant(cmd.tenantId),
});

const cmd = { tenantId: 't1', orderId: 'o-1', amount: 10 };
console.log(await capture(cmd)); // { ok: true, value: { paymentId: 'pay_o-1' } }
console.log(await capture(cmd)); // { ok: true, value: { paymentId: 'pay_o-1' } }
console.log(charges); // 1

const reused = await capture({ ...cmd, amount: 99 });
console.log(!reused.ok && reused.errors[0]?.code); // Idempotency.KeyReused
```

A Fetch API handler (Hono, Next.js route handlers, Bun, Deno, Workers) reads the `Idempotency-Key` header:

```ts no-run
import { createIdempotency, idempotencyScopes, RedisIdempotencyStore, type RedisLike } from 'tsentials/idempotency';

declare const redis: RedisLike; // any client with eval(), such as ioredis or node-redis
const idem = createIdempotency({ store: new RedisIdempotencyStore(redis), mode: 'enforce' });

const createOrder = async (request: Request) => Response.json({ id: 1, ...(await request.json()) }, { status: 201 });
export const POST = idem.withIdempotency(createOrder, {
  scope: (request) => idempotencyScopes.user(request.headers.get('x-user-id') ?? 'anonymous'),
});
```

- Same key while the first call still runs: `Idempotency.InFlight` (`Conflict`, HTTP 409 with `Retry-After`).
- Same key with another payload: `Idempotency.KeyReused` (`Validation`, HTTP 422).
- Same key and payload after completion: the stored outcome. Over HTTP the response adds `Idempotency-Replayed: true`.
- `withIdempotency` only: the same key after a 2xx that could not be stored (too large, encoded, or an event stream) gives `Idempotency.ResultUnavailable` (`Conflict`, HTTP 409 without `Retry-After`, never retried).
- Records are keyed by `(namespace, scope, key)`. A key without a scope is rejected by default; `unscopedKeyBehavior: 'skip'` or `'global'` opts in.
- Roll out with `observe` first. It answers exactly like `off` and reports what `enforce` would have done.
- The mediator behavior reads `idempotencyKey` and `idempotencyScope` from the request.

What `idempotent()` and the mediator behavior keep after the operation returns (the HTTP adapter has its own table in the guide, where a 4xx is released):

| Outcome | Record |
|---------|--------|
| Success | stored for `retentionMs` (24 h) |
| Failure whose first error is `Unexpected` | stored for `serverErrorRetentionMs` (10 min, at most `retentionMs`) |
| Any other failure (`Validation`, `NotFound`, `Conflict`, …) | stored for `retentionMs` |
| Thrown error or caller abort | kept in flight until the lease ends |
| The lease signal's abort, thrown after the lease was lost (`enforce`, a store with `extend`; an abort-like error counts only when the handler received the signal) | released; the call fails with `Idempotency.ReservationLost` and a retry runs again. Any other thrown error propagates as before |
| Failure with `storeFailures: false` (`idempotent`), or of a `transactional: true` request (mediator default; `releaseFailures` overrides it) | released, so a retry runs again |

Stores: `InMemoryIdempotencyStore`, `RedisIdempotencyStore` (bring your own client through `RedisLike`, which needs only `eval`), `SqlIdempotencyStore` (PostgreSQL or SQLite through `SqlExecutor`, which needs only `query(sql, params)`) and any store that passes `describeIdempotencyStoreContract`. Use a store with atomic compare-and-set. An eventually consistent key-value store such as Cloudflare KV is not safe as a lock. On the client side, `tsentials/http` has `withIdempotencyKey`, `RequestBuilder.idempotencyKey()` and `idempotentRetryClassifier`.

`executeIdempotent(operation, options)` takes the key and scope as values and answers `{ status: 'executed' | 'replayed', value }` or a rejection (`inFlight`, `keyReused`, `scopeRequired`, `reservationLost`, `resultUnavailable`) with its `error`. The value is stored as plain JSON (a `Date` replays as a string) unless `codec` says otherwise:

```ts
import { executeIdempotent, idempotencyScopes, InMemoryIdempotencyStore, processMessage } from 'tsentials/idempotency';
import { Result } from 'tsentials/result';

const store = new InMemoryIdempotencyStore();
let emails = 0;
const send = () => executeIdempotent(async () => ({ id: ++emails }), {
  store,
  namespace: 'welcome-email',
  key: 'welcome-u1',
  scope: idempotencyScopes.user('u1'),
});
console.log((await send()).status, (await send()).status, emails); // executed replayed 1

// A message consumer: one run per (consumer, scope, messageId); failures are released for redelivery.
const outcome = await processMessage(() => Result.success('invoiced'), {
  store,
  consumer: 'billing',
  messageId: 'evt_1',
  scope: idempotencyScopes.tenant('t1'),
});
console.log(outcome.status); // executed
```

The [idempotency guide](./docs/IDEMPOTENCY.md) covers settings, the HTTP response table, lease and retry budgets, the SQL store and a transactional setup, webhooks, the message inbox and rollout.

---

## Outbox

Saves events in the same transaction as a business change and publishes them later (`tsentials/outbox`). Either the change and its events are both saved, or neither is. Your database plugs in through the `OutboxStore` interface; there are no runtime dependencies.

```ts
import {
  createOutboxEvent, createOutboxEventRegistry, createOutboxProcessor,
  InMemoryOutboxStore, type OutboxEvent, saveWithOutbox,
} from 'tsentials/outbox';
import { Result } from 'tsentials/result';

type OrderPlaced = OutboxEvent<'OrderPlaced'> & { orderId: string };

class Order {
  private readonly events: OrderPlaced[] = [];
  constructor(readonly id: string) {}
  place() {
    this.events.push(createOutboxEvent('OrderPlaced', { orderId: this.id })); // UUIDv7 eventId
  }
  pullEvents() {
    return this.events.splice(0);
  }
}

const store = new InMemoryOutboxStore(); // use a store in your database
const registry = createOutboxEventRegistry<OrderPlaced>().add('OrderPlaced');

const order = new Order('o-1');
order.place();
await saveWithOutbox([order], {
  store,
  registry,
  transaction: (work) => work(undefined), // open a transaction, pass it as tx, commit or roll back
  save: async () => Result.success(order.id), // the business write, in tx
});

const processor = createOutboxProcessor({
  store,
  registry,
  handler: async (event) => {
    console.log('publish', event.type, event.orderId); // publish OrderPlaced o-1
    return Result.ok();
  },
});
console.log(await processor.processBatch()); // 1
```

- The store's `add` must write with the `tx` it receives. That is what makes the save atomic.
- A failed `save` rolls the transaction back and is returned. A throw rolls back and is rethrown. Pulled events go back to sources that have `restoreEvents`.
- The processor claims due messages with a lease, in `occurredAt` then `id` order. A failure retries with exponential backoff and jitter; attempt `maxAttempts` (default 10) dead-letters the message. Delivery is at least once.
- `runOutboxProcessor(processor, { signal })` polls until the signal aborts. A caller abort rejects with `signal.reason` and records nothing.
- A custom store must pass `describeOutboxStoreContract`.
- `tsentials/outbox-sql` has a store for PostgreSQL, SQL Server and SQLite: `createSqlOutboxStore({ client, dialect })`, where `client` is an object with one `query(sql, values)` method over your driver. MySQL is not supported (no `RETURNING`).

```ts
import { DatabaseSync } from 'node:sqlite'; // node:sqlite: Node 22.13 or later
import { createSqlOutboxStore, outboxClaimSql } from 'tsentials/outbox-sql';

const db = new DatabaseSync(':memory:'); // the guide has the CREATE TABLE per database
const store = createSqlOutboxStore({
  client: { query: async (sql, values) => db.prepare(sql).all(...(values as (string | number | null)[])) },
  dialect: 'sqlite',
});

const now = new Date();
const claim = outboxClaimSql('postgres', { token: 't', batchSize: 50, now, leaseUntil: new Date(now.getTime() + 60_000) });
console.log(typeof store.claim, claim.values.length); // function 5
```

The [outbox guide](./docs/OUTBOX.md) covers the registry, retries, dead letters, the polling loop, the SQL store with the table for each database, and writing your own store.

---

## Testing

Assertion helpers for tests (`tsentials/testing`). Each one returns the inner value when the check passes and throws `ResultAssertionError` when it fails, so any test runner reports it. The module imports no test framework.

```ts
import { Err } from 'tsentials/errors';
import { toProblemResponse } from 'tsentials/http';
import { Maybe } from 'tsentials/maybe';
import { Result } from 'tsentials/result';
import { expectError, expectProblem, expectSome, expectSuccess, expectValidationProblem } from 'tsentials/testing';

console.log(expectSuccess(Result.success(42))); // 42
const failed = Result.failure<number>(Err.notFound('User.NotFound', 'No user 42'));
console.log(expectError(failed, 'User.NotFound').description); // No user 42
console.log(expectSome(Maybe.from('a'))); // a

try {
  expectSuccess(failed);
} catch (e) {
  console.log((e as Error).message);
  // Expected a success, got a failure:
  // [0] NotFound User.NotFound: No user 42
}

const res = toProblemResponse([Err.validation('name.NotEmpty', 'Name is required')]);
const body = await expectProblem(res, { status: 400, code: 'name.NotEmpty' });
console.log(body['title']); // Validation Error
await expectValidationProblem(res, 'name'); // 'name' matches the code name.NotEmpty
```

- `expectFailure(r)` returns the errors. `expectNone(m)` checks for a None.
- `expectError(r, match)` returns the first matching error. `match` is a code, an `ErrorType` name (matches the code or the type) or a predicate.
- Failure messages list errors one per line as `[i] <Type> <code>: <description>`; `formatErrors(errors)` gives the same text.
- `expectProblem` and `expectValidationProblem` read a clone of the response and fail on a status below 400, a body that was already read, or a body that is not a JSON object. `expectValidationProblem` counts only the `Validation` errors listed in the body's `errors` or `errorCodes`.

## Database

`tsentials/db` runs work after a transaction commits and turns SQL errors into `AppError` values. It has no dependencies: you connect your database client (Prisma, Drizzle, Kysely, a plain driver) through a small adapter. Full guide: [docs/DB.md](docs/DB.md).

```ts
import { createTransactionRunner, isTransientDbError, SqlState, type TransactionAdapter, tryDb } from 'tsentials/db';
import { retryIfFailed } from 'tsentials/resilience';

// An in-memory adapter: a transaction works on a copy and writes it back on commit.
const saved: string[] = [];
const memory: TransactionAdapter<string[]> = {
  async transaction(fn) {
    const tx = [...saved];
    const value = await fn(tx);
    saved.splice(0, saved.length, ...tx);
    return value;
  },
};

const runner = createTransactionRunner(memory);
await runner.execute(async (tx) => {
  tx.push('order-1');
  await runner.onCommitted(() => console.log('committed:', saved)); // committed: [ 'order-1' ]
});

// SQLSTATE 23505 from the driver becomes a Conflict failure.
const r = await tryDb(async () => {
  throw Object.assign(new Error('duplicate key'), { code: SqlState.UniqueViolation });
});
console.log(r.ok ? r.value : r.errors[0]?.code); // Db.UniqueViolation

// Retry deadlocks and serialization failures only.
await retryIfFailed(() => tryDb(async () => 'ok'), { shouldRetry: isTransientDbError });
```

- `onCommitted(callback)` runs the callback after the outermost commit. A rollback drops it; with no open transaction it runs now. Every callback runs; failures reject with an `AggregateError` that says the transaction is committed.
- `execute(work, { shouldCommit, signal })` commits unless `work` throws or returns a failed `Result`. A nested `execute` uses a savepoint when the adapter has `nested`, otherwise it joins the outer transaction; a joined unit that rolls back rolls back the whole transaction, and the outermost `execute` rejects.
- `translateSqlState` maps 23505, 23503 (Conflict), 23514, 23502 (Validation), 40001 and 40P01 (Conflict, retryable). It follows `.cause` and never copies the driver's message.
- `tryDb` rethrows errors no translator knows. `composeDbErrorTranslators` adds translators, for example for SQLite or Prisma error codes.
- The default retry rule of `tsentials/resilience` retries every `Conflict`, including a unique violation. Pass `shouldRetry: isTransientDbError`, and retry the outermost `execute` through `tryDb`. Never retry an `AggregateError` from `execute`: the data is already committed.

---

## Design notes

- `Result<T>` is a plain discriminated union, frozen with `Object.freeze`. There is no class or wrapper.
- `ResultAsync<T>` implements `PromiseLike<Result<T>>`, so you can `await` it. Its bind is `andThen` so it does not collide with `then`.
- `ResultChain<T>` is a fluent sync wrapper. Its bind is `bind`, for the same reason.
- `Maybe<T>` is a namespace of static functions.
- `Rule<T>` is a function `(ctx: T) => VoidResult`, with no interface hierarchy.
- The subpath-only modules stay out of the root entry to keep the root bundle small. With `"sideEffects": false`, every subpath import is tree-shakeable.

## AI skills

Install the tsentials skills for Claude Code, Cursor, Codex and other AI agents:

```sh
npx skills add senrecep/tsentials
```

Each module has a skill with API examples, import paths and common mistakes.

## License

MIT © [Recep Şen](https://github.com/senrecep)
