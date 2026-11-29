import type { AppError } from '../errors/app-error.js';
import { errorTypeToHttpStatus } from '../errors/app-error.js';
import { ErrorType } from '../errors/error-type.js';
import type { Result } from '../result/result.js';

/** Options of {@link toProblemDetails}. */
export interface ProblemDetailsOptions {
  /** Replaces the status of the primary error. */
  readonly status?: number | undefined;
  /**
   * The status of one error: it picks the primary error and gives the default `status`.
   * Default: `errorTypeToHttpStatus(e.type)`. Pass {@link defaultErrorStatus} to answer the
   * precondition, media type, payload size and idempotency codes with their own status.
   */
  readonly statusOf?: ((error: AppError) => number) | undefined;
  /**
   * Replaces the title. Default: the title of the primary error's type or, when `status` differs
   * from that type's status, the status reason phrase (none for a status without one).
   */
  readonly title?: string | undefined;
  /** Replaces the detail. Default: the primary error's description. */
  readonly detail?: string | undefined;
  /** Maps the status to `type`; return `undefined` to leave it out. Default: {@link rfc9110TypeUri}. */
  readonly typeUri?: ((status: number) => string | undefined) | undefined;
  /** Extra members, written after `detail` and before `errorCodes` and `errors`. */
  readonly extensions?: Readonly<Record<string, unknown>> | undefined;
  /** The request being answered. It gives `instance` and `traceId`. */
  readonly request?: Request | undefined;
  /**
   * With `request`: `'path'` (default) writes the URL path as `instance`, `'methodAndPath'`
   * writes `PUT /items/1`, `'none'` leaves it out. The query string is never written.
   */
  readonly instance?: 'path' | 'methodAndPath' | 'none' | undefined;
  /**
   * With `request`: `'w3c'` (default) writes the trace id of a valid `traceparent` header as
   * `traceId`; `'none'` leaves it out.
   */
  readonly traceId?: 'w3c' | 'none' | undefined;
}

/** Options of {@link toProblemResponse}. */
export interface ProblemResponseOptions extends ProblemDetailsOptions {
  /** Headers added to the problem response. */
  readonly headers?: Readonly<Record<string, string>> | undefined;
}

/** Options of {@link resultToResponse}, {@link resultToCreated} and {@link resultToNoContent}. */
export interface ResultResponseOptions<T> extends ProblemResponseOptions {
  /** The success response: its status and headers (a value or a function of the value). */
  readonly success?:
    | {
        readonly status?: number | undefined;
        readonly headers?: HeadersInit | ((value: T) => HeadersInit) | undefined;
      }
    | undefined;
}

/** A problem body (RFC 9457) with `errorCodes` and `errors` extensions. */
export interface ProblemDetails {
  readonly type?: string;
  readonly title?: string;
  readonly status: number;
  readonly detail: string;
  /** The request path (see {@link ProblemDetailsOptions.instance}). */
  readonly instance?: string;
  /** Codes of every error, distinct, in order. */
  readonly errorCodes: readonly string[];
  /** The `Validation` errors; left out when there are none. */
  readonly errors?: readonly { readonly code: string; readonly description: string }[];
  readonly [extension: string]: unknown;
}

const titles: Readonly<Record<ErrorType, string>> = {
  [ErrorType.Failure]: 'Server Failure',
  [ErrorType.Unexpected]: 'Unexpected Error',
  [ErrorType.Validation]: 'Validation Error',
  [ErrorType.Conflict]: 'Conflict',
  [ErrorType.NotFound]: 'Not Found',
  [ErrorType.Unauthorized]: 'Unauthorized',
  [ErrorType.Forbidden]: 'Forbidden',
  [ErrorType.Unknown]: 'Unknown Error',
  [ErrorType.Domain]: 'Domain Error',
};

