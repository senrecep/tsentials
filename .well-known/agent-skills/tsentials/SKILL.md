---
name: tsentials
description: Master skill for tsentials, a railway-oriented programming toolkit for TypeScript. Load it first when working with any tsentials module. It has the naming rules that cause bugs when missed, the core Result/Err/RuleEngine patterns, the abort convention, and a table that maps each problem to one of the 28 module skills.
---

# tsentials

Railway-oriented programming for TypeScript. Functions return errors as values instead of throwing them.

```sh
npm install tsentials
```

Requires Node.js 22 or later and TypeScript 5.0 or later. ESM only. Every module is a subpath import such as `tsentials/result`.

## Naming rules

Getting these wrong breaks `await` or fails at runtime.

| Context | Wrong | Correct | Why |
|---------|-------|---------|-----|
| `ResultAsync` bind | `.then(fn)` | `.andThen(fn)` | `.then` is the `PromiseLike` protocol, so `await` would call it |
| `ResultChain` bind | `.then(fn)` | `.bind(fn)` | Same reason |
| Static bind | `Result.bind(r, fn)` | `Result.then(r, fn)` | The static namespace is not awaited, so it uses `then` |
| Error text | `error.message` | `error.description` | `AppError` has no `message` |
| `Err` import | `from 'tsentials/result'` | `from 'tsentials/errors'` | `Err` lives in `errors` |
| `ResultChain` back to `Result` | `.toResult()` | `.unwrap()` | `unwrap()` returns the `Result<T>` |
| `ResultChain` fallback | `.getOrElse(v)` | `.unwrapOr(v)` / `.unwrapOrElse(fn)` | |
| Sync try | `Result.trySync(fn)` | `Result.try(fn, onError?)` | There is no `trySync` |
| `fromAsync` input | `fromAsync(Result.success(x))` | `fromAsync(Promise.resolve(Result.success(x)))` | It takes `Promise<Result<T>>` |
| `Maybe` check | `m.kind === 'some'` | `m.hasValue` or `Maybe.isSome(m)` | The discriminant is `hasValue: boolean` |
| Entity base | `createEntityBase()` (deprecated, removed in 5.0) | Plain fields on the class and `readonly events: DomainEvent[] = []` drained with `splice(0)` | `tsentials/entity` is deprecated |
| System clock | `new SystemDateTimeProvider()` | `SystemDateTimeProvider.utcNow()` | A const object, not a class |
| Clock methods | `.now()` / `.nowMs()` | `.utcNow()` / `.utcNowMs()` | All clock methods are UTC-prefixed |
| HTTP call | `fetchResult<T>(url)` | `fetchResult.get<T>(url)` | One method per HTTP verb |
| `RequestBuilder` terminal | `.fetchResult<T>()` | `.send<T>()` | |
| Combining predicates | `Predicate.and(a, b)` (deprecated, removed in 5.0) | `(v) => a(v) && b(v)`, `[a, b].every((p) => p(v))` | `tsentials/predicate` is deprecated |
| Subpath-only modules | `import { Validator } from 'tsentials'` | `from 'tsentials/validation'` | `validation`, `resilience`, `pagination`, `enums`, `mediator`, `idempotency`, `outbox`, `outbox-sql`, `testing`, `db` are not in the root entry |
| String case | `toCamelCase(s, opts)` | `toCamelCase(s)` | One argument, no options |

## Result and Err

`Result<T>` is `{ ok: true; value: T } | { ok: false; errors: readonly AppError[] }`. A failure holds every error, not just one. Results, Maybes and errors are frozen at runtime with `Object.freeze`, so mutating one throws in strict mode. The package has no dependencies. Use static helpers, a fluent `chain`, or `fromAsync` for async steps.

```ts
import { Err } from 'tsentials/errors';
import { chain, fromAsync, Result } from 'tsentials/result';

const parseAge = (raw: string): Result<number> =>
  Result.ensure(
    Result.try(() => Number.parseInt(raw, 10)),
    (n) => n >= 18,
    Err.validation('Age.TooYoung', 'Must be 18 or older'),
  );

// 1. Static helpers: the result is the first argument
console.log(Result.map(parseAge('20'), (n) => n + 1)); // { ok: true, value: 21 }

// 2. Fluent sync chain: bind, not then
const label = chain(parseAge('12'))
  .map((n) => `age ${n}`)
  .match(
    (s) => s,
    (errors) => errors.map((e) => `${e.code}: ${e.description}`).join(', '),
  );
console.log(label); // Age.TooYoung: Must be 18 or older

// 3. Async: andThen, not then; one await at the end
const loadAge = async (id: number) => Result.success(id * 10);
const doubled = await fromAsync(loadAge(3))
  .andThen((n) => parseAge(String(n)))
  .map((n) => n * 2);
console.log(doubled); // { ok: true, value: 60 }
```

