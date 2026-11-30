import { Err } from '../errors/app-error.js';
import { ErrorType } from '../errors/error-type.js';
import type { Result } from '../result/result.js';
import { Result as R } from '../result/result.js';
import { withResponseMetadata } from './response-metadata.js';
import { problemDetailsToErrors } from './status-mapper.js';

/**
 * RequestInit accepted by {@link fetchResult}, plus a request timeout.
 */
export type FetchResultInit = RequestInit & {
  /**
   * Timeout in milliseconds covering the whole request, including reading the body.
   * Defaults to 30000 (30 s). `0` or `Infinity` disables the timeout.
   * When it elapses the result is a failure with code `Http.Timeout` (type Unexpected).
   * A negative, NaN or too-large (> 2^31-1) value rejects with a RangeError (programmer error).
   */
  timeout?: number;
  /**
   * How a 2xx body is read. `'json'` (default) parses JSON as described on {@link fetchResult}.
   * `'text'`, `'blob'` and `'arrayBuffer'` read the body with the matching `Response` method
   * whatever its content type, so the value is a `string`, `Blob` or `ArrayBuffer` (empty for
   * an empty body or 204/205). Error responses, read failures, timeouts and aborts are handled
   * exactly as for JSON.
   */
  responseType?: ResponseBodyType;
};

/** Value of {@link FetchResultInit.responseType}. */
export type ResponseBodyType = 'json' | 'text' | 'blob' | 'arrayBuffer';

/** @internal Default request timeout in milliseconds (30 seconds). */
export const DEFAULT_HTTP_TIMEOUT_MS = 30_000;
/** @internal Error code of a request that ran past its timeout. */
export const HTTP_TIMEOUT_CODE = 'Http.Timeout';

const MAX_TIMEOUT_MS = 2_147_483_647; // setTimeout upper bound

/** @internal Throws a RangeError for a negative, NaN or too-large timeout. */
export const assertTimeout = (timeout: number): void => {
  if (
    Number.isNaN(timeout) ||
    timeout < 0 ||
    (Number.isFinite(timeout) && timeout > MAX_TIMEOUT_MS)
  ) {
    throw new RangeError(
      `timeout must be between 0 and ${MAX_TIMEOUT_MS} ms, or Infinity (got ${timeout}).`,
    );
  }
};

/**
 * @internal Aborts `controller` with a `TimeoutError` after `timeout` ms and calls `onTimeout`
 * first. Returns the timer, or `undefined` when `timeout` is `0` or `Infinity`.
 */
export const startTimeout = (
  timeout: number,
  controller: AbortController,
  onTimeout: () => void = () => undefined,
): ReturnType<typeof setTimeout> | undefined =>
  timeout > 0 && Number.isFinite(timeout)
    ? setTimeout(() => {
        onTimeout();
        controller.abort(
          new DOMException(
            `The request was canceled due to the configured timeout of ${timeout} ms elapsing.`,
            'TimeoutError',
          ),
        );
      }, timeout)
    : undefined;

/** NotFound description for an empty / `null` JSON body. */
const EMPTY_BODY_DESCRIPTION = 'Response body was empty or could not be deserialized.';

const isJsonContentType = (contentType: string): boolean =>
  contentType.includes('application/json') || contentType.includes('application/problem+json');

const isAbortError = (e: unknown): boolean =>
  typeof e === 'object' &&
  e !== null &&
  ((e as { name?: unknown }).name === 'AbortError' ||
    (e as { name?: unknown }).name === 'TimeoutError');

/** @internal Releases an unread body so the connection can be reused; cancel errors are irrelevant. */
export const discardBody = (response: Response): void => {
  try {
    response.body?.cancel().catch(() => undefined);
  } catch {
    // ignore
  }
};

/** Options of {@link responseToResult}. */
export type ResponseToResultOptions = {
  /** How a 2xx body is read; see {@link FetchResultInit.responseType}. Default `'json'`. */
  responseType?: ResponseBodyType;
  /** A 2xx JSON response with an empty or `null` body is a void success instead of NotFound. */
  allowEmptyBody?: boolean;
  /** When this signal is aborted, a body read that fails rejects instead of becoming a failure. */
  signal?: AbortSignal;
};

/**
 * Converts a `Response` to a `Result<T>` with the same rules as {@link fetchResult}: an error
 * status becomes a failure mapped by {@link problemDetailsToErrors} (ProblemDetails bodies are
 * read) with response metadata; a 2xx body is read as described by `responseType`. A body that
 * cannot be read or parsed is a failure. Use it with a `Response` from native `fetch` or any
 * other client; pass the response unread.
 *
 * @example
 * const res = await fetch('https://api.example.com/users/42');
 * const user = await responseToResult<User>(res);
 */
