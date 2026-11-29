# tsentials — Agent Guide

## Quick Reference

**Package:** `tsentials` (npm)  
**Purpose:** Railway-oriented programming: errors as values instead of exceptions  
**Node:** ≥22, TypeScript ≥5.0, ESM only

## Import Paths

```typescript
import { Result, ResultChain, ResultAsync, fromAsync, chain, maybeToResult, resultToMaybe } from 'tsentials/result';
import { Err, AppError, ErrorType, ErrorMetadata, DomainError } from 'tsentials/errors';
import { Maybe, MaybeAsync, tryFirst, tryLast, tryFind, choose, asMaybe } from 'tsentials/maybe';
import { RuleEngine } from 'tsentials/rules';
import type { Rule } from 'tsentials/rules';
import { createEntityBase, createSoftDeletable } from 'tsentials/entity';
import type { DomainEvent } from 'tsentials/entity';
import { fetchResult, RequestBuilder, HttpCodes, notModified, checkIfMatch, computeETag, formatETag, toProblemDetails, toProblemResponse, resultToResponse, isBlockedAddress } from 'tsentials/http';
import type { HttpCode } from 'tsentials/http';
import { SystemDateTimeProvider, createFakeDateTimeProvider } from 'tsentials/time';
import { deepClone, cloneArray } from 'tsentials/clone';
import { Union } from 'tsentials/union';
import { safeJsonParse, safeJsonStringify, parseAndValidate, isJsonObject, isJson } from 'tsentials/json';
import type { Json, JsonObject } from 'tsentials/json';
import { pipe, flow } from 'tsentials/function';
import { Eq } from 'tsentials/eq';
import { Ord, sortBy } from 'tsentials/ord';
import { Predicate } from 'tsentials/predicate';
import { NonEmptyArray, head, asNonEmptyArray } from 'tsentials/array';
import { These } from 'tsentials/these';
import { Tree } from 'tsentials/tree';
import { Record } from 'tsentials/record';
import { nextDayOfWeek, previousDayOfWeek, DayOfWeek, getAge, toDateOnly, toTimeOnly, msToDate } from 'tsentials/time';
// Subpath-only (NOT re-exported from the root 'tsentials' entry)
import { Validator, CascadeMode } from 'tsentials/validation';
import type { RuleContext } from 'tsentials/validation';
import { ResiliencePolicy, retryIfFailed } from 'tsentials/resilience';
import { paginate, keysetOrdering, keysetPaginate } from 'tsentials/pagination';
import { defineEnum } from 'tsentials/enums';
import type { EnumMember } from 'tsentials/enums';
import { createMediator, exceptionHandlingBehavior, validationBehavior } from 'tsentials/mediator';
import { createIdempotency, idempotent, idempotencyBehavior, withIdempotency, idempotencyKeys, idempotencyScopes, InMemoryIdempotencyStore, RedisIdempotencyStore } from 'tsentials/idempotency';
import { toPascalCase, toCamelCase, toKebabCase, toSnakeCase, toMacroCase, toTrainCase, toTitleCase, toUnderscoreCamelCase } from 'tsentials/string';
import { uuidv7, monotonicUuidv7 } from 'tsentials/uuid';
```

---

## Core Patterns

### Result\<T\> — error handling without exceptions

