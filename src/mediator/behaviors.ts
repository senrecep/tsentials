import { type AppError, DomainError, Err, ErrorType } from '../errors/index.js';
import { safeString } from '../errors/safe-string.js';
import { isAbortError, isCallerAbort, Result, throwIfAborted } from '../result/index.js';
import { jsonResultSerializer, type ResultSerializer } from '../result/serializer.js';
import type { GenericBehavior, NextHandler, RequestContext } from './mediator.js';

export { jsonResultSerializer, type ResultSerializer };

// ---------------------------------------------------------------------------
// Logging abstraction
// ---------------------------------------------------------------------------

/** Log levels used by the behaviors (a subset of the common log levels). */
export type MediatorLogLevel = 'debug' | 'information' | 'warning';

/** Minimal structured logger. `properties` holds the message-template values. */
export interface MediatorLogger {
  log(
    level: MediatorLogLevel,
    message: string,
    properties: Readonly<Record<string, unknown>>,
  ): void;
  /** Defaults to enabled. Checked before a message (and any payload JSON) is built. */
  isEnabled?(level: MediatorLogLevel): boolean;
}

function enabled(logger: MediatorLogger, level: MediatorLogLevel): boolean {
  return logger.isEnabled?.(level) ?? true;
}

/**
 * JSON for log messages that never throws: BigInt values are written as decimal strings;
 * anything `JSON.stringify` still rejects (circular references, throwing `toJSON`) falls
 * back to `String(value)`, then to a placeholder.
 */
function safeLogJson(value: unknown): string {
  try {
    return (
      JSON.stringify(value, (_key, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)) ??
      'null'
    );
  } catch {
    return safeString(value);
  }
}

/** Any abort-like error counts as a cancellation, whoever aborted; these behaviors rethrow it. */
function isCancellation(error: unknown, signal: AbortSignal | undefined): boolean {
  return isAbortError(error) || isCallerAbort(error, signal);
}

// ---------------------------------------------------------------------------
// Exception handling
// ---------------------------------------------------------------------------

/**
 * Converts anything the rest of the pipeline throws into a failed Result with
 * `Err.fromException(error)` (type `Unexpected`). A thrown DomainError becomes a failure with its carried
 * errors as-is. Abort errors always propagate.
 */