export async function responseToResult<T>(
  response: Response,
  options: ResponseToResultOptions = {},
): Promise<Result<T>> {
  const {
    responseType = 'json',
    allowEmptyBody = false,
    signal = new AbortController().signal,
  } = options;
  const isJson = isJsonContentType(response.headers.get('content-type') ?? '');

  if (!response.ok) {
    let body: unknown;
    if (isJson) {
      try {
        body = await response.json();
      } catch (e) {
        if (signal.aborted) throw e;
        body = undefined; // unreadable error body, fall back to the status error
      }
    } else {
      discardBody(response);
    }
    return R.failureFrom(
      withResponseMetadata(problemDetailsToErrors(response.status, body), response, body),
    );
  }

  if (responseType !== 'json') {
    try {
      return R.success((await response[responseType]()) as T);
    } catch (e) {
      if (signal.aborted) throw e;
      return R.failureFrom(
        withResponseMetadata([Err.fromException(e, ErrorType.Unexpected)], response, undefined),
      );
    }
  }

  // 204 No Content / 205 Reset Content never carry a body, and a non-JSON body is not
  // deserialized: both are void-style successes.
  if (response.status === 204 || response.status === 205 || !isJson) {
    discardBody(response);
    return R.success(undefined as unknown as T);
  }

  // The server declared JSON, so a value is expected: an empty body or a literal `null`
  // is a NotFound failure (unless `allowEmptyBody`). A body that cannot be parsed is a
  // Validation failure (retrying returns the same body) and a read error is Unexpected; both
  // carry the response metadata: the server answered, so a retry classifier must not treat
  // it as a missing response.
  let value: unknown;
  try {
    const text = await response.text();
    value = text.trim() === '' ? null : JSON.parse(text);
  } catch (e) {
    if (signal.aborted) throw e;
    const type = e instanceof SyntaxError ? ErrorType.Validation : ErrorType.Unexpected;
    return R.failureFrom(withResponseMetadata([Err.fromException(e, type)], response, undefined));
  }
  if (value === null) {
    return allowEmptyBody
      ? R.success(undefined as unknown as T)
      : R.failure(Err.notFound(undefined, EMPTY_BODY_DESCRIPTION));
  }
  return R.success(value as T);
}

/**
 * Runs a fetch with these cancellation rules:
 * - caller `signal` aborted → the returned promise rejects with the abort reason (not a Result);
 * - timeout elapsed → failure `Http.Timeout` (Unexpected);
 * - `build` throws (JSON body not serializable, invalid header) → Validation failure, no request;
 * - any other error (network, body read, abort from another source) → Unexpected failure
 *   whose code is the thrown value's constructor name.
 */
async function execute<T>(
  url: string | URL,
  init: FetchResultInit | undefined,
  build: () => RequestInit,
  allowEmptyBody = false,
): Promise<Result<T>> {
  const {
    timeout = DEFAULT_HTTP_TIMEOUT_MS,
    responseType = 'json',
    signal: callerSignal,
    ...rest
  } = init ?? {};
  assertTimeout(timeout);
  callerSignal?.throwIfAborted();

  let request: RequestInit;
  try {
    request = build();
  } catch (e) {
    return R.failure(Err.fromException(e, ErrorType.Validation));
  }

  const controller = new AbortController();
  const onCallerAbort = (): void => controller.abort(callerSignal?.reason);
  callerSignal?.addEventListener('abort', onCallerAbort, { once: true });

  let timedOut = false;
  const timer = startTimeout(timeout, controller, () => {
    timedOut = true;
  });

  let response: Response | undefined;
  try {
    response = await fetch(url, { ...rest, ...request, signal: controller.signal });
    return await responseToResult<T>(response, {
      signal: controller.signal,
      allowEmptyBody,
      responseType,
    });
  } catch (e) {
    if (callerSignal?.aborted && (e === callerSignal.reason || isAbortError(e))) throw e;
    const error = timedOut
      ? Err.fromException(e, ErrorType.Unexpected, HTTP_TIMEOUT_CODE)
      : Err.fromException(e, ErrorType.Unexpected);
    // A timeout while reading the body still has a response: keep its status so a retry
    // classifier does not mistake it for a missing response.
    return response === undefined
      ? R.failure(error)
      : R.failureFrom(withResponseMetadata([error], response, undefined));
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    callerSignal?.removeEventListener('abort', onCallerAbort);
  }
}

