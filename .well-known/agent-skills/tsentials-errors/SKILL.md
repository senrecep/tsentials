---
name: tsentials-errors
description: Use when creating or reading structured error values in tsentials. Covers the Err factories (failure, validation, notFound, conflict, unauthorized, forbidden, domain, unexpected, unknown, fromException, combine, equals, with, toJSON, fromJSON), the Err.is/Err.isAnyOf type guards, AppError<K> (code, description, type, metadata) and its narrowed aliases (NotFoundError, DomainKindError, ...), the ErrorType enum, ErrorMetadata maps, groupErrorsByField, errorTypeToHttpStatus, and DomainError for throwing typed errors.
---

# tsentials/errors

An `AppError` is a frozen plain object with `code`, `description`, `type` and optional `metadata`. Failed `Result` values carry an array of them.

## When to use

- You return a failure from a function that gives back a `Result`.
- You convert a caught exception into a typed error.
- You must throw, but want the caller to get typed errors back (`DomainError`).
- You send errors over the wire as JSON and read them back.

## Import

```ts
import { DomainError, Err, ErrorMetadata, ErrorType, errorTypeToHttpStatus } from 'tsentials/errors';
import type { AppError, AppErrorJson, AppErrorPatch, DomainKindError, NotFoundError } from 'tsentials/errors';
```

Import `Err` from `tsentials/errors`. The `tsentials/result` entry does not export it.

## Create errors

Each factory takes `(code?, description?, metadata?)`. Without a code, the code is the type name.

| Factory | `type` | Default code | HTTP status (`errorTypeToHttpStatus`) |
|---------|--------|--------------|------|
| `Err.validation` | `Validation` | `'Validation'` | 400 |
| `Err.unauthorized` | `Unauthorized` | `'Unauthorized'` | 401 |
| `Err.forbidden` | `Forbidden` | `'Forbidden'` | 403 |
| `Err.notFound` | `NotFound` | `'NotFound'` | 404 |
| `Err.conflict` | `Conflict` | `'Conflict'` | 409 |
| `Err.domain` | `Domain` | `'Domain'` | 422 |
| `Err.failure` | `Failure` | `'Failure'` | 500 |
| `Err.unexpected` | `Unexpected` | `'Unexpected'` | 500 |
| `Err.unknown` | `Unknown` | `'Unknown'` | 500 |

```ts
import { Err, ErrorMetadata } from 'tsentials/errors';

const err = Err.validation('User.Age', 'Must be 18 or older.', ErrorMetadata.fromRecord({ field: 'age', min: 18 }));

console.log(err.code, err.type, err.description); // User.Age Validation Must be 18 or older.
console.log(err.metadata?.get('min')); // 18
console.log(Err.notFound().code); // NotFound
console.log(Object.isFrozen(err)); // true
```

The text is on `description`. An `AppError` has no `message` property.

Use `Validation` for bad input, `Domain` when a business rule rejects a request that is otherwise valid (a shipped order cannot be cancelled), `NotFound`/`Conflict`/`Unauthorized`/`Forbidden` for those cases, `Failure` for other expected failures, and `Unexpected` for bugs and infrastructure faults. There is no custom error type.

