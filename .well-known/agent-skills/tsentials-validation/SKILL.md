---
name: tsentials-validation
description: Use when validating an object's properties with tsentials/validation. Validator.validate(model, rules => rules.for('path').notEmpty().maxLength(50)) returns Result<T> with error codes like 'address.city.NotEmpty'. Covers nested paths, forEach for collections, cascade modes, Validator<T> subclasses, enum rules, validateAsync with mustAsync and AbortSignal, and validateWith as a railway step. fromStandardSchema and fromStandardSchemaAsync turn a Standard Schema (zod, valibot, arktype) into a Result with <path>.Invalid codes.
---

# tsentials/validation

Fluent model validation that returns `Result<T>`. A success carries the validated object. A failure carries the recorded errors in the order the rules ran. Built-in rules produce `Validation` errors with the code `<path>.<Rule>`. Rules run eagerly, as you call them.

Subpath-only: import from `tsentials/validation`, never from the root `tsentials` entry.

## When to use

- Checking request bodies, commands or forms field by field.
- You want error codes tied to property paths (`items[0].sku.NotEmpty`).

For named business rules that you combine with `and`/`or`, use `tsentials/rules`.

## Import

```ts ignore
import { Validator, CascadeMode } from 'tsentials/validation';
import type { RuleContext, RuleChain, Configure, AsyncConfigure } from 'tsentials/validation';
```

## Inline validation

`rules.for(path)` starts a chain for a property. Dotted paths are type-checked. `rules.forEach(path, ...)` validates each item of a collection.

```ts
import { Validator } from 'tsentials/validation';

type User = { name: string; email: string; address: { city: string }; items: { sku: string }[] };
const user: User = { name: 'Ann', email: 'ann', address: { city: '' }, items: [{ sku: 'A1' }, { sku: ' ' }] };

const r = Validator.validate(user, (rules) => {
  rules.for('name').notEmpty().maxLength(50);
  rules.for('email').notEmpty().matches(/^[^@\s]+@[^@\s]+\.[^@\s]+$/);
  rules.for('address.city').notEmpty();
  rules.forEach('items', (item) => {
    item.for('sku').notEmpty();
  });
});
console.log(r.ok ? 'ok' : r.errors.map((e) => e.code).join(', '));
// email.Matches, address.city.NotEmpty, items[1].sku.NotEmpty
```

Other context methods:

- `rules.for(value, 'name')` validates a computed value under an explicit name.
- `rules.self()` validates the item itself inside `forEach` (for arrays of primitives). It throws on the root context.
- `rules.addFailure(code, description)` adds a model-level error. The code is used as is.
- `rules.satisfies(rule)` runs a `Rule<T>` from `tsentials/rules` against the whole model.

## Cascade and null handling

- The default cascade is `Stop`: after the first failure on a chain, the rest of that chain is skipped. Call `.cascade(CascadeMode.Continue)` to collect every error of the chain. `cascade` does nothing when the chain has already failed.
- Every built-in rule skips `null` and `undefined`, except `notNull`, `notEmpty` and `equal`. Put `notEmpty()` or `notNull()` first on optional values.
- `notEmpty` fails on `null`, `undefined`, a whitespace-only string and an empty collection.

```ts
import { CascadeMode, Validator } from 'tsentials/validation';

const form = { name: 'ab', nickname: undefined as string | undefined };

const r = Validator.validate(form, (rules) => {
  rules.for('name').notEmpty().cascade(CascadeMode.Continue).minLength(3).matches(/^[A-Z]/);
  rules.for('nickname').maxLength(5); // skipped: undefined
});
console.log(r.ok ? 'ok' : r.errors.map((e) => e.code)); // [ 'name.MinLength', 'name.Matches' ]
```

## Built-in rules

| Group | Rules |
|-------|-------|
| Presence | `notNull`, `null`, `notEmpty` |
| String | `maxLength`, `minLength`, `length(min, max)`, `matches(pattern)`, `contains`, `startsWith`, `endsWith` |
| Comparison | `equal`, `notEqual`, `greaterThan`, `greaterThanOrEqualTo`, `lessThan`, `lessThanOrEqualTo`, `inclusiveBetween`, `exclusiveBetween` |
| Collection | `minCount`, `maxCount`, `countBetween` |
| Enum | `isDefinedEnum`, `isOneOf`, `hasOnlyDefinedFlags` |
| Custom | `must(pred)`, `must(pred, code, message)`, `mustAsync`, `satisfies(rule)`, `setValidator(validator)` |