```typescript
import { Result } from 'tsentials/result';
import { Err } from 'tsentials/errors';

// Factory
Result.success(value)
Result.failure(Err.validation('Code', 'message'))
Result.ok()                                          // void success
Result.successIf(cond, value, err)                   // conditional success
Result.failIf(cond, value, err)                      // conditional failure
Result.try(() => JSON.parse(raw), e => Err.validation('JSON.Invalid', 'Bad JSON'))
Result.fromJSON<T>(json)                             // revive { ok, value | errors } or C# { isSuccess, value, errors }; bad shape → Result.InvalidJson failure

// Type guards
Result.isSuccess(r)   // r is { ok: true; value: T }
Result.isFailure(r)   // r is { ok: false; errors: AppError[] }
Result.firstError(r)  // AppError
Result.lastError(r)   // AppError

// Pipeline (sync)
Result.then(r, fn)                // monadic bind → Result<U>  ← NOT .bind()
Result.map(r, fn)                 // transform value
Result.ensure(r, pred, err)       // guard — err can be a factory fn
Result.thenEnsure(r, validator)   // validator returns Result; keeps r's value, or its errors
Result.tap(r, fn)                 // side effect on success
Result.tapError(r, fn)            // side effect on failure
Result.match(r, onOk, onErr)      // exhaustive exit

// Conditional pipeline
Result.bindIf(r, cond, fn)        // bind only if condition/predicate true
Result.tapIf(r, cond, fn)         // tap only if condition/predicate true
Result.tapErrorIf(r, cond, fn)    // tapError only if condition/predicate true

// Error recovery
Result.compensate(r, fn)          // recover from any failure
Result.compensateFirst(r, fn)     // recover using first error
Result.recover(r, pred, fn)       // recover only if first error matches predicate
Result.mapError(r, fn)            // transform error array
Result.else(r, fallback)          // fallback value on failure

// Extraction
Result.unwrap(r)                  // throws if failure
Result.unwrapOr(r, default)       // default value on failure
Result.unwrapOrElse(r, fn)        // computed default on failure
Result.unwrapOrThrow(r, msg?)     // value, or throws ResultUnwrapError(msg) / a given Error
Result.deconstruct(r)             // [ok, value, errors] tuple

// Combination
Result.and([r1, r2])              // all must succeed — collects ALL errors
Result.or([r1, r2])               // first success wins — collects all errors if all fail
Result.combine(r1, r2, r3)        // heterogeneous tuple Result<[T1, T2, T3]>
Result.flatten(r)                 // Result<Result<T>> → Result<T>
Result.equals(a, b, eq?)          // values with eq (default ===), errors in order with Err.equals
Result.always(r, fn)              // unconditional cleanup — returns fn result
Result.ap(fab, fa)                // applicative apply
Result.partition(results)         // split into { ok: T[], err: AppError[] }
Result.sequence(promises)         // await Promise<Result<T>>[] → Result<T[]>
Result.traverse(items, fn)        // A[] → (A → Result<B>) → Result<B[]>, collects ALL errors
await Result.traverseAsync(items, async fn)  // async version
```

### Async Pipeline — fromAsync / ResultAsync\<T\>

`ResultAsync<T>` builds the chain synchronously, resolves in one `await` at the end.

```typescript
import { fromAsync } from 'tsentials/result';

const profile = await fromAsync(fetchUser(userId))
  .andThen(user => validateUser(user))     // NOTE: andThen, NOT then
  .ensure(user => user.isActive, Err.validation('User.Inactive', 'Not active'))
  .map(user => user.profile)
  .tap(p => console.log('fetched', p.name))
  .match(profile => profile, () => null);

// Async variants on Result namespace
await Result.thenAsync(r, async fn)
await Result.mapAsync(r, async fn)
await Result.ensureAsync(r, async pred, err)
await Result.tapAsync(r, async fn)
await Result.tapErrorAsync(r, async fn)
await Result.compensateAsync(r, async fn)
await Result.compensateFirstAsync(r, async fn)
await Result.recoverAsync(r, pred, async fn)
await Result.mapErrorAsync(r, async fn)
await Result.bindIfAsync(r, cond, async fn)
await Result.alwaysAsync(r, async fn)
```

### ResultChain\<T\> — fluent sync wrapper

```typescript
import { chain } from 'tsentials/result';

const r = chain(Result.success(5))
  .bind(n => Result.success(n * 2))      // NOTE: bind() here, not then()
  .ensure(n => n > 5, Err.validation('Value.TooSmall', 'Too small'))
  .map(n => `value: ${n}`)
  .unwrap();
```

### Maybe\<T\> — null-safe optional values

