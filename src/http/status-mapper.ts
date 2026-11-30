import type { AppError } from '../errors/app-error.js';
import { Err, resolveErrorType } from '../errors/app-error.js';
import { ErrorMetadata } from '../errors/error-metadata.js';
import { ErrorType } from '../errors/error-type.js';

/**
 * Maps an HTTP status code to an ErrorType.
 *
 * 400/411/413/414/415/416/417/422 → Validation, 401/407 → Unauthorized, 403 → Forbidden,
 * 404/410 → NotFound, 409/412/429 → Conflict, 408 → Unexpected, ≥500 → Unexpected,
 * anything else (other 4xx, 1xx–3xx) → Failure.
 * No status maps to `Domain`: a 422 is read as `Validation`. A problem body's `errors` entry
 * with `type: 'Domain'` keeps that type (see {@link problemDetailsToErrors}).
 */
export function httpStatusToErrorType(status: number): ErrorType {
  switch (status) {
    case 400:
    case 411:
    case 413:
    case 414:
    case 415:
    case 416:
    case 417:
    case 422:
      return ErrorType.Validation;
    case 401:
    case 407:
      return ErrorType.Unauthorized;
    case 403:
      return ErrorType.Forbidden;
    case 404:
    case 410:
      return ErrorType.NotFound;
    case 409:
    case 412:
    case 429:
      return ErrorType.Conflict;
    case 408:
      return ErrorType.Unexpected;
    default:
      return status >= 500 ? ErrorType.Unexpected : ErrorType.Failure;
  }
}

/** @internal Builds an AppError with the factory of its type. */
export const createError = (
  type: ErrorType,
  code: string,
  description: string,
  metadata?: ErrorMetadata,
): AppError => {
  switch (type) {
    case ErrorType.Validation:
      return Err.validation(code, description, metadata);
    case ErrorType.Unauthorized:
      return Err.unauthorized(code, description, metadata);
    case ErrorType.Forbidden:
      return Err.forbidden(code, description, metadata);
    case ErrorType.NotFound:
      return Err.notFound(code, description, metadata);
    case ErrorType.Conflict:
      return Err.conflict(code, description, metadata);
    case ErrorType.Unexpected:
      return Err.unexpected(code, description, metadata);
    case ErrorType.Unknown:
      return Err.unknown(code, description, metadata);
    case ErrorType.Domain:
      return Err.domain(code, description, metadata);
    default:
      return Err.failure(code, description, metadata);
  }
};

/**
 * Maps HTTP status codes to AppError instances.
 * Code is `Http.{status}`; the type follows {@link httpStatusToErrorType}.
 *
 * @example
 * const error = httpStatusToError(404, 'User not found');
 * // AppError { code: 'Http.404', description: 'User not found', type: 'NotFound' }
 */
export function httpStatusToError(status: number, description?: string): AppError {
  return createError(
    httpStatusToErrorType(status),
    `Http.${status}`,
    description ?? `HTTP request failed with status ${status}.`,
  );
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const problemDescription = (body: unknown): string | undefined => {
  if (!isRecord(body)) return undefined;
  if (typeof body['detail'] === 'string') return body['detail'];
  if (typeof body['title'] === 'string') return body['title'];
  return undefined;
};

/**
 * Converts a failed response's status and parsed ProblemDetails (RFC 9457) body to AppErrors.
 *
 * When the body has an `errors` extension, one AppError is produced per entry:
 * - list `[{ code, description, type?, numericType?, metadata? }]`: `type` is used when it
 *   is an ErrorType name (any case) or numeric ordinal, otherwise `Validation` (an
 *   unrecognised type is not read as `Unknown`, so a 400 stays non-retryable); plain-string
 *   entries use the `Http.{status}` code and `Validation`;
 * - dictionary `{ key: string[] | string }` (the common validation-problem shape), one error
 *   per message with `key` as the code and type `Validation`. A key that `errorCodes` does not
 *   list is a field name: the error also has it as `field` metadata.
 *
 * Entries without a type are `Validation`: an untyped `errors` extension carries only
 * validation errors (field / model-state errors).
 *
 * An `errorCodes` extension (string array) gives the
 * codes of every error and their order. A code with entries in `errors` yields those entries;
 * a code without one yields an error with that code, the type of the status
 * ({@link httpStatusToErrorType}) and the description `detail`, then `title`. Entries of `errors`
 * whose code is not listed follow.
 *
 * If nothing can be parsed, returns the single status error from {@link httpStatusToError}
 * (description from `detail`, then `title`).
 */
export function problemDetailsToErrors(status: number, body: unknown): AppError[] {
  const untypedType = ErrorType.Validation;
  const fallback = (): AppError[] => [httpStatusToError(status, problemDescription(body))];
  if (!isRecord(body)) return fallback();

  const errors = body['errors'];
  const codes = body['errorCodes'];
  const listed = new Set(
    Array.isArray(codes) ? codes.filter((code): code is string => typeof code === 'string') : [],
  );
  const parsed: AppError[] = [];

  if (Array.isArray(errors)) {
    for (const item of errors) {
      if (typeof item === 'string') {
        parsed.push(createError(untypedType, `Http.${status}`, item));
        continue;
      }
      if (!isRecord(item)) continue;
      const { code, description, type, numericType, metadata } = item;
      if (typeof code !== 'string' || typeof description !== 'string') continue;
      parsed.push(
        createError(
          resolveErrorType(type, numericType, untypedType) ?? untypedType,
          code,
          description,
          isRecord(metadata) ? ErrorMetadata.fromRecord(metadata) : undefined,
        ),
      );
    }
  } else if (isRecord(errors)) {
    for (const [key, value] of Object.entries(errors)) {
      // A key listed in `errorCodes` is a code; any other key is a field.
      const field = listed.has(key) ? undefined : ErrorMetadata.forField(key);
      const messages = Array.isArray(value) ? value : [value];
      for (const message of messages) {
        if (typeof message !== 'string') continue;
        parsed.push(createError(untypedType, key, message, field));
      }
    }
  }

  if (Array.isArray(codes)) {
    const description = problemDescription(body) ?? `HTTP request failed with status ${status}.`;
    const ordered = [...listed].flatMap((code) => {
      const matching = parsed.filter((e) => e.code === code);
      // The body carries only the primary error's description, so code-only errors share it.
      return matching.length > 0
        ? matching
        : [createError(httpStatusToErrorType(status), code, description)];
    });
    parsed.splice(0, parsed.length, ...ordered, ...parsed.filter((e) => !listed.has(e.code)));
  }

  return parsed.length > 0 ? parsed : fallback();
}

/**
 * Reads a ProblemDetails (RFC 9457) response body from a failed response.
 * Returns the error description from the ProblemDetails if available.
 */
export async function extractErrorDescription(response: Response): Promise<string | undefined> {
  try {
    const contentType = response.headers.get('content-type') ?? '';
    if (
      !contentType.includes('application/problem+json') &&
      !contentType.includes('application/json')
    ) {
      return undefined;
    }
    return problemDescription(await response.json());
  } catch {
    return undefined;
  }
}
