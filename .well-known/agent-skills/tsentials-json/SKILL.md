---
name: tsentials-json
description: Use when parsing or stringifying JSON without exceptions in tsentials. safeJsonParse and safeJsonStringify return Result instead of throwing, parseAndValidate parses and checks the value with your own type guard or a Standard Schema, and the Json, JsonObject, JsonArray and JsonPrimitive types with the isJson, isJsonObject, isJsonArray and isJsonPrimitive guards check JSON structure at compile time and at runtime. defineDiscriminated reads and writes polymorphic JSON with a $type discriminator as a plain TypeScript discriminated union.
---

# tsentials/json

JSON parse and stringify that return `Result` instead of throwing, plus type guards for JSON values.

## When to use

- You parse untrusted JSON text and want a failure, not a thrown `SyntaxError`.
- You parse JSON into a domain type checked by a type guard.
- You need to check at runtime that a value is plain JSON data.
- You read or write polymorphic JSON objects that name their variant in a discriminator property such as `$type`.

## Import

```ts
import { defineDiscriminated, isJson, isJsonArray, isJsonObject, isJsonPrimitive, parseAndValidate, safeJsonParse, safeJsonStringify } from 'tsentials/json';
import type { Discriminated, Json, JsonArray, JsonObject, JsonPrimitive } from 'tsentials/json';
```

## Error codes

| Code | Type | From | Cause |
|------|------|------|-------|
| `Json.SyntaxError` | Validation | `safeJsonParse`, `parseAndValidate` | `JSON.parse` threw; the description is its message |
| `Json.ValidationError` | Validation | `safeJsonParse` | a number is too large to represent: `1e999` parses to `Infinity`, which is not JSON data. This is the only case, because `JSON.parse` returns JSON data otherwise |
| `Json.TypeValidationError` | Validation | `parseAndValidate` | your type guard returned `false` |
| `Json.StringifyFailed` | Unexpected | `safeJsonStringify` | `JSON.stringify` threw, for example on a circular reference |
| `Json.NotAnObject` | Validation | `defineDiscriminated` codec | the value is not a plain object |
| `Json.MissingDiscriminator` | Validation | `defineDiscriminated` codec | the discriminator property is missing or not a string |
| `Json.UnknownDiscriminator` | Validation | `defineDiscriminated` codec | no variant has that wire name or alias; the description lists the allowed values |

## safeJsonParse

`safeJsonParse(text)` returns `Result<Json>`.

```ts
import { safeJsonParse } from 'tsentials/json';

const ok = safeJsonParse('{"name":"Alice","age":30}');
console.log(ok.ok && ok.value); // { name: 'Alice', age: 30 }

const bad = safeJsonParse('{name}');
if (!bad.ok) console.log(bad.errors[0]?.code); // Json.SyntaxError

const huge = safeJsonParse('1e999');
if (!huge.ok) console.log(huge.errors[0]?.code); // Json.ValidationError
```

## parseAndValidate

`parseAndValidate<T>(text, guard)` parses and then runs `guard`. It returns `Result<T>` typed to your domain type. It does not run `isJson`, so the guard decides what is valid.

```ts
import { isJsonObject, parseAndValidate } from 'tsentials/json';

interface User {
  name: string;
  age: number;
}

const isUser = (value: unknown): value is User =>
  isJsonObject(value) && typeof value['name'] === 'string' && typeof value['age'] === 'number';

const user = parseAndValidate('{"name":"Alice","age":30}', isUser);
console.log(user.ok && user.value.name); // Alice

const wrong = parseAndValidate('{"name":"Alice"}', isUser);
if (!wrong.ok) console.log(wrong.errors[0]?.code); // Json.TypeValidationError
```

`parseAndValidate(text, schema)` takes a Standard Schema (zod, valibot, ...) in place of the guard and returns the schema's output type. Each issue becomes `Err.validation('<path>.Invalid', message)`. An async schema throws a `TypeError`.

```ts
import { parseAndValidate } from 'tsentials/json';
import type { StandardSchemaV1 } from 'tsentials/validation';

const idSchema: StandardSchemaV1<unknown, { id: number }> = {
  '~standard': {
    version: 1,
    vendor: 'example',
    validate: (v) =>
      typeof (v as { id?: unknown }).id === 'number'
        ? { value: v as { id: number } }
        : { issues: [{ message: 'id must be a number', path: ['id'] }] },
  },
};

console.log(parseAndValidate('{"id":7}', idSchema)); // { ok: true, value: { id: 7 } }
const bad = parseAndValidate('{"id":"x"}', idSchema);
if (!bad.ok) console.log(bad.errors[0]?.code, bad.errors[0]?.description); // id.Invalid id must be a number
```

## safeJsonStringify

`safeJsonStringify(value: Json)` returns `Result<string>`. It catches errors from `JSON.stringify`.

```ts
import { safeJsonStringify } from 'tsentials/json';
import type { JsonObject } from 'tsentials/json';

const text = safeJsonStringify({ id: 1, tags: ['a', 'b'] });
console.log(text.ok && text.value); // {"id":1,"tags":["a","b"]}

const node: { self?: unknown } = {};
node.self = node;
const cyclic = safeJsonStringify(node as JsonObject);
if (!cyclic.ok) console.log(cyclic.errors[0]?.code, cyclic.errors[0]?.type); // Json.StringifyFailed Unexpected
```

## defineDiscriminated

`defineDiscriminated<T>(spec)` returns a codec for JSON objects that name their variant in a discriminator property. `T` maps each variant name to its fields. Pass it explicitly.

