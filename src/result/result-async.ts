import type { AppError } from '../errors/app-error.js';
import type { ErrorType } from '../errors/error-type.js';
import type { AbortOptions } from './abort.js';
import { Result, settleInOrder } from './result.js';

type ResultLike<T> = Result<T> | ResultAsync<T> | PromiseLike<Result<T>>;

/**
 * ResultAsync<T> wraps a Promise<Result<T>> and provides a fully pipeable async API.
 *
 * Every pipeline method returns a ResultAsync<U> synchronously, so the whole
 * pipeline is built without intermediate awaits and resolves once at the end.
 *
 * Implements PromiseLike<Result<T>> so it can be awaited directly to get Result<T>.
 *
 * @example
 * const profile = await fromAsync(fetchUser(id))
 *   .andThen(user => validateUser(user))
 *   .ensure(user => user.isActive, Err.validation('User.Inactive', 'Not active'))
 *   .map(user => user.profile)
 *   .match(
 *     profile => profile,
 *     () => null,
 *   );
 */
export class ResultAsync<T> implements PromiseLike<Result<T>> {
  private constructor(private readonly _promise: Promise<Result<T>>) {}

  // ─── PromiseLike ──────────────────────────────────────────────────────────

  /**
   * Implements PromiseLike so ResultAsync can be directly awaited.
   * `const result: Result<T> = await someResultAsync`
   */
  // biome-ignore lint/suspicious/noThenProperty: implements PromiseLike<Result<T>> so ResultAsync can be awaited
  then<TResult1 = Result<T>, TResult2 = never>(
    onfulfilled?: ((value: Result<T>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this._promise.then(onfulfilled, onrejected);
  }

  // ─── FACTORIES ────────────────────────────────────────────────────────────

  /**
   * Starts a ResultAsync pipeline from a Result, or from a promise of one.
   *
   * @example
   * ResultAsync.from(fetchUser(id)).map(u => u.name)
   * ResultAsync.from(Result.success(5)).map(n => n * 2)
   */
  static from<T>(result: Result<T> | PromiseLike<Result<T>>): ResultAsync<T> {
    return new ResultAsync(Promise.resolve(result));
  }

  /**
   * Creates a resolved successful ResultAsync wrapping a value.
   */
  static success<T>(value: T): ResultAsync<T> {
    return new ResultAsync(Promise.resolve(Result.success(value)));
  }

  /**
   * Creates a resolved successful void ResultAsync.
   */
  static ok(): ResultAsync<void> {
    return new ResultAsync(Promise.resolve(Result.ok()));
  }

  /**
   * Creates a resolved failed ResultAsync.
   */
  static failure<T = never>(...errors: AppError[]): ResultAsync<T> {
    return new ResultAsync(Promise.resolve(Result.failure<T>(...errors)));
  }

  /**
   * Lifts a sync Result<T> into a ResultAsync<T> for pipeline entry.
   *
   * @deprecated Use {@link ResultAsync.from}, which also takes a plain Result:
   * `ResultAsync.from(result)`. Removed in 6.0; see docs/MIGRATION-6.md.
   */
  static fromResult<T>(result: Result<T>): ResultAsync<T> {
    return new ResultAsync(Promise.resolve(result));
  }

  /**
   * Wraps an async throwing function: exceptions become Result.failure.
   *
   * @example
   * const r = await ResultAsync.try(() => fetch('/api/users').then(r => r.json()))
   */
  static try<T>(
    fn: (signal?: AbortSignal) => PromiseLike<T>,
    onErrorOrOptions?: ((e: unknown) => AppError) | AbortOptions,
    options?: AbortOptions,
  ): ResultAsync<T> {
    return new ResultAsync(Result.tryAsync(fn, onErrorOrOptions, options));
  }

  /**
   * Creates a reusable wrapper for throwing async functions.
   * Returns a factory that always yields a ResultAsync, no try/catch at call sites.
   *
   * @example
   * const safeGetUser = ResultAsync.fromThrowable(
   *   (id: string) => fetchUser(id),
   *   e => Err.unexpected('User.FetchFailed', String(e)),
   * );
   * const user = await safeGetUser(userId).map(u => u.profile);
   */
  static fromThrowable<A extends readonly unknown[], T>(
    fn: (...args: A) => Promise<T>,
    onError?: (e: unknown) => AppError,
  ): (...args: A) => ResultAsync<T> {
    return (...args: A) => new ResultAsync(Result.tryAsync(() => fn(...args), onError));
  }

  // ─── PIPELINE ─────────────────────────────────────────────────────────────

  /**
   * Monadic bind: chains a function returning Result<U>, ResultAsync<U>, or
   * Promise<Result<U>>. Short-circuits on failure.
   *
   * Named `andThen` (not `then`) to avoid collision with PromiseLike.then.
   *
   * @example
   * fromAsync(getOrder(id))
   *   .andThen(order => validateOrder(order))   // Result<Order> or ResultAsync<Order>
   *   .andThen(order => fulfillOrder(order))
   */
  andThen<U>(fn: (value: T) => Result<U> | ResultAsync<U> | Promise<Result<U>>): ResultAsync<U> {
    return new ResultAsync(
      this._promise.then((r) => {
        if (!r.ok) return Promise.resolve(Result.failure<U>(r.errors));
        const next = fn(r.value);
        if (next instanceof ResultAsync) return (next as ResultAsync<U>)._promise;
        if (next instanceof Promise) return next;
        return Promise.resolve(next);
      }),
    );
  }

  /**
   * Transforms the success value (sync or async).
   */
  map<U>(fn: (value: T) => U | Promise<U>): ResultAsync<U> {
    return new ResultAsync(
      this._promise.then(async (r) =>
        r.ok ? Result.success(await fn(r.value)) : Result.failure<U>(r.errors),
      ),
    );
  }

  /**
   * Guards the success value with a sync or async predicate.
   */
  ensure(
    predicate: (value: T) => boolean | Promise<boolean>,
    error: AppError | ((value: T) => AppError),
  ): ResultAsync<T> {
    return new ResultAsync(
      this._promise.then(async (r) => {
        if (!r.ok) return r;
        if (await predicate(r.value)) return r;
        return Result.failure(typeof error === 'function' ? error(r.value) : error);
      }),
    );
  }

  /**
   * Validates the success value with a validator returning Result<unknown>, ResultAsync or
   * Promise<Result>. Keeps the original value on success. See {@link Result.thenEnsure}.
   */
  thenEnsure(
    validator: (value: T) => Result<unknown> | ResultAsync<unknown> | Promise<Result<unknown>>,
  ): ResultAsync<T> {
    return new ResultAsync(
      this._promise.then(async (r) => {
        if (!r.ok) return r;
        const check = await validator(r.value);
        return check.ok ? r : Result.failure<T>(check.errors);
      }),
    );
  }

  /**
   * Fails with `error` when the success value is null or undefined; narrows the type.
   */
  ensureNotNull(this: ResultAsync<T>, error: AppError): ResultAsync<NonNullable<T>> {
    return new ResultAsync(
      this._promise.then((r) => Result.ensureNotNull(r as Result<NonNullable<T> | null>, error)),
    );
  }

  /**
   * Runs a sync or async side effect on success without altering the result.
   */
  tap(fn: (value: T) => void | Promise<void>): ResultAsync<T> {
    return new ResultAsync(
      this._promise.then(async (r) => {
        if (r.ok) await fn(r.value);
        return r;
      }),
    );
  }

  /**
   * Runs a sync or async side effect on failure without altering the result.
   */
  tapError(fn: (errors: readonly AppError[]) => void | Promise<void>): ResultAsync<T> {
    return new ResultAsync(
      this._promise.then(async (r) => {
        if (!r.ok) await fn(r.errors);
        return r;
      }),
    );
  }

  /**
   * Transforms errors on failure (sync or async).
   */
  mapError(fn: (errors: readonly AppError[]) => AppError[] | Promise<AppError[]>): ResultAsync<T> {
    return new ResultAsync(
      this._promise.then(async (r) => {
        if (r.ok) return r;
        return Result.failure<T>(await fn(r.errors));
      }),
    );
  }

  /**
   * Maps every error, one by one and in order, with a sync or async mapper.
   * Async mappers run sequentially.
   */
  mapEachError(fn: (error: AppError) => AppError | PromiseLike<AppError>): ResultAsync<T> {
    return new ResultAsync(this._promise.then((r) => Result.mapEachErrorAsync(r, fn)));
  }

  /**
   * Recovers from failure by returning a new Result or ResultAsync.
   */
  compensate(
    fn: (errors: readonly AppError[]) => Result<T> | ResultAsync<T> | Promise<Result<T>>,
  ): ResultAsync<T> {
    return new ResultAsync(
      this._promise.then((r) => {
        if (r.ok) return Promise.resolve(r);
        const next = fn(r.errors);
        if (next instanceof ResultAsync) return (next as ResultAsync<T>)._promise;
        if (next instanceof Promise) return next;
        return Promise.resolve(next);
      }),
    );
  }

  /**
   * Returns a fallback value on failure. A function-typed `fallback` is always called with
   * the errors; to recover with a function value, wrap it: `.else(() => fn)`.
   */
  else(fallback: T | ((errors: readonly AppError[]) => T | Promise<T>)): ResultAsync<T> {
    return new ResultAsync(
      this._promise.then(async (r) => {
        if (r.ok) return r;
        const value =
          typeof fallback === 'function'
            ? await (fallback as (errors: readonly AppError[]) => T | Promise<T>)(r.errors)
            : fallback;
        return Result.success(value);
      }),
    );
  }

  bindIf(
    condition: boolean | ((value: T) => boolean),
    fn: (value: T) => Result<T> | ResultAsync<T> | Promise<Result<T>>,
  ): ResultAsync<T> {
    return new ResultAsync(
      this._promise.then(async (r) => {
        if (!r.ok) return r;
        const cond = typeof condition === 'function' ? condition(r.value) : condition;
        if (!cond) return r;
        const next = fn(r.value);
        if (next instanceof ResultAsync) return (next as ResultAsync<T>)._promise;
        if (next instanceof Promise) return next;
        return Promise.resolve(next);
      }),
    );
  }

  /**
   * Scans ALL errors; the first one matching `match` (ErrorType or predicate) is passed
   * to `fn`. No match → failure passes through.
   */
  recover(
    match: ErrorType | ((error: AppError) => boolean),
    fn: (error: AppError) => ResultLike<T>,
  ): ResultAsync<T> {
    return new ResultAsync(
      this._promise.then((r) => {
        if (r.ok) return r;
        const found = r.errors.find((e) => matchesError(e, match));
        return found ? toPromise(fn(found)) : r;
      }),
    );
  }

  // ─── TERMINAL ─────────────────────────────────────────────────────────────

  async always<U>(fn: (result: Result<T>) => U | Promise<U>): Promise<U> {
    const r = await this._promise;
    return fn(r);
  }

  /**
   * Exhaustive pattern match: extracts a value from either branch.
   * This is the primary way to exit the ResultAsync pipeline.
   *
   * @example
   * const name = await fromAsync(getUser(id)).match(u => u.name, () => 'anonymous');
   */
  async match<U>(
    onSuccess: (value: T) => U | Promise<U>,
    onError: (errors: readonly AppError[]) => U | Promise<U>,
  ): Promise<U> {
    const r = await this._promise;
    return r.ok ? onSuccess(r.value) : onError(r.errors);
  }

  /**
   * Resolves to the value, or rejects on a failure. See {@link Result.unwrap}: the optional
   * string becomes the ResultUnwrapError message; an Error instance is thrown as-is.
   * Use match() for safe extraction without exceptions.
   */
  async unwrap(messageOrError?: string | Error): Promise<T> {
    return Result.unwrap(await this._promise, messageOrError);
  }

  /**
   * Resolves to the value, or rejects with your message or Error.
   *
   * @deprecated Use {@link ResultAsync.unwrap}, which takes the same optional message or Error.
   * Removed in 6.0; see docs/MIGRATION-6.md.
   */
  async unwrapOrThrow(messageOrError?: string | Error): Promise<T> {
    return Result.unwrap(await this._promise, messageOrError);
  }

  /**
   * Returns the success value or a default.
   */
  async unwrapOr(defaultValue: T): Promise<T> {
    return Result.unwrapOr(await this._promise, defaultValue);
  }

  /**
   * Resolves to the success value, or computes one (sync or async) from the errors.
   */
  async unwrapOrElse(fn: (errors: readonly AppError[]) => T | Promise<T>): Promise<T> {
    const r = await this._promise;
    return r.ok ? r.value : fn(r.errors);
  }

  /**
   * Converts the pipeline to a raw Promise<Result<T>>.
   * Use when the callee expects a plain Result.
   */
  toResult(): Promise<Result<T>> {
    return this._promise;
  }

  // ─── STATIC UTILITIES ─────────────────────────────────────────────────────

  /**
   * Awaits ResultAsync / pending Results in order and collects them into ResultAsync<T[]>.
   * Succeeds only if ALL succeed; collects ALL errors. Same settle/abort semantics as
   * {@link Result.sequenceAsync}: every input is awaited, the first rejection is rethrown
   * afterwards, and the caller's abort rejects at once.
   */
  static sequence<T>(
    results: ReadonlyArray<ResultAsync<T> | PromiseLike<Result<T>>>,
    options?: AbortOptions,
  ): ResultAsync<T[]> {
    return new ResultAsync(Result.sequenceAsync(results, options));
  }

  /**
   * Partitions ResultAsync / pending Results into successes and failures.
   * Same settle/abort semantics as {@link ResultAsync.sequence}.
   */
  static async partition<T>(
    results: ReadonlyArray<ResultAsync<T> | PromiseLike<Result<T>>>,
    options?: AbortOptions,
  ): Promise<{ ok: Array<T>; err: Array<AppError> }> {
    return Result.partition(await settleInOrder(results, options?.signal));
  }

  /**
   * Collects heterogeneous pending Results into a tuple. Succeeds only if ALL succeed;
   * collects ALL errors otherwise. Inputs settle in order (see {@link ResultAsync.sequence}).
   *
   * @example
   * const [user, orders] = await ResultAsync.combine(getUser(id), getOrders(id)).unwrap();
   */
  static combine<const R extends readonly ResultLike<unknown>[]>(
    ...results: R
  ): ResultAsync<{ [K in keyof R]: R[K] extends ResultLike<infer V> ? V : never }> {
    type Values = { [K in keyof R]: R[K] extends ResultLike<infer V> ? V : never };
    const pending = results.map((r) => toPromise(r));
    return new ResultAsync(
      settleInOrder(pending, undefined).then(
        (settled) => Result.combine(...settled) as Result<Values>,
      ),
    );
  }
}

/**
 * Convenience entry point for building a ResultAsync pipeline from a Promise<Result<T>>.
 *
 * @example
 * const name = await fromAsync(fetchUser(id))
 *   .andThen(user => validateUser(user))
 *   .map(user => user.name)
 *   .match(name => name, () => 'anonymous');
 */
export const fromAsync = <T>(promise: Promise<Result<T>>): ResultAsync<T> =>
  ResultAsync.from(promise);

function matchesError(error: AppError, match: ErrorType | ((error: AppError) => boolean)): boolean {
  return typeof match === 'function' ? match(error) : error.type === match;
}

function toPromise<T>(next: ResultLike<T>): PromiseLike<Result<T>> {
  if (next instanceof ResultAsync) return next.toResult();
  if (isPromiseLike(next)) return next;
  return Promise.resolve(next);
}

function isPromiseLike<T>(value: unknown): value is PromiseLike<T> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}
