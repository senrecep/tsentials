import type { AppError } from '../errors/app-error.js';
import { isAbortError, isCallerAbort } from '../result/abort.js';
import type { Result } from '../result/result.js';
import { Result as R } from '../result/result.js';
import { TimeoutRejectedError, toResilienceError } from './classifier.js';
import type { Clock, Next, Operation, Outcome, Strategy } from './pipeline.js';
import { invoke, thrown } from './pipeline.js';

const ONE_DAY_MS = 86_400_000;
/** Largest delay `setTimeout` honours; longer computed backoffs are clamped to it. */
const MAX_DELAY_MS = 2_147_483_647;

/**
 * How the retry delay grows between attempts.
 * For attempt `n` (0-based, i.e. before retry `n + 1`) with base delay `d`:
 * - `'constant'`: `d`
 * - `'linear'`: `(n + 1) · d`
 * - `'exponential'`: `d · 2ⁿ`
 */
export type BackoffType = 'constant' | 'linear' | 'exponential';

/** Retry settings. */
export interface RetryOptions {
  /**
   * Number of RETRIES after the first attempt, so the operation runs at most
   * `maxRetries + 1` times. Integer ≥ 1. Default 3.
   */
  readonly maxRetries?: number | undefined;
  /**
   * Same as `maxRetries`: the number of RETRIES, not the total number of runs. Setting both
   * throws a TypeError.
   *
   * @deprecated Use `maxRetries`. Removed in 6.0; see docs/MIGRATION-6.md.
   */
  readonly maxAttempts?: number | undefined;
  /** Delay before the first retry in ms, 0 … 86 400 000 (1 day). Default 1000. */
  readonly delay?: number | undefined;
  /**
   * `true` (default) → exponential backoff, `false` → constant delay.
   *
   * @deprecated Use `backoff: 'exponential'` or `backoff: 'constant'`. Removed in 6.0; see
   * docs/MIGRATION-6.md.
   */
  readonly exponentialBackoff?: boolean | undefined;
  /**
   * How the delay grows between retries. Default `'exponential'`. Overrides `exponentialBackoff`
   * when set.
   */
  readonly backoff?: BackoffType | undefined;
  /**
   * Replaces the default classification: retry while this returns true for the first error.
   * A thrown value is converted to the error the call would return for it (Unexpected) and passed
   * here too. Caller aborts are never retried. Keep it pure, it can be called more than once for
   * the same attempt. If it throws while classifying an attempt, retrying stops and the throw is
   * returned as an Unexpected error.
   */
  readonly shouldRetry?: ((error: AppError) => boolean) | undefined;
  /**
   * Upper bound for a server-requested wait: when the first error of a failure carries
   * `retryAfterMs` metadata (`fetchResult` sets it from `Retry-After`), the next retry waits
   * `max(backoff, min(retryAfterMs, maxRetryAfterMs))`. 0 … 86 400 000 (1 day). Default 30 000.
   */
  readonly maxRetryAfterMs?: number | undefined;
  /**
   * `true` → each backoff delay is multiplied by a random factor in [0.75, 1.25) to spread
   * concurrent retries. Default `false`. The `retryAfterMs` wait is not jittered.
   */
  readonly jitter?: boolean | undefined;
  /**
   * Same as `jitter`. Setting both throws a `TypeError`.
   *
   * @deprecated Use `jitter`. Removed in 6.0; see docs/MIGRATION-6.md.
   */
  readonly useJitter?: boolean | undefined;
  /** Upper bound for the backoff delay (after jitter) in ms, 0 … 86 400 000 (1 day). Default none. */
  readonly maxDelay?: number | undefined;
}

/** Timeout settings. */
export interface TimeoutOptions {
  /** Per-execution timeout in ms, 10 … 86 400 000 (1 day). Default 30 000. */
  readonly timeout?: number | undefined;
}