```typescript
import { Maybe } from 'tsentials/maybe';

// Factory
Maybe.some(value)                 // some(null/undefined) → None; map/bind null results → None
Maybe.none<T>()
Maybe.from(nullable)              // null/undefined → None
Maybe.fromTry(() => expr)         // thrown → None

// Type guards
Maybe.isSome(m)                   // m is { hasValue: true; value: T }
Maybe.isNone(m)                   // m is { hasValue: false }

// Pipeline
Maybe.map(m, fn)
Maybe.bind(m, fn)                 // fn returns Maybe<U>
Maybe.filter(m, pred)
Maybe.match(m, onSome, onNone)
Maybe.tap(m, fn)
Maybe.tapNone(m, fn)              // side effect when None

// Conditional
Maybe.mapIf(m, cond, fn)
Maybe.bindIf(m, cond, fn)

// Extraction
Maybe.getOrDefault(m, fallback)
Maybe.getOrElse(m, factory)
Maybe.getOrUndefined(m)           // T | undefined
Maybe.getOrThrow(m, message)      // throws if None
Maybe.deconstruct(m)              // [true, T] | [false, undefined]
Maybe.format(m)                   // 'Some(value)' / 'None' (nested Maybes recursive)

// Fallback chain
Maybe.or(m, fallbackMaybe)
Maybe.orElse(m, () => fallbackMaybe)

// Async variants
await Maybe.mapAsync(m, async fn)
await Maybe.bindAsync(m, async fn)
await Maybe.filterAsync(m, async pred)
await Maybe.tapAsync(m, async fn)
await Maybe.tapNoneAsync(m, async fn)   // async side effect when None
await Maybe.matchAsync(m, async onSome, async onNone)
await Maybe.orAsync(m, async () => fallbackMaybe)

// Fluent async chain: one await at the end; each step takes sync or async callbacks
// and an optional { signal } (the callback receives it; an aborted signal rejects the step)
const name = await MaybeAsync.from(repo.find(id))   // also MaybeAsync.some/none/try
  .filter(u => u.isActive)
  .bind((u, signal) => loadProfile(u.id, { signal }), { signal })
  .map(p => p.displayName)
  .tap(async n => audit(n))
  .tapNone(() => log('missing'))
  .getOrElse(() => 'anonymous');      // also match, getOrDefault, orElse, toResult(err?) → ResultAsync

// Collection utilities
tryFirst(items, pred?)            // Maybe<T>
tryLast(items, pred?)             // Maybe<T>
tryFind(items, pred)              // Maybe<T>; also tryFind(map, key) / tryFind(record, key)
choose([Maybe.some(1), Maybe.none(), Maybe.some(3)])  // [1, 3] — unwraps Somes
choose(items, item => maybe)      // selector form
asMaybe(nullableValue)            // Maybe<T>
```

### Result ↔ Maybe Bridge

```typescript
import { maybeToResult, resultToMaybe } from 'tsentials/result';

maybeToResult(Maybe.from(user), Err.notFound('User.NotFound', 'Missing'))  // Result<T>
resultToMaybe(Result.success(42))   // Some(42)
resultToMaybe(Result.failure(err))  // None — errors are dropped
```

### Errors — Err factory

```typescript
import { Err, ErrorType, ErrorMetadata } from 'tsentials/errors';

Err.validation('Field.Required', 'Name is required')
Err.notFound('User.NotFound', 'User does not exist')
Err.unexpected('DB.ConnectionFailed', 'Cannot connect')
Err.conflict('Email.AlreadyTaken', 'Email already in use')
Err.unauthorized('Auth.InvalidToken', 'Token expired')
Err.forbidden('Permissions.Denied', 'Insufficient permissions')
Err.fromException(error)                                    // wraps native Error
Err.fromException(error, ErrorType.Unexpected, 'Net.Timeout')
Err.fromException(error, ErrorType.Unexpected, { code: 'Net.Timeout', description: 'Upstream timed out' })
Err.equals(errA, errB)                                      // structural equality
Err.with(err, { code: 'Api.X' })                            // frozen copy with overrides (not { ...err })
Err.fromJSON(json)                                          // Result<AppError>; bad shape → AppError.InvalidJson

// AppError properties: .code  .description  .type  .metadata
// NOTE: it is .description, NOT .message

// Metadata
const meta = ErrorMetadata.fromRecord({ field: 'email' })
Err.validation('Email.Invalid', 'Bad format', meta)
ErrorMetadata.combine(meta1, meta2)
ErrorMetadata.toRecord(meta)
ErrorMetadata.withStackTrace()   // { stackTrace: <current stack> }
```

### Rules — RuleEngine

```typescript
import { RuleEngine } from 'tsentials/rules';
import type { Rule } from 'tsentials/rules';

// Rule is just a function: (ctx: T) => VoidResult
const isAdult: Rule<User> = ctx =>
  ctx.age >= 18 ? Result.ok() : Result.failure(Err.validation('Age.Invalid', 'Must be 18+'));

// From predicate
const isAdult = RuleEngine.fromPredicate<User>(u => u.age >= 18, Err.validation(...));
const hasBalance = RuleEngine.fromPredicate<Account>(
  a => a.balance > 0,
  a => Err.validation('Account.Insufficient', `Balance ${a.balance} too low`),  // dynamic error
);

// Combinators
RuleEngine.and(r1, r2)         // ALL must pass — stops at first failure
RuleEngine.andAll(r1, r2)      // ALL must pass — collects ALL errors
RuleEngine.linear(r1, r2)      // ALL must pass — stops at first failure
RuleEngine.or(r1, r2)          // AT LEAST ONE must pass
RuleEngine.if(cond, then, else?)  // conditional branching; cond: Rule<T> | boolean
// An empty rule list → Validation failure 'EMPTY_RULE_ARRAY' (every combinator)

// Async
RuleEngine.fromPredicateAsync<T>(async pred, err)
RuleEngine.andAsync(r1, r2)
RuleEngine.andAllAsync(r1, r2)
RuleEngine.linearAsync(r1, r2)
RuleEngine.orAsync(r1, r2)
RuleEngine.ifAsync(cond, then, else?)   // async combinators also accept sync rules
RuleEngine.ifTyped(cond, then, else?)   // typed; no else → condition's failure
RuleEngine.ifTypedAsync(cond, then, else?)

// Evaluation
RuleEngine.evaluate(rule, ctx)              // VoidResult (sync, never throws)
RuleEngine.evaluateAsync(asyncRule, ctx)    // Promise<VoidResult>
```

