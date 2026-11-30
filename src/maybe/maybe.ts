import type { Eq } from '../eq/index.js';
import type { AppError } from '../errors/app-error.js';
import { Err } from '../errors/app-error.js';
import { type AbortOptions, isAbortError, rethrowIfAborted, withAbort } from '../result/abort.js';
import { Result, type VoidResult } from '../result/result.js';

/**
 * Maybe<T> represents an optional value: either Some(value) or None.
 *
 * Design note: While TypeScript's `T | undefined` covers many use cases,
 * an explicit Maybe<T> type provides:
 * - Explicit intent (vs accidental undefined)
 * - Composable map/bind/match pipeline
 * - Bridge to Result<T> for error-path handling
 *
 * Uses a discriminated union for zero-cost type narrowing.
 *
 * A Some never holds `null` or `undefined`: every factory and transformation that would
 * produce one (`some`, `map`, `bind`, ...) yields None instead, so `value` is typed
 * `NonNullable<T>`.
 */
export type Maybe<T> =
  | { readonly hasValue: true; readonly value: NonNullable<T> }
  | { readonly hasValue: false };

/**
 * Factory and utility namespace for Maybe<T> operations.
 *
 * @example
 * const user = Maybe.from(getUserById(42));
 * const name = Maybe.map(user, u => u.name);
 * const result = Maybe.match(name, n => `Hello ${n}`, () => 'Hello, stranger');
 */
