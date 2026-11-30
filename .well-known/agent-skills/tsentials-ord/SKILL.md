---
name: tsentials-ord
description: Use when you need type-safe ordering. Ord<T> with compare, sortBy for sorting arrays, min/max, clamp/between/betweenExclusive for range checks, reverse for descending order, and contramap/struct for ordering objects by fields.
---

# tsentials/ord

Use it to sort, compare, or range-check values with a reusable comparison. `Ord<A>` extends `Eq<A>` and adds `compare(a, b): -1 | 0 | 1`.

```ts
import { Ord, sortBy, min, max, clamp, between, betweenExclusive, reverse, contramap } from 'tsentials/ord';
import type { Ordering } from 'tsentials/ord'; // -1 | 0 | 1
```

## Primitive instances

`Ord.number`, `Ord.string`, `Ord.boolean` (false before true) and `Ord.date` (chronological).

```ts
import { Ord } from 'tsentials/ord';

console.log(Ord.number.compare(1, 2)); // -1
console.log(Ord.string.compare('b', 'a')); // 1
console.log(Ord.boolean.compare(false, true)); // -1
console.log(Ord.date.compare(new Date('2024-01-01'), new Date('2023-01-01'))); // 1
```

## Order objects by fields

`contramap` orders by a projected value. `struct` compares the listed fields in order and stops at the first difference. `reverse` flips an order.

```ts
import { Ord, reverse, sortBy } from 'tsentials/ord';

interface User {
  readonly name: string;
  readonly age: number;
}
const users: User[] = [
  { name: 'Bo', age: 40 },
  { name: 'Al', age: 30 },
  { name: 'Al', age: 20 },
];

const byAge = Ord.contramap(Ord.number, (u: User) => u.age);
console.log(sortBy(users, reverse(byAge)).map((u) => u.age)); // [ 40, 30, 20 ]

const byNameThenAge = Ord.struct<User>({ name: Ord.string, age: Ord.number });
console.log(sortBy(users, byNameThenAge).map((u) => `${u.name}${u.age}`)); // [ 'Al20', 'Al30', 'Bo40' ]
```

## min, max and range checks

```ts
import { between, betweenExclusive, clamp, max, min, Ord } from 'tsentials/ord';

console.log(min(Ord.number, 1, 2), max(Ord.number, 1, 2)); // 1 2
console.log(clamp(Ord.number, 0, 10, 15)); // 10
console.log(between(Ord.number, 0, 10, 10)); // true (bounds included)
console.log(betweenExclusive(Ord.number, 0, 10, 10)); // false (bounds excluded)
```

## Gotchas

- `sortBy` returns a sorted copy. The input array is not changed.
- `Ord.number` sorts `NaN` after every number and treats two `NaN`s as equal.
- `Ord.string` compares UTF-16 code units with `<`, not by locale.
- `min` and `max` return the first argument on a tie.
- `clamp(ord, lower, upper, value)` throws a plain `Error` when `lower > upper`.
- Argument order: the `Ord` comes first, the value last (`clamp`, `between`, `min`, `max`). `sortBy` is the exception: `sortBy(items, ord)`.

## Related

- `tsentials-eq`: equality only. Every `Ord` is also an `Eq`.
- `tsentials-pagination`: keyset ordering for paged queries.
