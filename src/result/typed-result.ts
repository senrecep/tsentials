import type { Eq } from '../eq/index.js';
import type { AppError } from '../errors/app-error.js';
import { Err } from '../errors/app-error.js';
import { type AbortOptions, rethrowIfAborted, throwIfAborted, withAbort } from './abort.js';
import { Result, type TraverseOptions } from './result.js';

/** The constraint on a TypedResult error: an object with a string `type` that tells the kinds apart. */
export type TypedError = { readonly type: string };

/**
 * A success with a value, or a failure with ONE typed error. The error union is discriminated by
 * its `type` string, so {@link TypedResult.match} can require a handler for every kind.
 * `AppError<K>` fits (`TypedResult<User, NotFoundError | ConflictError>`), and so does a plain
 * object such as `{ type: 'OutOfStock'; sku: string }`.
 */
export type TypedResult<T, E extends TypedError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

/**
 * The member of `E` whose `type` is `K`. When `E` has a wide `type` (a plain `AppError`), it is
 * `E & { type: K }`.
 */
export type ErrorOfType<E extends TypedError, K extends string> = [
  Extract<E, { readonly type: K }>,
] extends [never]
  ? E & { readonly type: K }
  : Extract<E, { readonly type: K }>;

/**
 * The handlers of {@link TypedResult.match}: `ok` and one handler per error `type`. The error
 * `type` values must be string literals; a wide `type: string` turns the handlers into an index
 * signature that `ok` cannot satisfy, so `match` does not compile. An error type named `ok`
 * clashes with the success handler in the same way.
 */
export type TypedResultHandlers<T, E extends TypedError, R> = {
  readonly ok: (value: T) => R;
} & { readonly [K in E['type']]: (error: ErrorOfType<E, K>) => R };

/** The JSON envelope written by {@link TypedResult.toJSON}. */
export interface TypedResultJson {
  readonly case: string;
  readonly value: unknown;
}

/**
 * The decoders of {@link TypedResult.fromJSON}: `Success` decodes the value, every other key
 * decodes the error of that case.
 */
export type TypedResultJsonCases<T, E extends TypedError> = {
  readonly Success: (value: unknown) => Result<T>;
} & { readonly [errorCase: string]: (value: unknown) => Result<T> | Result<E> };

/** The equality options of {@link TypedResult.equals}. */
export interface TypedResultEqualsOptions<T, E> {
  /** Compares two success values. Default: `===`. */
  readonly value?: Eq<T> | undefined;
  /** Compares two errors. Default: `Err.equals` when both look like an AppError, else `===`. */
  readonly error?: Eq<E> | undefined;
}

type ValuesOf<R extends readonly TypedResult<unknown, TypedError>[]> = {
  -readonly [K in keyof R]: R[K] extends TypedResult<infer V, TypedError> ? V : never;
};
type ErrorsOf<R extends readonly TypedResult<unknown, TypedError>[]> =
  R[number] extends TypedResult<unknown, infer E> ? E : never;

/** True when `K` is a union of two or more types. */
type IsUnion<K, All = K> = K extends unknown ? ([All] extends [K] ? false : true) : never;

/**
 * The error union left after {@link TypedResult.recover} handles kind `K`. A kind leaves only when
 * `K` is one literal: at run time `recover` compares one `type` value, so a union or a wide `K`
 * keeps every kind.
 */
export type RecoveredError<E extends TypedError, K extends string> = string extends K
  ? E
  : true extends IsUnion<K>
    ? E
    : Exclude<E, { readonly type: K }>;

/** True when `error` has the AppError shape: string `code`, `description` and `type`. */
const isAppError = (error: unknown): error is AppError =>
  typeof error === 'object' &&
  error !== null &&
  typeof (error as AppError).code === 'string' &&
  typeof (error as AppError).description === 'string' &&
  typeof (error as AppError).type === 'string';

const invalidJson = (description: string): Result<never> =>
  Result.failure(Err.validation('TypedResult.InvalidJson', description));

/**
 * Thrown by {@link TypedResult.unwrap} on a failure. `error` is the failure's error; the message
 * names its `type`.
 */
export class TypedResultUnwrapError extends Error {
  readonly error: unknown;
  constructor(error: TypedError) {
    super(`Cannot unwrap a failed TypedResult. Error type: ${error.type}`);
    this.name = 'TypedResultUnwrapError';
    this.error = error;
  }
}

/**
 * Functions for {@link TypedResult}. Each takes the result first and returns a new frozen result.
 * The collection functions (`combine`, `sequence`, `traverse`, `traverseAsync`) stop at the first
 * error, because a TypedResult carries one error. `Result.and` and `Result.traverse` collect them all.
 */