`Err` builds `AppError`s: `validation`, `notFound`, `conflict`, `unauthorized`, `forbidden`, `domain`, `unexpected`, `failure`, `unknown` (each takes an optional `code`, `description` and metadata; the code defaults to the type name, such as `'NotFound'`) and `fromException(e)` (type `Unexpected` by default). `Err.combine` flattens errors into one array and `Err.equals` compares two errors; see `tsentials-errors` for the full API. Metadata is a `ReadonlyMap<string, unknown>`; build it with `ErrorMetadata.fromRecord({...})`.

## Rules

A `Rule<T>` is a plain function `(ctx: T) => VoidResult`. `RuleEngine` combines rules and evaluates them without throwing.

```ts
import { Err } from 'tsentials/errors';
import { RuleEngine } from 'tsentials/rules';

type User = { age: number; active: boolean };

const isAdult = RuleEngine.fromPredicate<User>((u) => u.age >= 18, Err.validation('Age', 'Must be 18+'));
const isActive = RuleEngine.fromPredicate<User>((u) => u.active, Err.validation('Inactive', 'Not active'));

// andAll collects every error; and stops at the first one
const result = RuleEngine.evaluate(RuleEngine.andAll(isAdult, isActive), { age: 12, active: false });
console.log(result.ok ? [] : result.errors.map((e) => e.code)); // [ 'Age', 'Inactive' ]
```

A rule that throws becomes the failure `Rule.EvaluationFailed`. An empty rule list is the Validation failure `EMPTY_RULE_ARRAY`.

## Abort signals

Functions that take `{ signal }` follow one rule. If the caller aborts, the promise rejects with `signal.reason`. Any other error becomes a failure (or `None` for `Maybe`). `Validator.validateAsync` also rejects when a rule predicate or `configure` throws. Use `mustAsync` predicates that return `false` for validation failures.

## Which module

| Need | Import | Skill |
|------|--------|-------|
| Return errors without exceptions | `tsentials/result`, `tsentials/errors` | `tsentials-result`, `tsentials-errors` |
| Optional values | `tsentials/maybe` | `tsentials-maybe` |
| Business rules | `tsentials/rules` | `tsentials-rules` |
| Fluent model validation | `tsentials/validation` | `tsentials-validation` |
| One of several tagged outcomes | Native discriminated union and `switch` (`tsentials/union` is deprecated, removed in 5.0) | `tsentials-union` |
| Partial success (value plus warnings) | `Result<{ value: T; warnings: AppError[] }>` (`tsentials/these` is deprecated, removed in 5.0) | `tsentials-these` |
| DDD entities and domain events | Plain class fields (`tsentials/entity` is deprecated, removed in 5.0) | `tsentials-entity` |
| HTTP calls that return `Result` | `tsentials/http` | `tsentials-http` |
| JSON parse and stringify without throwing | `tsentials/json` | `tsentials-json` |
| Testable clock | `tsentials/time` | `tsentials-time` |
| Deep copies | `tsentials/clone` | `tsentials-clone` |
| `pipe` and `flow` | `tsentials/function` | `tsentials-function` |
| Arrays with at least one element | `tsentials/array` | `tsentials-array` |
| Recursive hierarchies | `tsentials/tree` | `tsentials-tree` |
| Object utilities | Native `Object` functions (`tsentials/record` is deprecated, removed in 5.0) | `tsentials-record` |
| Equality, ordering | `tsentials/eq`, `tsentials/ord` | `tsentials-eq`, `tsentials-ord` |
| Predicates | Plain functions (`tsentials/predicate` is deprecated, removed in 5.0) | `tsentials-predicate` |
| Naming-convention conversion | `tsentials/string` | `tsentials-string` |
| UUIDv7 (time-ordered) and UUIDv5 (name-based) ids | `tsentials/uuid` | `tsentials-uuid` |
| Retry, timeout, fallback | `tsentials/resilience` | `tsentials-resilience` |
| Offset and keyset paging | `tsentials/pagination` | `tsentials-pagination` |
| Enums with wire names and safe parsing | `tsentials/enums` | `tsentials-enums` |
| In-process request/response with behaviors | `tsentials/mediator` | `tsentials-mediator` |
| Run an operation once per idempotency key | `tsentials/idempotency` | `tsentials-idempotency` |
| Save events with a change in one transaction and publish them later (transactional outbox) | `tsentials/outbox` | `tsentials-outbox` |
| Keep the outbox in a PostgreSQL, SQL Server or SQLite table | `tsentials/outbox-sql` | `tsentials-outbox-sql` |
| Test assertions for `Result`, `Maybe` and problem responses | `tsentials/testing` | `tsentials-testing` |
| After-commit callbacks, transaction runner, SQLSTATE errors as `Result` | `tsentials/db` | `tsentials-db` |
| Every subpath and its exports | | `tsentials-meta` |
