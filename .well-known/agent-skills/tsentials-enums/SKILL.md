---
name: tsentials-enums
description: Use when you need enums with wire names, aliases and safe parsing in TypeScript with tsentials/enums. defineEnum() declares members with explicit or derived wire names, int32 values, aliases and an optional fallback member; parse/parseNumber return Result<T> instead of throwing; format converts a member back to its wire name or number. A definition is also a Standard Schema through its ~standard property.
---

# tsentials/enums

`defineEnum` builds a runtime enum with wire names, aliases, numeric values and an optional fallback member. Parsing returns a `Result` and never throws.

Subpath-only: import from `tsentials/enums`, never from the root `tsentials` entry.

## When to use

- Enum values travel as text in JSON, query strings or a database, and the text differs from the member name.
- Old or alternative spellings must still parse (aliases).
- Stored data written by a newer version must not break reads (fallback member in data mode).

## Import

```ts ignore
import { defineEnum, enumValueErrorToAppError } from 'tsentials/enums';
import type { EnumMember, EnumDefinition, EnumParseOptions, EnumNaming, EnumValueError } from 'tsentials/enums';
```

The naming helpers `convertEnumName`, `toCamelCaseName` and `toSeparated` are deprecated and will be removed in 5.0. Pick the policy with the `naming` option of `defineEnum`, and read a wire name with `format(member)` or `wireNames`.

## Define

```ts
import { defineEnum, type EnumMember } from 'tsentials/enums';

const Status = defineEnum('Status', {
  Pending: {}, // wire name 'pending', value 0
  Active: 'on', // a string is the wire name, value 1
  Disabled: { aliases: ['off'] }, // value 2
  Unknown: { fallback: true }, // value 3
});
type Status = EnumMember<typeof Status>; // 'Pending' | 'Active' | 'Disabled' | 'Unknown'

const s: Status = 'Active';
console.log(Status.wireNames.join(', '), Status.numberOf(s)); // pending, on, disabled, unknown 1
```

- Member options: `wire`, `value` (int32; the next member continues from it), `aliases`, `fallback`, `description`, `obsolete`.
- The third argument `{ naming }` sets how wire names are derived from member names: `'snake_case_lower'` (default), `'snake_case_upper'`, `'kebab-case-lower'`, `'kebab-case-upper'`, `'camelCase'` or `'PascalCase'`. `HTTPStatus` becomes `http_status`.
- Declare `type Status = EnumMember<typeof Status>` next to the const so one name works as value and type.

## Parse

`parse(text, options?)` accepts wire names, member names, aliases and int32 numeric text. It ignores case by default. Unknown text is the `Validation` failure `Enum.InvalidValue`, and its message lists the allowed wire names.

```ts
import { defineEnum } from 'tsentials/enums';

const Status = defineEnum('Status', {
  Pending: {},
  Active: 'on',
  Disabled: { aliases: ['off'] },
  Unknown: { fallback: true },
});
const show = (r: ReturnType<typeof Status.parse>) => (r.ok ? r.value : `${r.errors[0]?.code}: ${r.errors[0]?.description}`);

console.log(show(Status.parse('ACTIVE'))); // Active
console.log(show(Status.parse('off'))); // Disabled
console.log(show(Status.parse('2'))); // Disabled
console.log(show(Status.parseNumber(1))); // Active
console.log(show(Status.parse('nope'))); // Enum.InvalidValue: 'nope' is not a valid Status. Allowed values: pending, on, disabled.
console.log(show(Status.parse('unknown'))); // Enum.InvalidValue: 'unknown' is not a valid Status. Allowed values: pending, on, disabled.
console.log(show(Status.parse('nope', { mode: 'data' }))); // Unknown
console.log(show(Status.parse('x', { path: 'status' }))); // status: 'x' is not a valid Status. Allowed values: pending, on, disabled.
```

Modes:

- `'input'` (default) is for untrusted client input. The fallback member is never accepted, not even by its own name. The switches `acceptNumbers`, `acceptMemberNames` and `caseInsensitive` (all default `true`) apply only here.
- `'data'` is for stored or upstream data. Everything is accepted ignoring case, and unknown text maps to the fallback member. Set `unknownValue: 'reject'` to fail instead. Without a fallback member, unknown text fails.
- `path` becomes the error code and the `path` metadata.