/** @internal */
export interface RetryConfig {
  readonly maxAttempts: number;
  readonly delay: number;
  readonly backoff: BackoffType;
  readonly maxRetryAfterMs: number;
  readonly useJitter: boolean;
  readonly maxDelay: number;
}

/** @internal */
export const assertDuration = (name: string, value: number, min: number, max: number): void => {
  if (!(Number.isFinite(value) && value >= min && value <= max)) {
    throw new RangeError(`${name} must be between ${min} and ${max} ms (got ${value}).`);
  }
};

/** @internal Applies the defaults and validates the options. */
export function resolveRetry(options: RetryOptions | undefined): RetryConfig {
  if (options?.maxRetries !== undefined && options.maxAttempts !== undefined) {
    throw new TypeError('Set maxRetries or maxAttempts, not both; maxAttempts is deprecated.');
  }
  if (options?.jitter !== undefined && options.useJitter !== undefined) {
    throw new TypeError('Set jitter or useJitter, not both; useJitter is deprecated.');
  }
  const name = options?.maxAttempts !== undefined ? 'maxAttempts' : 'maxRetries';
  const maxAttempts = options?.maxRetries ?? options?.maxAttempts ?? 3;
  const delay = options?.delay ?? 1000;
  const maxRetryAfterMs = options?.maxRetryAfterMs ?? 30_000;
  const backoff =
    options?.backoff ?? ((options?.exponentialBackoff ?? true) ? 'exponential' : 'constant');
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new RangeError(`${name} must be an integer >= 1 (got ${maxAttempts}).`);
  }
  assertDuration('delay', delay, 0, ONE_DAY_MS);
  assertDuration('maxRetryAfterMs', maxRetryAfterMs, 0, ONE_DAY_MS);
  if (options?.maxDelay !== undefined) assertDuration('maxDelay', options.maxDelay, 0, ONE_DAY_MS);
  if (backoff !== 'constant' && backoff !== 'linear' && backoff !== 'exponential') {
    throw new RangeError(`backoff must be 'constant', 'linear' or 'exponential' (got ${backoff}).`);
  }
  return {
    maxAttempts,
    delay,
    backoff,
    maxRetryAfterMs,
    useJitter: options?.jitter ?? options?.useJitter ?? false,
    maxDelay: options?.maxDelay ?? MAX_DELAY_MS,
  };
}

/** @internal */
export function resolveTimeout(timeout: number | TimeoutOptions): number {
  const ms = typeof timeout === 'number' ? timeout : (timeout.timeout ?? 30_000);
  assertDuration('timeout', ms, 10, ONE_DAY_MS);
  return ms;
}

/** @internal Computes the retry delay before jitter and `maxDelay`. */
export function retryDelay(backoff: BackoffType, attempt: number, base: number): number {
  const delay =
    backoff === 'constant'
      ? base
      : backoff === 'linear'
        ? (attempt + 1) * base
        : base * 2 ** attempt;
  return Math.min(delay, MAX_DELAY_MS);
}

/** Metadata key of a server-requested wait (`HttpErrorMetadataKeys.RetryAfterMs`). */
const RETRY_AFTER_KEY = 'retryAfterMs';

