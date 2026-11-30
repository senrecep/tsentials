---
name: tsentials-array
description: Use when working with arrays that must have at least one element. NonEmptyArray<T> and ReadonlyNonEmptyArray<T> types, head/last without undefined checks, and isNonEmpty and asNonEmptyArray to narrow plain arrays. tail, init, prepend, append, toArray and the map/filter/reverse/sort helpers were removed in 5.0; use array methods.
---

# tsentials/array

Use `NonEmptyArray<T>` when an empty array would be invalid, for example a function parameter that needs at least one item. The type is `Array<T> & { readonly 0: T }`, so it is still a normal array at runtime.

```ts
import {
  NonEmptyArray, // type and namespace share one name
  type ReadonlyNonEmptyArray,
  asNonEmptyArray,
  head,
  isNonEmpty,
  last,
} from 'tsentials/array';
```

## Read without undefined checks

`head` and `last` return `T`, not `T | undefined`. They accept a `NonEmptyArray` or a `ReadonlyNonEmptyArray`.

```ts
import { head, last, type NonEmptyArray } from 'tsentials/array';

const items: NonEmptyArray<string> = ['a', 'b', 'c'];
console.log(head(items), last(items)); // a c
console.log(items.slice(1), items.slice(0, -1)); // [ 'b', 'c' ] [ 'a', 'b' ]
```

## Narrow or build one

`isNonEmpty` narrows a mutable array to `NonEmptyArray<T>` and a readonly array to `ReadonlyNonEmptyArray<T>`, so a readonly array stays readonly.

```ts
import { asNonEmptyArray, head, isNonEmpty, last, type NonEmptyArray } from 'tsentials/array';
import { Maybe } from 'tsentials/maybe';

const input: number[] = [3, 1, 2];
if (isNonEmpty(input)) console.log(head(input)); // 3

const frozen: readonly number[] = [4, 5];
if (isNonEmpty(frozen)) console.log(last(frozen)); // 5

console.log(Maybe.isSome(asNonEmptyArray([1, 2]))); // true
console.log(Maybe.isNone(asNonEmptyArray([]))); // true

// Build one with an annotated literal.
const withZero: NonEmptyArray<number> = [0, ...input];
console.log(withZero); // [ 0, 3, 1, 2 ]
```

## Transform

Use the array methods. `map`, `filter` and `sort` return plain arrays; narrow again with `isNonEmpty` when you need a `NonEmptyArray`.

```ts
import { head, isNonEmpty, type NonEmptyArray } from 'tsentials/array';

const items: NonEmptyArray<number> = [3, 1, 2];
const sorted = [...items].sort((a, b) => a - b);
if (isNonEmpty(sorted)) console.log(head(sorted)); // 1
console.log(items.map((n) => n * 10)); // [ 30, 10, 20 ]
console.log(items.filter((n) => n > 5)); // []
```

## Removed in 5.0

These were deprecated in 4.3 and removed in 5.0. See `docs/MIGRATION-5.md`.

| Removed | Use instead |
|------------|-------------|
| `tail(items)` | `items.slice(1)` |
| `init(items)` | `items.slice(0, -1)` |
| `prepend(x, xs)` | `const ys: NonEmptyArray<T> = [x, ...xs]` |
| `append(xs, x)` | `[...xs, x]`, narrowed with `isNonEmpty` |
| `toArray(items)` | `items` (it is already an array) |
| `map`, `NonEmptyArray.map` | `items.map(fn)`, narrowed with `isNonEmpty` |
| `filter`, `NonEmptyArray.filter` | `items.filter(fn)` |
| `reverse`, `NonEmptyArray.reverse` | `[...items].reverse()`, narrowed with `isNonEmpty` |
| `sort`, `NonEmptyArray.sort` | `[...items].sort(compare)`, narrowed with `isNonEmpty` |

## Gotchas

- `Array.prototype.sort` and `reverse` change the array in place. Copy first (`[...items]`).
- `NonEmptyArray<T>` is mutable. Calling `pop()` or `splice()` on it can empty it while the type still says it is non-empty. Use `ReadonlyNonEmptyArray<T>` for values you do not mutate.
- `asNonEmptyArray` returns a `Maybe`, not `undefined`.

## Related

- `tsentials-maybe`: the type `asNonEmptyArray` returns.
- `tsentials-ord`: pass `ord.compare` to `sort` to sort with an `Ord`.
