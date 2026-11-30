import type { AppError } from '../errors/app-error.js';
import { Err } from '../errors/app-error.js';
import { ErrorType } from '../errors/error-type.js';
import type { Result } from '../result/result.js';

/** Error codes produced by the resilience strategies. */
export const ResilienceErrorCode = {
  /** The timeout strategy cancelled the operation, `Err.failure('Resilience.Timeout', …)`. */
  Timeout: 'Resilience.Timeout',
  /**
   * Not produced by tsentials. Map the open-circuit error of a circuit-breaker library to
   * `Err.failure('Resilience.CircuitBroken', …)` so callers can check one code.
   */
  CircuitBroken: 'Resilience.CircuitBroken',
} as const;

export type ResilienceErrorCode = (typeof ResilienceErrorCode)[keyof typeof ResilienceErrorCode];

/**
 * Thrown inside the pipeline when the timeout strategy cancels an attempt. Deliberately NOT abort-like (`name` is not `AbortError` /
 * `TimeoutError`), so outer strategies treat it as an ordinary failure. Never escapes
 * the policy: it is mapped to {@link ResilienceErrorCode.Timeout} at the boundary.
 */
export class TimeoutRejectedError extends Error {
  override readonly name = 'TimeoutRejectedError';
}

const NON_RETRYABLE: ReadonlySet<ErrorType> = new Set<ErrorType>([
  ErrorType.Unauthorized,
  ErrorType.Forbidden,
  ErrorType.NotFound,
  ErrorType.Validation,
  ErrorType.Domain,
]);

/**
 * The default transient-failure rule shared by retry and the
 * cancellation check: a failed result is retryable
 * unless its FIRST error is `Unauthorized`, `Forbidden`, `NotFound`, `Validation` or `Domain` —
 * running the operation again would give the same answer. Every other failure type
 * (`Failure`, `Unexpected`, `Conflict`, `Unknown`) is transient. A success is never retryable.
 */
export function isRetryable<T>(result: Result<T>): boolean {
  if (result.ok) return false;
  const first = result.errors[0];
  return first === undefined || !NON_RETRYABLE.has(first.type);
}

/**
 * Converts a thrown value to the error a policy returns for it:
 * timeout → `Resilience.Timeout` (`Failure`),
 * anything else → `Err.fromException(e, Unexpected)`.
 */
export function toResilienceError(error: unknown): AppError {
  if (error instanceof TimeoutRejectedError) {
    return Err.failure(ResilienceErrorCode.Timeout, 'Operation timed out.');
  }
  return Err.fromException(error, ErrorType.Unexpected);
}
