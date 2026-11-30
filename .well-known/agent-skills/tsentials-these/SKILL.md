---
name: tsentials-these
description: "Deprecated (removed in 5.0): return Result<{ value: T; warnings: AppError[] }> for partial success, or use fp-ts These for lawful These semantics. These<E, A> is Left, Right or Both, with map/mapLeft/flatMap, match, toResult/toResultLenient/fromResult for the Result bridge, and partition for batches."
---

# tsentials/these

> **Deprecated, removed in 5.0.** Do not use `tsentials/these` in new code. Return `Result<{ value: T; warnings: AppError[] }>` for a value with warnings, or use `These` from fp-ts when you need lawful These semantics. Known issue, not fixed before removal: `flatMap` on a `Both` drops a left side (the original one when the function returns a `Left`, the new one when it returns a `Both`).

```ts
import { Err, type AppError } from 'tsentials/errors';
import { Result } from 'tsentials/result';

const parseAge = (raw: string): Result<{ value: number; warnings: AppError[] }> => {
  const age = Number(raw);
  if (Number.isNaN(age)) return Result.failure(Err.validation('Age.NaN', 'Not a number'));
  if (age < 0) return Result.success({ value: 0, warnings: [Err.validation('Age.Negative', 'Clamped to 0')] });
  return Result.success({ value: age, warnings: [] });
};

const parsed = parseAge('-5');
if (parsed.ok) console.log(parsed.value.value, parsed.value.warnings.length); // 0 1
```

The rest of this page documents the deprecated API for existing code.

`These<E, A>` is a partial-success type with three cases: `Left` (errors only), `Right` (value only) and `Both` (a value plus errors, such as warnings).

## When to use

- An operation can recover with a usable value but still has problems to report.
- You process a batch and want to keep the good values, the failures and the "fixed with a warning" cases apart.
- If there is never a value alongside errors, use `Result<T>` instead.

## Import

```ts
import { These } from 'tsentials/these';
```

`These` is both the type and the namespace of functions.

## Create and inspect

```ts
import { Err, type AppError } from 'tsentials/errors';
import { These } from 'tsentials/these';

const parseAge = (raw: string): These<AppError[], number> => {
  const age = Number(raw);
  if (Number.isNaN(age)) return These.left([Err.validation('Age.NaN', 'Not a number')]);
  if (age < 0) return These.both([Err.validation('Age.Negative', 'Clamped to 0')], 0);
  return These.right(age);
};

const t = parseAge('-5');
console.log(These.isBoth(t)); // true
console.log(These.getRight(t)); // 0
console.log(These.getLeft(t)?.[0]?.code); // Age.Negative

const text = These.match(
  t,
  (errors) => `failed: ${errors.length}`,
  (age) => `age ${age}`,
  (errors, age) => `age ${age} with ${errors.length} warning`,
);
console.log(text); // age 0 with 1 warning
```

Guards: `isLeft`, `isRight`, `isBoth`. Extraction: `getRight` (value or `undefined`, also for `Both`), `getLeft` (errors or `undefined`, also for `Both`), `match(t, onLeft, onRight, onBoth)`.

## Transform

```ts
import { These } from 'tsentials/these';

const warned = These.both<string[], number>(['rounded'], 10);

console.log(These.map(warned, (n) => n * 2)); // { _tag: 'Both', left: [ 'rounded' ], right: 20 }
console.log(These.mapLeft(warned, (w) => w.length)); // { _tag: 'Both', left: 1, right: 10 }

// flatMap from Both: a Left result is returned as is; Right or Both keep the ORIGINAL left.
console.log(These.flatMap(warned, (n) => These.right<string[], number>(n + 1))); // { _tag: 'Both', left: [ 'rounded' ], right: 11 }
console.log(These.flatMap(warned, () => These.left<string[], number>(['broken']))); // { _tag: 'Left', left: [ 'broken' ] }

These.tap(warned, (n) => console.log('value', n)); // value 10
These.tapLeft(warned, (w) => console.log('warnings', w)); // warnings [ 'rounded' ]
```

`tap` runs for `Right` and `Both`. `tapLeft` runs for `Left` and `Both`. Both return the input unchanged.

## Result bridge and partition

```ts
import { Err, type AppError } from 'tsentials/errors';
import { Result } from 'tsentials/result';
import { These } from 'tsentials/these';

const warned = These.both<AppError[], number>([Err.validation('Age.Negative', 'Clamped to 0')], 0);

console.log(These.toResult(warned).ok); // false (errors win)
console.log(These.toResultLenient(warned)); // { ok: true, value: 0 } (errors dropped)
console.log(These.fromResult(Result.success(1))); // { _tag: 'Right', right: 1 }

const { lefts, rights, boths } = These.partition([These.right(1), These.left('e'), These.both('w', 2)]);
console.log(lefts, rights, boths); // [ 'e' ] [ 1 ] [ { error: 'w', value: 2 } ]
```

## Gotchas

- `toResult` and `toResultLenient` only accept `These<readonly AppError[], A>`. Keep the error side an `AppError[]` if you need the bridge.
- `fromResult` never produces `Both`: success becomes `Right`, failure becomes `Left`.
- The cases are plain objects with `_tag` (`'Left' | 'Right' | 'Both'`), `left` and `right`. Prefer the guards over reading `_tag`.
- `flatMap` keeps the original `left` of a `Both` and discards a new `Both`'s left side.

## Related skills

- `tsentials-result`: strict success/failure at the boundary.
- `tsentials-errors`: `AppError` and the `Err` factory.
- `tsentials-union`: more than three outcome types.
