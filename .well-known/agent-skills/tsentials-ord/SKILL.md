---
name: tsentials-ord
description: Use when you need type-safe ordering. Ord<T> with compare for sorting and range checks, reverse for descending order, and contramap/struct for ordering objects by fields. sortBy, min, max, clamp, between and betweenExclusive were removed in 5.0; use compare.
---

# tsentials/ord

Use it to sort, compare, or range-check values with a reusable comparison. `Ord<A>` extends `Eq<A>` and adds `compare(a, b): -1 | 0 | 1`.

```ts
import { Ord, reverse, contramap, struct } from 'tsentials/ord';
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

`contramap` orders by a projected value. `struct` compares the listed fields in order and stops at the first difference. `reverse` flips an order. Pass `ord.compare` to `Array.prototype.sort`; copy the array first to keep the original.

```ts
import { Ord, reverse } from 'tsentials/ord';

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
console.log([...users].sort(reverse(byAge).compare).map((u) => u.age)); // [ 40, 30, 20 ]

const byNameThenAge = Ord.struct<User>({ name: Ord.string, age: Ord.number });
console.log([...users].sort(byNameThenAge.compare).map((u) => `${u.name}${u.age}`)); // [ 'Al20', 'Al30', 'Bo40' ]
```

## min, max and range checks

Write them with `compare`.

```ts
import { Ord } from 'tsentials/ord';

const { compare } = Ord.number;
console.log(compare(1, 2) <= 0 ? 1 : 2); // 1 (min)
console.log(compare(15, 10) > 0 ? 10 : 15); // 10 (clamp to an upper bound of 10)
console.log(compare(10, 0) >= 0 && compare(10, 10) <= 0); // true (bounds included)
console.log(compare(10, 0) > 0 && compare(10, 10) < 0); // false (bounds excluded)
```

## Removed in 5.0

These were deprecated in 4.3 and removed in 5.0. See `docs/MIGRATION-5.md`.

| Removed | Use instead |
|------------|-------------|
| `sortBy(items, ord)` | `[...items].sort(ord.compare)` |
| `min(ord, a, b)` | `ord.compare(a, b) <= 0 ? a : b` |
| `max(ord, a, b)` | `ord.compare(a, b) >= 0 ? a : b` |
| `clamp(ord, lower, upper, value)` | `ord.compare(value, lower) < 0 ? lower : ord.compare(value, upper) > 0 ? upper : value` (clamp also throws when `lower > upper`) |
| `between(ord, lower, upper, value)` | `ord.compare(value, lower) >= 0 && ord.compare(value, upper) <= 0` |
| `betweenExclusive(ord, lower, upper, value)` | `ord.compare(value, lower) > 0 && ord.compare(value, upper) < 0` |

## Gotchas

- `Array.prototype.sort` sorts in place. Copy first (`[...items]`) when the input must not change.
- `Ord.number` sorts `NaN` after every number and treats two `NaN`s as equal.
- `Ord.string` compares UTF-16 code units with `<`, not by locale.
- `compare` is a plain function property, so `ord.compare` can be passed without binding.

## Related

- `tsentials-eq`: equality only. Every `Ord` is also an `Eq`.
- `tsentials-pagination`: keyset ordering for paged queries.
