---
name: tsentials-testing
description: Use when writing tests for code that returns Result<T>, Maybe<T> or problem+json responses with tsentials/testing. expectSuccess/expectFailure/expectError/expectSome/expectNone unwrap a value or throw ResultAssertionError with every error listed; expectFailureOf returns the narrowed error of a TypedResult; expectProblem/expectValidationProblem check a Fetch API Response. Works with any test runner; it imports none.
---

# tsentials/testing

Assertion helpers for tests. Each `expect…` function returns the inner value when the check passes and throws `ResultAssertionError` when it fails. Any test runner (Vitest, Jest, `node:test`, Mocha) reports the throw as a failed test. The module imports no test framework.

Subpath-only: import from `tsentials/testing`, never from the root `tsentials` entry.

## When to use

- A test needs the value of a `Result` or `Maybe` and should fail with the error list when there is none.
- A test checks that a failure carries a given code or `ErrorType`.
- A test of an HTTP handler checks a problem+json response.

## Import

```ts ignore
import {
  expectSuccess, expectFailure, expectFailureOf, expectError, expectSome, expectNone,
  expectProblem, expectValidationProblem, formatErrors, ResultAssertionError,
} from 'tsentials/testing';
import type { ErrorMatch, ExpectProblemOptions } from 'tsentials/testing';
```

## Result and Maybe

```ts
import { Err, ErrorType } from 'tsentials/errors';
import { Maybe } from 'tsentials/maybe';
import { Result } from 'tsentials/result';
import { expectError, expectFailure, expectNone, expectSome, expectSuccess } from 'tsentials/testing';

const parsePort = (raw: string): Result<number> => {
  const port = Number(raw);
  return Number.isInteger(port) && port > 0
    ? Result.success(port)
    : Result.failure(Err.validation('Port.Invalid', `'${raw}' is not a port`));
};

console.log(expectSuccess(parsePort('8080'))); // 8080
console.log(expectFailure(parsePort('x')).length); // 1
console.log(expectError(parsePort('x'), 'Port.Invalid').description); // 'x' is not a port
console.log(expectError(parsePort('x'), ErrorType.Validation).code); // Port.Invalid
console.log(expectError(parsePort('x'), (e) => e.code.startsWith('Port.')).code); // Port.Invalid
console.log(expectSome(Maybe.from('a'))); // a
expectNone(Maybe.from(null)); // passes, returns undefined
```

- `expectSuccess(r)` returns the value. `expectFailure(r)` returns the errors of a `Result`, or the one error of a `TypedResult`.
- `expectError(r, match)` returns the first error that matches. A string matches the error code. An `ErrorType` name also matches the error type, so `'NotFound'` matches both the code `NotFound` and any `NotFound` error.
- `expectSome(m)` returns the value. `expectNone(m)` returns nothing.

### TypedResult

```ts
import { Err, type NotFoundError } from 'tsentials/errors';
import { TypedResult } from 'tsentials/result';
import { expectFailure, expectFailureOf, expectSuccess } from 'tsentials/testing';

type OutOfStock = { type: 'OutOfStock'; sku: string };
const find = (sku: string): TypedResult<string, NotFoundError | OutOfStock> =>
  sku === 'gone' ? TypedResult.failure(Err.notFound('Product.NotFound', 'No product'))
  : sku === 'empty' ? TypedResult.failure({ type: 'OutOfStock', sku })
  : TypedResult.success(sku);

console.log(expectSuccess(find('a1'))); // a1
console.log(expectFailureOf(find('empty'), 'OutOfStock').sku); // empty
console.log(expectFailureOf(find('gone'), 'NotFound').code); // Product.NotFound
console.log(expectFailure(find('empty')).type); // OutOfStock
```

- `expectSuccess(r)` also takes a `TypedResult` and returns its value. `expectFailure(r)` returns its one error, typed as the whole error union.
- `expectFailureOf(r, type)` returns the error narrowed to that kind. It throws `ResultAssertionError` on a success or on an error of another type.

## Failure messages

A failed check throws `ResultAssertionError` (an `Error` with name `ResultAssertionError`). Errors are listed one per line as `[i] <Type> <code>: <description>`. `formatErrors(errors)` gives the same text.

```ts
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';
import { expectError, expectSuccess, ResultAssertionError } from 'tsentials/testing';

const failed = Result.failure<number>(
  Err.validation('name.NotEmpty', 'Name is required'),
  Err.notFound('User.NotFound', 'No user 42'),
);

try {
  expectSuccess(failed);
} catch (e) {
  console.log(e instanceof ResultAssertionError); // true
  console.log((e as Error).message);
  // Expected a success, got a failure:
  // [0] Validation name.NotEmpty: Name is required
  // [1] NotFound User.NotFound: No user 42
}

try {
  expectError(failed, 'Order.Closed');
} catch (e) {
  console.log((e as Error).message.split('\n')[0]); // Expected an error matching 'Order.Closed', got:
}
```

## Problem responses

`expectProblem(res, { status?, code? })` checks that the response has a status of 400 or higher and a JSON object body, and returns the body. `status` must equal the response status. `code` must be one of the codes that `problemDetailsToErrors` reads from the body. The helpers read a clone, so the response stays unread. They fail on a response whose body was already read.

`expectValidationProblem(res, ...keys)` checks that the body lists `Validation` errors in `errors` or `errorCodes` and that each key is one of their codes or the path in front of one: `'name'` matches `name` and `name.NotEmpty`, but not `names.NotEmpty`.

```ts
import { Err } from 'tsentials/errors';
import { toProblemResponse } from 'tsentials/http';
import { expectProblem, expectValidationProblem } from 'tsentials/testing';

const notFound = toProblemResponse([Err.notFound('User.NotFound', 'No user 42')]);
const body = await expectProblem(notFound, { status: 404, code: 'User.NotFound' });
console.log(body['detail']); // No user 42

const invalid = toProblemResponse([
  Err.validation('name.NotEmpty', 'Name is required'),
  Err.validation('email.EmailAddress', 'Bad email'),
]);
await expectValidationProblem(invalid, 'name', 'email.EmailAddress');

try {
  await expectValidationProblem(invalid, 'age');
} catch (e) {
  console.log((e as Error).message.split('\n')[0]); // Expected validation errors for age, got:
}
```

## Gotchas

- These helpers throw. Use them in tests, not in application code. Application code should use `Result.match` or `Result.unwrapOr`.
- `expectProblem` and `expectValidationProblem` return promises. `await` them, or the test passes before the check runs.
- A non-JSON body or a body that is not an object fails the check; it does not throw a `SyntaxError`.
- `expectValidationProblem` requires a status of 400 or higher but does not check the exact status. Also call `expectProblem(res, { status: 422 })` when the exact status matters.

## Related skills

- `tsentials-result`: the `Result<T>` shape and `Result.unwrap`.
- `tsentials-maybe`: the `Maybe<T>` shape.
- `tsentials-http`: `toProblemResponse`, `resultToResponse` and `problemDetailsToErrors`.
