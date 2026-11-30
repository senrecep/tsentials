---
name: tsentials-eq
description: Use when you need composable type-safe equality. Eq<T> type class with primitive instances (strict, string, number, boolean, date), struct for object fields, contramap for comparing by a projection, and getArrayEq for element-wise array comparison.
---

# tsentials/eq

Use it to define what "equal" means for a type once and reuse it. `Eq<A>` is `{ equals(a, b): boolean }`.

```ts
import { Eq } from 'tsentials/eq'; // the Eq<A> interface and the Eq namespace share one name
```

## Primitive instances

`Eq.strict` (`===` for any type), `Eq.string`, `Eq.number`, `Eq.boolean` and `Eq.date` (same timestamp).

```ts
import { Eq } from 'tsentials/eq';

console.log(Eq.number.equals(Number.NaN, Number.NaN)); // true
console.log(Eq.number.equals(0, -0)); // true
console.log(Eq.date.equals(new Date('2024-01-01'), new Date('2024-01-01'))); // true
console.log(Eq.strict.equals({ a: 1 }, { a: 1 })); // false (different objects)
```

## Derive equality for your types

```ts
import { Eq } from 'tsentials/eq';

interface User {
  readonly id: number;
  readonly name: string;
}

const eqUser = Eq.struct<User>({ id: Eq.number, name: Eq.string });
console.log(eqUser.equals({ id: 1, name: 'A' }, { id: 1, name: 'A' })); // true

const eqById = Eq.contramap(Eq.number, (u: User) => u.id);
console.log(eqById.equals({ id: 1, name: 'A' }, { id: 1, name: 'B' })); // true

const eqNumbers = Eq.getArrayEq(Eq.number);
console.log(eqNumbers.equals([1, 2], [1, 2]), eqNumbers.equals([1, 2], [1])); // true false
```

## Gotchas

- `Eq.number` treats `NaN` as equal to `NaN` (so it agrees with `Ord.number`) and `0` as equal to `-0`.
- `Eq.struct` compares only the keys you list. Extra fields on the objects are ignored. It is not a deep comparison unless the field instances are.
- `Eq.string` and `Eq.boolean` use `===`.

## Related

- `tsentials-ord`: adds `compare` on top of `Eq`.
- `tsentials-result`: `Result.equals(a, b, eq?)` takes an `Eq` for the success value.