/** @internal The `retryAfterMs` metadata of the first error of a failure, if valid. */
export function retryAfterOf(outcome: Outcome<unknown>): number | undefined {
  if (outcome.thrown || outcome.result.ok) return undefined;
  const value = outcome.result.errors[0]?.metadata?.get(RETRY_AFTER_KEY);
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/**
 * @internal Retry strategy. After each attempt:
 * stop when this layer's signal is aborted, when it was the last attempt, or when
 * `shouldHandle` rejects the outcome; otherwise wait the backoff delay, or the failure's
 * `retryAfterMs` (capped at `maxRetryAfterMs`) when longer (abortable, an abort during the delay
 * becomes the outcome), and try again.
 */
export function retryStrategy(
  config: RetryConfig,
  time: Clock,
  shouldHandle: (outcome: Outcome<unknown>, signal: AbortSignal) => boolean,
): Strategy {
  return async <T>(signal: AbortSignal, next: Next<T>): Promise<Outcome<T>> => {
    // `shouldHandle` runs after every attempt, even when the answer no longer matters.
    const retries = (outcome: Outcome<T>, attempt: number): boolean => {
      const handle = shouldHandle(outcome, signal);
      return !signal.aborted && attempt < config.maxAttempts && handle;
    };
    let outcome = await invoke(next, signal);
    for (let attempt = 0; retries(outcome, attempt); attempt++) {
      const base = retryDelay(config.backoff, attempt, config.delay);
      const backoff = Math.min(
        config.useJitter ? base * (0.75 + 0.5 * Math.random()) : base,
        config.maxDelay,
      );
      const retryAfter = retryAfterOf(outcome);
      const delay =
        retryAfter === undefined
          ? backoff
          : Math.min(Math.max(backoff, Math.min(retryAfter, config.maxRetryAfterMs)), MAX_DELAY_MS);
      try {
        // Also for a zero delay: yielding a macrotask between attempts lets a timer-based
        // signal (timeout, caller abort) fire even when the action settles synchronously.
        await time.delay(delay, signal);
      } catch (error) {
        return thrown(error);
      }
      outcome = await invoke(next, signal);
    }
    return outcome;
  };
}

/**
 * @internal Cooperative timeout. The inner layer gets a
 * signal that aborts with a `TimeoutError` when the timer fires (or with the outer reason when
 * the outer signal aborts). The outcome becomes `Resilience.Timeout` only when the timer fired,
 * the outer signal is not aborted and the inner layer threw an abort-like error. An operation
 * that ignores the signal is NOT abandoned: its own outcome is returned, even after the deadline.
 */
export function timeoutStrategy(timeout: number, time: Clock): Strategy {
  return async <T>(signal: AbortSignal, next: Next<T>): Promise<Outcome<T>> => {
    const inner = new AbortController();
    const timer = new AbortController();
    const onOuterAbort = (): void => inner.abort(signal.reason);
    signal.addEventListener('abort', onOuterAbort, { once: true });
    time.delay(timeout, timer.signal).then(
      () =>
        inner.abort(
          new DOMException(
            `The operation didn't complete within the allowed timeout of ${timeout} ms.`,
            'TimeoutError',
          ),
        ),
      () => undefined,
    );
    try {
      const outcome = await invoke(next, inner.signal);
      if (
        outcome.thrown &&
        inner.signal.aborted &&
        !signal.aborted &&
        (outcome.error === inner.signal.reason || isAbortError(outcome.error))
      ) {
        return thrown(
          new TimeoutRejectedError(
            `The operation didn't complete within the allowed timeout of ${timeout} ms.`,
          ),
        );
      }
      return outcome;
    } finally {
      timer.abort();
      signal.removeEventListener('abort', onOuterAbort);
    }
  };
}

/**
 * @internal Fallback: handles ANY failed Result and any thrown value
 * except this layer's caller abort. Does not run when the signal is aborted. A value or
 * Result from `fallback` replaces the outcome; if `fallback` throws (not a caller abort) the
 * outcome is {@link toResilienceError} of the thrown value (Unexpected for an ordinary error).
 */
export function fallbackStrategy<T>(fallback: Operation<T>): Strategy {
  const run = async (signal: AbortSignal, next: Next<T>): Promise<Outcome<T>> => {
    const outcome = await invoke(next, signal);
    const handle = outcome.thrown ? !isCallerAbort(outcome.error, signal) : !outcome.result.ok;
    if (!handle) return outcome;
    if (signal.aborted) return thrown(signal.reason);
    try {
      const result: Result<T> = await fallback(signal);
      return { thrown: false, result };
    } catch (error) {
      if (isCallerAbort(error, signal)) return thrown(error);
      return { thrown: false, result: R.failure(toResilienceError(error)) };
    }
  };
  return run as Strategy;
}