- `spec.name`: used in error descriptions.
- `spec.property`: the discriminator property on the wire. Default `'$type'`.
- `spec.variants[K]`: `decode(fields)` returns `Result<T[K]>` and gets the fields without the discriminator. Optional `wire` (default `K`), `aliases` (accepted by `decode` only) and `encode(value)` (default: the value's own fields except `type`).

The codec has `name`, `property`, `wireNames` (primary wire names in order), `decode(json)`, `parse(text)` and `encode(value)`. `decode` and `parse` return `Result<Discriminated<T>>`. `Discriminated<T>` is a plain discriminated union: each member is `{ type: K } & T[K]`, with `type` set to the variant name, not the wire name. `encode` returns a `JsonObject` with the discriminator first.

```ts
import { Result } from 'tsentials/result';
import { defineDiscriminated, type Discriminated } from 'tsentials/json';

type Events = {
  created: { id: string };
  renamed: { id: string; name: string };
};
type Event = Discriminated<Events>;

const EventJson = defineDiscriminated<Events>({
  name: 'Event',
  property: 'kind',
  variants: {
    created: { decode: (f) => Result.success({ id: String(f['id']) }) },
    renamed: {
      wire: 'event.renamed',
      aliases: ['renamed'],
      decode: (f) => Result.success({ id: String(f['id']), name: String(f['name']) }),
      encode: (e) => ({ id: e.id, newName: e.name }),
    },
  },
});

const describe = (e: Event): string => {
  switch (e.type) {
    case 'created':
      return `created ${e.id}`;
    case 'renamed':
      return `renamed ${e.id} to ${e.name}`;
  }
};

const decoded = EventJson.decode({ kind: 'renamed', id: '7', name: 'Bob' });
console.log(decoded.ok && describe(decoded.value)); // renamed 7 to Bob
console.log(EventJson.wireNames); // [ 'created', 'event.renamed' ]
console.log(EventJson.encode({ type: 'renamed', id: '7', name: 'Bob' })); // { kind: 'event.renamed', id: '7', newName: 'Bob' }

const bad = EventJson.parse('{"kind":"Created"}');
if (!bad.ok) console.log(bad.errors[0]?.code); // Json.UnknownDiscriminator
const missing = EventJson.decode({ id: '7' });
if (!missing.ok) console.log(missing.errors[0]?.code); // Json.MissingDiscriminator
```

A repeated wire name or alias, or no variants, throws `TypeError` when you call `defineDiscriminated`. Matching is case-sensitive. A variant decoder's own failures are returned as they are.

Rules for variants:

- Variant fields must not include `type`. Declaring it is a compile error.
- `decode` should return a plain object. The decoded value is a copy of its own fields plus `type`, so a class instance loses its prototype, methods and getters.
- The default `encode` copies fields as they are, so it suits JSON-shaped fields only. Give an `encode` for a variant with a `Date`, `bigint`, `undefined`, `Map` or class field.
- A numeric variant name becomes a string: `{ 1: ... }` gives `type: '1'`.
- `encode` throws `TypeError` for a value whose `type` is not a variant name.

## Type guards

- `isJsonPrimitive(v)`: a string, a boolean, `null`, or a finite number. `NaN` and `Infinity` fail.
- `isJsonArray(v)`: any array. It does not check the items.
- `isJsonObject(v)`: a plain object only, whose prototype is `Object.prototype` or `null`. A `Date`, `Map`, class instance or array fails. It does not check the values.
- `isJson(v)`: checks the whole value recursively. It returns `false` for `undefined`, functions, non-plain objects, `NaN`, `Infinity` and cycles, and never throws. A value referenced twice without a cycle passes.

```ts
import { isJson, isJsonArray, isJsonObject, isJsonPrimitive } from 'tsentials/json';

console.log(isJsonPrimitive(Number.NaN)); // false
console.log(isJsonArray([undefined])); // true
console.log(isJsonObject(new Date())); // false
console.log(isJson({ nested: [1, null, 'x'] })); // true
console.log(isJson({ key: undefined })); // false

const loop: Record<string, unknown> = {};
loop['self'] = loop;
console.log(isJson(loop)); // false
```

## Types

```ts ignore
type JsonPrimitive = string | number | boolean | null;
type JsonArray = readonly Json[];
interface JsonObject {
  readonly [key: string]: Json | undefined;
}
type Json = JsonPrimitive | JsonArray | JsonObject;
```

All the types are readonly. `JsonObject` allows `undefined` values because reading a missing key gives `undefined`, but `isJson` rejects them.

## In a Result pipeline

```ts
import { Result } from 'tsentials/result';
import { Err } from 'tsentials/errors';
import { isJsonObject, safeJsonParse } from 'tsentials/json';

const readPort = (raw: string) =>
  Result.then(safeJsonParse(raw), (data) =>
    isJsonObject(data) && typeof data['port'] === 'number'
      ? Result.success(data['port'])
      : Result.failure<number>(Err.validation('Config.Port', 'port must be a number.')),
  );

console.log(readPort('{"port":8080}')); // { ok: true, value: 8080 }
const r = readPort('{"port":"x"}');
if (!r.ok) console.log(r.errors[0]?.code); // Config.Port
```

## Gotchas

- Use `isJsonObject` inside your type guards. `typeof v === 'object'` also accepts arrays, `null` and class instances.
- Do not use `Json` as a domain type. Parse into your own interface with `parseAndValidate`.
- `isJson` walks the whole value, so it is slow on very large or deep data.

## Related skills

- `tsentials-result`: chaining the returned `Result`.
- `tsentials-errors`: the `AppError` shape of the failures.
- `tsentials-validation`: field-by-field validation of the parsed object.
