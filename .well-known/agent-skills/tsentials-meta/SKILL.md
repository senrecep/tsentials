---
name: tsentials-meta
description: Use when deciding which tsentials module to use or what to import. Lists all 28 subpath imports by concern with their main exports and skills, marks the subpath-only modules, and gives one import block that covers every module.
---

# tsentials module index

Each module is a separate subpath import, such as `tsentials/result`. Import only what you need; the package has `"sideEffects": false`, so unused code is tree-shaken. For the naming rules and core patterns, load the `tsentials` skill first.

```sh
npm install tsentials
```

Requires Node.js 22 or later and TypeScript 5.0 or later. ESM only.

## Modules

| Import | Main exports | Skill |
|--------|--------------|-------|
| `tsentials/result` | `Result`, `chain`/`ResultChain`, `fromAsync`/`ResultAsync`, `maybeToResult`, `resultToMaybe`, abort helpers | `tsentials-result` |
| `tsentials/errors` | `Err`, `AppError`, `ErrorType`, `ErrorMetadata`, `DomainError` | `tsentials-errors` |
| `tsentials/maybe` | `Maybe`, `MaybeAsync` (deprecated), `tryFirst`, `tryLast`, `tryFind`, `choose`, `asMaybe` | `tsentials-maybe` |
| `tsentials/rules` | `RuleEngine`, `Rule`, `AsyncRule`, `TypedRule` | `tsentials-rules` |
| `tsentials/union` | `Union` tagged unions | `tsentials-union` |
| `tsentials/these` | `These` (Left, Right or Both) | `tsentials-these` |
| `tsentials/function` | `pipe`, `flow`, `identity`, `constant` | `tsentials-function` |
| `tsentials/array` | `NonEmptyArray`, `head`, `last`, `isNonEmpty`, `asNonEmptyArray` | `tsentials-array` |
| `tsentials/tree` | `Tree`, `drawTree` | `tsentials-tree` |
| `tsentials/record` | `Record` object utilities | `tsentials-record` |
| `tsentials/eq` | `Eq` | `tsentials-eq` |
| `tsentials/ord` | `Ord`, `reverse`, `contramap`, `struct` | `tsentials-ord` |
| `tsentials/predicate` | `Predicate`, `Refinement` | `tsentials-predicate` |
| `tsentials/string` | `toPascalCase`, `toCamelCase`, `toKebabCase`, `toSnakeCase`, `toMacroCase`, `toTrainCase`, `toTitleCase`, `toUnderscoreCamelCase` | `tsentials-string` |
| `tsentials/uuid` | `uuidv7`, `monotonicUuidv7`, `uuidv5`, `createUuidv5`, `UuidNamespaces` | `tsentials-uuid` |
| `tsentials/entity` | `createEntityBase`, `createEntityBaseWithId`, `createSoftDeletable`, `DomainEvent`, audit types | `tsentials-entity` |
| `tsentials/http` | `fetchResult`, `RequestBuilder`, `HttpCodes`, `httpStatusToError`, `problemDetailsToErrors`, `toProblemResponse`, `withProblemDetails`, `readJsonBody` | `tsentials-http` |
| `tsentials/json` | `safeJsonParse`, `safeJsonStringify`, `parseAndValidate`, `isJson` guards, `Json` types | `tsentials-json` |
| `tsentials/time` | `DateTimeProvider`, `SystemDateTimeProvider`, `createFakeDateTimeProvider`; deprecated: `nextDayOfWeek`, `getAge`, `toDateOnly`, `msToDate` | `tsentials-time` |
| `tsentials/clone` | `deepClone`, `cloneArray`, `Cloneable` | `tsentials-clone` |
| `tsentials/validation` * | `Validator`, `CascadeMode`, `RuleContext`, `RuleChain` | `tsentials-validation` |
| `tsentials/resilience` * | `ResiliencePolicy`, `retryIfFailed`, `isRetryable`, `ResilienceErrorCode` | `tsentials-resilience` |
| `tsentials/pagination` * | `paginate`, `keysetOrdering`, `keysetPaginate`, `planKeysetPage`, cursor helpers | `tsentials-pagination` |
| `tsentials/enums` * | `defineEnum`, `EnumMember` | `tsentials-enums` |
| `tsentials/mediator` * | `createMediator`, `pipeline`, behaviors; deprecated: `InProcessResourceLock` | `tsentials-mediator` |
| `tsentials/idempotency` * | `createIdempotency`, `idempotent`, `withIdempotency`, `idempotencyBehavior`, stores, `idempotencyKeys`, `idempotencyScopes` | `tsentials-idempotency` |
| `tsentials/outbox` * | `saveWithOutbox`, `createOutboxProcessor`, `runOutboxProcessor`, `createOutboxEventRegistry`, `createOutboxEvent`, `InMemoryOutboxStore`, `describeOutboxStoreContract` | `tsentials-outbox` |
| `tsentials/outbox-sql` * | `createSqlOutboxStore`, `outboxClaimSql`, `SqlClientLike` | `tsentials-outbox-sql` |
| `tsentials/testing` * | `expectSuccess`, `expectFailure`, `expectError`, `expectSome`, `expectNone`, `expectProblem`, `expectValidationProblem`, `ResultAssertionError` | `tsentials-testing` |
| `tsentials/db` * | `createTransactionRunner`, `createCommitCallbacks`, `tryDb`, `translateSqlState`, `composeDbErrorTranslators`, `isTransientDbError`, `SqlState` | `tsentials-db` |