const jsonInit = (method: string, body: unknown, init: RequestInit | undefined): RequestInit => {
  const headers = new Headers(init?.headers);
  if (!headers.has('content-type')) headers.set('Content-Type', 'application/json');
  return { method, headers, body: JSON.stringify(body) };
};

/**
 * @internal Sends `body` as JSON with any method. It is serialized once, when the request is
 * built; a value `JSON.stringify` rejects (cyclic object, BigInt) is a Validation failure.
 */
export function sendJson<T>(
  method: string,
  url: string | URL,
  body: unknown,
  init: FetchResultInit | undefined,
): Promise<Result<T>> {
  return execute<T>(url, init, () => jsonInit(method, body, init));
}

/**
 * fetch()-based HTTP client that returns Result<T> instead of throwing.
 *
 * - Network errors and HTTP error responses become failures
 *   (status mapping: {@link httpStatusToErrorType}; ProblemDetails `errors` are parsed).
 * - A 2xx JSON body that cannot be parsed is a Validation failure (code `SyntaxError`), and a
 *   JSON request body that cannot be serialized (cyclic object, BigInt) is a Validation failure
 *   (code `TypeError`) sent before any request, so a retry does not repeat either.
 * - The first error of a failed response carries the metadata `httpStatus`, and when present
 *   `idempotencyReplayed`, `retryAfterMs` and `problemCode` (see `HttpErrorMetadataKeys`).
 * - 2xx bodies: 204/205 and non-JSON content types are void successes (`undefined`); a JSON
 *   content type with an empty body or a literal `null` is a NotFound failure
 *   (code `NotFound`, "Response body was empty or could not be deserialized."), except for
 *   {@link fetchResult.delete}, where it is a void success.
 * - `init.responseType` `'text'`, `'blob'` or `'arrayBuffer'` reads a 2xx body of any content type
 *   as a `string`, `Blob` or `ArrayBuffer` instead of parsing JSON.
 * - Default timeout 30 s (`init.timeout`), failure code `Http.Timeout`.
 * - Aborting the caller's `init.signal` rejects the promise with the abort reason
 *   (cancellation is not converted to an error Result).
 *
 * @example
 * const result = await fetchResult.get<User>('/api/users/42', { signal, timeout: 5_000 });
 * if (result.ok) console.log(result.value.name);
 * else console.error(result.errors[0].description);
 */
export const fetchResult = {
  /**
   * GET: returns Result<T> with deserialized JSON body on success.
   */
  async get<T>(url: string | URL, init?: FetchResultInit): Promise<Result<T>> {
    return execute<T>(url, init, () => ({ method: 'GET' }));
  },

  /**
   * POST with JSON body: returns Result<T>. Headers may be any HeadersInit
   * (record, `Headers` instance or tuple array); `Content-Type: application/json`
   * is added unless already present.
   */
  async post<T>(url: string | URL, body: unknown, init?: FetchResultInit): Promise<Result<T>> {
    return sendJson<T>('POST', url, body, init);
  },

  /**
   * PUT with JSON body: returns Result<T>. See {@link fetchResult.post} for header handling.
   */
  async put<T>(url: string | URL, body: unknown, init?: FetchResultInit): Promise<Result<T>> {
    return sendJson<T>('PUT', url, body, init);
  },

  /**
   * PATCH with JSON body: returns Result<T>. See {@link fetchResult.post} for header handling.
   */
  async patch<T>(url: string | URL, body: unknown, init?: FetchResultInit): Promise<Result<T>> {
    return sendJson<T>('PATCH', url, body, init);
  },

  /**
   * DELETE: returns Result<T>. Any 2xx is a success: an empty or `null` JSON body gives
   * `undefined` (not NotFound), while a non-empty JSON body is parsed and returned, for APIs
   * that answer DELETE with a body. Malformed JSON is still a failure.
   */
  async delete<T = void>(url: string | URL, init?: FetchResultInit): Promise<Result<T>> {
    return execute<T>(url, init, () => ({ method: 'DELETE' }), true);
  },

  /**
   * Sends `init` as-is (including any body already set on it), returns Result<T>.
   * Use for non-JSON payloads; for JSON bodies prefer post/put/patch, which serialize
   * the body for you.
   */
  async send<T>(url: string | URL, init: FetchResultInit): Promise<Result<T>> {
    return execute<T>(url, init, () => ({}));
  },
} as const;
