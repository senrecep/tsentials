---
name: tsentials-rules
description: Use when composing business rules in TypeScript with tsentials/rules. A Rule<T> is a function returning VoidResult. Combine rules with RuleEngine.and/andAll/or/if (sync) or their Async variants, build them with fromPredicate, and run them with evaluate (sync, never throws) or evaluateAsync (AbortSignal-aware).
---

# tsentials/rules

A rule is a plain function from a context to a `Result`. `RuleEngine` combines rules and evaluates them. A rule that throws becomes a failure, so evaluation never throws.

## When to use

- Business checks that you want to name, reuse and combine (`canRegister = and(isAdult, hasEmail)`).
- Checks that should report every failure at once (`andAll`) or pass if any one passes (`or`).
- Async checks such as database lookups, with abort support.

For property-by-property model validation (`name.NotEmpty`), use `tsentials/validation` instead.

## Import

```ts ignore
import { RuleEngine } from 'tsentials/rules';
import type { Rule, AsyncRule, TypedRule, TypedAsyncRule } from 'tsentials/rules';
```

## Types

```ts ignore
type Rule<T> = (context: T) => VoidResult;
type AsyncRule<T> = (context: T, signal?: AbortSignal) => Promise<VoidResult>;
type TypedRule<T, R> = (context: T) => Result<R>;
type TypedAsyncRule<T, R> = (context: T, signal?: AbortSignal) => Promise<Result<R>>;
```

`Rule<T>` is sync only. Type an `async` function as `AsyncRule<T>`, never as `Rule<T>`.

## Define and evaluate

`RuleEngine.fromPredicate(pred, error)` builds a rule. `error` is an `AppError` or a factory `(ctx) => AppError` that runs only on failure. `RuleEngine.evaluate(rule, ctx)` is sync and returns the result directly.

```ts
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';
import { RuleEngine, type Rule } from 'tsentials/rules';

type User = { age: number; email: string };

const isAdult = RuleEngine.fromPredicate<User>(
  (u) => u.age >= 18,
  (u) => Err.validation('User.Underage', `Age ${u.age} is under 18.`),
);

// A rule written by hand
const hasEmail: Rule<User> = (u) =>
  u.email.includes('@') ? Result.ok() : Result.failure(Err.validation('User.Email', 'Email is invalid.'));

const ok = RuleEngine.evaluate(isAdult, { age: 30, email: 'a@b.co' });
const bad = RuleEngine.evaluate(hasEmail, { age: 30, email: 'nope' });
console.log(ok.ok); // true
console.log(bad.ok ? '' : bad.errors[0]?.code); // User.Email
```

A typed rule evaluates to its `Result<R>`:

```ts
import { Result } from 'tsentials/result';
import { RuleEngine, type TypedRule } from 'tsentials/rules';

const discount: TypedRule<{ age: number }, number> = (u) => Result.success(u.age >= 65 ? 0.2 : 0);
const rate = RuleEngine.evaluate(discount, { age: 70 });
console.log(rate.ok && rate.value); // 0.2
```

## Combinators

Each combinator returns a new rule. Nothing runs until you evaluate it.

| Combinator | Passes when | On failure |
|------------|-------------|------------|
| `and(...rules)` | all pass | stops at the first failure |
| `andAll(...rules)` | all pass | runs every rule and collects all errors |
| `or(...rules)` | one passes | collects the errors of every rule |
| `if(cond, onTrue, onFalse?)` | the chosen branch passes | `cond` is a rule or a boolean; false with no `onFalse` is ok |

```ts
import { Err } from 'tsentials/errors';
import { RuleEngine } from 'tsentials/rules';

type Applicant = { age: number; email: string; isAdmin: boolean };

const isAdult = RuleEngine.fromPredicate<Applicant>((a) => a.age >= 18, Err.validation('Age', 'Must be 18+.'));
const hasEmail = RuleEngine.fromPredicate<Applicant>((a) => a.email !== '', Err.validation('Email', 'Email is required.'));
const isAdmin = RuleEngine.fromPredicate<Applicant>((a) => a.isAdmin, Err.forbidden('Admin', 'Admins only.'));

const applicant = { age: 15, email: '', isAdmin: false };
const codes = (r: ReturnType<typeof RuleEngine.evaluate>) => (r.ok ? 'ok' : r.errors.map((e) => e.code).join(','));

console.log(codes(RuleEngine.evaluate(RuleEngine.and(isAdult, hasEmail), applicant))); // Age
console.log(codes(RuleEngine.evaluate(RuleEngine.andAll(isAdult, hasEmail), applicant))); // Age,Email
console.log(codes(RuleEngine.evaluate(RuleEngine.or(isAdmin, isAdult), applicant))); // Admin,Age
console.log(codes(RuleEngine.evaluate(RuleEngine.if(isAdmin, hasEmail), applicant))); // ok
console.log(codes(RuleEngine.evaluate(RuleEngine.if(false, isAdult, hasEmail), applicant))); // Email
```

### Typed combinators