### HTTP — fetchResult

```typescript
import { fetchResult, RequestBuilder } from 'tsentials/http';

// Never throws — all errors captured as Result<T>
await fetchResult.get<User>('/users/42')
await fetchResult.post('/users', body)
await fetchResult.put('/users/1', body)
await fetchResult.patch('/users/1', partial)
await fetchResult.delete('/users/1')
await fetchResult.get<string>('/export.csv', { responseType: 'text' }) // also 'blob' | 'arrayBuffer'

// Fluent builder
const users = await RequestBuilder.get('/users')
  .header('Authorization', `Bearer ${token}`)
  .query('page', '1')
  .query('limit', '10')
  .send<User[]>();

await RequestBuilder.post('/users')
  .header('Idempotency-Key', key)
  .json({ name: 'Alice' })
  .send<User>();

// Status → ErrorType: 400/422→Validation, 401→Unauthorized, 403→Forbidden,
//   404/410→NotFound, 409/429→Conflict, ≥500→Unexpected

// Type-safe status constants — no magic numbers (21 constants, 2xx–5xx)
const status: HttpCode = HttpCodes.Ok;  // 200
HttpCodes.NotFound                      // 404
HttpCodes.InternalServerError           // 500
```

### Entity Base (DDD)

```typescript
import { createEntityBase, createSoftDeletable } from 'tsentials/entity';
import type { DomainEvent } from 'tsentials/entity';

class Order {
  private readonly _base = createEntityBase();
  private readonly _soft = createSoftDeletable();

  get domainEvents()  { return this._base.domainEvents; }
  get createdAt()     { return this._base.createdAt; }
  get updatedAt()     { return this._base.updatedAt; }
  get isDeleted()     { return this._soft.isDeleted; }
  get deletedAt()     { return this._soft.deletedAt; }

  raise(event: DomainEvent)         { this._base.raise(event); }
  clearDomainEvents()               { return this._base.clearDomainEvents(); }
  setCreatedInfo(at: Date, by: string) { this._base.setCreatedInfo(at, by); }
  setUpdatedInfo(at: Date, by: string) { this._base.setUpdatedInfo(at, by); }
  markAsDeleted(at: Date, by: string)  { this._soft.markAsDeleted(at, by); }
  restore()                         { this._soft.restore(); }
}
```

### Union\<T\> — discriminated union

```typescript
import { Union } from 'tsentials/union';

type PaymentResult = Union<{
  success: { transactionId: string };
  pending: { estimatedMs: number };
  failed:  { error: AppError };
}>;

// Use `as PaymentResult` (NOT `: PaymentResult`) for fresh literals —
// assignment narrowing would pin the value to one member and break exhaustive match.
const r = { tag: 'success', value: { transactionId: 'txn_123' } } as PaymentResult;

Union.match(r, {
  success: ({ transactionId }) => `Paid: ${transactionId}`,
  pending: ({ estimatedMs })   => `Pending ${estimatedMs}ms`,
  failed:  ({ error })         => `Failed: ${error.description}`,
});

Union.is(r, 'success')         // type guard — narrows to the tagged member
Union.get(r, 'success')        // value or throws

// Collection utilities
Union.partition(items, 'leftTag', 'rightTag')  // { lefts: Left[], rights: Right[] } — other tags discarded
Union.groupBy(items)                           // { [tag]?: value[] }
```

### Clone — deepClone & cloneArray

```typescript
import { deepClone, cloneArray } from 'tsentials/clone';
import type { Cloneable } from 'tsentials/clone';

// Self-contained recursive clone (never native structuredClone), identical on every runtime, Hermes compatible
const copy = deepClone({ user: { id: 1, tags: ['a', 'b'] } });
deepClone({ createdAt: new Date(), lookup: new Map([['key', 'value']]) });
deepClone(new Uint8Array([1, 2, 3]));  // TypedArrays supported

// Handles circular references, symbols (degrade to undefined), functions (preserve reference)
const obj: { self?: unknown } = {};
obj.self = obj;
deepClone(obj).self === deepClone(obj); // true

// Graceful degradation — no exceptions
deepClone({ fn: () => 42 });      // function reference preserved
deepClone({ sym: Symbol('x') });  // symbol → undefined
deepClone(new WeakMap());          // WeakMap {} (empty instance)

// Clone array of Cloneable items
class Product implements Cloneable<Product> {
  clone() { return new Product(this.id); }
}
const cloned = cloneArray([new Product(1), new Product(2)]);
```