\* Subpath-only: not re-exported from the root `tsentials` entry. `import { Validator } from 'tsentials'` fails; use `tsentials/validation`. The deprecated time helpers (`nextDayOfWeek`, `getAge`, ...) are also exported from `tsentials/time` only.

## Import reference

Copy the lines you need.

```ts
import { chain, fromAsync, maybeToResult, Result, resultToMaybe } from 'tsentials/result';
import { type AppError, Err, ErrorMetadata, ErrorType } from 'tsentials/errors';
import { asMaybe, choose, Maybe, tryFind, tryFirst, tryLast } from 'tsentials/maybe';
import { type AsyncRule, type Rule, RuleEngine } from 'tsentials/rules';
import { Union } from 'tsentials/union';
import { These } from 'tsentials/these';
import { constant, flow, identity, pipe } from 'tsentials/function';
import { asNonEmptyArray, head, isNonEmpty, last, NonEmptyArray } from 'tsentials/array';
import { drawTree, Tree } from 'tsentials/tree';
import { Record } from 'tsentials/record';
import { Eq } from 'tsentials/eq';
import { contramap, Ord, reverse, struct } from 'tsentials/ord';
import { Predicate } from 'tsentials/predicate';
import { toCamelCase, toKebabCase, toPascalCase, toSnakeCase } from 'tsentials/string';
import { createUuidv5, monotonicUuidv7, UuidNamespaces, uuidv5, uuidv7 } from 'tsentials/uuid';
import { createEntityBase, createSoftDeletable, type DomainEvent } from 'tsentials/entity';
import { fetchResult, HttpCodes, RequestBuilder } from 'tsentials/http';
import { type Json, parseAndValidate, safeJsonParse, safeJsonStringify } from 'tsentials/json';
import { createFakeDateTimeProvider, type DateTimeProvider, SystemDateTimeProvider } from 'tsentials/time';
import { DayOfWeek, getAge, msToDate, nextDayOfWeek, toDateOnly } from 'tsentials/time';
import { type Cloneable, cloneArray, deepClone } from 'tsentials/clone';
import { CascadeMode, Validator } from 'tsentials/validation';
import { ResiliencePolicy, retryIfFailed } from 'tsentials/resilience';
import { keysetOrdering, keysetPaginate, paginate } from 'tsentials/pagination';
import { defineEnum, type EnumMember } from 'tsentials/enums';
import { createMediator, exceptionHandlingBehavior, validationBehavior } from 'tsentials/mediator';
import { createIdempotency, idempotencyKeys, idempotencyScopes, withIdempotency } from 'tsentials/idempotency';
import { createOutboxEventRegistry, createOutboxProcessor, saveWithOutbox } from 'tsentials/outbox';
import { createSqlOutboxStore, outboxClaimSql } from 'tsentials/outbox-sql';
import { expectError, expectFailure, expectSuccess } from 'tsentials/testing';
import { createTransactionRunner, isTransientDbError, tryDb } from 'tsentials/db';
```

## Common mistakes

| Wrong | Correct | Why |
|-------|---------|-----|
| `resultAsync.then(fn)` | `resultAsync.andThen(fn)` | `.then` is the `PromiseLike` protocol |
| `chain(r).then(fn)` | `chain(r).bind(fn)` | Same reason |
| `import { Err } from 'tsentials/result'` | `import { Err } from 'tsentials/errors'` | `Err` lives in `errors` |
| `error.message` | `error.description` | `AppError` has no `message` |
| `throw new Error(...)` in a pipeline | `return Result.failure(Err.unexpected(...))` | Errors are values |
