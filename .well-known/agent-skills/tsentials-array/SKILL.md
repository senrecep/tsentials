---
name: tsentials-array
description: Use when working with arrays that must have at least one element. NonEmptyArray<T> type, head/last/tail/init without undefined checks, isNonEmpty and asNonEmptyArray to narrow plain arrays, prepend/append to build one, and map/sort/reverse that keep the guarantee.
---

# tsentials/array

Use `NonEmptyArray<T>` when an empty array would be invalid, for example a function parameter that needs at least one item. The type is `Array<T> & { readonly 0: T }`, so it is still a normal array at runtime.

```ts
import {
  NonEmptyArray, // type and namespace share one name
  type ReadonlyNonEmptyArray,
  append,
  asNonEmptyArray,
  filter,
  head,
  init,
  isNonEmpty,
  last,
  map,
  prepend,
  reverse,
  sort,
  tail,
  toArray,
} from 'tsentials/array';
```

## Read without undefined checks

`head` and `last` return `T`, not `T | undefined`.

```ts
import { head, init, last, type NonEmptyArray, tail } from 'tsentials/array';

const items: NonEmptyArray<string> = ['a', 'b', 'c'];
console.log(head(items), last(items)); // a c
console.log(tail(items), init(items)); // [ 'b', 'c' ] [ 'a', 'b' ]
```

## Narrow or build one

```ts
import { append, asNonEmptyArray, head, isNonEmpty, prepend } from 'tsentials/array';
import { Maybe } from 'tsentials/maybe';

const input: number[] = [3, 1, 2];
if (isNonEmpty(input)) console.log(head(input)); // 3

console.log(Maybe.isSome(asNonEmptyArray([1, 2]))); // true
console.log(Maybe.isNone(asNonEmptyArray([]))); // true

console.log(prepend(0, [1, 2]), append([1, 2], 3)); // [ 0, 1, 2 ] [ 1, 2, 3 ]
```

## Transform

`map`, `sort` and `reverse` return a new `NonEmptyArray`. `filter` returns a plain array because it may be empty. The same functions are on the `NonEmptyArray` namespace.

```ts
import { filter, NonEmptyArray } from 'tsentials/array';

const items: NonEmptyArray<number> = [3, 1, 2];
console.log(NonEmptyArray.map(items, (n) => n * 10)); // [ 30, 10, 20 ]
console.log(NonEmptyArray.sort(items, (a, b) => a - b)); // [ 1, 2, 3 ]
console.log(NonEmptyArray.reverse(items)); // [ 2, 1, 3 ]
console.log(filter(items, (n) => n > 5)); // []
```

## Gotchas

- `sort` and `reverse` copy the array. The input is not changed.
- `NonEmptyArray<T>` is mutable. Calling `pop()` or `splice()` on it can empty it while the type still says it is non-empty. Use `ReadonlyNonEmptyArray<T>` for values you do not mutate.
- `asNonEmptyArray` returns a `Maybe`, not `undefined`.

## Related

- `tsentials-maybe`: the type `asNonEmptyArray` returns.
- `tsentials-ord`: `sortBy` for sorting with an `Ord`.