### Time

```typescript
import { SystemDateTimeProvider, createFakeDateTimeProvider } from 'tsentials/time';

SystemDateTimeProvider.utcNow()      // production
SystemDateTimeProvider.utcNowDate()  // UTC midnight
SystemDateTimeProvider.utcNowMs()    // ms timestamp

// Tests
const fake = createFakeDateTimeProvider(new Date('2024-06-01T12:00:00Z'));
fake.advance(1000)        // +1 second
fake.setTime(newDate)     // jump to any time

// Date extensions (UTC-based, return new Dates)
nextDayOfWeek(date, DayOfWeek.Monday)      // same day → +7 days unless includeCurrent (3rd arg)
previousDayOfWeek(date, DayOfWeek.Friday)
getAge(birthDate, new Date())              // 2nd arg: Date or DateTimeProvider; RangeError if birth > reference
toDateOnly(date)                           // UTC midnight
toTimeOnly(date)                           // { hour, minute, second, millisecond }
msToDate(1609459200000)                    // Maybe<Date>; msToDate(null) → None
```

### JSON — never use JSON.parse directly

```typescript
import { safeJsonParse, safeJsonStringify, parseAndValidate, isJsonObject } from 'tsentials/json';

// Never throws — returns Result<Json>
const result = safeJsonParse('{"name":"Alice","age":30}');
// error codes: 'Json.SyntaxError' | 'Json.ValidationError' | 'Json.StringifyFailed'

safeJsonStringify({ id: 1 })  // Result<string> — catches circular refs

// Parse + type guard → Result<T>
function isUser(v: unknown): v is User {
  return isJsonObject(v) && typeof v.name === 'string' && typeof v.age === 'number';
}
parseAndValidate<User>(raw, isUser)

// isJsonObject: plain objects ONLY — rejects Date, Map, class instances
// Chains directly into Result pipeline
Result.then(safeJsonParse(raw), data => validatePayload(data));
```

### Function — pipe & flow

```typescript
import { pipe, flow, identity, constant, flip } from 'tsentials/function';

pipe(5, n => n * 2, n => String(n))            // "10" — value through unary fns (max 15 steps)
const f = flow((n: number) => n * 2, n => String(n))  // reusable composition
identity(x) / constant(v)() / flip(binaryFn)
```

### Eq\<T\> & Ord\<T\>

```typescript
import { Eq } from 'tsentials/eq';
import { Ord, sortBy, min, max, clamp, between, betweenExclusive, reverse } from 'tsentials/ord';

// Instances: Eq.strict/string/number/boolean/date — Ord.number/string/boolean/date
Eq.struct({ id: Eq.number, name: Eq.string })   // structural equality (works with interfaces)
Eq.contramap(Eq.number, (u: User) => u.id)      // equality by projection
Eq.getArrayEq(Eq.number)                        // element-wise

const byAge = Ord.contramap(Ord.number, (u: User) => u.age);
sortBy(users, byAge) / sortBy(users, reverse(byAge))
min(byAge, a, b) / max(byAge, a, b)
clamp(Ord.number, 0, 100, 150)                  // 100 — throws if lower > upper
between(Ord.number, 0, 100, 42)                 // true
betweenExclusive(Ord.number, 0, 100, 100)       // false, bounds excluded
Ord.struct({ name: Ord.string, age: Ord.number })  // multi-field, short-circuits
```

### Predicate\<T\>

```typescript
import { Predicate } from 'tsentials/predicate';

const isAdult = Predicate.from((u: User) => u.age >= 18);  // { test(value): boolean }
Predicate.and(p1, p2) / Predicate.or(p1, p2) / Predicate.not(p)
Predicate.all(...ps) / Predicate.any(...ps)
Predicate.refinement((v: unknown): v is string => typeof v === 'string')  // narrows on .test()
```

### NonEmptyArray\<T\>

```typescript
import { NonEmptyArray, isNonEmpty, prepend, append, head, tail, last, init, asNonEmptyArray } from 'tsentials/array';

const items: NonEmptyArray<string> = ['a', 'b'];
head(items) / last(items)          // safe — no Maybe
isNonEmpty(plain)                  // type guard → NonEmptyArray<T>
prepend(head, arr) / append(arr, last)  // construct
asNonEmptyArray([])                // Maybe.none
NonEmptyArray.map/reverse/sort     // preserve guarantee; filter → plain array
```

