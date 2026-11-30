import type { AppError } from '../errors/app-error.js';
import { Err } from '../errors/app-error.js';
import { DomainError } from '../errors/domain-error.js';
import { isCallerAbort } from '../result/abort.js';
import type { Result } from '../result/result.js';
import {
  type ProblemResponseOptions,
  resultToResponse,
  toProblemResponse,
} from './problem-response.js';
import { httpStatusToError } from './status-mapper.js';

/** The status answered when the client closed the request (its signal aborted). */
export const CLIENT_CLOSED_REQUEST = 499;

/** How {@link withProblemDetails} answers a thrown value. Unset members use the defaults. */
export interface ExceptionProblem {
  readonly status?: number | undefined;
  readonly title?: string | undefined;
  readonly detail?: string | undefined;
  /** The errors of the body. Default: one error of type and code `Http.<status>` (500). */
  readonly errors?: readonly AppError[] | undefined;
}

/** Maps a thrown value to a problem; `undefined` passes it to the next mapper. */
export type ExceptionProblemMapper = (
  error: unknown,
  request: Request,
) => ExceptionProblem | undefined;

/** Options of {@link withProblemDetails}. */
export interface ProblemHandlerOptions extends ProblemResponseOptions {
  /** Tried in order for a thrown value; the first problem returned is answered. */
  readonly mappers?: readonly ExceptionProblemMapper[] | undefined;
  /** Called with every thrown value except the caller's abort; an error it throws is ignored. */
  readonly onError?: ((error: unknown, request: Request) => void) | undefined;
}

const UNEXPECTED = 'An unexpected error occurred.';

/**
 * Wraps a fetch-style handler `(request, ...rest)` so it always answers a `Response`:
 * - a returned `Response` is sent as is; a returned `Result` goes through `resultToResponse`;
 * - a throw caused by the request's own abort (`request.signal`) answers 499;
 * - any other throw goes to `onError`, then to the first `mappers` entry that returns a problem,
 *   then a `DomainError` with errors answers those errors, and anything else answers 500
 *   `An unexpected error occurred.` (the thrown message is never written; a mapper that throws
 *   also gives 500).
 *
 * The options are passed to every problem response, with `request` set to the request.
 */
export function withProblemDetails<A extends unknown[]>(
  handler: (
    request: Request,
    ...rest: A
  ) => Response | Result<unknown> | Promise<Response | Result<unknown>>,
  options: ProblemHandlerOptions = {},
): (request: Request, ...rest: A) => Promise<Response> {
  const { mappers = [], onError, ...problem } = options;
  return async (request, ...rest) => {
    const opts = { ...problem, request };
    try {
      const out = await handler(request, ...rest);
      return out instanceof Response ? out : resultToResponse(out, opts);
    } catch (error) {
      if (isCallerAbort(error, request.signal)) {
        const closed = Err.unexpected('Http.ClientClosedRequest', 'The client closed the request.');
        return toProblemResponse([closed], { ...opts, status: CLIENT_CLOSED_REQUEST });
      }
      try {
        onError?.(error, request);
      } catch {
        // The hook must not change the response.
      }
      return exceptionResponse(error, request, mappers, opts);
    }
  };
}

function exceptionResponse(
  error: unknown,
  request: Request,
  mappers: readonly ExceptionProblemMapper[],
  opts: ProblemResponseOptions,
): Response {
  try {
    for (const mapper of mappers) {
      const problem = mapper(error, request);
      if (problem === undefined) continue;
      const { status, title, detail, errors } = problem;
      const list =
        errors !== undefined && errors.length > 0
          ? errors
          : [httpStatusToError(status ?? 500, detail ?? UNEXPECTED)];
      return toProblemResponse(list, {
        ...opts,
        status: status ?? opts.status,
        title: title ?? opts.title,
        detail: detail ?? opts.detail,
      });
    }
    if (error instanceof DomainError && error.errors.length > 0) {
      return toProblemResponse(error.errors, opts);
    }
  } catch {
    // A failing mapper falls through to the generic 500.
  }
  return toProblemResponse([Err.unexpected('Unexpected', UNEXPECTED)], { ...opts, status: 500 });
}