export const TypedResult = {
  // ─── CREATE AND INSPECT ───────────────────────────────────────────────────

  /** Returns a success holding `value`. */
  success<T, E extends TypedError = never>(value: T): TypedResult<T, E> {
    return Object.freeze({ ok: true, value }) as TypedResult<T, E>;
  },

  /** Returns a failure holding `error`. */
  failure<E extends TypedError, T = never>(error: E): TypedResult<T, E> {
    return Object.freeze({ ok: false, error }) as TypedResult<T, E>;
  },

  /** Returns true for a success and narrows `result`. */
  isSuccess<T, E extends TypedError>(
    result: TypedResult<T, E>,
  ): result is { readonly ok: true; readonly value: T } {
    return result.ok;
  },

  /** Returns true for a failure and narrows `result`. */
  isFailure<T, E extends TypedError>(
    result: TypedResult<T, E>,
  ): result is { readonly ok: false; readonly error: E } {
    return !result.ok;
  },

  /** Returns true when `result` is a failure whose error has the given `type`, and narrows it. */
  is<T, E extends TypedError, K extends E['type']>(
    result: TypedResult<T, E>,
    type: K,
  ): result is { readonly ok: false; readonly error: ErrorOfType<E, K> } {
    return !result.ok && result.error.type === type;
  },

  /** Returns the error when `result` is a failure of the given `type`, else `undefined`. */
  getError<T, E extends TypedError, K extends E['type']>(
    result: TypedResult<T, E>,
    type: K,
  ): ErrorOfType<E, K> | undefined {
    return !result.ok && result.error.type === type
      ? (result.error as ErrorOfType<E, K>)
      : undefined;
  },

  /**
   * Calls `handlers.ok` with the value, or the handler named by the error's `type`, and returns
   * what it returns. A missing handler is a compile error. At run time an error whose `type` has
   * no handler (for example after decoding JSON) throws a `TypeError`.
   *
   * @example
   * TypedResult.match(r, { ok: (user) => 200, NotFound: () => 404, Conflict: () => 409 });
   */
  match<T, E extends TypedError, R>(
    result: TypedResult<T, E>,
    handlers: TypedResultHandlers<T, E, R>,
  ): R {
    if (result.ok) return handlers.ok(result.value);
    const type = result.error.type;
    const byType = handlers as unknown as Record<string, (error: E) => R>;
    if (!Object.hasOwn(byType, type) || typeof byType[type] !== 'function') {
      throw new TypeError(`TypedResult.match has no handler for error type '${type}'.`);
    }
    return (byType[type] as (error: E) => R)(result.error);
  },

  // ─── PIPELINE ─────────────────────────────────────────────────────────────

  /** Maps the value of a success; a failure passes through. */
  map<T, E extends TypedError, U>(
    result: TypedResult<T, E>,
    fn: (value: T) => U,
  ): TypedResult<U, E> {
    return result.ok ? TypedResult.success(fn(result.value)) : result;
  },

  /** Chains a step that can fail with its own errors. The error union grows: `E | F`. */
  // biome-ignore lint/suspicious/noThenProperty: intentional bind on the TypedResult namespace, not a Promise
  then<T, E extends TypedError, U, F extends TypedError>(
    result: TypedResult<T, E>,
    fn: (value: T) => TypedResult<U, F>,
  ): TypedResult<U, E | F> {
    return result.ok ? fn(result.value) : result;
  },

  /**
   * Fails with `error` when `predicate` returns false for the value. `error` may be a function of
   * the value; it runs only when the guard fails.
   */
  ensure<T, E extends TypedError, F extends TypedError>(
    result: TypedResult<T, E>,
    predicate: (value: T) => boolean,
    error: F | ((value: T) => F),
  ): TypedResult<T, E | F> {
    if (!result.ok || predicate(result.value)) return result;
    return TypedResult.failure(typeof error === 'function' ? error(result.value) : error);
  },

  /** Maps the error of a failure; a success passes through. */
  mapError<T, E extends TypedError, F extends TypedError>(
    result: TypedResult<T, E>,
    fn: (error: E) => F,
  ): TypedResult<T, F> {
    return result.ok ? result : TypedResult.failure(fn(result.error));
  },

  /**
   * Handles one error kind: when the error has the given `type`, returns `fn(error)`. The handled
   * kind leaves the error union when `type` is one literal; a union or a wide `type` keeps every
   * kind (see {@link RecoveredError}). The errors of `fn` join the union.
   */
  recover<T, E extends TypedError, K extends E['type'], U, F extends TypedError = never>(
    result: TypedResult<T, E>,
    type: K,
    fn: (error: ErrorOfType<E, K>) => TypedResult<U, F>,
  ): TypedResult<T | U, RecoveredError<E, K> | F> {
    if (!result.ok && result.error.type === type) return fn(result.error as ErrorOfType<E, K>);
    return result as TypedResult<T, RecoveredError<E, K>>;
  },

  /** Calls `fn` with the value of a success and returns `result` unchanged. */
  tap<T, E extends TypedError>(
    result: TypedResult<T, E>,
    fn: (value: T) => void,
  ): TypedResult<T, E> {
    if (result.ok) fn(result.value);
    return result;
  },

  /** Calls `fn` with the error of a failure and returns `result` unchanged. */
  tapError<T, E extends TypedError>(
    result: TypedResult<T, E>,
    fn: (error: E) => void,
  ): TypedResult<T, E> {
    if (!result.ok) fn(result.error);
    return result;
  },

  /**
   * Runs `fn`. A thrown value that passes `isError` becomes the failure (through `toError` when
   * given); any other thrown value is rethrown.
   *
   * @example
   * TypedResult.try(() => reserve(sku), (e): e is OutOfStock => e instanceof OutOfStock,
   *   (e) => ({ type: 'OutOfStock', sku: e.sku }));
   */
  try: tryTyped,

  /**
   * Async {@link TypedResult.try}. `fn` gets the signal. A rejection that passes `isError` becomes
   * the failure (through `toError` when given); any other rejection rejects the call.
   *
   * With `{ signal }`, the caller's abort rejects with `signal.reason`, even when `isError`
   * would accept it. An abort-like error while the signal is not aborted goes through `isError`.
   *
   * @example
   * await TypedResult.tryAsync((signal) => reserve(sku, signal),
   *   (e): e is OutOfStock => e instanceof OutOfStock, (e) => ({ type: 'OutOfStock', sku: e.sku }),
   *   { signal });
   */
  tryAsync: tryTypedAsync,

  // ─── EXTRACT ──────────────────────────────────────────────────────────────

  /** Returns the value of a success, else `fallback`. */
  unwrapOr<T, E extends TypedError, U = T>(result: TypedResult<T, E>, fallback: U): T | U {
    return result.ok ? result.value : fallback;
  },

  /** Returns the value of a success; throws {@link TypedResultUnwrapError} on a failure. */
  unwrap<T, E extends TypedError>(result: TypedResult<T, E>): T {
    if (result.ok) return result.value;
    throw new TypedResultUnwrapError(result.error);
  },

  // ─── COMBINE (stop at the first error) ────────────────────────────────────

  /** Returns a tuple of the values, or the first failure in argument order. */
  combine<R extends readonly TypedResult<unknown, TypedError>[]>(
    ...results: R
  ): TypedResult<ValuesOf<R>, ErrorsOf<R>> {
    return TypedResult.sequence(results) as TypedResult<ValuesOf<R>, ErrorsOf<R>>;
  },

  /**
   * Returns all values in order, or the first failure. Later results are not read.
   * `TypedResult.sequence` takes results; `Result.sequenceAsync` takes promises.
   */
  sequence<T, E extends TypedError>(
    results: ReadonlyArray<TypedResult<T, E>>,
  ): TypedResult<T[], E> {
    const values: T[] = [];
    for (const r of results) {
      if (!r.ok) return r;
      values.push(r.value);
    }
    return TypedResult.success(values);
  },

  /**
   * Maps each item with `fn(item, index)` and returns the values in order. Stops at the first
   * failure. `traverseAsync` passes `(item, signal)` instead.
   */
  traverse<A, T, E extends TypedError>(
    items: readonly A[],
    fn: (item: A, index: number) => TypedResult<T, E>,
  ): TypedResult<T[], E> {
    const values: T[] = [];
    for (const [i, item] of items.entries()) {
      const r = fn(item, i);
      if (!r.ok) return r;
      values.push(r.value);
    }
    return TypedResult.success(values);
  },

  /** Splits results into the success values and the errors, both in input order. Never fails. */
  partition<T, E extends TypedError>(
    results: ReadonlyArray<TypedResult<T, E>>,
  ): { values: T[]; errors: E[] } {
    const values: T[] = [];
    const errors: E[] = [];
    for (const r of results) {
      if (r.ok) values.push(r.value);
      else errors.push(r.error);
    }
    return { values, errors };
  },

  // ─── ASYNC ────────────────────────────────────────────────────────────────

  /** Async {@link TypedResult.then}. */
  async thenAsync<T, E extends TypedError, U, F extends TypedError>(
    result: TypedResult<T, E>,
    fn: (value: T) => PromiseLike<TypedResult<U, F>>,
  ): Promise<TypedResult<U, E | F>> {
    return result.ok ? fn(result.value) : result;
  },

  /** Async {@link TypedResult.map}. */
  async mapAsync<T, E extends TypedError, U>(
    result: TypedResult<T, E>,
    fn: (value: T) => PromiseLike<U>,
  ): Promise<TypedResult<U, E>> {
    return result.ok ? TypedResult.success(await fn(result.value)) : result;
  },

  /**
   * Async {@link TypedResult.traverse}: the values in item order, or the first failure.
   *
   * - Default: one item at a time. `concurrency`: at most N items in flight (integer ≥ 1 or
   *   `Infinity`, else `RangeError`).
   * - After a failure, or a throw, no new item starts; items already running settle first. The
   *   answer is the failure of the earliest item that failed.
   * - `signal` is checked before each item starts (rejects with `signal.reason`) and passed to `fn`.
   * - A throw from `fn` rejects the call with that error.
   */
  async traverseAsync<A, T, E extends TypedError>(
    items: readonly A[],
    fn: (item: A, signal?: AbortSignal) => PromiseLike<TypedResult<T, E>>,
    options?: TraverseOptions,
  ): Promise<TypedResult<T[], E>> {
    const signal = options?.signal;
    const concurrency = options?.concurrency ?? 1;
    if (
      !(
        concurrency === Number.POSITIVE_INFINITY ||
        (Number.isInteger(concurrency) && concurrency >= 1)
      )
    ) {
      throw new RangeError(
        `concurrency must be a positive integer or Infinity, got ${concurrency}`,
      );
    }
    const results: TypedResult<T, E>[] = [];
    let next = 0;
    let stop = false;
    let thrown = false;
    let firstThrow: unknown;
    const worker = async (): Promise<void> => {
      while (!stop && next < items.length) {
        const index = next++;
        try {
          throwIfAborted(signal);
          const r = await fn(items[index] as A, signal);
          results[index] = r;
          if (!r.ok) stop = true;
        } catch (e) {
          if (!thrown) {
            thrown = true;
            firstThrow = e;
          }
          stop = true;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
    if (thrown) throw firstThrow;
    // Started items form a prefix and all settled, so the first failure in order is deterministic.
    return TypedResult.sequence(results);
  },

  // ─── CONVERT ──────────────────────────────────────────────────────────────

  /**
   * Converts to a `Result<T>`. An AppError error is kept as is, so nothing is lost. Any other
   * error needs `toAppError`; without it a non-AppError error throws a `TypeError`.
   */
  toResult,

  /**
   * Writes the JSON envelope `{ case, value }`. A success is `{ case: 'Success', value }`. A
   * failure's case is `caseOf(error)`, default `` `${error.type}Error` ``; its value is the error,
   * through `Err.toJSON` when it looks like an AppError.
   * `JSON.stringify` drops an `undefined` value, so `success(undefined)` does not read back.
   */
  toJSON<T, E extends TypedError>(
    result: TypedResult<T, E>,
    caseOf: (error: E) => string = (error) => `${error.type}Error`,
  ): TypedResultJson {
    if (result.ok) return { case: 'Success', value: result.value };
    const error = result.error;
    return { case: caseOf(error), value: isAppError(error) ? Err.toJSON(error) : error };
  },

  /**
   * Reads the envelope written by {@link TypedResult.toJSON}. `cases.Success` decodes the value;
   * the decoder named by `case` decodes the error. A decoder failure is returned as is. A decoded
   * error that is not an object with a string `type` is `TypedResult.InvalidJson`.
   * Not an object with exactly the keys `case` (a string) and `value`: Validation failure
   * `TypedResult.InvalidJson`. A case with no decoder: `TypedResult.UnknownCase`.
   * Pass `T` and `E` explicitly; they are not inferred from the decoders.
   */
  fromJSON<T, E extends TypedError>(
    json: unknown,
    cases: TypedResultJsonCases<T, E>,
  ): Result<TypedResult<T, E>> {
    if (typeof json !== 'object' || json === null || Array.isArray(json)) {
      return invalidJson('The TypedResult JSON must be an object.');
    }
    const keys = Object.keys(json);
    if (keys.length !== 2 || !Object.hasOwn(json, 'case') || !Object.hasOwn(json, 'value')) {
      return invalidJson('The TypedResult JSON must have exactly the keys case and value.');
    }
    const { case: name, value } = json as { case: unknown; value: unknown };
    if (typeof name !== 'string') return invalidJson('The TypedResult case must be a string.');
    if (!Object.hasOwn(cases, name) || typeof cases[name] !== 'function') {
      return Result.failure(
        Err.validation('TypedResult.UnknownCase', `The TypedResult case '${name}' is not known.`),
      );
    }
    const decoded = (cases[name] as (value: unknown) => Result<unknown>)(value);
    if (!decoded.ok) return decoded;
    if (name === 'Success') return Result.success(TypedResult.success<T, E>(decoded.value as T));
    const error = decoded.value as { type?: unknown } | null;
    if (typeof error !== 'object' || error === null || typeof error.type !== 'string') {
      return invalidJson(`The decoder of case '${name}' must return an object with a string type.`);
    }
    return Result.success(TypedResult.failure<E, T>(error as E));
  },

  /**
   * Compares two results. Two successes compare values with `options.value` (default `===`); two
   * failures compare errors with `options.error`, default `Err.equals` when both look like an
   * AppError, else `===`. A success never equals a failure.
   */
  equals<T, E extends TypedError>(
    a: TypedResult<T, E>,
    b: TypedResult<T, E>,
    options: TypedResultEqualsOptions<T, E> = {},
  ): boolean {
    if (a.ok && b.ok)
      return options.value ? options.value.equals(a.value, b.value) : a.value === b.value;
    if (a.ok || b.ok) return false;
    if (options.error) return options.error.equals(a.error, b.error);
    return isAppError(a.error) && isAppError(b.error)
      ? Err.equals(a.error, b.error)
      : a.error === b.error;
  },
} as const;

function tryTyped<T, E extends TypedError>(
  fn: () => T,
  isError: (error: unknown) => error is E,
): TypedResult<T, E>;
function tryTyped<T, X, E extends TypedError>(
  fn: () => T,
  isError: (error: unknown) => error is X,
  toError: (error: X) => E,
): TypedResult<T, E>;
function tryTyped<T>(
  fn: () => T,
  isError: (error: unknown) => boolean,
  toError?: (error: unknown) => TypedError,
): TypedResult<T, TypedError> {
  try {
    return TypedResult.success(fn());
  } catch (e) {
    if (!isError(e)) throw e;
    return TypedResult.failure(toError ? toError(e) : (e as TypedError));
  }
}

function tryTypedAsync<T, E extends TypedError>(
  fn: (signal?: AbortSignal) => PromiseLike<T>,
  isError: (error: unknown) => error is E,
  options?: AbortOptions,
): Promise<TypedResult<T, E>>;
function tryTypedAsync<T, X, E extends TypedError>(
  fn: (signal?: AbortSignal) => PromiseLike<T>,
  isError: (error: unknown) => error is X,
  toError: (error: X) => E,
  options?: AbortOptions,
): Promise<TypedResult<T, E>>;
async function tryTypedAsync<T>(
  fn: (signal?: AbortSignal) => PromiseLike<T>,
  isError: (error: unknown) => boolean,
  toErrorOrOptions?: ((error: unknown) => TypedError) | AbortOptions,
  options?: AbortOptions,
): Promise<TypedResult<T, TypedError>> {
  const toError = typeof toErrorOrOptions === 'function' ? toErrorOrOptions : undefined;
  const signal = (typeof toErrorOrOptions === 'object' ? toErrorOrOptions : options)?.signal;
  try {
    return TypedResult.success(await withAbort(fn(signal), signal));
  } catch (e) {
    rethrowIfAborted(e, signal);
    if (!isError(e)) throw e;
    return TypedResult.failure(toError ? toError(e) : (e as TypedError));
  }
}

/**
 * Converts to a `Result<T>`. An AppError error is kept as is, so nothing is lost. Any other error
 * needs `toAppError`. Without it, a non-AppError error throws a `TypeError`.
 */
function toResult<T, E extends AppError>(result: TypedResult<T, E>): Result<T>;
function toResult<T, E extends TypedError>(
  result: TypedResult<T, E>,
  toAppError: (error: E) => AppError,
): Result<T>;
function toResult<T, E extends TypedError>(
  result: TypedResult<T, E>,
  toAppError?: (error: E) => AppError,
): Result<T> {
  if (result.ok) return Result.success(result.value);
  if (toAppError) return Result.failure(toAppError(result.error));
  if (isAppError(result.error)) return Result.failure(result.error);
  throw new TypeError(
    `TypedResult.toResult needs toAppError for the error type '${result.error.type}'.`,
  );
}