### These\<E, A\> — partial success

```typescript
import { These } from 'tsentials/these';

// Left (errors) | Right (value) | Both (value AND errors)
// Use These<AppError[], A> — toResult expects the error side to be an array
These.left([err]) / These.right(value) / These.both([err], value)
These.isLeft(t) / These.isRight(t) / These.isBoth(t)   // type guards — narrow
These.map / mapLeft / flatMap / tap / tapLeft
// flatMap from Both: f's Left is returned as is; Right/Both give Both(original left, new value)
These.match(t, onLeft, onRight, onBoth)                // exhaustive
These.toResult(t)         // Both → failure (errors win)
These.toResultLenient(t)  // Both → success (errors discarded)
These.fromResult(r)
These.partition(theses)   // { lefts, rights, boths }
```

### Tree\<T\>

```typescript
import { Tree, drawTree } from 'tsentials/tree';

const t = Tree.of('root', [Tree.leaf('a'), Tree.of('b', [Tree.leaf('b1')])]);
Tree.toArray(t)            // pre-order values
Tree.size(t) / Tree.isLeaf(t) / Tree.root(t) / Tree.children(t)
Tree.map(t, fn) / Tree.filter(t, pred)   // filter: parent kept if any descendant matches
Tree.find(t, pred) / Tree.findAll(t, pred)
Tree.fold(t, (value, childResults) => ...)  // post-order
drawTree(t)                // ├── └── pretty print
// all functions are iterative: 100k-deep trees do not overflow the stack
```

### Record utilities

```typescript
import { Record as R } from 'tsentials/record';

R.keys / R.values / R.entries / R.has / R.size / R.isEmpty
R.map(rec, (v, k) => ...) / R.mapWithKey(rec, (k, v) => [newKey, v])
R.filter(rec, pred) / R.filterMap(rec, v => mappedOrNull)
R.upsert(rec, key, value)   // NOTE: key must belong to the record's key union
R.remove / R.pick / R.omit
R.reduce(rec, initial, (acc, v, k) => ...) / R.partition(rec, pred)
```

### String — case conversion

```typescript
import { toPascalCase, toCamelCase, toKebabCase, toSnakeCase, toMacroCase, toTrainCase, toTitleCase, toUnderscoreCamelCase } from 'tsentials/string';

toPascalCase('hello world')          // 'HelloWorld'
toCamelCase('hello-world')           // 'helloWorld'
toKebabCase('HelloWorld')            // 'hello-world'
toSnakeCase('helloWorld')            // 'hello_world'
toMacroCase('helloWorld')            // 'HELLO_WORLD'
toTrainCase('hello_world')           // 'Hello-World'
toTitleCase('helloWorld')            // 'Hello World'
toUnderscoreCamelCase('helloWorld')  // '_helloWorld'
// Handles spaces, hyphens, underscores, camelCase, PascalCase, and mixed input
```

### Validation — fluent model rules (subpath-only)

```typescript
import { Validator, CascadeMode, type RuleContext } from 'tsentials/validation';

const r = Validator.validate(user, (rules) => {
  rules.for('name').notEmpty().maxLength(50);
  rules.for('address.city').notEmpty();
  rules.forEach('items', (item) => { item.for('sku').notEmpty(); });
});
// Result<User>; codes: 'name.NotEmpty', 'address.city.NotEmpty', 'items[0].sku.NotEmpty'

class UserValidator extends Validator<User> {
  protected configure(rules: RuleContext<User>) {
    rules.for('name').notEmpty().cascade(CascadeMode.Continue).minLength(3);
  }
}
new UserValidator().validate(user);          // Result<User>; .toRule() → Rule<User>

await Validator.validateAsync(user, async (rules, _m, signal) => {
  await rules.for('email').mustAsync(async (e) => await isFree(e, signal), 'Email.Taken', 'Already used');
}, { signal });
Validator.validateWith(Result.success(user), (rules) => { rules.for('name').notEmpty(); });
```

Default cascade is `Stop`. `null`/`undefined` are skipped by every rule except `notNull`, `notEmpty`, `equal`. Await every async rule inside `validateAsync`.

### Resilience — retry / circuit breaker / timeout / fallback (subpath-only)

