import { Err } from '../errors/app-error.js';
import type { Result } from '../result/result.js';
import { Result as R } from '../result/result.js';
import type { StandardSchemaOutput, StandardSchemaV1 } from '../validation/standard-schema.js';
import { fromStandardSchema } from '../validation/standard-schema.js';
import { isJson } from './json-guards.js';
import type { Json } from './json-types.js';

/**
 * Safely parses a JSON string and validates its structure against the `Json` type.
 *
 * @example
 * const result = safeJsonParse('{"key": "value"}');
 * if (result.ok) {
 *   console.log(result.value); // { key: "value" }
 * } else {
 *   console.error(result.errors[0].code); // "Json.SyntaxError" | "Json.ValidationError"
 * }
 */
export function safeJsonParse(jsonString: string): Result<Json> {
  const parsed = parseJson(jsonString);
  if (!parsed.ok) return parsed;
  if (isJson(parsed.value)) return R.success(parsed.value);

  // JSON.parse only yields JSON data, except for numbers too large for a double (1e400 → Infinity).
  return R.failure(
    Err.validation(
      'Json.ValidationError',
      'The JSON text contains a number too large to represent (it parses to Infinity or -Infinity).',
    ),
  );
}

/**
 * Safely stringifies a `Json` value into a JSON string.
 * Catches potential errors from `JSON.stringify`, such as circular references.
 */
export function safeJsonStringify(value: Json): Result<string> {
  try {
    return R.success(JSON.stringify(value));
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Failed to stringify JSON value.';
    return R.failure(Err.unexpected('Json.StringifyFailed', msg));
  }
}

/**
 * Parses a JSON string and validates it against a custom type guard.
 *
 * @example
 * interface User { name: string; id: number }
 * function isUser(value: unknown): value is User {
 *   return isJsonObject(value) &&
 *     typeof value['name'] === 'string' &&
 *     typeof value['id'] === 'number';
 * }
 * const result = parseAndValidate<User>(jsonString, isUser);
 * if (result.ok) {
 *   console.log(result.value.name); // Type-safe!
 * }
 */
export function parseAndValidate<T>(
  jsonString: string,
  guard: (value: unknown) => value is T,
): Result<T>;
/**
 * Parses a JSON string and validates it with a Standard Schema (zod, valibot, ...).
 * Each issue becomes `Err.validation('<path>.Invalid', message)`. Throws a TypeError when
 * the schema validates asynchronously.
 */
export function parseAndValidate<S extends StandardSchemaV1>(
  jsonString: string,
  schema: S,
): Result<StandardSchemaOutput<S>>;
export function parseAndValidate<T>(
  jsonString: string,
  guard: ((value: unknown) => value is T) | StandardSchemaV1<unknown, T>,
): Result<T> {
  const result = parseJson(jsonString);
  if (!result.ok) return result;
  const parsed = result.value;

  // Checked first: some schemas (arktype) are callable functions.
  if ('~standard' in guard) return fromStandardSchema(guard, parsed);
  if (guard(parsed)) {
    return R.success(parsed);
  }

  return R.failure(
    Err.validation(
      'Json.TypeValidationError',
      'Parsed object failed custom type guard validation.',
    ),
  );
}

/** Runs `JSON.parse`; a syntax error becomes a `Json.SyntaxError` failure. */
function parseJson(jsonString: string): Result<unknown> {
  try {
    return R.success<unknown>(JSON.parse(jsonString));
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'JSON syntax error';
    return R.failure(Err.validation('Json.SyntaxError', msg));
  }
}