export function exceptionHandlingBehavior(): GenericBehavior {
  return async <TReq, TRes>(
    _request: TReq,
    next: NextHandler<TReq, TRes>,
    context: RequestContext,
  ): Promise<Result<TRes>> => {
    try {
      return await next();
    } catch (error) {
      if (isCancellation(error, context.signal)) throw error;
      if (error instanceof DomainError && error.errors.length > 0) {
        return Result.failureFrom(error.errors);
      }
      return Result.failure(Err.fromException(error));
    }
  };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/** How validation failures are handled. */
export type ValidationMode = 'enforce' | 'logOnly' | 'off';

type ValidateFn<T> = (
  request: T,
  signal: AbortSignal | undefined,
) => Result<unknown> | Promise<Result<unknown>>;

/**
 * A request validator: a function, a `Rule<T>` from
 * `tsentials/rules` qualifies: or an object with an `order`, such as a `Validator`
 * subclass from `tsentials/validation`. Objects are called as methods; when an object has
 * `validateAsync` it is used (with the signal) instead of `validate`. Validators with a lower
 * order run first; validators with the same order run concurrently. Default order 0.
 */
export type RequestValidator<T> =
  | ValidateFn<T>
  | {
      readonly order?: number | undefined;
      readonly validate: ValidateFn<T>;
      readonly validateAsync?: (
        request: T,
        options?: { readonly signal?: AbortSignal | undefined },
      ) => Promise<Result<unknown>>;
    };

/** What a {@link ValidationFailureObserver} receives. */
export interface ValidationFailure<T = unknown> {
  readonly requestName: string;
  readonly request: T;
  /** Errors in validator order. */
  readonly errors: readonly AppError[];
  /** `'enforce'` or `'logOnly'`. */
  readonly mode: ValidationMode;
}

/**
 * Receives every validation failure, in enforce and log-only mode
 *. Observers run in registration order; an observer
 * that throws fails the request.
 */
export type ValidationFailureObserver = (
  failure: ValidationFailure,
  signal: AbortSignal | undefined,
) => void | Promise<void>;

/** Options of {@link validationBehavior}. */
export interface ValidationBehaviorOptions {
  readonly observers?: readonly ValidationFailureObserver[] | undefined;
  /** Mode for requests without a `validationMode` property. Default `'enforce'`. */
  readonly defaultMode?: ValidationMode | undefined;
}

const VALIDATION_MODES: readonly unknown[] = ['enforce', 'logOnly', 'off'];

function modeOf(request: unknown, fallback: ValidationMode): ValidationMode {
  if (typeof request === 'object' && request !== null && 'validationMode' in request) {
    const mode = (request as { validationMode: unknown }).validationMode;
    if (VALIDATION_MODES.includes(mode)) return mode as ValidationMode;
  }
  return fallback;
}

async function runSafe<T>(
  validate: ValidateFn<T>,
  request: T,
  signal: AbortSignal | undefined,
): Promise<Result<unknown>> {
  try {
    return await validate(request, signal);
  } catch (error) {
    if (isCancellation(error, signal)) throw error;
    return Result.failure(Err.fromException(error, ErrorType.Unexpected, 'Validator.Exception'));
  }
}

function dedupe(errors: readonly AppError[]): AppError[] {
  const out: AppError[] = [];
  for (const error of errors) {
    if (!out.some((e) => Err.equals(e, error))) out.push(error);
  }
  return out;
}

/**
 * Runs the validators before the handler.
 *
 * - The signal is checked first; abort errors from validators propagate.
 * - Mode comes from `request.validationMode` when present, else `defaultMode`.
 *   `'off'` (or no validators) skips validation.
 * - Validators are grouped by `order` (ascending). Groups run one after another; validators in
 *   a group run concurrently. Errors keep group order and duplicates (`Err.equals`) are
 *   removed. A single validator's errors are returned as-is.
 * - A throwing validator yields `Err.fromException(e, Unexpected, 'Validator.Exception')`.
 * - On failure the observers run, then `'logOnly'` continues and `'enforce'` returns
 *   `Result.failure(errors)` without calling the handler.
 */
export function validationBehavior<TReq>(
  validators: readonly RequestValidator<TReq>[],
  options: ValidationBehaviorOptions = {},
): <TRes>(
  request: TReq,
  next: NextHandler<TReq, TRes>,
  context: RequestContext,
) => Promise<Result<TRes>> {
  const normalized = validators.map((v) =>
    typeof v === 'function'
      ? { order: 0, validate: v }
      : {
          order: v.order ?? 0,
          validate: (request: TReq, signal: AbortSignal | undefined) =>
            v.validateAsync ? v.validateAsync(request, { signal }) : v.validate(request, signal),
        },
  );
  const orders = [...new Set(normalized.map((v) => v.order))].sort((a, b) => a - b);
  const groups = orders.map((o) => normalized.filter((v) => v.order === o).map((v) => v.validate));
  const observers = [...(options.observers ?? [])];
  const defaultMode = options.defaultMode ?? 'enforce';

  const validate = async (
    request: TReq,
    signal: AbortSignal | undefined,
  ): Promise<AppError[] | undefined> => {
    const only = groups.length === 1 && groups[0]?.length === 1 ? groups[0][0] : undefined;
    if (only !== undefined) {
      const result = await runSafe(only, request, signal);
      return result.ok ? undefined : [...result.errors];
    }
    const all: AppError[] = [];
    for (const group of groups) {
      const results = await Promise.all(group.map((v) => runSafe(v, request, signal)));
      for (const r of results) {
        if (!r.ok) all.push(...r.errors);
      }
    }
    const errors = dedupe(all);
    return errors.length === 0 ? undefined : errors;
  };

  return async <TRes>(
    request: TReq,
    next: NextHandler<TReq, TRes>,
    context: RequestContext,
  ): Promise<Result<TRes>> => {
    throwIfAborted(context.signal);
    const mode = modeOf(request, defaultMode);
    if (mode === 'off' || groups.length === 0) return next();

    const errors = await validate(request, context.signal);
    if (errors === undefined) return next();

    if (observers.length > 0) {
      const failure: ValidationFailure = {
        requestName: context.requestName,
        request,
        errors: Object.freeze([...errors]),
        mode,
      };
      for (const observer of observers) await observer(failure, context.signal);
    }

    if (mode === 'logOnly') return next();
    return Result.failureFrom<TRes>(errors);
  };
}

/** Options of {@link loggingValidationFailureObserver}. */
export interface LoggingValidationFailureObserverOptions {
  /** Counter hook, called once per failure. */
  readonly count?:
    | ((tags: { readonly request: string; readonly mode: string }) => void)
    | undefined;
}

function modeTag(mode: ValidationMode): string {
  return mode === 'logOnly' ? 'log_only' : mode === 'off' ? 'off' : 'enforce';
}

/**
 * Default observer: counts the failure and logs it,
 * at `warning` for log-only mode and at `debug` for enforce mode (the caller already gets
 * the errors). Without a logger only the counter runs.
 */
export function loggingValidationFailureObserver(
  logger?: MediatorLogger,
  options: LoggingValidationFailureObserverOptions = {},
): ValidationFailureObserver {
  return (failure) => {
    const mode = modeTag(failure.mode);
    options.count?.({ request: failure.requestName, mode });
    const level: MediatorLogLevel = failure.mode === 'logOnly' ? 'warning' : 'debug';
    if (logger === undefined || !enabled(logger, level)) return;
    const codes = failure.errors.map((e) => e.code).join(', ');
    logger.log(
      level,
      `Validation of ${failure.requestName} failed in ${mode} mode with ${failure.errors.length} error(s): ${codes}`,
      {
        RequestName: failure.requestName,
        ValidationMode: mode,
        ErrorCount: failure.errors.length,
        ErrorCodes: codes,
      },
    );
  };
}

// ---------------------------------------------------------------------------
// Logging
// ---------------------------------------------------------------------------

/** Options of {@link loggingBehavior}. */
export interface LoggingBehaviorOptions {
  readonly logger: MediatorLogger;
  /** Log the request as JSON. Default `false`. */
  readonly logRequest?:
    | boolean
    | ((request: unknown, context: RequestContext) => boolean)
    | undefined;
  /** Log the result as JSON. Default `false`. */
  readonly logResponse?:
    | boolean
    | ((request: unknown, context: RequestContext) => boolean)
    | undefined;
  /** Name used in "Handled {ResponseName} response". Default `'Result'`. */
  readonly responseName?: ((context: RequestContext) => string) | undefined;
  /** Clock in milliseconds. Default `performance.now`. */
  readonly now?: (() => number) | undefined;
}

function flag(
  option: boolean | ((request: unknown, context: RequestContext) => boolean) | undefined,
  request: unknown,
  context: RequestContext,
): boolean {
  return typeof option === 'function' ? option(request, context) : option === true;
}

/**
 * Logs the request, the response and the elapsed time at `information` level
 *. Nothing is logged after the request when the pipeline throws.
 */
export function loggingBehavior(options: LoggingBehaviorOptions): GenericBehavior {
  const { logger } = options;
  const now = options.now ?? (() => performance.now());
  // A throwing logger (or `isEnabled`) never fails the request: logging is best effort.
  const infoEnabled = (): boolean => {
    try {
      return enabled(logger, 'information');
    } catch {
      return false;
    }
  };
  const info = (message: string, properties: Record<string, unknown>): void => {
    if (!infoEnabled()) return;
    try {
      logger.log('information', message, properties);
    } catch {
      // Ignored: see above.
    }
  };

  return async <TReq, TRes>(
    request: TReq,
    next: NextHandler<TReq, TRes>,
    context: RequestContext,
  ): Promise<Result<TRes>> => {
    const requestName = context.requestName;
    const responseName = options.responseName?.(context) ?? 'Result';
    const start = now();

    if (flag(options.logRequest, request, context)) {
      if (infoEnabled()) {
        const requestJson = safeLogJson(request);
        info(`Handling ${requestName} request: ${requestJson}`, {
          RequestName: requestName,
          RequestJson: requestJson,
        });
      }
    } else {
      info(`Handling ${requestName} request`, { RequestName: requestName });
    }

    const response = await next();

    if (flag(options.logResponse, request, context)) {
      if (infoEnabled()) {
        const responseJson = safeLogJson(response);
        info(`Handled ${responseName} response: ${responseJson}`, {
          ResponseName: responseName,
          ResponseJson: responseJson,
        });
      }
    } else {
      info(`Handled ${responseName} response`, { ResponseName: responseName });
    }

    const elapsedMs = now() - start;
    info(`Request ${requestName} took ${formatDuration(elapsedMs)}`, {
      RequestName: requestName,
      ElapsedTime: elapsedMs,
    });
    return response;
  };
}

/** Formats milliseconds as `[-][d.]hh:mm:ss[.fffffff]` for log messages. */
function formatDuration(ms: number): string {
  let ticks = Math.round(ms * 10_000);
  const negative = ticks < 0;
  if (negative) ticks = -ticks;
  const ticksPerSecond = 10_000_000;
  const fraction = ticks % ticksPerSecond;
  let seconds = Math.floor(ticks / ticksPerSecond);
  const days = Math.floor(seconds / 86_400);
  seconds -= days * 86_400;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    (negative ? '-' : '') +
    (days > 0 ? `${days}.` : '') +
    `${pad(hours)}:${pad(minutes)}:${pad(secs)}` +
    (fraction > 0 ? `.${String(fraction).padStart(7, '0')}` : '')
  );
}
