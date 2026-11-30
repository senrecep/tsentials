/**
 * Categorizes the type of error that occurred.
 *
 * `Domain` is a business rule that rejected an otherwise valid request (HTTP 422). It is a value
 * of `AppError.type`, not the `DomainError` class: that class is an `Error` you throw to carry
 * any `AppError` values, of any type, out of code that cannot return a `Result`.
 */
export const ErrorType = {
  Failure: 'Failure',
  Unexpected: 'Unexpected',
  Validation: 'Validation',
  Conflict: 'Conflict',
  NotFound: 'NotFound',
  Unauthorized: 'Unauthorized',
  Forbidden: 'Forbidden',
  Unknown: 'Unknown',
  Domain: 'Domain',
} as const;

export type ErrorType = (typeof ErrorType)[keyof typeof ErrorType];
