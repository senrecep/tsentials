---
name: tsentials-predicate
description: Use when composing reusable boolean conditions. Predicate<T> is { test(value) } with and/or/not/all/any combinators, refinement/andRefinement for type guards, and toRule() to turn a predicate into a tsentials/rules Rule<T>.
---

# tsentials/predicate

`Predicate<A>` is an object `{ test(value): boolean }`. Name a condition once, combine it with others, and turn it into a validation rule.

## When to use

- The same condition appears in several places (filters, guards, rules).
- You build conditions at runtime from smaller ones.
- You need a type guard you can combine (`Refinement`).

## Import

```ts
import { Predicate } from 'tsentials/predicate';
import type { Refinement } from 'tsentials/predicate';
```

`Predicate` is both the interface and the namespace of functions.

## Build and combine

```ts
import { Predicate } from 'tsentials/predicate';

type User = { name: string; age: number; active: boolean; role: 'admin' | 'user' };
const ann: User = { name: 'Ann', age: 17, active: true, role: 'user' };

const isAdult = Predicate.from((u: User) => u.age >= 18);
const isActive = Predicate.from((u: User) => u.active);
const isAdmin = Predicate.from((u: User) => u.role === 'admin');

console.log(Predicate.and(isAdult, isActive).test(ann)); // false
console.log(Predicate.or(isAdult, isActive).test(ann)); // true
console.log(Predicate.not(isAdult).test(ann)); // true
console.log(Predicate.all(isActive, Predicate.not(isAdmin)).test(ann)); // true
console.log(Predicate.any(isAdult, isAdmin).test(ann)); // false

const users: User[] = [ann, { name: 'Bob', age: 30, active: true, role: 'admin' }];
console.log(users.filter(isAdult.test).map((u) => u.name)); // [ 'Bob' ]
```

`and`, `or`, `all` and `any` short-circuit. `all()` with no predicates is always `true`; `any()` with none is always `false`.

## Refinements (type guards)

```ts
import { Predicate } from 'tsentials/predicate';

const isString = Predicate.refinement((x: unknown): x is string => typeof x === 'string');
const isNonEmptyString = Predicate.andRefinement(
  isString,
  Predicate.refinement((x: unknown): x is string => typeof x === 'string' && x.length > 0),
);

const input: unknown = 'hello';
if (isNonEmptyString.test(input)) {
  console.log(input.toUpperCase()); // HELLO
}
```

`andRefinement(r1, r2)` narrows to the intersection `B & C`. The plain `and`/`or`/`not` combinators return a `Predicate`, so they drop the narrowing.

## Convert to a Rule

`Predicate.toRule(p, error)` returns a `Rule<A>` from `tsentials/rules`: `Result.ok()` when the predicate passes, otherwise a failure with `error`.

```ts
import { Err } from 'tsentials/errors';
import { Predicate } from 'tsentials/predicate';
import { RuleEngine } from 'tsentials/rules';

const isAdult = Predicate.from((age: number) => age >= 18);
const adultRule = Predicate.toRule(isAdult, Err.validation('User.Minor', 'Must be 18 or older'));

console.log(RuleEngine.evaluate(adultRule, 30).ok); // true
const r = RuleEngine.evaluate(adultRule, 12);
console.log(r.ok ? 'ok' : r.errors[0]?.code); // User.Minor
```

## Gotchas

- Call `.test(value)`. A predicate is an object, not a function. `isAdult.test` can be passed to `Array.filter` because it does not use `this`.
- `toRule` takes a fixed `AppError`. For an error built from the value, use `RuleEngine.fromPredicate(fn, (value) => error)`.

## Related skills

- `tsentials-rules`: combine the rules `toRule` returns.
- `tsentials-eq` and `tsentials-ord`: equality and ordering type classes.