// Standard reason phrases for 4xx and 5xx; shortcut: 1xx to 3xx overrides get no title, add them if a caller needs one.
const reasonPhrases: Readonly<Record<number, string>> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  402: 'Payment Required',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  406: 'Not Acceptable',
  407: 'Proxy Authentication Required',
  408: 'Request Timeout',
  409: 'Conflict',
  410: 'Gone',
  411: 'Length Required',
  412: 'Precondition Failed',
  413: 'Payload Too Large',
  414: 'URI Too Long',
  415: 'Unsupported Media Type',
  416: 'Range Not Satisfiable',
  417: 'Expectation Failed',
  418: "I'm a teapot",
  419: 'Authentication Timeout',
  421: 'Misdirected Request',
  422: 'Unprocessable Entity',
  423: 'Locked',
  424: 'Failed Dependency',
  426: 'Upgrade Required',
  428: 'Precondition Required',
  429: 'Too Many Requests',
  431: 'Request Header Fields Too Large',
  451: 'Unavailable For Legal Reasons',
  499: 'Client Closed Request',
  500: 'Internal Server Error',
  501: 'Not Implemented',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
  505: 'HTTP Version Not Supported',
  506: 'Variant Also Negotiates',
  507: 'Insufficient Storage',
  508: 'Loop Detected',
  510: 'Not Extended',
  511: 'Network Authentication Required',
};

// Matched as string literals so the http module does not load the idempotency module.
const codeStatuses: Readonly<Record<string, number>> = {
  'Http.PreconditionRequired': 428,
  'Http.UnsupportedMediaType': 415,
  'Http.PayloadTooLarge': 413,
  'Idempotency.KeyReused': 422,
  'Idempotency.InFlight': 409,
  'Idempotency.KeyMissing': 400,
  'Idempotency.KeyInvalid': 400,
  'Idempotency.ScopeRequired': 400,
};

/**
 * The status of an error by its code, then by its type: a `Conflict` `Http.PreconditionFailed`
 * is 412, `Http.PreconditionRequired` 428, `Http.UnsupportedMediaType` 415,
 * `Http.PayloadTooLarge` 413, `Idempotency.KeyReused` 422, `Idempotency.InFlight` 409, and
 * `Idempotency.KeyMissing`, `KeyInvalid` and `ScopeRequired` 400. Any other error gets
 * `errorTypeToHttpStatus(error.type)`. Pass it as the `statusOf` option of the problem helpers.
 */
export function defaultErrorStatus(error: AppError): number {
  if (error.code === 'Http.PreconditionFailed' && error.type === ErrorType.Conflict) return 412;
  return Object.hasOwn(codeStatuses, error.code)
    ? (codeStatuses[error.code] as number)
    : errorTypeToHttpStatus(error.type);
}

const typeStatus = (error: AppError): number => errorTypeToHttpStatus(error.type);

const TRACEPARENT = /^([0-9a-f]{2})-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/;

/** The trace id of a valid W3C `traceparent` header, or `undefined`. */
function traceIdOf(header: string | null): string | undefined {
  const match = TRACEPARENT.exec(header?.trim() ?? '');
  if (match === null || match[1] === 'ff' || /^0+$/.test(match[2] as string)) return undefined;
  return match[2];
}

function requestMembers(options: ProblemDetailsOptions): Record<string, string> {
  const { request } = options;
  if (request === undefined) return {};
  const out: Record<string, string> = {};
  const path = new URL(request.url).pathname;
  if (options.instance === 'methodAndPath') out['instance'] = `${request.method} ${path}`;
  else if (options.instance !== 'none') out['instance'] = path;
  if (options.traceId !== 'none') {
    const traceId = traceIdOf(request.headers.get('traceparent'));
    if (traceId !== undefined) out['traceId'] = traceId;
  }
  return out;
}

/**
 * The RFC 9110 section link of a client or server error status;
 * `undefined` for a status without a section (418 included).
 */
export function rfc9110TypeUri(status: number): string | undefined {
  let section: string | undefined;
  if (status >= 400 && status <= 417) section = `15.5.${status - 399}`;
  else if (status === 421 || status === 422) section = `15.5.${status - 401}`;
  else if (status === 426) section = '15.5.22';
  else if (status >= 500 && status <= 505) section = `15.6.${status - 499}`;
  return section === undefined
    ? undefined
    : `https://tools.ietf.org/html/rfc9110#section-${section}`;
}

/**
 * Builds a problem body (RFC 9457) from errors. The primary error is the one with the highest
 * status (`statusOf`; the first wins a tie): it gives `status`, `title` and `detail`.
 * `errorCodes` lists every code once, in order, and `errors` lists the `Validation` errors as
 * `{ code, description }`. A primary error with an `Idempotency.*` code also gives a top-level
 * `code`. With `request`, the body has `instance` and `traceId`; an `extensions` member of the
 * same name wins. The body reads back with `problemDetailsToErrors`.
 *
 * @throws {TypeError} when `errors` is empty.
 */
