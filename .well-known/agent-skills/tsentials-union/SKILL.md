---
name: tsentials-union
description: "Deprecated (removed in 5.0): use a native discriminated union with a switch on tag and a never check (or ts-pattern match().exhaustive()), Object.groupBy instead of groupBy and filter on tag instead of partition, then map each item to its value. Union<T> builds a { tag, value } union; Union.match() is an exhaustive switch, Union.is() narrows, Union.get() extracts or throws, and Union.partition()/groupBy() split arrays by tag."
---

# tsentials/union

> **Deprecated, removed in 5.0.** Do not use `tsentials/union` in new code. Write a native discriminated union and `switch` on `tag` with a `never` check (or ts-pattern `match(...).exhaustive()`). Use `Object.groupBy(items, (i) => i.tag)` for `groupBy` and `items.filter((i) => i.tag === tag)` for `partition`, then `.map((i) => i.value)` to unwrap the values, because the old helpers returned values, not items.

```ts
type Shape = { tag: 'circle'; value: { r: number } } | { tag: 'square'; value: { side: number } };

function area(shape: Shape): number {
  switch (shape.tag) {
    case 'circle':
      return Math.PI * shape.value.r ** 2;
    case 'square':
      return shape.value.side ** 2;
    default: {
      const unhandled: never = shape;
      throw new Error(`Unhandled tag: ${JSON.stringify(unhandled)}`);
    }
  }
}

console.log(area({ tag: 'square', value: { side: 3 } })); // 9
```

The rest of this page documents the deprecated API for existing code.

`Union<T>` turns a record of cases into a discriminated union of `{ tag, value }` objects. `Union.match` forces you to handle every tag.

## When to use

- A function has more than two outcomes and each carries its own typed data.
- `Result<T>` is too narrow because the failure cases need different payloads.
- For a plain "value or nothing", use `Maybe<T>` instead.

## Import

```ts
import { Union } from 'tsentials/union';
```

`Union` is both a type and a value, so this one import gives you both.

## Define and create

```ts
import { Union } from 'tsentials/union';

type Payment = Union<{
  paid: { transactionId: string };
  pending: { etaMs: number };
  failed: { reason: string };
}>;

// Use `as Payment`, not `const p: Payment = ...`. The annotation narrows the
// variable to one member and Union.match then rejects the other handlers.
const paid = { tag: 'paid', value: { transactionId: 'txn_1' } } as Payment;
console.log(paid.tag); // paid

// Union.of needs the full case record as an explicit type argument and returns a frozen object.
const pending = Union.of<{ paid: { transactionId: string }; pending: { etaMs: number }; failed: { reason: string } }, 'pending'>(
  'pending',
  { etaMs: 3000 },
);
console.log(Object.isFrozen(pending)); // true
```

## Match, narrow, extract

```ts
import { Union } from 'tsentials/union';

type Payment = Union<{
  paid: { transactionId: string };
  pending: { etaMs: number };
  failed: { reason: string };
}>;

const describe = (p: Payment): string =>
  Union.match(p, {
    paid: ({ transactionId }) => `paid ${transactionId}`,
    pending: ({ etaMs }) => `pending ${etaMs / 1000}s`,
    failed: ({ reason }) => `failed: ${reason}`,
  }); // leaving out a handler is a compile error

const p = { tag: 'pending', value: { etaMs: 3000 } } as Payment;
console.log(describe(p)); // pending 3s

if (Union.is(p, 'pending')) console.log(p.value.etaMs); // 3000

console.log(Union.get(p, 'pending').etaMs); // 3000
try {
  Union.get(p, 'paid');
} catch (e) {
  console.log((e as Error).message); // Expected union tag 'paid' but got 'pending'.
}
```

## Arrays

```ts
import { Union } from 'tsentials/union';

type Row = Union<{ ok: number; bad: string }>;
const rows = [
  { tag: 'ok', value: 1 },
  { tag: 'bad', value: 'x' },
  { tag: 'ok', value: 2 },
] as Row[];

console.log(Union.partition(rows, 'ok', 'bad')); // { lefts: [ 1, 2 ], rights: [ 'x' ] }
console.log(Union.groupBy(rows)); // { ok: [ 1, 2 ], bad: [ 'x' ] }
```

`partition(items, leftTag, rightTag)` drops items with any other tag. `groupBy` only has keys for tags that occur.

## Gotchas

- The union shape is `{ tag, value }`. It is not `{ type }` or `{ kind }`, and the payload always sits under `value`.
- At runtime `Union.match` throws `Error('Unhandled union tag: <tag>')` if no handler exists for the tag, for example when data comes from outside the type system.
- `Union.get` throws when the tag does not match. Use `Union.is` when a mismatch is normal.
- Tags such as `constructor`, `toString` or `__proto__` are safe: `match` only calls own handler properties and `groupBy` returns own keys.

## Related skills

- `tsentials-result`: two-way success/failure with `AppError` lists.
- `tsentials-maybe`: optional values.
- `tsentials-these`: a value and errors at the same time.