- Every built-in takes an optional last `message`. A string replaces the description. An `AppError` replaces the whole error.
- `matches` searches the string and is not anchored. Add `^…$` yourself.
- Comparisons accept numbers, bigints, strings and Dates (compared by timestamp).
- `equal(expected, message?, { ignoreCase: true })` and `notEqual` compare strings after `toUpperCase()`.
- `must(pred)` fails with `<path>.Must`. `must(pred, code, message)` uses your code as is, without the path.
- `setValidator(v)` runs a nested validator on the value and prefixes each nested code with the path: `city.NotEmpty` becomes `address.city.NotEmpty`.
- `satisfies(rule)` records the rule's errors unchanged. A rule that throws records `Rule.EvaluationFailed`.
- `chain.addError(code, description)` records a Validation error on the chain, for custom validators. `chain.addError(error)` records an `AppError` as is.

## Field metadata

Every failure that a chain builds itself carries `field` metadata set to the property path: built-in rules with the default or a string message, `must`, `mustAsync` and `addError(code, description)`. Read it with `ErrorMetadata.getField(error.metadata)`.

- No field: an `AppError` passed as a message or to `addError(error)`, errors from `satisfies` (chain or model), and `rules.addFailure`.
- `setValidator` sets the field of each nested error to `<path>.<nested field>`, or to `<path>` when the nested error has no field. Other metadata keys are kept.
- `Err.equals` and `toEqual` compare metadata. A test that compares a whole error must expect the field.

```ts
import assert from 'node:assert/strict';
import { Err, ErrorMetadata } from 'tsentials/errors';
import { Validator } from 'tsentials/validation';

const address = Validator.validate({ city: '' }, (rules) => {
  rules.for('city').notEmpty();
});

const r = Validator.validate({ address: { city: '' } }, (rules) => {
  rules.for('address').setValidator({ validate: () => address });
});

assert.equal(r.ok, false);
if (!r.ok) {
  assert.ok(
    Err.equals(
      r.errors[0]!,
      Err.validation(
        'address.city.NotEmpty',
        "'address.city' must not be empty.",
        ErrorMetadata.forField('address.city'),
      ),
    ),
  );
}
```

### Enum rules

Pass a plain enum object with its name, or an `EnumDefinition` from `tsentials/enums`.

- `isDefinedEnum(Color, 'Color')` and `isOneOf(Color, 'Color', [Color.Red])` work on TypeScript enums and `as const` objects.
- `isDefinedEnum(Status)` and `isOneOf(Status, ['Active'])` parse the value with the definition in input mode. Wire names, member names, aliases and int32 values pass. The fallback member fails.
- `hasOnlyDefinedFlags(Flags, 'Flags')` takes plain enum objects only.
- Messages list the allowed values and cut the echoed value to 64 characters plus `…`.

```ts
import { defineEnum } from 'tsentials/enums';
import { Validator } from 'tsentials/validation';

const Status = defineEnum('Status', { Pending: {}, Active: 'on', Unknown: { fallback: true } });
enum Color {
  Red = 'red',
  Blue = 'blue',
}

const r = Validator.validate({ status: 'unknown', color: 'green' }, (rules) => {
  rules.for('status').isDefinedEnum(Status);
  rules.for('color').isDefinedEnum(Color, 'Color');
});
for (const e of r.ok ? [] : r.errors) console.log(e.description);
// 'unknown' is not a valid Status. Allowed values: pending, on.
// 'green' is not a valid Color. Allowed values: red, blue.
```

## Validator subclass

Extend `Validator<T>` and implement `configure`. Reuse other validators with `include` or `setValidator`.

```ts
import { type RuleContext, Validator } from 'tsentials/validation';

type Address = { city: string };
type Customer = { name: string; address: Address };

class AddressValidator extends Validator<Address> {
  protected configure(rules: RuleContext<Address>) {
    rules.for('city').notEmpty();
  }
}

class CustomerValidator extends Validator<Customer> {
  readonly #address = new AddressValidator();
  protected configure(rules: RuleContext<Customer>) {
    rules.for('name').notEmpty().maxLength(50);
    rules.for('address').setValidator(this.#address);
  }
}

const r = new CustomerValidator().validate({ name: '', address: { city: '' } });
console.log(r.ok ? 'ok' : r.errors.map((e) => e.code)); // [ 'name.NotEmpty', 'address.city.NotEmpty' ]
```

- `validator.validate(x)` returns `Result<T>`. `validator.validateAsync(x, { signal })` returns `Promise<Result<T>>`.
- `validator.toRule()` and `toAsyncRule()` turn it into a rule for `RuleEngine`. `Validator.toRule(configure)` does the same for inline rules.
- `this.include(other, rules, model, signal?)` runs another validator's rules in this run. Await it when `other` has async rules.
- `validationBehavior([validator])` in `tsentials/mediator` calls `validateAsync`. The optional `order` field sorts validators there: lower runs first.