export function toProblemDetails(
  errors: readonly AppError[],
  options: ProblemDetailsOptions = {},
): ProblemDetails {
  const [first, ...rest] = errors;
  if (first === undefined) throw new TypeError('toProblemDetails: at least one error is required');
  const statusOf = options.statusOf ?? typeStatus;
  const primary = rest.reduce((best, e) => (statusOf(e) > statusOf(best) ? e : best), first);
  const status = options.status ?? statusOf(primary);
  const title =
    options.title ??
    (status === typeStatus(primary) ? titles[primary.type] : reasonPhrases[status]);
  const type = (options.typeUri ?? rfc9110TypeUri)(status);
  const validation = errors
    .filter((e) => e.type === ErrorType.Validation)
    .map(({ code, description }) => ({ code, description }));
  return {
    ...(type === undefined ? {} : { type }),
    ...(title === undefined ? {} : { title }),
    status,
    detail: options.detail ?? primary.description,
    ...requestMembers(options),
    ...(primary.code.startsWith('Idempotency.') ? { code: primary.code } : {}),
    ...options.extensions,
    errorCodes: [...new Set(errors.map((e) => e.code))],
    ...(validation.length === 0 ? {} : { errors: validation }),
  };
}

/**
 * {@link toProblemDetails} as a `Response` with `content-type: application/problem+json`. When
 * the body `code` is `Idempotency.InFlight` and that error has `retryAfterMs` metadata, the
 * response has `retry-after` in whole seconds (at least 1); a `retryAfterMs` that is not a
 * finite number of 0 or more is ignored. `headers` win.
 */
export function toProblemResponse(
  errors: readonly AppError[],
  options: ProblemResponseOptions = {},
): Response {
  const body = toProblemDetails(errors, options);
  const retryAfterMs =
    body['code'] === 'Idempotency.InFlight'
      ? errors.find((e) => e.code === 'Idempotency.InFlight')?.metadata?.get('retryAfterMs')
      : undefined;
  const retryAfter =
    typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) && retryAfterMs >= 0
      ? { 'retry-after': String(Math.max(1, Math.ceil(retryAfterMs / 1000))) }
      : {};
  return new Response(JSON.stringify(body), {
    status: body.status,
    headers: { 'content-type': 'application/problem+json', ...retryAfter, ...options.headers },
  });
}

const NULL_BODY_STATUSES = new Set([204, 205, 304]);

/**
 * A success becomes 200 with the value as JSON, or 204 when the value is `undefined`
 * (`Result.ok()`). `success.status` replaces the status and `success.headers` adds headers;
 * 204, 205 and 304 never have a body. A failure becomes {@link toProblemResponse}.
 *
 * @throws {TypeError} when `JSON.stringify` gives no text for the value (a function or symbol).
 */
export function resultToResponse<T>(
  result: Result<T>,
  options: ResultResponseOptions<T> = {},
): Response {
  if (!result.ok) return toProblemResponse(result.errors, options);
  const { value } = result;
  const { status = value === undefined ? 204 : 200, headers } = options.success ?? {};
  const out = new Headers(typeof headers === 'function' ? headers(value) : headers);
  if (value === undefined || NULL_BODY_STATUSES.has(status)) {
    return new Response(null, { status, headers: out });
  }
  const body: string | undefined = JSON.stringify(value);
  if (body === undefined)
    throw new TypeError('resultToResponse: the value cannot be written as JSON');
  if (!out.has('content-type')) out.set('content-type', 'application/json');
  return new Response(body, { status, headers: out });
}

/**
 * {@link resultToResponse} with status 201 and a `Location` header from `location(value)`
 * (left out when it returns `undefined`).
 */
export function resultToCreated<T>(
  result: Result<T>,
  location: (value: T) => string | undefined,
  options: ResultResponseOptions<T> = {},
): Response {
  const headers = options.success?.headers;
  return resultToResponse(result, {
    ...options,
    success: {
      ...options.success,
      status: options.success?.status ?? 201,
      headers: (value: T) => {
        const out = new Headers(typeof headers === 'function' ? headers(value) : headers);
        const url = location(value);
        if (url !== undefined) out.set('location', url);
        return out;
      },
    },
  });
}

/** {@link resultToResponse} that answers every success with 204 and no body. */
export function resultToNoContent<T>(
  result: Result<T>,
  options: ResultResponseOptions<T> = {},
): Response {
  return resultToResponse(result, { ...options, success: { ...options.success, status: 204 } });
}