## Format and inspect

```ts
import { defineEnum } from 'tsentials/enums';

const Status = defineEnum('Status', { Pending: {}, Active: 'on' });

console.log(Status.format('Active')); // on
console.log(Status.format('Active', 'number')); // 1
console.log(Status.is('Active'), Status.is('on')); // true false
console.log(Status.keys.join(', ')); // Pending, Active
console.log(Status.infoOf('Active').wireName); // on
```

`members` holds the `EnumMemberInfo` of every member (`name`, `wireName`, `value`, `numericText`, `aliases`, `description`, `obsolete`, `fallback`). `format`, `numberOf` and `infoOf` throw a `TypeError` for an unknown member.

## Errors

`createError(value, mode?, path?)` builds the details that `parse` uses. The default mode is `'data'`. In `'input'` mode the fallback member is left out of `allowedValues`. It returns `{ enumType, value, allowedValues, path, message }`. `value` is cut to 64 characters plus `…`. `enumValueErrorToAppError` turns the details into a `Validation` `AppError` with the code `path ?? 'Enum.InvalidValue'`.

```ts
import { defineEnum, enumValueErrorToAppError } from 'tsentials/enums';

const Status = defineEnum('Status', { Pending: {}, Active: 'on', Unknown: { fallback: true } });

const details = Status.createError('nope', 'input', 'status');
console.log(details.allowedValues.join(', ')); // pending, on
const err = enumValueErrorToAppError(details);
console.log(err.code, err.type); // status Validation
```

## JSON round trip

Store members by wire name. Read them back in data mode so values written by a newer version map to the fallback member.

```ts
import { defineEnum } from 'tsentials/enums';

const Status = defineEnum('Status', { Pending: {}, Active: 'on', Unknown: { fallback: true } });

const json = JSON.stringify([Status.format('Active'), 'archived']);
const read = (JSON.parse(json) as string[]).map((text) => Status.parse(text, { mode: 'data' }));
console.log(read.map((r) => (r.ok ? r.value : 'failed')).join(', ')); // Active, Unknown
```

## Standard Schema

Every definition has a `'~standard'` property (vendor `tsentials`), so it is a Standard Schema. Strings go through `parse` and numbers through `parseNumber`, both in input mode. Other values are rejected. A failure becomes one issue with the error description as its message. `fromStandardSchema` then reports the code `Invalid`, not `Enum.InvalidValue`, and drops the enum metadata (`enumType`, `value`, `allowedValues`). Call `parse` when you need the specific code.

```ts
import { defineEnum } from 'tsentials/enums';
import { fromStandardSchema } from 'tsentials/validation';

const Color = defineEnum('Color', { Red: {}, Green: {} });
console.log(Color['~standard'].validate('green')); // { value: 'Green' }
console.log(fromStandardSchema(Color, 1)); // { ok: true, value: 'Green' }
const bad = fromStandardSchema(Color, 'blue');
if (!bad.ok) console.log(bad.errors[0]?.code); // Invalid
```

## Gotchas

- `defineEnum` throws for programmer errors: no members, more than one fallback, a non-int32 value, two members with the same wire name, or an alias that equals another member's wire name, member name or alias (all compared ignoring case).
- A wire name or alias must not be empty, contain whitespace or a comma, or start with a digit, `-`, `+` or `.` (it would be read as a number). `defineEnum` throws for such a name.
- Numeric text must match `-?[0-9]+` and fit in int32. Negative zero (`'-0'`, `'-00'`, `parseNumber(-0)`) is rejected.
- Case-insensitive matching upper-cases one character at a time. `ß` is not expanded to `SS`, so `'STRAßE'` does not match `'strasse'`. The dotless `ı` does not match `I` or `i`.
- Use data mode only for trusted stored data. Client input should fail on unknown values.
- There are no bit flags. Use an array of members (`Status[]`) and validate each item.

## Related skills

- `tsentials-validation`: `rules.for('status').isDefinedEnum(Status)` and `isOneOf(Status, ['Active'])`.
- `tsentials-result`: chaining `parse` results with `Result.then`.
- `tsentials-errors`: the `AppError` shape of `Enum.InvalidValue`.