## Async validation

Use `validateAsync` when any rule is async. Await every async rule (`mustAsync`, `forEachAsync`, `setValidatorAsync`, `satisfiesAsync`) inside the callback. The callback receives the signal as its third argument.

```ts
import { Validator } from 'tsentials/validation';

const taken = new Set(['ann@example.com']);
const isFree = async (email: string, signal?: AbortSignal) => {
  signal?.throwIfAborted();
  return !taken.has(email);
};

const r = await Validator.validateAsync(
  { email: 'ann@example.com' },
  async (rules, _model, signal) => {
    await rules.for('email').notEmpty().mustAsync((e) => isFree(e, signal), 'Email.Taken', 'Already used.');
  },
  { signal: AbortSignal.timeout(5_000) },
);
console.log(r.ok ? 'ok' : r.errors[0]?.code); // Email.Taken
```

Abort and exceptions:

- The caller's abort rejects the promise with `signal.reason`. It never becomes a validation error.
- An exception thrown by an async predicate or by `configure` rejects the promise too. Return `false` from `mustAsync` predicates to report a failure.
- `satisfies` and `satisfiesAsync` are the exception: a throwing rule records `Rule.EvaluationFailed`.
- `validate()` throws a `TypeError` when `configure` returns a promise or leaves an async rule un-awaited. Sync `must`, `forEach` and `satisfies` throw a `TypeError` when given an async function.

## Railway step

`Validator.validateWith(result, configureOrValidator)` validates the value of a success and passes a failure through unchanged. `validateWithAsync` also accepts a promise of a result.

```ts
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';
import { Validator } from 'tsentials/validation';

const ok = Validator.validateWith(Result.success({ name: 'Ann' }), (rules) => {
  rules.for('name').notEmpty();
});
const failed = Validator.validateWith(Result.failure<{ name: string }>(Err.notFound('User.NotFound', 'No user.')), (rules) => {
  rules.for('name').notEmpty();
});
console.log(ok.ok, failed.ok ? '' : failed.errors[0]?.code); // true User.NotFound
```

## Standard Schema

`fromStandardSchema(schema, value)` validates with any Standard Schema (zod, valibot, arktype, effect Schema) and returns `Result<Output>`. Each issue becomes `Err.validation('<path>.Invalid', message)`. Paths use the `Validator` format: `address.city`, `items[0].sku`. An issue without a path has the code `Invalid`. The sync form throws a `TypeError` when the schema is async; `fromStandardSchemaAsync(schema, value, { signal })` handles both and rejects on a caller abort or when the schema throws.

```ts
import { fromStandardSchema, fromStandardSchemaAsync, type StandardSchemaV1 } from 'tsentials/validation';

const orderSchema: StandardSchemaV1<unknown, { items: { sku: string }[] }> = {
  '~standard': {
    version: 1,
    vendor: 'example',
    validate: (value) => {
      const items = (value as { items?: { sku?: unknown }[] }).items ?? [];
      const issues = items.flatMap((item, i) =>
        typeof item.sku === 'string' ? [] : [{ message: 'SKU is required.', path: ['items', i, 'sku'] }],
      );
      return issues.length > 0 ? { issues } : { value: value as { items: { sku: string }[] } };
    },
  },
};

const r = fromStandardSchema(orderSchema, { items: [{ sku: 'A1' }, {}] });
console.log(r.ok ? 'ok' : r.errors.map((e) => e.code)); // [ 'items[1].sku.Invalid' ]

const ok = await fromStandardSchemaAsync(orderSchema, { items: [{ sku: 'A1' }] });
console.log(ok.ok); // true
```

## Gotchas

- There is no email rule (`emailAddress` was removed in 5.0). Check the shape with `matches(pattern)` or `must(predicate, code, message)`, and confirm the address by sending mail to it.
- `configure` in a subclass may be sync or async. Call `validate` only when every rule is sync.
- `null` or `undefined` as the instance makes `validate` throw a `TypeError`.
- Errors use `description`, not `message`.

## Related skills

- `tsentials-rules`: `Rule<T>`, `RuleEngine`, `satisfies` and `toRule`.
- `tsentials-enums`: `defineEnum` definitions for `isDefinedEnum` and `isOneOf`.
- `tsentials-result`: working with the returned `Result<T>`.
- `tsentials-mediator`: `validationBehavior`.