```typescript
import { ResiliencePolicy, retryIfFailed } from 'tsentials/resilience';

const policy = ResiliencePolicy.create()
  .withRetry({ maxAttempts: 3, delay: 200 })   // maxAttempts counts RETRIES (max runs = n + 1)
  .withCircuitBreaker()
  .withTimeout(5_000);                         // per attempt → failure 'Resilience.Timeout'
const user = await policy.execute((signal) => fetchResult.get<User>('/users/42', { signal }), { signal });
// open circuit → failure 'Resilience.CircuitBroken'
ResiliencePolicy.create<string>().withFallback(() => 'cached');   // fallback is always outermost
await retryIfFailed((signal) => loadOrder(id, signal), { maxAttempts: 2, delay: 100 });
```

Each `with…` returns a new policy (first added = outermost). Not retried: failures whose first error is Validation/NotFound/Unauthorized/Forbidden.

### Pagination — offset and keyset (subpath-only)

```typescript
import { paginate, keysetOrdering, keysetPaginate } from 'tsentials/pagination';

const page = paginate(items, { pageNumber: 2, pageSize: 10 });   // items, totalCount, totalPages, hasNextPage
const byNewest = keysetOrdering<Order>('Order').descending('createdAt', 'date').ascending('id', 'number');
const first = keysetPaginate(orders, { limit: 10 }, byNewest);   // Result<KeysetPaginationResponse<Order>>
if (first.ok) keysetPaginate(orders, { limit: 10, after: first.value.nextCursor }, byNewest);
```

`pageSize` is clamped (max 100). Last keyset key must be unique. Failures: `KeysetPagination.InvalidCursor`, `KeysetPagination.AfterAndBefore`. For databases use `planKeysetPage` + `createKeysetPageResponse`; `keysetPredicate(ordering, plan.cursor, plan.reverse)` gives the filter as data and `keysetPredicateToSql(predicate, { columns, placeholder? })` a parameterised `WHERE` fragment (`columns` required, values only as parameters).

### Enums — wire names and safe parsing (subpath-only)

```typescript
import { defineEnum, type EnumMember } from 'tsentials/enums';

const Status = defineEnum('Status', {
  Pending: {},                      // wire name 'pending', value 0
  Active: 'on',                     // explicit wire name
  Disabled: { aliases: ['off'] },
  Unknown: { fallback: true },
});
type Status = EnumMember<typeof Status>;
Status.parse('on')                      // Result<Status> → success('Active')
Status.parse('nope')                    // failure 'Enum.InvalidValue'
Status.parse('nope', { mode: 'data' })  // success('Unknown')
Status.format('Active')                 // 'on'; format('Active', 'number') → '1'
```

### Mediator — typed request/response with behaviors (subpath-only)

```typescript
import { createMediator, exceptionHandlingBehavior, validationBehavior } from 'tsentials/mediator';

type Requests = { GetUser: { request: { id: number }; response: User } };
const mediator = createMediator<Requests>({ behaviors: [exceptionHandlingBehavior()] })
  .register('GetUser',
    ({ id }) => id > 0 ? Result.success(loadUser(id)) : Result.failure(Err.notFound('User.NotFound', 'No user')),
    validationBehavior<{ id: number }>([(req) => (req.id > 0 ? Result.ok() : Result.failure(Err.validation('Id.Invalid', 'bad')))]),
  );
const result = await mediator.send('GetUser', { id: 1 }, { signal });   // Promise<Result<User>>
```

`send` rejects when no handler is registered; `register` throws on a duplicate name. Other behaviors: `loggingBehavior`, `cachingBehavior`, `lockBehavior`, `transactionBehavior`.

### Idempotency — run once per key (subpath-only)

```typescript
import { createIdempotency, idempotencyKeys, idempotencyScopes, RedisIdempotencyStore } from 'tsentials/idempotency';

const idem = createIdempotency({ store: new RedisIdempotencyStore(redis), mode: () => flags.mode }); // 'off' | 'observe' | 'enforce'

const capture = idem.idempotent(capturePayment, {                 // (...args) => Promise<Result<T>>
  namespace: 'capture-payment',
  key: (cmd: CaptureCommand) => idempotencyKeys.for('capture', cmd.orderId),   // async, deterministic
  scope: (cmd) => idempotencyScopes.tenant(cmd.tenantId),
});
export const POST = idem.withIdempotency(createOrder, { scope: (req) => idempotencyScopes.user(userIdOf(req)) });
// mediator: idem.idempotencyBehavior() reads idempotencyKey / idempotencyScope from the request
```