export const Maybe = {
  /**
   * Creates a Maybe with a value (Some). `null` and `undefined` become None, so a Some
   * always carries a real value.
   *
   * @example
   * Maybe.some(1)     // Some(1)
   * Maybe.some(null)  // None
   */
  some<T>(value: T): Maybe<T> {
    if (value == null) return Maybe.none<T>();
    return Object.freeze({ hasValue: true, value }) as Maybe<T>;
  },

  /**
   * Creates an empty Maybe (None).
   */
  none<T>(): Maybe<T> {
    return Object.freeze({ hasValue: false }) as Maybe<T>;
  },

  /**
   * Creates a Maybe from a nullable value.
   * Null and undefined both become None.
   */
  from<T>(value: T | null | undefined): Maybe<T> {
    return value != null ? Maybe.some(value) : Maybe.none<T>();
  },

  /**
   * Creates a Maybe from a factory function, catching thrown errors as None.
   */
  fromTry<T>(fn: () => T | null | undefined): Maybe<T> {
    try {
      return Maybe.from(fn());
    } catch (e) {
      // An abort is never swallowed; it propagates to the caller.
      if (isAbortError(e)) throw e;
      return Maybe.none<T>();
    }
  },

  /**
   * Async version of Maybe.fromTry: awaits `fn` and turns null/undefined or a rejection into None.
   *
   * With `{ signal }`: `fn` receives the signal, and when the caller's signal is aborted the
   * abort PROPAGATES (the promise rejects with it) instead of becoming None, even if `fn`
   * ignores the signal. Any other error, including an abort-like error while the caller's
   * signal is not aborted, becomes None (same rule as `Result.tryAsync`).
   *
   * @example
   * const user = await Maybe.fromTryAsync((signal) => repo.find(id, { signal }), { signal });
   */
  async fromTryAsync<T>(
    fn: (signal?: AbortSignal) => PromiseLike<T | null | undefined>,
    options?: AbortOptions,
  ): Promise<Maybe<T>> {
    const signal = options?.signal;
    try {
      return Maybe.from(await withAbort(fn(signal), signal));
    } catch (e) {
      rethrowIfAborted(e, signal);
      return Maybe.none<T>();
    }
  },

  /**
   * Returns true if the Maybe has a value.
   * Type guard that narrows to `{ hasValue: true; value: NonNullable<T> }`.
   */
  isSome<T>(maybe: Maybe<T>): maybe is { hasValue: true; value: NonNullable<T> } {
    return maybe.hasValue;
  },

  /**
   * Returns true if the Maybe has no value.
   */
  isNone<T>(maybe: Maybe<T>): maybe is { hasValue: false } {
    return !maybe.hasValue;
  },

  /**
   * Transforms the value inside a Maybe if it has one. A `null`/`undefined` result is None.
   */
  map<T, U>(maybe: Maybe<T>, fn: (value: T) => U): Maybe<U> {
    return maybe.hasValue ? Maybe.some(fn(maybe.value)) : Maybe.none<U>();
  },

  /**
   * Chains a Maybe-returning function (monadic bind / flatMap). A hand-built Some holding
   * `null`/`undefined` is returned as None.
   */
  bind<T, U>(maybe: Maybe<T>, fn: (value: T) => Maybe<U>): Maybe<U> {
    return maybe.hasValue ? normalize(fn(maybe.value)) : Maybe.none<U>();
  },

  /**
   * Executes a function for its side effect if the Maybe has a value.
   */
  tap<T>(maybe: Maybe<T>, fn: (value: T) => void): Maybe<T> {
    if (maybe.hasValue) fn(maybe.value);
    return maybe;
  },

  /**
   * Exhaustive pattern match over a Maybe.
   */
  match<T, U>(maybe: Maybe<T>, onSome: (value: T) => U, onNone: () => U): U {
    return maybe.hasValue ? onSome(maybe.value) : onNone();
  },

  /**
   * Returns the value or a fallback if None.
   */
  getOrDefault<T>(maybe: Maybe<T>, defaultValue: T): T {
    return maybe.hasValue ? maybe.value : defaultValue;
  },

  /**
   * Returns the value or throws if None. `error` is the message of a plain `Error`, or a
   * factory whose error is thrown (called only when the Maybe is None).
   *
   * @example
   * Maybe.getOrThrow(maybe, 'No user');
   * Maybe.getOrThrow(maybe, () => new RangeError('No user'));
   */
  getOrThrow<T>(maybe: Maybe<T>, error: string | (() => Error) = 'Maybe has no value.'): T {
    if (!maybe.hasValue) throw typeof error === 'function' ? error() : new Error(error);
    return maybe.value;
  },

  /**
   * Returns the value or undefined (native TypeScript idiom).
   */
  getOrUndefined<T>(maybe: Maybe<T>): T | undefined {
    return maybe.hasValue ? maybe.value : undefined;
  },

  /**
   * Filters a Maybe based on a predicate: becomes None if predicate fails.
   */
  filter<T>(maybe: Maybe<T>, predicate: (value: T) => boolean): Maybe<T> {
    if (!maybe.hasValue) return maybe;
    return predicate(maybe.value) ? maybe : Maybe.none<T>();
  },

  /**
   * Returns the value, or calls the factory function if None.
   * Lazy alternative to getOrDefault: factory is only invoked when needed.
   */
  getOrElse<T>(maybe: Maybe<T>, fn: () => T): T {
    return maybe.hasValue ? maybe.value : fn();
  },

  /**
   * Deconstructs a Maybe into a tuple [hasValue, value | undefined].
   */
  deconstruct<T>(
    maybe: Maybe<T>,
  ): [hasValue: true, value: T] | [hasValue: false, value: undefined] {
    return maybe.hasValue ? [true, maybe.value] : [false, undefined];
  },

  /**
   * Converts a Maybe into an array.
   * Some → [value], None → []
   */
  toArray<T>(maybe: Maybe<T>): T[] {
    return maybe.hasValue ? [maybe.value] : [];
  },

  // ─── ASYNC PIPELINE ──────────────────────────────────────────────────────────

  /**
   * Async version of Maybe.map. A `null`/`undefined` result is None.
   */
  async mapAsync<T, U>(maybe: Maybe<T>, fn: (value: T) => PromiseLike<U>): Promise<Maybe<U>> {
    return maybe.hasValue ? Maybe.some(await fn(maybe.value)) : Maybe.none<U>();
  },

  /**
   * Async version of Maybe.bind.
   */
  async bindAsync<T, U>(
    maybe: Maybe<T>,
    fn: (value: T) => PromiseLike<Maybe<U>>,
  ): Promise<Maybe<U>> {
    return maybe.hasValue ? normalize(await fn(maybe.value)) : Maybe.none<U>();
  },

  /**
   * Async version of Maybe.tap.
   * Runs an async side effect without altering the Maybe.
   */
  async tapAsync<T>(maybe: Maybe<T>, fn: (value: T) => PromiseLike<void>): Promise<Maybe<T>> {
    if (maybe.hasValue) await fn(maybe.value);
    return maybe;
  },

  /**
   * Runs an async side effect when the Maybe is None, without altering it.
   */
  async tapNoneAsync<T>(maybe: Maybe<T>, fn: () => PromiseLike<void>): Promise<Maybe<T>> {
    if (!maybe.hasValue) await fn();
    return maybe;
  },

  /**
   * Async version of Maybe.match.
   */
  async matchAsync<T, U>(
    maybe: Maybe<T>,
    onSome: (value: T) => PromiseLike<U>,
    onNone: () => PromiseLike<U>,
  ): Promise<U> {
    return maybe.hasValue ? onSome(maybe.value) : onNone();
  },

  /**
   * Async version of Maybe.filter.
   * Becomes None if the async predicate returns false.
   */
  async filterAsync<T>(
    maybe: Maybe<T>,
    predicate: (value: T) => PromiseLike<boolean>,
  ): Promise<Maybe<T>> {
    if (!maybe.hasValue) return maybe;
    return (await predicate(maybe.value)) ? maybe : Maybe.none<T>();
  },

  // ─── FALLBACK / CONDITIONAL ──────────────────────────────────────────────────

  /**
   * Returns the Maybe if it has a value, otherwise returns the fallback Maybe.
   */
  or<T>(maybe: Maybe<T>, fallback: Maybe<T>): Maybe<T> {
    return maybe.hasValue ? maybe : fallback;
  },

  /**
   * Returns the Maybe if it has a value, otherwise calls the factory and returns its result.
   * Factory is only invoked when needed (lazy).
   */
  orElse<T>(maybe: Maybe<T>, fn: () => Maybe<T>): Maybe<T> {
    return maybe.hasValue ? maybe : fn();
  },

  /**
   * Async version of Maybe.orElse.
   * Factory is only invoked when the Maybe is None.
   */
  async orAsync<T>(maybe: Maybe<T>, fn: () => PromiseLike<Maybe<T>>): Promise<Maybe<T>> {
    return maybe.hasValue ? maybe : fn();
  },

  // ─── EQUALITY ───────────────────────────────────────────────────

  /**
   * Compares two Maybes: None equals None, Some(a) equals Some(b) when `eq.equals(a, b)`
   * (default: strict `===`), Some never equals None.
   *
   * @example
   * Maybe.equals(Maybe.some(1), Maybe.some(1))                  // true
   * Maybe.equals(Maybe.some(u1), Maybe.some(u2), eqUserById)    // custom Eq
   */
  equals<T>(first: Maybe<T>, second: Maybe<T>, eq?: Eq<T>): boolean {
    if (!first.hasValue || !second.hasValue) return first.hasValue === second.hasValue;
    return eq ? eq.equals(first.value, second.value) : first.value === second.value;
  },

  // ─── RESULT BRIDGE ───────────────────────────────────────────────────────────

  /**
   * Converts a Maybe into a Result: Some(v) → success(v), None → failure(error).
   * Default error: `NotFound` `Maybe.Result`: "The 'Maybe' has no value.".
   * `maybeToResult` (from `tsentials/result`) is a deprecated alias of this function.
   */
  toResult<T>(maybe: Maybe<T>, error?: AppError): Result<T> {
    return maybe.hasValue
      ? Result.success(maybe.value)
      : Result.failure<T>(error ?? noValueError());
  },

  /**
   * Converts a Maybe into a void Result: Some → ok, None → failure(error).
   * Default error is the same as {@link Maybe.toResult}.
   */
  toUnitResult<T>(maybe: Maybe<T>, error?: AppError): VoidResult {
    return maybe.hasValue ? Result.ok() : Result.failure(error ?? noValueError());
  },

  // ─── COLLECTIONS ─────────────────────────────────────────────────────────────

  /**
   * All-or-nothing: Some(values[]) when every Maybe has a value, otherwise None
   * (stops at the first None).
   */
  sequence<T>(maybes: Iterable<Maybe<T>>): Maybe<T[]> {
    const values: T[] = [];
    for (const m of maybes) {
      if (!m.hasValue) return Maybe.none<T[]>();
      values.push(m.value);
    }
    return Maybe.some(values);
  },

  /**
   * Maps each item with `fn` and sequences the results. `fn` is not called
   * after the first None.
   */
  traverse<A, B>(items: Iterable<A>, fn: (item: A) => Maybe<B>): Maybe<B[]> {
    const values: B[] = [];
    for (const item of items) {
      const m = fn(item);
      if (!m.hasValue) return Maybe.none<B[]>();
      values.push(m.value);
    }
    return Maybe.some(values);
  },

  /**
   * Splits Maybes into the present values (in order) and the number of Nones.
   */
  partition<T>(maybes: Iterable<Maybe<T>>): { values: T[]; noneCount: number } {
    const values: T[] = [];
    let noneCount = 0;
    for (const m of maybes) {
      if (m.hasValue) values.push(m.value);
      else noneCount++;
    }
    return { values, noneCount };
  },
} as const;

/** Turns a hand-built Some holding `null`/`undefined` into None. */
function normalize<T>(maybe: Maybe<T>): Maybe<T> {
  return maybe.hasValue && maybe.value == null ? Maybe.none<T>() : maybe;
}

function noValueError(): AppError {
  return Err.notFound('Maybe.Result', "The 'Maybe' has no value.");
}
