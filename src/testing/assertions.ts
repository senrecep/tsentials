import type { AppError } from '../errors/app-error.js';
import { ErrorType } from '../errors/error-type.js';
import { problemDetailsToErrors } from '../http/status-mapper.js';
import type { JsonObject } from '../json/json-types.js';
import type { Maybe } from '../maybe/maybe.js';
import type { Result } from '../result/result.js';
import type { ErrorOfType, TypedError, TypedResult } from '../result/typed-result.js';

/** Thrown by the `expect…` helpers when an assertion fails. Any test runner reports it as a failure. */
export class ResultAssertionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ResultAssertionError';
  }
}

/** What {@link expectError} looks for: a code or `ErrorType` name, or a predicate. */
export type ErrorMatch = string | ErrorType | ((error: AppError) => boolean);

/** Options of {@link expectProblem}. */
export interface ExpectProblemOptions {
  /** The expected response status. */
  readonly status?: number | undefined;
  /** An error code the problem body must carry. */
  readonly code?: string | undefined;
}

/** Formats errors one per line as `[i] <Type> <code>: <description>`. */
export function formatErrors(errors: readonly AppError[]): string {
  return errors.map((e, i) => `[${i}] ${e.type} ${e.code}: ${e.description}`).join('\n');
}

const show = (value: unknown): string => {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
};

const fail = (message: string): never => {
  throw new ResultAssertionError(message);
};

/**
 * Returns the value of a success; throws {@link ResultAssertionError} listing the errors of a
 * failure. Accepts a `Result` or a `TypedResult`.
 */
export function expectSuccess<T>(result: Result<T>): T;
export function expectSuccess<T, E extends TypedError>(result: TypedResult<T, E>): T;
export function expectSuccess<T>(result: Result<T> | TypedResult<T, TypedError>): T {
  if (result.ok) return result.value;
  return fail(
    'errors' in result
      ? `Expected a success, got a failure:\n${formatErrors(result.errors)}`
      : `Expected a success, got a failure: ${show(result.error)}`,
  );
}

/**
 * Returns the error of a `TypedResult` failure when its `type` is `type`, narrowed to that member
 * of the error union. Throws {@link ResultAssertionError} on a success or on another error type.
 */
export function expectFailureOf<T, E extends TypedError, K extends E['type']>(
  result: TypedResult<T, E>,
  type: K,
): ErrorOfType<E, K> {
  if (result.ok) return fail(`Expected a '${type}' failure, got a success: ${show(result.value)}`);
  if (result.error.type !== type) {
    return fail(`Expected a '${type}' failure, got: ${show(result.error)}`);
  }
  return result.error as ErrorOfType<E, K>;
}

/**
 * Returns the errors of a `Result` failure, or the one error of a `TypedResult` failure. Throws
 * {@link ResultAssertionError} on a success.
 */
// Result first so an `any` argument keeps the 5.1 type; Result last again for point-free `map`.
export function expectFailure<T>(result: Result<T>): readonly AppError[];
export function expectFailure<T, E extends TypedError>(result: TypedResult<T, E>): E;
export function expectFailure<T>(result: Result<T>): readonly AppError[];
export function expectFailure<T>(
  result: Result<T> | TypedResult<T, TypedError>,
): readonly AppError[] | TypedError {
  if (result.ok) return fail(`Expected a failure, got a success: ${show(result.value)}`);
  return 'errors' in result ? result.errors : result.error;
}

const ERROR_TYPES = new Set<string>(Object.values(ErrorType));

const matches = (match: ErrorMatch, error: AppError): boolean =>
  typeof match === 'function'
    ? match(error)
    : error.code === match || (ERROR_TYPES.has(match) && error.type === match);

/**
 * Returns the first error of a failure that matches. A string matches the error code; an
 * `ErrorType` name also matches the error type. Throws {@link ResultAssertionError} on a success
 * or when no error matches.
 */
export function expectError<T>(result: Result<T>, match: ErrorMatch): AppError {
  const errors = expectFailure(result);
  const found = errors.find((e) => matches(match, e));
  if (found !== undefined) return found;
  const wanted = typeof match === 'function' ? 'the predicate' : `'${match}'`;
  return fail(`Expected an error matching ${wanted}, got:\n${formatErrors(errors)}`);
}

/** Returns the value of a Some; throws {@link ResultAssertionError} on a None. */
export function expectSome<T>(maybe: Maybe<T>): T {
  return maybe.hasValue ? maybe.value : fail('Expected a Some, got a None');
}

/** Throws {@link ResultAssertionError} when the Maybe is a Some. */
export function expectNone<T>(maybe: Maybe<T>): void {
  if (maybe.hasValue) fail(`Expected a None, got a Some: ${show(maybe.value)}`);
}

async function readProblem(response: Response): Promise<JsonObject> {
  if (response.status < 400) fail(`Expected an error status, got ${response.status}`);
  if (response.bodyUsed) fail('Expected an unread response body');
  let body: unknown;
  try {
    body = await response.clone().json();
  } catch {
    return fail(`Expected a JSON problem body, got: ${await response.clone().text()}`);
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return fail(`Expected a JSON object problem body, got: ${show(body)}`);
  }
  return body as JsonObject;
}

/**
 * Checks that a response is a problem (status 400 or higher, JSON object body) and returns the
 * body. `status` must equal the response status; `code` must be the code of one of the errors read
 * by `problemDetailsToErrors`. Reads a clone, so the response body stays unread.
 */
export async function expectProblem(
  response: Response,
  options: ExpectProblemOptions = {},
): Promise<JsonObject> {
  const body = await readProblem(response);
  const { status, code } = options;
  if (status !== undefined && response.status !== status) {
    fail(`Expected status ${status}, got ${response.status}: ${show(body)}`);
  }
  if (code !== undefined) {
    const errors = problemDetailsToErrors(response.status, body);
    if (!errors.some((e) => e.code === code)) {
      fail(`Expected error code '${code}', got:\n${formatErrors(errors)}`);
    }
  }
  return body;
}

/**
 * Checks that a response is a problem whose body lists `Validation` errors in `errors` or
 * `errorCodes`, and returns the body. Each key must be the code of a `Validation` error or the path
 * in front of it: `'name'` matches the codes `'name'` and `'name.NotEmpty'`.
 */
export async function expectValidationProblem(
  response: Response,
  ...keys: string[]
): Promise<JsonObject> {
  const body = await readProblem(response);
  const errors = problemDetailsToErrors(response.status, body);
  // Without these fields problemDetailsToErrors invents an error from the status alone.
  const fromBody = 'errors' in body || 'errorCodes' in body;
  const codes = fromBody
    ? errors.filter((e) => e.type === ErrorType.Validation).map((e) => e.code)
    : [];
  if (codes.length === 0) fail(`Expected validation errors, got:\n${formatErrors(errors)}`);
  const missing = keys.filter((k) => !codes.some((c) => c === k || c.startsWith(`${k}.`)));
  if (missing.length > 0) {
    fail(`Expected validation errors for ${missing.join(', ')}, got:\n${formatErrors(errors)}`);
  }
  return body;
}