- Same key running → `Idempotency.InFlight` (Conflict; HTTP 409 + `Retry-After`). Same key, other payload → `Idempotency.KeyReused` (Validation; HTTP 422). HTTP 2xx completed but not storable (too large, encoded, SSE) → `Idempotency.ResultUnavailable` (Conflict, 409, no Retry-After, never retried). Completed → stored outcome replayed (HTTP header `Idempotency-Replayed: true`). Lease lost while the handler ran and the handler then threw that abort (`enforce`; see below) → `Idempotency.ReservationLost` (Unexpected; HTTP 503 + `Retry-After`; the key is released).
- Key without scope → `Idempotency.ScopeRequired` in every wrapper, `withIdempotency` included (or `unscopedKeyBehavior: 'skip' | 'global'`). Set scope and key fields in server code, never from a client payload.
- `RedisIdempotencyStore` takes a `RedisLike` (`eval` only): adapt ioredis or node-redis. Cloudflare KV is not atomic and is not safe as a store. Custom stores must pass `describeIdempotencyStoreContract`.
- `leaseMs` must cover the slowest handler run plus the client's whole retry and timeout budget; with a store that has `extend`, the heartbeat covers the run (for at most 15 minutes from the reservation), so `leaseMs` must still cover the client's retry and timeout budget, but not the run. Roll out `observe` before `enforce`.
- Stores with the optional `extend` (InMemory, Redis) extend the lease every `leaseMs / 3` while the handler runs (a throwing `extend` is retried until the lease deadline; `false` loses the lease at once). A lost lease logs `Idempotency.ReservationLost` and, in `enforce`, aborts the handler's signal (reason name `ReservationLost`); if the handler then throws that abort (its reason, or an abort-like error when the handler received the signal), the key is released and the call answers `Idempotency.ReservationLost` (Unexpected, HTTP 503 + `Retry-After`); other errors are rethrown, and a failure returned after the loss by a handler that received the signal is released, not stored. The signal reaches the handler through mediator `ctx.signal`, `idempotent({ bindSignal })`, `withIdempotency({ bindRequest: (req, signal) => new Request(req, { signal }) })` (opt-in; the original request otherwise).
- Client side (`tsentials/http`): `RequestBuilder.post(url).idempotencyKey()`, `withIdempotencyKey(init)`, `idempotentRetryClassifier(method, hasKey)` as `withRetry({ shouldRetry })`.
- Full guide: `docs/IDEMPOTENCY.md`.

### Cancellation — AbortSignal convention

Operations accepting `{ signal }` (`Result.tryAsync`, `traverseAsync`, `sequenceAsync`, `Maybe.fromTryAsync`, `RuleEngine.evaluateAsync`, `fetchResult`, `ResiliencePolicy.execute`): the caller's abort rejects with `signal.reason`; any other error becomes a failure. `Validator.validateAsync` differs: a caller abort rejects with `signal.reason`, and an exception thrown by an async rule predicate or by `configure` rejects too (it is never turned into a failure). Use `mustAsync` predicates that return `false` for validation failures. Helpers: `isAbortError`, `isCallerAbort`, `rethrowIfAborted`, `throwIfAborted`, `withAbort` (from `tsentials/result`).

---

## Important: Naming Pitfalls

| Wrong | Correct | Why |
|-------|---------|-----|
| `resultAsync.then(fn)` | `resultAsync.andThen(fn)` | `.then()` is reserved for PromiseLike |
| `chain.then(fn)` | `chain.bind(fn)` | Same reason — breaks await |
| `new AppError(...)` | `Err.validation(code, msg)` | Use factory methods |
| `throw error` | `Result.failure(Err.unexpected(...))` | Errors are values |
| `error.message` | `error.description` | AppError property is `.description` |
| `JSON.parse(raw)` | `safeJsonParse(raw)` | Never throws |
| `import { Err } from 'tsentials/result'` | `import { Err } from 'tsentials/errors'` | Wrong module |
| `const u: Shape = { tag, value }` then `Union.match(u, ...)` | `const u = { tag, value } as Shape` | Assignment narrowing breaks exhaustive match |
| `These<AppError, T>` with `These.toResult` | `These<AppError[], T>` | `toResult` expects an error array |
| `fromAsync(promiseOfT)` | `fromAsync(promiseOfResultT)` | Takes `Promise<Result<T>>`, not `Promise<T>` |
| `import { Validator } from 'tsentials'` | `import { Validator } from 'tsentials/validation'` | `validation`, `resilience`, `pagination`, `enums`, `mediator`, `idempotency` are subpath-only |

---

## Build & Test

```bash
npm run build      # tsc compile
npm test           # vitest run (2957 tests)
npm run check      # biome lint + format check
npm run lint:fix   # auto-fix lint
npm run check:package  # after build: publint, attw and an import smoke test on the packed tarball
npm run size       # build, then fail if an entry point's min+gzip size is over scripts/size-budgets.json
```
