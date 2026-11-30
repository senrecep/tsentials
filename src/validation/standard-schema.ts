import type { AppError } from '../errors/app-error.js';
import { Err } from '../errors/app-error.js';
import type { AbortOptions } from '../result/abort.js';
import { isThenable, observe, throwIfAborted, withAbort } from '../result/abort.js';
import { Result } from '../result/result.js';

/**
 * The Standard Schema interface (https://standardschema.dev), copied here so tsentials
 * has no dependency. zod, valibot, arktype and effect Schema implement it.
 */
export interface StandardSchemaV1<Input = unknown, Output = Input> {
  readonly '~standard': StandardSchemaV1Props<Input, Output>;
}

/** The `~standard` property of a {@link StandardSchemaV1}. */
export interface StandardSchemaV1Props<Input = unknown, Output = Input> {
  readonly version: 1;
  readonly vendor: string;
  readonly validate: (
    value: unknown,
  ) => StandardSchemaV1Result<Output> | Promise<StandardSchemaV1Result<Output>>;
  readonly types?: StandardSchemaV1Types<Input, Output> | undefined;
}

/** What `validate` returns: a value, or a list of issues. */
export type StandardSchemaV1Result<Output> =
  | { readonly value: Output; readonly issues?: undefined }
  | { readonly issues: ReadonlyArray<StandardSchemaV1Issue> };

/** One validation problem. */
export interface StandardSchemaV1Issue {
  readonly message: string;
  readonly path?: ReadonlyArray<PropertyKey | StandardSchemaV1PathSegment> | undefined;
}

/** A path segment in object form. */
export interface StandardSchemaV1PathSegment {
  readonly key: PropertyKey;
}

/** Input and output types of a schema, for inference only. */
export interface StandardSchemaV1Types<Input = unknown, Output = Input> {
  readonly input: Input;
  readonly output: Output;
}

/** Output type of a Standard Schema. */
export type StandardSchemaOutput<S extends StandardSchemaV1> = NonNullable<
  S['~standard']['types']
>['output'];

/** Joins an issue path the way Validator does: `a.b`, `items[0].sku`. */
function pathOf(path: StandardSchemaV1Issue['path']): string {
  let out = '';
  for (const segment of path ?? []) {
    const key = typeof segment === 'object' ? segment.key : segment;
    out += typeof key === 'number' ? `[${key}]` : out === '' ? String(key) : `.${String(key)}`;
  }
  return out;
}

/**
 * Maps Standard Schema issues to validation errors: code `<path>.Invalid` (`Invalid` when the
 * path is empty), description = the issue message. An empty issue list gives one `Invalid` error.
 * Internal: shared by validation, json and enums.
 */
export function standardIssuesToErrors(issues: ReadonlyArray<StandardSchemaV1Issue>): AppError[] {
  if (issues.length === 0) return [Err.validation('Invalid', 'Validation failed.')];
  return issues.map((issue) => {
    const path = pathOf(issue.path);
    return Err.validation(path === '' ? 'Invalid' : `${path}.Invalid`, issue.message);
  });
}

function toResult<T>(outcome: StandardSchemaV1Result<T>): Result<T> {
  return outcome.issues
    ? Result.failureFrom<T>(standardIssuesToErrors(outcome.issues))
    : Result.success(outcome.value);
}

/**
 * Validates `value` with a Standard Schema (zod, valibot, arktype, ...) and returns a Result.
 * Each issue becomes `Err.validation('<path>.Invalid', message)`. Throws a TypeError when the
 * schema validates asynchronously: use {@link fromStandardSchemaAsync}.
 */
export function fromStandardSchema<S extends StandardSchemaV1>(
  schema: S,
  value: unknown,
): Result<StandardSchemaOutput<S>> {
  const outcome = schema['~standard'].validate(value);
  if (isThenable(outcome)) {
    observe(outcome);
    throw new TypeError('schema validated asynchronously; use fromStandardSchemaAsync() instead.');
  }
  return toResult(outcome as StandardSchemaV1Result<StandardSchemaOutput<S>>);
}

/**
 * Async {@link fromStandardSchema}: accepts sync and async schemas. A caller abort rejects
 * with `signal.reason`; an exception thrown by the schema rejects too.
 */
export async function fromStandardSchemaAsync<S extends StandardSchemaV1>(
  schema: S,
  value: unknown,
  options?: AbortOptions,
): Promise<Result<StandardSchemaOutput<S>>> {
  const signal = options?.signal;
  throwIfAborted(signal);
  const outcome = await withAbort(Promise.resolve(schema['~standard'].validate(value)), signal);
  return toResult(outcome as StandardSchemaV1Result<StandardSchemaOutput<S>>);
}
