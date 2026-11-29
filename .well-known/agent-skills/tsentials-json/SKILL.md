---
name: tsentials-json
description: Use when parsing or stringifying JSON without exceptions in tsentials. safeJsonParse and safeJsonStringify return Result instead of throwing, parseAndValidate parses and checks the value with your own type guard, and the Json, JsonObject, JsonArray and JsonPrimitive types with the isJson, isJsonObject, isJsonArray and isJsonPrimitive guards check JSON structure at compile time and at runtime. parseAndValidate also accepts a Standard Schema in place of the guard.
---

# tsentials/json

JSON parse and stringify that return `Result` instead of throwing, plus type guards for JSON values.

## When to use

- You parse untrusted JSON text and want a failure, not a thrown `SyntaxError`.
- You parse JSON into a domain type checked by a type guard.
- You need to check at runtime that a value is plain JSON data.

## Import

```ts
import { isJson, isJsonArray, isJsonObject, isJsonPrimitive, parseAndValidate, safeJsonParse, safeJsonStringify } from 'tsentials/json';
import type { Json, JsonArray, JsonObject, JsonPrimitive } from 'tsentials/json';
```

## Error codes

| Code | Type | From | Cause |
|------|------|------|-------|
| `Json.SyntaxError` | Validation | `safeJsonParse`, `parseAndValidate` | `JSON.parse` threw; the description is its message |
| `Json.ValidationError` | Validation | `safeJsonParse` | the parsed value fails `isJson`, for example `1e999` parses to `Infinity` |
| `Json.TypeValidationError` | Validation | `parseAndValidate` | your type guard returned `false` |
| `Json.StringifyFailed` | Unexpected | `safeJsonStringify` | `JSON.stringify` threw, for example on a circular reference |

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