`linearTyped`, `andAllTyped`, `orTyped`, `ifTyped` and their `…Async` versions take typed rules and return a typed rule.

- `andAllTyped` runs every rule, collects all errors, and on success carries the first rule's value.
- `orTyped` carries the value of the first rule that passes.
- `linearTyped` stops at the first failure and carries the last rule's value. Pick `andAllTyped` to report every error, `linearTyped` when later rules must not run after a failure.
- `andTyped` is the deprecated name of `andAllTyped` (removed in 6.0, see docs/MIGRATION-6.md).
- `ifTyped(cond, onTrue, onFalse?)` returns the chosen branch's result. Without `onFalse`, a failing condition returns its own failure.

```ts
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';
import { RuleEngine, type TypedRule } from 'tsentials/rules';

type Order = { coupon?: string; total: number };

const couponPrice: TypedRule<Order, number> = (o) =>
  o.coupon === 'HALF' ? Result.success(o.total / 2) : Result.failure(Err.validation('Coupon', 'No coupon.'));
const listPrice: TypedRule<Order, number> = (o) => Result.success(o.total);

const price = RuleEngine.orTyped(couponPrice, listPrice);
const a = RuleEngine.evaluate(price, { coupon: 'HALF', total: 100 });
const b = RuleEngine.evaluate(price, { total: 100 });
console.log(a.ok && a.value, b.ok && b.value); // 50 100
```

### Async rules

`andAsync`, `andAllAsync`, `orAsync`, `ifAsync`, `fromPredicateAsync` and the typed async combinators return async rules. They accept sync and async rules mixed in one call. Run them with `await RuleEngine.evaluateAsync(rule, ctx, { signal })`. For a typed (async) rule, `evaluateAsync` resolves to its `Result<R>`.

```ts
import { Err } from 'tsentials/errors';
import { RuleEngine } from 'tsentials/rules';

type User = { age: number; email: string };
const taken = new Set(['ann@example.com']);

const isAdult = RuleEngine.fromPredicate<User>((u) => u.age >= 18, Err.validation('User.Underage', 'Must be 18+.'));
const isEmailFree = RuleEngine.fromPredicateAsync<User>(
  async (u, signal) => {
    signal?.throwIfAborted();
    return !taken.has(u.email);
  },
  Err.conflict('User.EmailTaken', 'Email already in use.'),
);

const canRegister = RuleEngine.andAllAsync(isAdult, isEmailFree);
const result = await RuleEngine.evaluateAsync(canRegister, { age: 16, email: 'ann@example.com' }, {
  signal: AbortSignal.timeout(5_000),
});
console.log(result.ok ? 'ok' : result.errors.map((e) => e.code)); // [ 'User.Underage', 'User.EmailTaken' ]
```

## Errors and abort

- A rule that throws, or an async rule that rejects, becomes the failure `Rule.EvaluationFailed` (type `Unexpected`, the thrown message as description). Every combinator node is guarded, so `or` can still pass on a later rule and `if` takes the `onFalse` branch.
- A combinator built from an empty rule list evaluates to the Validation failure `EMPTY_RULE_ARRAY` (description "The rule array is empty."). It never throws and never passes.
- `evaluateAsync` passes the signal to the rule. Async combinators pass it to every child and check it before each child.
- If the signal is already aborted, or a rule throws after the abort, the promise rejects with `signal.reason`. An abort never becomes a failure. A rule that is already running is awaited, and if it resolves anyway, its result is returned. Rules should watch the signal themselves.

```ts
import { RuleEngine, type Rule } from 'tsentials/rules';

const broken: Rule<number> = () => {
  throw new Error('boom');
};
const r = RuleEngine.evaluate(broken, 1);
console.log(r.ok ? '' : `${r.errors[0]?.code} ${r.errors[0]?.description}`); // Rule.EvaluationFailed boom

const empty = RuleEngine.evaluate(RuleEngine.and<number>(), 1);
console.log(empty.ok ? '' : empty.errors[0]?.code); // EMPTY_RULE_ARRAY

const ctrl = new AbortController();
ctrl.abort(new Error('cancelled'));
const outcome = await RuleEngine.evaluateAsync(RuleEngine.andAsync<number>(async () => broken(1)), 1, {
  signal: ctrl.signal,
}).catch((e: Error) => e.message);
console.log(outcome); // cancelled
```

## Gotchas

- `RuleEngine.if(...)` builds a rule. It does not take a context. Evaluate the returned rule.
- `evaluate` is sync, so do not `await` it. Fold it into an async pipeline with `fromAsync(p).andThen((v) => RuleEngine.evaluate(rule, v))`.
- `and` stops at the first failure. Only `andAll` collects every error.
- `linear` and `linearAsync` were removed in 5.0. Use `and` and `andAsync`, which behave the same.
- Errors use `description`, not `message`.

## Related skills

- `tsentials-result`: `Result`, `VoidResult` and pipelines.
- `tsentials-errors`: `Err` factories and `ErrorType`.
- `tsentials-validation`: `Validator.toRule()` and `rules.satisfies(rule)` connect validators and rules.