`ErrorType.Domain` (and `Err.domain`) is a value of `type`. It is not the `DomainError` class: that class is an `Error` you throw to carry `AppError` values of any type (see [DomainError](#domainerror-throw-typed-errors)).

## Narrowed types

`AppError<K>` takes the error type as a parameter; plain `AppError` means any type. Each factory returns its own narrowed type: `Err.notFound()` is a `NotFoundError` (`AppError<'NotFound'>`), `Err.domain()` a `DomainKindError`, and so on (`FailureError`, `UnexpectedError`, `ValidationError`, `ConflictError`, `UnauthorizedError`, `ForbiddenError`, `UnknownError`). `DomainKindError` is not called `DomainError` because that name is the throwable class. `Err.with` and `Err.combine` return the wide `AppError`.

`Err.is(error, type)` and `Err.isAnyOf(error, ...types)` are type guards that narrow `error.type`.

```ts
import { Err, ErrorType } from 'tsentials/errors';
import type { AppError } from 'tsentials/errors';

// Annotate a variable as AppError when it holds errors of different types.
let last: AppError = Err.notFound('User.NotFound', 'No user.');
last = Err.domain('Order.Shipped', 'A shipped order cannot be cancelled.');

console.log(Err.is(last, ErrorType.Domain)); // true
console.log(Err.isAnyOf(last, ErrorType.Validation, ErrorType.Domain)); // true
if (Err.is(last, ErrorType.Domain)) {
  const kind: 'Domain' = last.type; // narrowed
  console.log(kind); // Domain
}
```

## Group errors per domain

Keep a domain's errors in one object. Use a function when the description needs runtime data.

```ts
import { Result } from 'tsentials/result';
import { Err } from 'tsentials/errors';

const UserErrors = {
  notFound: (id: string) => Err.notFound('User.NotFound', `User '${id}' was not found.`),
  emailTaken: Err.conflict('User.EmailTaken', 'This email is already in use.'),
};

const users = new Map([['u1', { id: 'u1', name: 'Ada' }]]);
const findUser = (id: string) => {
  const user = users.get(id);
  return user ? Result.success(user) : Result.failure(UserErrors.notFound(id));
};

const r = findUser('u2');
if (!r.ok) console.log(r.errors[0]?.code, r.errors[0]?.description); // User.NotFound User 'u2' was not found.
```

## Convert an exception

`Err.fromException(error, type = Unexpected, code?, metadata?)` returns `AppError<typeof type>`:

- The code defaults to the exception's constructor name and the description to its message. A thrown non-`Error` value is wrapped in an `Error` first.
- Pass `{ code, description }` instead of a code string to replace both.
- The metadata holds `exceptionType`, `exceptionMessage` and `exceptionStackTrace`. When `error.cause` is an `Error`, it also holds a nested `innerException` map. For an `AggregateError` it holds `innerExceptions`, a map from each index of `errors` to that error's details (a non-Error entry becomes a string). It also copies the error's own enumerable string, number and boolean fields, such as `code`, `errno`, `syscall` and `detail`, without replacing the keys above. On a key collision these win over the `metadata` you pass.

```ts
import { Err, ErrorType } from 'tsentials/errors';

let caught: unknown;
try {
  JSON.parse('{oops');
} catch (e) {
  caught = e;
}

const a = Err.fromException(caught);
console.log(a.code, a.type); // SyntaxError Unexpected
console.log(a.metadata?.get('exceptionType')); // SyntaxError

const b = Err.fromException(caught, ErrorType.Validation, { code: 'Body.Invalid', description: 'Body is not JSON.' });
console.log(b.code, b.type, b.description); // Body.Invalid Validation Body is not JSON.
```

## Combine, compare and copy

- `Err.combine(...errors)` flattens errors and error arrays into one new array, in order.
- `Err.equals(a, b)` compares code, description, type and metadata. Nested metadata maps and nested `Err` errors are compared by value, cycle-safe. Absent metadata never equals present metadata, even an empty map.
- `Err.with(error, patch)` returns a frozen copy with `code`, `description`, `type` or `metadata` replaced. Pass `metadata: undefined` to drop it. A spread (`{ ...err }`) is not frozen and loses `toJSON`.

```ts
import { Err } from 'tsentials/errors';

const e1 = Err.validation('A', 'a');
const all = Err.combine(e1, [Err.notFound('B', 'b'), Err.conflict('C', 'c')]);
console.log(all.map((e) => e.code)); // [ 'A', 'B', 'C' ]

console.log(Err.equals(e1, Err.validation('A', 'a'))); // true
console.log(e1 === Err.validation('A', 'a')); // false

const wrapped = Err.with(e1, { code: `Api.${e1.code}` });
console.log(wrapped.code, wrapped.description, Object.isFrozen(wrapped)); // Api.A a true
```

## JSON round trip

`JSON.stringify(err)` (or `Err.toJSON(err)`) writes `{ code, description, type, numericType, metadata? }`. `numericType` is the ordinal: Failure 0, Unexpected 1, Validation 2, Conflict 3, NotFound 4, Unauthorized 5, Forbidden 6, Unknown 7, Domain 8.

`Err.fromJSON(value)` validates a parsed value and returns `Result<AppError>`:

- Keys match in any case (`Code` or `code`).
- `type` is a name in any case or an ordinal. When it is missing or wrong-shaped, `numericType` is used. When neither is usable (`true`, `1.5`, `''`), the result is `AppError.InvalidJson`.
- A string or integer that names no `ErrorType` (for example `'Quota'` from a newer version) reads as `Unknown`, so payloads from other versions still parse.
- `metadata` may be an object, `null` or absent.
- A bad shape is a `Validation` failure with code `AppError.InvalidJson`. Its `path` metadata names the bad field.
- The mediator's `jsonResultSerializer` (cache entries, idempotency replays) revives errors the same way.

```ts
import { Err, ErrorMetadata } from 'tsentials/errors';

const err = Err.conflict('Order.Shipped', 'Order is already shipped.', ErrorMetadata.fromRecord({ orderId: 7 }));
const json = JSON.stringify(err);
console.log(json);
// {"code":"Order.Shipped","description":"Order is already shipped.","type":"Conflict","numericType":3,"metadata":{"orderId":7}}

const back = Err.fromJSON(JSON.parse(json));
console.log(back.ok && Err.equals(back.value, err)); // true

const newer = Err.fromJSON({ Code: 'X', Description: 'x', Type: 'Quota' });
console.log(newer.ok && newer.value.type); // Unknown

const bad = Err.fromJSON({ code: 'X' });
if (!bad.ok) console.log(bad.errors[0]?.code, bad.errors[0]?.metadata?.get('path')); // AppError.InvalidJson error.description
```

Nested metadata maps such as `innerException` come back as plain objects, so an error from `Err.fromException` whose exception had an `Error` cause (nested `innerException`) is not `Err.equals` to the original after a round trip. For a whole `Result`, use `Result.fromJSON` from `tsentials/result`.

## ErrorMetadata

`ErrorMetadata` is a `ReadonlyMap<string, unknown>`, not a plain object. Build it with the helpers:

| Helper | Result |
|--------|--------|
| `ErrorMetadata.fromRecord(record)` | map of the record's entries |
| `ErrorMetadata.empty()` | empty map |
| `ErrorMetadata.forField(name)` | `{ field: name }` (the key is `ErrorMetadata.FIELD_KEY`) |
| `ErrorMetadata.getField(metadata)` | the `field` value when it is a string, else `undefined` |
| `ErrorMetadata.fromException(e)` | `exceptionType`, `exceptionMessage`, `exceptionStackTrace`, optional nested `innerException` and `innerExceptions` (AggregateError), plus own primitive fields such as `code`, `errno`, `syscall`, `detail` |
| `ErrorMetadata.withStackTrace()` | the current stack under `stackTrace` |
| `ErrorMetadata.combine(base, extra?)` | new map; `base` wins on a key collision (returns `base` itself when `extra` is omitted) |
| `ErrorMetadata.toRecord(metadata)` | plain object, nested maps converted too |

```ts
import { ErrorMetadata } from 'tsentials/errors';

const merged = ErrorMetadata.combine(ErrorMetadata.forField('email'), ErrorMetadata.fromRecord({ field: 'other', max: 254 }));
console.log(ErrorMetadata.getField(merged)); // email
console.log(ErrorMetadata.toRecord(merged)); // { field: 'email', max: 254 }
```

`groupErrorsByField(errors, { naming? })` groups the descriptions of errors by their `field` metadata. An error without a field is grouped by its code. Keys and descriptions keep the order of the errors. `naming` renames each segment of a field path and keeps the `[i]` indexes; a code is not renamed. The http problem helpers use it for `errorsShape: 'byField'`.

```ts
import { Err, ErrorMetadata, groupErrorsByField } from 'tsentials/errors';
import { toCamelCase } from 'tsentials/string';

const errors = [
  Err.validation('Sku.Empty', 'Sku is required.', ErrorMetadata.forField('Items[0].Sku')),
  Err.validation('Sku.Format', 'Sku is malformed.', ErrorMetadata.forField('Items[0].Sku')),
  Err.conflict('Order.Closed', 'The order is closed.'),
];
console.log(groupErrorsByField(errors, { naming: toCamelCase }));
// { 'items[0].sku': [ 'Sku is required.', 'Sku is malformed.' ], 'Order.Closed': [ 'The order is closed.' ] }
```

## DomainError: throw typed errors

When code has to throw (a constructor, a callback, a deep call chain), throw a `DomainError`. It extends `Error` and carries one or more `AppError` values.

- `new DomainError(errorOrErrors, message?)`. The message defaults to the first error's description.
- It carries errors of any type. It has nothing to do with `ErrorType.Domain`: throwing `new DomainError(Err.notFound())` gives back a `NotFound` error.
- `e.errors` is a frozen copy of the errors and `e.error` is the first one.
- `Result.try`, `Result.tryAsync`, `Result.tryCatch`, `Result.tryCatchAsync` and the mediator's `exceptionHandlingBehavior` return the carried errors as they are, even when you pass an `onError` mapper or a fixed error. Abort errors still propagate. A `DomainError` with no errors is converted like any other exception.
- `ResultUnwrapError` (thrown by `Result.unwrap`) is a `DomainError`, so `Result.try(() => Result.unwrap(r))` keeps `r`'s errors.

```ts
import { DomainError, Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const cancel = (shipped: boolean) => {
  if (shipped) throw new DomainError(Err.conflict('Order.Shipped', 'Order is already shipped.'));
  return 'cancelled';
};

const r = Result.try(() => cancel(true), () => Err.unexpected('Cancel.Failed', 'Cancel failed.'));
if (!r.ok) console.log(r.errors[0]?.code); // Order.Shipped

const e = new DomainError([Err.validation('A', 'first'), Err.validation('B', 'second')]);
console.log(e.message, e.errors.length, e.error?.code); // first 2 A
```

## Gotchas

- Read `error.description`, not `error.message`.
- Pass metadata through `ErrorMetadata.fromRecord({...})`. A plain object does not type-check.
- `ErrorMetadata.combine` keeps the first value on a key collision.
- Compare errors with `Err.equals`. Two calls to the same factory give different objects.
- Copy with `Err.with`, not a spread.

## Related skills

- `tsentials-result`: `Result<T>` carries `AppError[]` on failure.
- `tsentials-http`: maps HTTP statuses and problem+json bodies to `AppError`, and back.
- `tsentials-json`: parse errors use `Json.*` codes.
