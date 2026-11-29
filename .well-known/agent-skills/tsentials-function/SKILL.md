---
name: tsentials-function
description: Use when building pipelines or composing functions. pipe threads a value through functions, flow builds a reusable composed function, plus identity, constant and flip.
---

# tsentials/function

Use `pipe` to push one value through a series of steps, and `flow` to save those steps as a function.

```ts
import { constant, flip, flow, identity, pipe } from 'tsentials/function';
```

## pipe and flow

```ts
import { flow, pipe } from 'tsentials/function';

console.log(pipe(5, (n) => n * 2, (n) => n + 1, String)); // 11

const area = flow((w: number, h: number) => w * h, (n) => `${n} m2`);
console.log(area(3, 4)); // 12 m2
```

## identity, constant and flip

```ts
import { constant, flip, identity } from 'tsentials/function';

console.log(identity(42)); // 42

const alwaysTrue = constant(true);
console.log(alwaysTrue()); // true

const subtract = (a: number, b: number) => a - b;
console.log(flip(subtract)(3, 10)); // 7
```

## Railway pipelines

Steps can return `Result`s. Pass the static `Result` helpers through `pipe`:

```ts
import { Err } from 'tsentials/errors';
import { pipe } from 'tsentials/function';
import { Result } from 'tsentials/result';

const parsed = pipe(
  '42',
  (s) => Result.try(() => Number.parseInt(s, 10)),
  (r) => Result.ensure(r, (n) => n > 0, Err.validation('Number.NotPositive', 'Must be positive')),
  (r) => Result.map(r, (n) => n * 2),
);
console.log(parsed); // { ok: true, value: 84 }
```

## Gotchas

- `pipe` is typed for up to 15 functions. `flow` is typed for up to 9.
- The first function given to `flow` may take several arguments. Every later one takes one.
- `pipe(value)` with no functions returns `value`.

## Related

- `tsentials-result`: `chain(...)` and `fromAsync(...)` are fluent alternatives for `Result` pipelines.
