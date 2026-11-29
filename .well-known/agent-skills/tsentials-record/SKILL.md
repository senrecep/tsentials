---
name: tsentials-record
description: Use when transforming plain objects used as dictionaries without mutating them. Record has typed keys/values/entries, map/mapWithKey/filter/filterMap, upsert/remove/pick/omit, reduce and partition.
---

# tsentials/record

Immutable, typed helpers for plain objects used as dictionaries. Every function returns a new object and leaves the input unchanged.

## When to use

- You would otherwise write `Object.fromEntries(Object.entries(obj).map(...))`.
- You need typed keys back from `keys`/`entries` instead of `string[]`.
- You pick, omit or split fields of a settings or lookup object.

## Import

```ts
import { Record as R } from 'tsentials/record';
```

The namespace is exported as `Record`. Aliasing it to `R` keeps lines short; the built-in `Record<K, V>` type still works in the same file.

## Query

```ts
import { Record as R } from 'tsentials/record';

const stock = { pen: 3, ink: 0, pad: 12 };

console.log(R.keys(stock)); // [ 'pen', 'ink', 'pad' ]
console.log(R.values(stock)); // [ 3, 0, 12 ]
console.log(R.entries(stock)); // [ [ 'pen', 3 ], [ 'ink', 0 ], [ 'pad', 12 ] ]
console.log(R.has(stock, 'ink'), R.has(stock, 'toString')); // true false
console.log(R.size(stock), R.isEmpty({})); // 3 true
```

`has` checks own keys only, so inherited names such as `toString` are `false`.

## Transform and aggregate

```ts
import { Record as R } from 'tsentials/record';

const stock = { pen: 3, ink: 0, pad: 12 };

console.log(R.map(stock, (qty, key) => `${key}:${qty}`)); // { pen: 'pen:3', ink: 'ink:0', pad: 'pad:12' }
console.log(R.mapWithKey(stock, (key, qty) => [key.toUpperCase(), qty])); // { PEN: 3, INK: 0, PAD: 12 }
console.log(R.filter(stock, (qty) => qty > 0)); // { pen: 3, pad: 12 }
console.log(R.filterMap(stock, (qty) => (qty > 5 ? qty * 2 : null))); // { pad: 24 }
console.log(R.reduce(stock, 0, (sum, qty) => sum + qty)); // 15
console.log(R.partition(stock, (qty) => qty > 0)); // { pass: { pen: 3, pad: 12 }, fail: { ink: 0 } }
```

Callbacks get `(value, key)`, except `mapWithKey`, which gets `(key, value)` and returns a `[newKey, value]` pair. `filterMap` drops `null` and `undefined` results.

## Modify

```ts
import { Record as R } from 'tsentials/record';

const stock = { pen: 3, ink: 0, pad: 12 };

console.log(R.upsert(stock, 'ink', 5)); // { pen: 3, ink: 5, pad: 12 }
console.log(R.remove(stock, 'ink')); // { pen: 3, pad: 12 }
console.log(R.pick(stock, 'pen', 'pad')); // { pen: 3, pad: 12 }
console.log(R.omit(stock, 'pen')); // { ink: 0, pad: 12 }
console.log(stock); // { pen: 3, ink: 0, pad: 12 }

// Adding a new key needs an open key type and explicit type arguments.
const open: Record<string, number> = stock;
console.log(R.upsert<string, number>(open, 'cap', 1)); // { pen: 3, ink: 0, pad: 12, cap: 1 }
```

## Gotchas

- `upsert`'s key must already be in the record's key type, so `R.upsert(stock, 'cap', 1)` does not compile. To add a key, type the record as `Record<string, V>` and call `R.upsert<string, V>(...)`, as in the last example.
- `filter`, `filterMap` and `partition` return `Partial<Record<K, V>>`, so values may be `undefined` in the type.
- `pick` skips keys that are not own properties of the input.
- An own `__proto__` key (for example from `JSON.parse`) stays an own data property in every result and never changes the result's prototype.

## Related skills

- `tsentials-array`: the same style of helpers for non-empty arrays.
- `tsentials-maybe`: `tryFind(record, key)` for a lookup that returns `Maybe`.
