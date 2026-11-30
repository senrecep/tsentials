---
name: tsentials-function
description: Use when building pipelines or composing functions. pipe threads a value through functions, flow builds a reusable composed function, plus identity and constant. flip is deprecated.
---

# tsentials/function

Use `pipe` to push one value through a series of steps, and `flow` to save those steps as a function.

```ts
import { constant, flow, identity, pipe } from 'tsentials/function';
```

## pipe and flow

```ts
import { flow, pipe } from 'tsentials/function';

console.log(pipe(5, (n) => n * 2, (n) => n + 1, String)); // 11

const area = flow((w: number, h: number) => w * h, (n) => `${n} m2`);
console.log(area(3, 4)); // 12 m2
```

## identity and constant

```ts
import { constant, identity } from 'tsentials/function';

console.log(identity(42)); // 42

const alwaysTrue = constant(true);
console.log(alwaysTrue()); // true

// flip is deprecated: swap the arguments inline.
const subtract = (a: number, b: number) => a - b;
const flipped = (b: number, a: number) => subtract(a, b);
console.log(flipped(3, 10)); // 7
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

- `pipe` is typed for up to 15 functions. `flow` is typed for up to 9, fewer than `pipe`. Split a longer `pipe` into two calls, or nest one `flow` inside another.
- `flip` is deprecated and will be removed in 5.0. Write the swap inline: `(b, a) => f(a, b)`.
- The first function given to `flow` may take several arguments. Every later one takes one.
- `pipe(value)` with no functions returns `value`.

## Related

- `tsentials-result`: `chain(...)` and `fromAsync(...)` are fluent alternatives for `Result` pipelines.
