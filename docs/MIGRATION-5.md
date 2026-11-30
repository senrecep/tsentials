# Migration guide: APIs removed in 5.0

tsentials 5.0 removes the APIs and modules that 4.3 deprecated. For each one, this guide says why it went and shows what to write instead. On 4.3 and later 4.x releases your editor shows these APIs with a strike-through, and the JSDoc names the replacement. Move off them there, then upgrade.

Each "before" block shows the old call, which no longer compiles on 5.0. Each "after" block is runnable code that uses plain TypeScript or an API that stays in 5.0. Where a third-party library is a good fit, it is named, but no example depends on it.

The last section, [Breaking changes in 5.0](#breaking-changes-in-50), lists the other changes that can break code. Behaviour changes are listed in [BEHAVIOUR-CHANGES.md](./BEHAVIOUR-CHANGES.md).

## Contents

- [result](#result)
- [maybe](#maybe)
- [function: flip](#function-flip)
- [ord helpers](#ord-helpers)
- [array helpers](#array-helpers)
- [string: root re-export](#string-root-re-export)
- [enums: naming exports](#enums-naming-exports)
- [rules: linear and linearAsync](#rules-linear-and-linearasync)
- [pagination: cursor request types](#pagination-cursor-request-types)
- [validation: emailAddress](#validation-emailaddress)
- [time: calendar helpers](#time-calendar-helpers)
- [resilience: withCircuitBreaker](#resilience-withcircuitbreaker)
- [mediator: caching, lock and transaction behaviors](#mediator-caching-lock-and-transaction-behaviors)
- [Removed modules: these, union, predicate, record, entity](#removed-modules-these-union-predicate-record-entity)
- [Breaking changes in 5.0](#breaking-changes-in-50)

## result

The core of `Result` stays. A method goes when another method already does the same job.

### `Result.tryGet`

Why: it does the same as `Result.deconstruct`. The only difference is that the empty slots are `undefined` in `tryGet` and `null` in `deconstruct`.

```ts ignore
const [ok, value, errors] = Result.tryGet(result);
```

```ts
import assert from 'node:assert/strict';
import { Result } from 'tsentials/result';

const [ok, value, errors] = Result.deconstruct(Result.success(42));
assert.equal(ok, true);
assert.equal(value, 42);
assert.equal(errors, null); // tryGet gave undefined here
```

### `Result.switch`, `switchFirst`, `switchLast`

Why: the callbacks are not awaited, so an async callback is easy to drop by mistake. `match` returns what the callback returns, so you can `await` it.

```ts ignore
Result.switch(result, (user) => show(user), (errors) => report(errors));
Result.switchFirst(result, (user) => show(user), (error) => report(error));
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const result = Result.failure<string>(Err.notFound('User.NotFound', 'No user'));
const log: string[] = [];

Result.match(result, (user) => log.push(user), (errors) => log.push(errors.length + ' error(s)'));
// switchFirst / switchLast: read one error with firstError / lastError
Result.match(result, (user) => log.push(user), () => log.push(Result.firstError(result)?.code));

assert.deepEqual(log, ['1 error(s)', 'User.NotFound']);
```

### `Result.matchFirst`, `matchLast`

Why: `match` plus `Result.firstError` or `Result.lastError` does the same. Removed with them: `matchFirst` on `ResultAsync`.

```ts ignore
const text = Result.matchFirst(result, (n) => `ok ${n}`, (error) => error.code);
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const result = Result.failure<number>([Err.validation('A', 'a'), Err.validation('B', 'b')]);
const first = Result.match(result, (n) => `ok ${n}`, () => Result.firstError(result)?.code);
const last = Result.match(result, (n) => `ok ${n}`, () => Result.lastError(result)?.code);

assert.equal(first, 'A');
assert.equal(last, 'B');
```

### `Result.compensateFirst`, `compensateFirstAsync`

Why: `compensate` gets every error, and the first one is `errors[0]`. Removed with them: `compensateFirst` on `ResultChain` and `ResultAsync`, and `compensateFirstAsync` on `ResultChain`.

```ts ignore
Result.compensateFirst(result, (error) => Result.success(error.code));
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const result = Result.failure<string>(Err.conflict('Order.Locked', 'Locked'));
const recovered = Result.compensate(result, ([first]) => Result.success(first?.code ?? 'none'));

assert.deepEqual(recovered, Result.success('Order.Locked'));
```

### `Result.recoverFirst`, `recoverFirstAsync`

Why: `recover` already handles the usual case: it finds the first matching error anywhere in the list. To look only at the first error, use `compensate`. Removed with them: `recoverFirst` on `ResultChain` and `ResultAsync`, and `recoverFirstAsync` on `ResultChain`.

```ts ignore
Result.recoverFirst(result, ErrorType.NotFound, () => Result.success(guest));
```

```ts
import assert from 'node:assert/strict';
import { Err, ErrorType } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const result = Result.failure<string>(Err.notFound('User.NotFound', 'No user'));

// Any error that matches:
const anyMatch = Result.recover(result, ErrorType.NotFound, () => Result.success('guest'));
// Only when the first error matches; otherwise the failure passes through unchanged:
const firstOnly = Result.compensate(result, ([first]) =>
  first?.type === ErrorType.NotFound ? Result.success('guest') : result,
);

assert.deepEqual(anyMatch, Result.success('guest'));
assert.deepEqual(firstOnly, Result.success('guest'));
```

### `Result.elseWith`

Why: it returns a plain value, not a Result, and does exactly what `unwrapOrElse` does. Removed with it: `elseWith` on `ResultChain` and `ResultAsync`.

```ts ignore
const count = Result.elseWith(result, () => 0);
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const result = Result.failure<number>(Err.unexpected('Db.Down', 'Down'));
assert.equal(Result.unwrapOrElse(result, () => 0), 0);
// To keep a Result, use else:
assert.deepEqual(Result.else(result, 0), Result.success(0));
```

### `Result.failWhen`, `Result.failIf`

Why: `failWhen` is `ensure` with the predicate negated, and `failIf` is `successIf` with the condition negated. Two names for one idea made code harder to read. Removed with them: `failWhen` on `ResultAsync`; write `.ensure(async (v) => !(await pred(v)), error)` instead.

```ts ignore
Result.failWhen(result, (n) => n < 0, Err.validation('Value.Negative', 'Must be 0 or more'));
Result.failIf(stock === 0, item, Err.conflict('Item.OutOfStock', 'Out of stock'));
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const negative = Err.validation('Value.Negative', 'Must be 0 or more');
const checked = Result.ensure(Result.success(-1), (n) => n >= 0, negative);
assert.equal(Result.firstError(checked)?.code, 'Value.Negative');

const stock = 0;
const item = Result.successIf(stock !== 0, 'apple', Err.conflict('Item.OutOfStock', 'Out of stock'));
assert.equal(Result.firstError(item)?.code, 'Item.OutOfStock');
```

### `Result.tapIf`, `Result.tapErrorIf`

Why: an `if` inside `tap` or `tapError` is shorter and easier to read. Removed with them: `tapIf` and `tapErrorIf` on `ResultChain` and `ResultAsync`.

```ts ignore
Result.tapIf(result, (order) => order.total > 1000, (order) => audit(order));
```

```ts
import assert from 'node:assert/strict';
import { Result } from 'tsentials/result';

const audited: number[] = [];
const result = Result.tap(Result.success({ id: 7, total: 1500 }), (order) => {
  if (order.total > 1000) audited.push(order.id);
});
Result.tapError(result, (errors) => {
  if (errors.length > 1) console.error(errors);
});

assert.deepEqual(audited, [7]);
```

## maybe

The core of `Maybe` stays: the factories, guards, `map`, `bind`, `filter`, `match`, `getOr*`, `or`, `orElse`, the Result bridge, `fromTry` and `fromTryAsync`.

### `Maybe.switch`

Why: `Maybe.match` does the same and also returns a value.

```ts ignore
Maybe.switch(maybe, (user) => show(user), () => showEmpty());
```

```ts
import assert from 'node:assert/strict';
import { Maybe } from 'tsentials/maybe';

const seen: string[] = [];
Maybe.match(Maybe.some('Ada'), (name) => seen.push(name), () => seen.push('none'));
assert.deepEqual(seen, ['Ada']);
```

### `Maybe.tryGet`

Why: it does the same as `Maybe.deconstruct`.

```ts ignore
const [hasValue, value] = Maybe.tryGet(maybe);
```

```ts
import assert from 'node:assert/strict';
import { Maybe } from 'tsentials/maybe';

const [hasValue, value] = Maybe.deconstruct(Maybe.some(3));
assert.equal(hasValue, true);
assert.equal(value, 3);
```

### `Maybe.getOrThrowFactory`

Why: from 4.3, `Maybe.getOrThrow` takes the same factory, so one name is enough: write `Maybe.getOrThrow(maybe, () => new RangeError('User not found'))`. An `if` with `Maybe.isSome` also works on every 4.x version:

```ts ignore
const user = Maybe.getOrThrowFactory(maybe, () => new NotFoundError('user'));
```

```ts
import assert from 'node:assert/strict';
import { Maybe } from 'tsentials/maybe';

function requireUser(maybe: Maybe<string>): string {
  if (Maybe.isSome(maybe)) return maybe.value;
  throw new RangeError('User not found');
}

assert.equal(requireUser(Maybe.some('Ada')), 'Ada');
assert.throws(() => requireUser(Maybe.none()), RangeError);
```

### `Maybe.flatten`

Why: `Maybe.bind` with a function that returns the inner `Maybe` does the same.

```ts ignore
const inner = Maybe.flatten(nested);
```

```ts
import assert from 'node:assert/strict';
import { Maybe } from 'tsentials/maybe';

const nested = Maybe.some(Maybe.some(3));
const inner = Maybe.bind(nested, (m) => m);

assert.equal(Maybe.getOrUndefined(inner), 3);
assert.equal(Maybe.isNone(Maybe.bind(Maybe.none<Maybe<number>>(), (m) => m)), true);
```

`flatten` also took `null` and `undefined` and gave `None`. For those, write `Maybe.bind(nested ?? Maybe.none(), (m) => m)`.

### `Maybe.fromNullable(maybe)`

Why: `??` does the same.

```ts ignore
const points = Maybe.fromNullable(dto.points);
```

```ts
import assert from 'node:assert/strict';
import { Maybe } from 'tsentials/maybe';

const dto: { points?: Maybe<number> } = {};
const points = dto.points ?? Maybe.none<number>();
assert.equal(Maybe.isNone(points), true);
```

### `Maybe.mapIf`, `Maybe.bindIf`

Why: a condition inside `map` or `bind` is just as short and easier to follow.

```ts ignore
Maybe.mapIf(maybe, (n) => n > 10, (n) => n * 2);
```

```ts
import assert from 'node:assert/strict';
import { Maybe } from 'tsentials/maybe';

const doubled = Maybe.map(Maybe.some(12), (n) => (n > 10 ? n * 2 : n));
const bound = Maybe.bind(Maybe.some(12), (n) => (n > 10 ? Maybe.some(n * 2) : Maybe.some(n)));

assert.equal(Maybe.getOrUndefined(doubled), 24);
assert.equal(Maybe.getOrUndefined(bound), 24);
```

### `Maybe.tapNone`

Why: `Maybe.isNone` with an `if`, or `Maybe.match`, does the same.

```ts ignore
Maybe.tapNone(maybe, () => console.warn('cache miss'));
```

```ts
import assert from 'node:assert/strict';
import { Maybe } from 'tsentials/maybe';

const cached = Maybe.none<string>();
let misses = 0;
if (Maybe.isNone(cached)) misses++;

assert.equal(misses, 1);
```

### `Maybe.format`

Why: it is only used for logging, and a template string does the job.

```ts ignore
console.log(Maybe.format(maybe)); // 'Some(3)' or 'None'
```

```ts
import assert from 'node:assert/strict';
import { Maybe } from 'tsentials/maybe';

const text = Maybe.match(Maybe.some(3), (v) => `Some(${v})`, () => 'None');
assert.equal(text, 'Some(3)');
```

### `Maybe.equalsValue`

Why: `Maybe.equals` with `Maybe.from` gives the same answer, null and undefined included.

```ts ignore
Maybe.equalsValue(maybe, 3);
```

```ts
import assert from 'node:assert/strict';
import { Maybe } from 'tsentials/maybe';

assert.equal(Maybe.equals(Maybe.some(3), Maybe.from(3)), true);
assert.equal(Maybe.equals(Maybe.none<number>(), Maybe.from<number>(null)), true);
assert.equal(Maybe.equals(Maybe.none<number>(), Maybe.from(0)), false);
```

### `MaybeAsync`

Why: `await` on a `Promise<Maybe<T>>` followed by the sync `Maybe` functions does the same without a second class. This covers the whole class: `from`, `some`, `none`, `try`, `map`, `bind`, `filter`, `tap`, `tapNone`, `orElse`, `toResult`, `match`, `getOrElse` and `getOrDefault`. `Maybe.fromTryAsync` stays.

```ts ignore
const name = await MaybeAsync.from(repo.find(id))
  .filter((user) => user.active)
  .map((user) => user.name);
```

```ts
import assert from 'node:assert/strict';
import { Maybe } from 'tsentials/maybe';

type User = { name: string; active: boolean };
const find = async (_id: number): Promise<Maybe<User>> => Maybe.some({ name: 'Ada', active: true });

const user = await find(1);
const name = Maybe.map(Maybe.filter(user, (u) => u.active), (u) => u.name);

assert.equal(Maybe.getOrUndefined(name), 'Ada');
```

For a step that is itself async, await it between the sync calls, or use `Maybe.mapAsync` and `Maybe.bindAsync`.

## function: flip

Why: an inline arrow function is shorter and keeps the parameter names.

```ts ignore
const subtractFrom = flip((a: number, b: number) => a - b);
```

```ts
import assert from 'node:assert/strict';

const subtract = (a: number, b: number) => a - b;
const subtractFrom = (b: number, a: number) => subtract(a, b);

assert.equal(subtractFrom(3, 10), 7);
```

`pipe`, `flow`, `identity` and `constant` stay.

## ord helpers

Removed in 5.0 (deprecated in 4.3): `sortBy`, `min`, `max`, `clamp`, `between`, `betweenExclusive`, as functions and on the `Ord` namespace. `Ord`, `Ordering`, the `number`, `string`, `boolean` and `date` instances, `reverse`, `contramap` and `struct` stay.

Why: each helper is one line over `ord.compare`. The NaN and Date handling comes from the instance's `compare`, so it is kept when you call `compare` yourself.

```ts ignore
sortBy(users, byAge);
min(Ord.number, a, b);
clamp(Ord.number, 0, 100, value);
between(Ord.number, 0, 100, value);
```

```ts
import assert from 'node:assert/strict';
import { Ord } from 'tsentials/ord';

const byAge = Ord.contramap(Ord.number, (u: { age: number }) => u.age);
const users = [{ age: 40 }, { age: 18 }];

const sorted = users.toSorted((a, b) => byAge.compare(a, b));                 // sortBy
const youngest = byAge.compare(users[0]!, users[1]!) <= 0 ? users[0] : users[1]; // min
const clamped = Math.min(Math.max(150, 0), 100);                              // clamp for numbers
const inRange = Ord.number.compare(42, 0) >= 0 && Ord.number.compare(42, 100) <= 0; // between

assert.deepEqual(sorted, [{ age: 18 }, { age: 40 }]);
assert.deepEqual(youngest, { age: 18 });
assert.equal(clamped, 100);
assert.equal(inRange, true);
```

For `max`, use `>= 0`. For `betweenExclusive`, use `> 0` and `< 0`.

## array helpers

Removed in 5.0 (deprecated in 4.3): `map`, `filter`, `reverse`, `sort`, `toArray`, `tail`, `init`, `prepend` and `append`, as functions and on the `NonEmptyArray` namespace. `NonEmptyArray`, `ReadonlyNonEmptyArray`, `isNonEmpty`, `head`, `last` and `asNonEmptyArray` stay.

Why: each one is a native array method or a spread.

| Before | After |
|---|---|
| `NonEmptyArray.map(xs, f)` | `xs.map(f)` |
| `NonEmptyArray.filter(xs, f)` | `xs.filter(f)` |
| `NonEmptyArray.reverse(xs)` | `xs.toReversed()` |
| `NonEmptyArray.sort(xs, cmp)` | `xs.toSorted(cmp)` |
| `NonEmptyArray.toArray(xs)` | `[...xs]` |
| `tail(xs)` | `xs.slice(1)` |
| `init(xs)` | `xs.slice(0, -1)` |
| `prepend(x, xs)` | `[x, ...xs]` |
| `append(xs, x)` | `[...xs, x]` |

```ts
import assert from 'node:assert/strict';
import { head, isNonEmpty, last } from 'tsentials/array';

const xs = [3, 1, 2];
assert.deepEqual(xs.slice(1), [1, 2]);       // tail
assert.deepEqual(xs.slice(0, -1), [3, 1]);   // init
assert.deepEqual(xs.toReversed(), [2, 1, 3]); // reverse
assert.deepEqual(xs.toSorted((a, b) => a - b), [1, 2, 3]); // sort
assert.deepEqual([0, ...xs], [0, 3, 1, 2]);  // prepend

if (isNonEmpty(xs)) {
  assert.equal(head(xs), 3);
  assert.equal(last(xs), 2);
}
```

## string: root re-export

Removed in 5.0 (deprecated in 4.3): importing the case converters (`toCamelCase`, `toSnakeCase`, ...) from the root `tsentials` entry. The `tsentials/string` subpath stays, with the same output.

Why: it keeps the root entry small. In 5.0, `string` becomes a subpath-only module.

```ts ignore
import { toSnakeCase } from 'tsentials';
```

```ts
import assert from 'node:assert/strict';
import { toSnakeCase } from 'tsentials/string';

assert.equal(toSnakeCase('helloWorld'), 'hello_world');
```

## enums: naming exports

Removed in 5.0 (deprecated in 4.3): `convertEnumName`, `toCamelCaseName`, `toSeparated` from `tsentials/enums`. `defineEnum`, its `naming` option and the `EnumNaming` type stay.

Why: these are internal helpers of `defineEnum`. To get a wire name, read it from the enum definition.

```ts ignore
convertEnumName('HTTPStatus', 'snake_case_lower'); // 'http_status'
```

```ts
import assert from 'node:assert/strict';
import { defineEnum } from 'tsentials/enums';

const Kind = defineEnum('Kind', { HTTPStatus: {}, DnsName: {} }, { naming: 'snake_case_lower' });

assert.equal(Kind.format('HTTPStatus'), 'http_status');
assert.deepEqual(Kind.wireNames, ['http_status', 'dns_name']);
```

Do not switch to `tsentials/string` for wire names. Its words split differently (`Value2Name` gives `value_2_name` there and `value2_name` in `defineEnum`), so stored values would change.

## rules: linear and linearAsync

Why: `RuleEngine.linear` and `RuleEngine.and` do exactly the same, and so do `linearAsync` and `andAsync`. `linearTyped` and `linearTypedAsync` stay, because they differ from `andAllTyped` (named `andTyped` before 5.2).

```ts ignore
RuleEngine.linear(isActive, isAdult);
await RuleEngine.evaluateAsync(RuleEngine.linearAsync(isActive, emailIsFree), user);
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { RuleEngine } from 'tsentials/rules';

type User = { age: number; active: boolean };
const isActive = RuleEngine.fromPredicate<User>((u) => u.active, Err.validation('User.Inactive', 'Not active'));
const isAdult = RuleEngine.fromPredicate<User>((u) => u.age >= 18, Err.validation('User.Minor', 'Under 18'));

const rule = RuleEngine.and(isActive, isAdult); // stops at the first failure, like linear
const result = RuleEngine.evaluate(rule, { age: 12, active: false });
assert.equal(result.ok, false);
if (!result.ok) assert.deepEqual(result.errors.map((e) => e.code), ['User.Inactive']);

const asyncResult = await RuleEngine.evaluateAsync(RuleEngine.andAsync(isActive, isAdult), { age: 30, active: true });
assert.equal(asyncResult.ok, true);
```

## pagination: cursor request types

Removed in 5.0 (deprecated in 4.3): `CursorPaginationRequest`, `NormalizedCursorPaginationRequest` and `normalizeCursorRequest`.

Why: they are a second cursor model next to keyset paging. `KeysetPaginationRequest` (`limit`, `after`, `before`) with `planKeysetPage` or `keysetPaginate` replaces them, and it clamps `limit` for you (`maxLimit` option).

```ts ignore
const { cursor, limit } = normalizeCursorRequest({ cursor: req.cursor, limit: req.limit }, 50);
```

```ts
import assert from 'node:assert/strict';
import { keysetOrdering, keysetPaginate, type KeysetPaginationRequest } from 'tsentials/pagination';

type Order = { id: number };
const orders: Order[] = Array.from({ length: 30 }, (_, i) => ({ id: i + 1 }));
const byId = keysetOrdering<Order>('Order').ascending('id', 'number');

const request: KeysetPaginationRequest = { limit: 500 };
const first = keysetPaginate(orders, request, byId, { maxLimit: 20 });

assert.equal(first.ok, true);
if (first.ok) assert.equal(first.value.items.length, 20);
```

If you only need the limit rule on its own, it is one line: `Math.min(Math.max(Math.trunc(limit ?? 10) || 1, 1), Math.trunc(maxLimit ?? Infinity))`. It gives the same result as `normalizeCursorRequest`, NaN and a missing `maxLimit` included, except that it does not throw when `maxLimit` is less than 1. Trim `search` with `search?.trim()`.

## validation: emailAddress

Why: no simple check matches every valid address. Use your own rule, or a schema library at the boundary. `must` with an explicit code keeps the error code your clients already see.

```ts ignore
rules.for('email').notEmpty().emailAddress();
```

```ts
import assert from 'node:assert/strict';
import { Validator } from 'tsentials/validation';

const looksLikeEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

const result = Validator.validate({ email: 'not-an-email' }, (rules) => {
  rules.for('email').notEmpty().must(looksLikeEmail, 'email.EmailAddress', "'email' is not a valid email address.");
});

assert.equal(result.ok, false);
if (!result.ok) assert.equal(result.errors[0]?.code, 'email.EmailAddress');
```

`must(pred, code, message)` uses the code as given, without the path prefix, so write the full code. `matches(regex)` also works, but its code is `<path>.Matches`.

## time: calendar helpers

Removed in 5.0 (deprecated in 4.3): `nextDayOfWeek`, `previousDayOfWeek`, `DayOfWeek`, `getAge`, `toDateOnly`, `toTimeOnly`, `TimeOnly` and `msToDate`. `DateTimeProvider`, `SystemDateTimeProvider` and `createFakeDateTimeProvider` stay.

Why: these helpers only work in UTC, and `getAge` reads a `Date` in UTC but a provider in local time, so near midnight it can be a year off. A date library does this better: date-fns (`nextDay`, `previousDay`, `startOfDay`, `differenceInYears`, with `@date-fns/utc` for UTC dates and `@date-fns/tz` for other time zones) or `Temporal` (`PlainDate`, `PlainTime`) where your runtime has it. For UTC-only code, plain `Date` methods are enough:

```ts ignore
nextDayOfWeek(date, DayOfWeek.Monday);
getAge(birthDate, today);
toDateOnly(date);
toTimeOnly(date);
msToDate(ms);
```

```ts
import assert from 'node:assert/strict';
import { Maybe } from 'tsentials/maybe';

const MONDAY = 1; // Date#getUTCDay(): 0 = Sunday ... 6 = Saturday

function nextDay(date: Date, day: number): Date {
  const days = (day - date.getUTCDay() + 7) % 7 || 7;
  return new Date(date.getTime() + days * 86_400_000);
}

function ageOn(birth: Date, today: Date): number {
  const age = today.getUTCFullYear() - birth.getUTCFullYear();
  const beforeBirthday =
    today.getUTCMonth() < birth.getUTCMonth() ||
    (today.getUTCMonth() === birth.getUTCMonth() && today.getUTCDate() < birth.getUTCDate());
  return beforeBirthday ? age - 1 : age;
}

const date = new Date('2024-06-15T10:30:15.250Z');
const dateOnly = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
const timeOnly = {
  hour: date.getUTCHours(),
  minute: date.getUTCMinutes(),
  second: date.getUTCSeconds(),
  millisecond: date.getUTCMilliseconds(),
};
const ms: number | null = 1_609_459_200_000;
const fromMs = Maybe.map(Maybe.from(ms), (x) => new Date(x));

assert.equal(nextDay(date, MONDAY).toISOString(), '2024-06-17T10:30:15.250Z');
assert.equal(ageOn(new Date('2000-06-15'), new Date('2024-06-14')), 23);
assert.equal(dateOnly.toISOString(), '2024-06-15T00:00:00.000Z');
assert.deepEqual(timeOnly, { hour: 10, minute: 30, second: 15, millisecond: 250 });
assert.equal(Maybe.getOrUndefined(fromMs)?.toISOString(), '2021-01-01T00:00:00.000Z');
```

For `previousDayOfWeek`, subtract `(date.getUTCDay() - day + 7) % 7 || 7` days.

## resilience: withCircuitBreaker

Removed in 5.0 (deprecated in 4.3): `ResiliencePolicy.withCircuitBreaker`, the `circuitBreaker` option of `ResiliencePolicy.create`, and `CircuitBreakerOptions`. `withRetry`, `withTimeout`, `withFallback`, `retryIfFailed` and `isRetryable` stay.

Why: its state lives in one process, so each instance of your app opens and closes its own circuit, and a dedicated library covers more cases. cockatiel is a good choice; map its `BrokenCircuitError` to a `Resilience.CircuitBroken` failure so the rest of your code keeps working. If a small in-process breaker is enough, wrap the policy yourself:

```ts ignore
const policy = ResiliencePolicy.create<User>().withRetry().withCircuitBreaker();
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { ResiliencePolicy } from 'tsentials/resilience';
import { Result } from 'tsentials/result';

function circuitBreaker(failureLimit: number, breakMs: number) {
  let failures = 0;
  let openUntil = 0;
  return async <T>(action: () => PromiseLike<Result<T>>): Promise<Result<T>> => {
    if (Date.now() < openUntil) {
      return Result.failure<T>(Err.failure('Resilience.CircuitBroken', 'Circuit breaker is open.'));
    }
    const result = await action();
    failures = result.ok ? 0 : failures + 1;
    if (failures >= failureLimit) {
      openUntil = Date.now() + breakMs;
      failures = 0;
    }
    return result;
  };
}

const breaker = circuitBreaker(2, 30_000);
const policy = ResiliencePolicy.create<string>().withTimeout(1_000);
const down = () => policy.execute(async () => Result.failure<string>(Err.failure('Api.Down', 'down')));

await breaker(down);
await breaker(down);
const third = await breaker(down);
assert.equal(Result.firstError(third)?.code, 'Resilience.CircuitBroken');
```

## mediator: caching, lock and transaction behaviors

Removed in 5.0 (deprecated in 4.3): `cachingBehavior`, `CacheStore`, `CacheSettings`, `CachingBehaviorOptions`; `lockBehavior`, `LockBehaviorOptions`, `LockSettings`, `ResourceLock`, `LockHandle`, `InProcessResourceLock`, `LockTimeoutError`, `formatDuration`; `transactionBehavior`, `TransactionRunner`, `TransactionBehaviorOptions`. `createMediator`, `pipeline`, `exceptionHandlingBehavior`, `validationBehavior`, `loggingBehavior` and the serializer stay.

Why: the cache has no single-flight and no invalidation, an in-process lock does not protect anything when you run more than one instance, and `ResourceLock.acquire` throws instead of returning a failure. A behavior is a small function, so write the one you need with the tool your app already uses:

- cache: lru-cache or keyv
- lock: async-mutex in one process; a Redis lock (redlock) or `pg_advisory_xact_lock` across processes
- transaction: your ORM's transaction, such as Prisma `$transaction` or Drizzle `db.transaction`

```ts ignore
createMediator<Requests>({
  behaviors: [cachingBehavior({ cache }), lockBehavior(new InProcessResourceLock()), transactionBehavior(runner)],
});
```

```ts
import assert from 'node:assert/strict';
import { createMediator, type GenericBehavior } from 'tsentials/mediator';
import { Result } from 'tsentials/result';

// Cache: keep successful results by request name and body.
const cache = new Map<string, Result<unknown>>();
const caching: GenericBehavior = async (request, next, ctx) => {
  const key = `${ctx.requestName}:${JSON.stringify(request)}`;
  const hit = cache.get(key);
  if (hit) return hit as Awaited<ReturnType<typeof next>>;
  const result = await next();
  if (result.ok) cache.set(key, result);
  return result;
};

// Lock: run one request of a name at a time, in this process.
const queues = new Map<string, Promise<unknown>>();
const locking: GenericBehavior = (_request, next, ctx) => {
  const run = (queues.get(ctx.requestName) ?? Promise.resolve()).then(() => next());
  queues.set(ctx.requestName, run.catch(() => undefined));
  return run;
};

// Transaction: commit on success, roll back on failure.
const log: string[] = [];
const transaction: GenericBehavior = async (_request, next) => {
  log.push('begin');
  const result = await next();
  log.push(result.ok ? 'commit' : 'rollback');
  return result;
};

let calls = 0;
type Requests = { GetUser: { request: { id: number }; response: string } };
const mediator = createMediator<Requests>({ behaviors: [caching, locking, transaction] }).register(
  'GetUser',
  ({ id }) => {
    calls++;
    return Result.success(`user ${id}`);
  },
);

assert.deepEqual(await mediator.send('GetUser', { id: 1 }), Result.success('user 1'));
assert.deepEqual(await mediator.send('GetUser', { id: 1 }), Result.success('user 1'));
assert.equal(calls, 1);
assert.deepEqual(log, ['begin', 'commit']);
```

## Removed modules: these, union, predicate, record, entity

These five modules were deprecated as a whole in 4.3. Their subpaths (`tsentials/these`, `tsentials/union`, `tsentials/predicate`, `tsentials/record`, `tsentials/entity`) and their root re-exports are removed in 5.0.

### these

Removed in 5.0 (deprecated in 4.3): `These` and every function in it (`left`, `right`, `both`, `map`, `mapLeft`, `flatMap`, `tap`, `tapLeft`, `match`, `getLeft`, `getRight`, `toResult`, `toResultLenient`, `fromResult`, `partition`, the guards) and the `These` type.

Why: a `Result` whose value carries its warnings covers partial success with the API you already use. Note that `flatMap` on a `Both` drops the original errors when the next step returns a `Left`; this is not fixed before removal. If you need full `These` semantics, fp-ts has a `These` module.

```ts ignore
const age: These<AppError[], number> = These.both([Err.validation('Age.Negative', 'Clamped to 0')], 0);
```

```ts
import assert from 'node:assert/strict';
import { Err, type AppError } from 'tsentials/errors';
import { Result } from 'tsentials/result';

type WithWarnings<T> = { value: T; warnings: AppError[] };

function parseAge(raw: string): Result<WithWarnings<number>> {
  const age = Number(raw);
  if (Number.isNaN(age)) return Result.failure(Err.validation('Age.NaN', 'Not a number'));
  if (age < 0) return Result.success({ value: 0, warnings: [Err.validation('Age.Negative', 'Clamped to 0')] });
  return Result.success({ value: age, warnings: [] });
}

const parsed = parseAge('-5');
assert.equal(parsed.ok, true);
if (parsed.ok) {
  assert.equal(parsed.value.value, 0);
  assert.equal(parsed.value.warnings[0]?.code, 'Age.Negative');
}
```

### union

Removed in 5.0 (deprecated in 4.3): the `Union` type and `Union.of`, `match`, `is`, `get`, `partition`, `groupBy`.

Why: a discriminated union with a `switch` gives the same exhaustive check, and TypeScript narrows each branch. ts-pattern's `match(...).exhaustive()` is an option if you want an expression.

```ts ignore
type Shape = Union<{ circle: { radius: number }; rect: { w: number; h: number } }>;
Union.match(shape, { circle: ({ radius }) => radius * 2, rect: ({ w, h }) => w * h });
Union.groupBy(shapes);
```

```ts
import assert from 'node:assert/strict';

type Shape = { tag: 'circle'; radius: number } | { tag: 'rect'; w: number; h: number };

function area(shape: Shape): number {
  switch (shape.tag) {
    case 'circle':
      return Math.PI * shape.radius ** 2;
    case 'rect':
      return shape.w * shape.h;
    default: {
      const unhandled: never = shape; // a compile error when a tag is missing
      throw new Error(`Unhandled shape: ${JSON.stringify(unhandled)}`);
    }
  }
}

const shapes: Shape[] = [{ tag: 'rect', w: 2, h: 3 }, { tag: 'circle', radius: 1 }];
const groups = Object.groupBy(shapes, (s) => s.tag);                              // groupBy
const circles = shapes.filter((s): s is Extract<Shape, { tag: 'circle' }> => s.tag === 'circle'); // partition / is

assert.equal(area({ tag: 'rect', w: 2, h: 3 }), 6);
assert.equal(groups.rect?.length, 1);
assert.equal(circles[0]?.radius, 1);
```

### predicate

Removed in 5.0 (deprecated in 4.3): `Predicate` (`from`, `refinement`, `and`, `or`, `not`, `all`, `any`, `andRefinement`, `toRule`) and the `Predicate` and `Refinement` types.

Why: a predicate is just a function, and `&&`, `||`, `!`, `every` and `some` combine it. For a rule, `RuleEngine.fromPredicate` stays.

| Before | After |
|---|---|
| `Predicate.from(f)` | `f` |
| `p.test(x)` | `p(x)` |
| `Predicate.and(p, q)` / `or` / `not` | `(x) => p(x) && q(x)` / `\|\|` / `!` |
| `Predicate.all(...ps)` / `any` | `(x) => ps.every((p) => p(x))` / `some` |
| `Predicate.andRefinement(isB, isC)` | `(v): v is B & C => isB(v) && isC(v)` |
| `Predicate.toRule(p, err)` | `RuleEngine.fromPredicate(f, err)` |

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { RuleEngine } from 'tsentials/rules';

type User = { age: number; active: boolean };
const isAdult = (u: User) => u.age >= 18;
const isActive = (u: User) => u.active;
const checks = [isAdult, isActive];
const allPass = (u: User) => checks.every((p) => p(u));

const isString = (v: unknown): v is string => typeof v === 'string';
const isNonEmptyString = (v: unknown): v is string => isString(v) && v.length > 0;

const adultRule = RuleEngine.fromPredicate(isAdult, Err.validation('User.Minor', 'Under 18'));

assert.equal(allPass({ age: 30, active: true }), true);
assert.equal(isNonEmptyString(''), false);
assert.equal(RuleEngine.evaluate(adultRule, { age: 12, active: true }).ok, false);
```

### record

Removed in 5.0 (deprecated in 4.3): `Record` and all of its functions (`keys`, `values`, `entries`, `has`, `size`, `isEmpty`, `map`, `mapWithKey`, `filter`, `filterMap`, `upsert`, `remove`, `pick`, `omit`, `reduce`, `partition`).

Why: each one is a line of `Object.*` code. remeda and es-toolkit have `pick`, `omit` and `mapValues` if you prefer named functions. `Object.fromEntries` creates a `__proto__` key as a normal own property, so it is safe with untrusted keys.

| Before | After |
|---|---|
| `keys` / `values` / `entries` | `Object.keys` / `Object.values` / `Object.entries` |
| `has` | `Object.hasOwn` |
| `size` / `isEmpty` | `Object.keys(r).length` / `=== 0` |
| `map` / `mapWithKey` / `filter` / `filterMap` | `Object.fromEntries(Object.entries(r).map(...))` or `.filter(...)` |
| `upsert` | `{ ...r, [k]: v }` |
| `remove` / `omit` | `const { [k]: _, ...rest } = r` |
| `pick` | `Object.fromEntries(keys.map((k) => [k, r[k]]))` |
| `reduce` | `Object.entries(r).reduce(...)` |
| `partition` | `Object.groupBy(Object.entries(r), ...)` |

```ts
import assert from 'node:assert/strict';

const prices: Record<string, number> = { apple: 3, pear: 5, plum: 1 };

const doubled = Object.fromEntries(Object.entries(prices).map(([k, v]) => [k, v * 2]));
const cheap = Object.fromEntries(Object.entries(prices).filter(([, v]) => v < 4));
const updated = { ...prices, kiwi: 2 };
const { pear: _pear, ...withoutPear } = prices;
const total = Object.values(prices).reduce((sum, v) => sum + v, 0);
const parts = Object.groupBy(Object.entries(prices), ([, v]) => (v < 4 ? 'pass' : 'fail'));

assert.deepEqual(doubled, { apple: 6, pear: 10, plum: 2 });
assert.deepEqual(cheap, { apple: 3, plum: 1 });
assert.equal(Object.hasOwn(updated, 'kiwi'), true);
assert.deepEqual(withoutPear, { apple: 3, plum: 1 });
assert.equal(total, 9);
assert.equal(parts.fail?.length, 1);
```

### entity

Removed in 5.0 (deprecated in 4.3): `createEntityBase`, `createEntityBaseWithId`, `createSoftDeletable` and the types `EntityBase`, `EntityBaseWithId`, `SoftDeletable`, `DomainEvent`, `DomainEventTiming`, `CreationAudit`, `ModificationAudit`, `FullAudit`.

Why: forwarding about ten getters per class is longer than writing the fields, ORMs cannot persist values kept in closures, and `DomainEvent.timing` is never read. `markAsDeleted` does not check that its date is valid; this is not fixed before removal. Write the fields on your class, and let the ORM fill audit and soft-delete columns (TypeORM `@CreateDateColumn` and `@DeleteDateColumn`, MikroORM filters, Prisma `@updatedAt`, Drizzle `$onUpdate`).

```ts ignore
class Order {
  private readonly _base = createEntityBase();
  get domainEvents() { return this._base.domainEvents; }
  raise(event: DomainEvent) { this._base.raise(event); }
  clearDomainEvents() { return this._base.clearDomainEvents(); }
}
```

```ts
import assert from 'node:assert/strict';

type OrderPlaced = { type: 'OrderPlaced'; orderId: number; occurredOn: Date };

class Order {
  readonly events: OrderPlaced[] = [];
  createdAt?: Date;
  deletedAt?: Date;

  constructor(readonly id: number) {}

  place(now: Date): void {
    this.events.push({ type: 'OrderPlaced', orderId: this.id, occurredOn: now });
  }

  pullEvents(): OrderPlaced[] {
    return this.events.splice(0);
  }
}

const order = new Order(7);
order.place(new Date('2024-01-01T00:00:00Z'));

assert.equal(order.pullEvents().length, 1);
assert.equal(order.events.length, 0);
```

## Breaking changes in 5.0

These change what existing code does or whether it compiles. Each one is also listed in [BEHAVIOUR-CHANGES.md](./BEHAVIOUR-CHANGES.md).

### errors: `ErrorType.Domain`

`ErrorType` has a ninth member, `Domain` (numeric value 8), made with `Err.domain(code?, description?, metadata?)`. Use it when a business rule rejects a request that is otherwise valid. `errorTypeToHttpStatus` maps it to 422, the problem title is `Domain Error`, and `tsentials/resilience` does not retry it.

An exhaustive `switch` or a `Record<ErrorType, ...>` no longer compiles until it handles `Domain`.

`ErrorType.Domain` is not the `DomainError` class. `DomainError` is the `Error` you throw to carry `AppError` values of any type; it is unchanged.

On the client, a 422 is still read as `Validation`. Only a problem `errors` entry with `type: 'Domain'` reads as `Domain`. A `Domain` error that a server sends with `toProblemResponse` therefore comes back as a 422 `Validation` error with the same code. Match on the code, not the type, across HTTP.

```ts ignore
const statusText: Record<ErrorType, string> = {
  Failure: 'failed', Unexpected: 'failed', Validation: 'invalid', Conflict: 'conflict',
  NotFound: 'missing', Unauthorized: 'login', Forbidden: 'denied', Unknown: 'failed',
};
```

```ts
import assert from 'node:assert/strict';
import { Err, ErrorType, errorTypeToHttpStatus } from 'tsentials/errors';

const statusText: Record<ErrorType, string> = {
  Failure: 'failed', Unexpected: 'failed', Validation: 'invalid', Conflict: 'conflict',
  NotFound: 'missing', Unauthorized: 'login', Forbidden: 'denied', Unknown: 'failed',
  Domain: 'rejected',
};

const shipped = Err.domain('Order.Shipped', 'A shipped order cannot be cancelled.');
assert.equal(statusText[shipped.type], 'rejected');
assert.equal(errorTypeToHttpStatus(shipped.type), 422);
```

### errors: `Err.fromException` defaults to `Unexpected`

`Err.fromException(e)` without a type now gives an `Unexpected` error (it was `Failure`). So do `Result.try`, `Result.tryAsync`, `Result.tryCatch` and `Result.tryCatchAsync` without an error mapper, the mediator's `exceptionHandlingBehavior`, and the `Validator.Exception` error of `validationBehavior`. The status stays 500; the problem title becomes `Unexpected Error`, and idempotency keeps these failures for `serverErrorRetentionMs`. Pass the type to keep the old one.

```ts ignore
const error = Err.fromException(new Error('boom')); // type Failure
```

```ts
import assert from 'node:assert/strict';
import { Err, ErrorType } from 'tsentials/errors';
import { Result } from 'tsentials/result';

assert.equal(Err.fromException(new Error('boom')).type, ErrorType.Unexpected);

// The old type, passed explicitly:
assert.equal(Err.fromException(new Error('boom'), ErrorType.Failure).type, ErrorType.Failure);
const r = Result.try(
  () => JSON.parse('{oops'),
  (e) => Err.fromException(e, ErrorType.Failure),
);
assert.equal(!r.ok && r.errors[0]?.type, ErrorType.Failure);
```

### errors: narrowed `AppError` types

`AppError` takes the error type as a parameter, `AppError<K extends ErrorType = ErrorType>`, and each factory returns its narrowed type: `Err.notFound()` is a `NotFoundError` (`AppError<'NotFound'>`). The aliases are `FailureError`, `UnexpectedError`, `ValidationError`, `ConflictError`, `NotFoundError`, `UnauthorizedError`, `ForbiddenError`, `UnknownError` and `DomainKindError` (not `DomainError`, which is the class). `Err.with` and `Err.combine` still return the wide `AppError`. Nothing changes at run time.

A variable, default parameter or generic inferred from one factory no longer accepts an error of another type. The same goes for an array literal built from one factory (it is `NotFoundError[]`) and for a `reduce` accumulator seeded with a factory result. Annotate it as `AppError` or `AppError[]`. To narrow an `AppError`, use `Err.is` and `Err.isAnyOf`.

```ts ignore
let error = Err.notFound('User.NotFound', 'No user.');
error = Err.conflict('User.Taken', 'Taken.'); // no longer compiles

const errors = [Err.notFound()];
errors.push(Err.conflict()); // no longer compiles
```

```ts
import assert from 'node:assert/strict';
import { Err, ErrorType } from 'tsentials/errors';
import type { AppError } from 'tsentials/errors';

let error: AppError = Err.notFound('User.NotFound', 'No user.');
error = Err.conflict('User.Taken', 'Taken.');

const errors: AppError[] = [Err.notFound()];
errors.push(Err.conflict());
assert.equal(errors.length, 2);

assert.equal(Err.is(error, ErrorType.Conflict), true);
assert.equal(Err.isAnyOf(error, ErrorType.NotFound, ErrorType.Domain), false);
```

### http: problem status by code

Why: a stale `If-Match`, a reused idempotency key, an unsupported media type or a body that is too large has its own HTTP status. The problem helpers now answer it by default.

`toProblemDetails`, `toProblemResponse`, `resultToResponse`, `resultToCreated`, `resultToNoContent` and `withProblemDetails` use `defaultErrorStatus` as the default `statusOf`. A `Conflict` `Http.PreconditionFailed` answers 412 (was 409), `Idempotency.KeyReused` 422 (was 400), `Http.PreconditionRequired` 428, `Http.UnsupportedMediaType` 415 and `Http.PayloadTooLarge` 413 (were 400). The `title` of these bodies is the reason phrase of the new status.

```ts ignore
toProblemDetails([Err.conflict('Http.PreconditionFailed', 'stale')]).status; // 409
toProblemDetails([Err.conflict('Http.PreconditionFailed', 'stale')], { statusOf: defaultErrorStatus }).status; // 412
```

```ts
import assert from 'node:assert/strict';
import { Err, errorTypeToHttpStatus } from 'tsentials/errors';
import { toProblemDetails } from 'tsentials/http';

const stale = Err.conflict('Http.PreconditionFailed', 'stale');
assert.equal(toProblemDetails([stale]).status, 412);
assert.equal(toProblemDetails([stale]).title, 'Precondition Failed');

// The old statuses, by type alone:
const byType = toProblemDetails([stale], { statusOf: (e) => errorTypeToHttpStatus(e.type) });
assert.equal(byType.status, 409);
assert.equal(byType.title, 'Conflict');
```

### http: hidden details in 5xx problems

Why: the description of a server error often holds a connection string, a SQL message or a stack trace. A body with a status of 500 or more no longer sends it to the client.

`detail` is `SERVER_ERROR_DETAIL` (`An unexpected error occurred.`), also over the `detail` option and a `withProblemDetails` mapper's `detail`. The `extensions` members `exception`, `exceptionType`, `exceptionMessage`, `exceptionStackTrace`, `innerException`, `innerExceptions` and `stackTrace` are left out. The decision uses the final status, after the `status` option. With `errorFields: { allErrors: true }` or `{ messages: true }`, every error whose own status is 500 or more, and the primary error, are written with the description `SERVER_ERROR_DETAIL` and no metadata.

This covers every error with a status of 500 or more, not only exceptions: a `Failure` error (500 by default) such as `Err.failure('Order.Locked', 'The order is locked.')` loses its description too. Give such business errors a 4xx status with `statusOf`. Log server errors on the server; pass `exposeExceptionDetails: true` where the client may see everything, for example in development.

```ts ignore
toProblemDetails([Err.unexpected('Db.Down', 'connection refused')]).detail; // 'connection refused'
```

```ts
import assert from 'node:assert/strict';
import { type AppError, Err } from 'tsentials/errors';
import { defaultErrorStatus, SERVER_ERROR_DETAIL, toProblemDetails } from 'tsentials/http';

const down = Err.unexpected('Db.Down', 'connection refused');
const body = toProblemDetails([down], { extensions: { exceptionMessage: 'secret', tenant: 'acme' } });
assert.equal(body.detail, SERVER_ERROR_DETAIL);
assert.equal(body['exceptionMessage'], undefined);
assert.equal(body['tenant'], 'acme');
assert.deepEqual(body.errorCodes, ['Db.Down']);

// The old body, for development only:
const dev = toProblemDetails([down], { exposeExceptionDetails: true });
assert.equal(dev.detail, 'connection refused');

// A business failure: answer it with a 4xx status to keep its description.
const locked = Err.failure('Order.Locked', 'The order is locked.');
assert.equal(toProblemDetails([locked]).detail, SERVER_ERROR_DETAIL);
const statusOf = (e: AppError) => (e.code === 'Order.Locked' ? 409 : defaultErrorStatus(e));
assert.equal(toProblemDetails([locked], { statusOf }).detail, 'The order is locked.');
```

### http: field metadata from problem dictionaries

Why: an `errors` dictionary such as `{ "email": ["Email is invalid."] }` is keyed by field. `problemDetailsToErrors` keeps the key as the `field` metadata, so a form can show the message next to its field.

A dictionary key that `errorCodes` does not list gives errors with `field` metadata. Compare errors by `code`, `type` and `description` instead of the whole error, or expect the metadata.

```ts ignore
const [error] = problemDetailsToErrors(400, { errors: { email: ['Email is invalid.'] } });
assert.deepEqual(error, Err.validation('email', 'Email is invalid.')); // no metadata
```

```ts
import assert from 'node:assert/strict';
import { Err, ErrorMetadata } from 'tsentials/errors';
import { problemDetailsToErrors } from 'tsentials/http';

const [error] = problemDetailsToErrors(400, { errors: { email: ['Email is invalid.'] } });
assert.ok(error);
assert.ok(Err.equals(error, Err.validation('email', 'Email is invalid.', ErrorMetadata.forField('email'))));
assert.equal(ErrorMetadata.getField(error.metadata), 'email');
```

### http: the `ProblemDetails` type

Why: the body shape is now configurable (`errorsShape`, `errorFields`), so its type covers every shape.

`errorCodes` is optional, `errors` is a list or a `{ [key]: string[] }` dictionary, and `messages` is new. Narrow before use: `Array.isArray(body.errors)` gives the list in one branch and the dictionary in the other.

```ts ignore
const codes: readonly string[] = body.errorCodes;
const first = body.errors?.[0]?.code;
```

```ts
import assert from 'node:assert/strict';
import { Err } from 'tsentials/errors';
import { toProblemDetails } from 'tsentials/http';

const body = toProblemDetails([Err.validation('Name.Empty', 'Name is required.')]);
const codes = body.errorCodes ?? [];
const first: string | undefined = Array.isArray(body.errors) ? body.errors[0]?.code : undefined;
assert.deepEqual(codes, ['Name.Empty']);
assert.equal(first, 'Name.Empty');

const dictionary = toProblemDetails([Err.validation('Name.Empty', 'Name is required.')], {
  errorsShape: 'dictionary',
});
const messages = Array.isArray(dictionary.errors) ? [] : (dictionary.errors?.['Name.Empty'] ?? []);
assert.deepEqual(messages, ['Name is required.']);
```

### validation: field metadata

A validation error built by a rule chain now has `field` metadata with the property path. `Err.equals` and `toEqual` compare metadata, so a test that compares the whole error fails until it expects the field. Errors from `setValidator` get the qualified nested field, or the parent path when the nested error has none. An `AppError` you pass in, `satisfies` and `rules.addFailure` add no field. Codes and descriptions are unchanged, so tests that compare only `code` keep working.

```ts ignore
const r = Validator.validate({ name: '' }, (rules) => {
  rules.for('name').notEmpty();
});
// 4.x: the error had no metadata
assert.ok(!r.ok && Err.equals(r.errors[0]!, Err.validation('name.NotEmpty', "'name' must not be empty.")));
```

```ts
import assert from 'node:assert/strict';
import { Err, ErrorMetadata } from 'tsentials/errors';
import { Validator } from 'tsentials/validation';

const r = Validator.validate({ name: '' }, (rules) => {
  rules.for('name').notEmpty();
});

assert.equal(r.ok, false);
if (!r.ok) {
  const expected = Err.validation('name.NotEmpty', "'name' must not be empty.", ErrorMetadata.forField('name'));
  assert.ok(Err.equals(r.errors[0]!, expected));
  assert.equal(ErrorMetadata.getField(r.errors[0]!.metadata), 'name');
}
```

A custom validator that recorded `chain.addError(Err.validation(code, description))` still works and still has no field. Use `chain.addError(code, description)` to get the field.

### uuid: subpath-only

The root `tsentials` entry no longer exports the uuid helpers (`uuidv7`, `monotonicUuidv7`, `uuidv5`, `createUuidv5`, `UuidNamespaces`, `sqlServerUuid`, `uuidToBase64Url`, `uuidFromBase64Url` and the `UuidBase64UrlOptions` and `UuidByteOrder` types). Import them from `tsentials/uuid`. The functions are unchanged. These root exports had no `@deprecated` tag in 4.x, so your editor gives no warning; this is a new 5.0 change.

```ts ignore
import { uuidv7 } from 'tsentials';
```

```ts
import assert from 'node:assert/strict';
import { uuidv7 } from 'tsentials/uuid';

assert.equal(uuidv7().length, 36);
```
