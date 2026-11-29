import type { AppError } from '../errors/index.js';
import type { Result } from '../result/index.js';
import { jsonResultSerializer } from '../result/serializer.js';
import {
  type IdempotencyErrorCode,
  IdempotencyErrorCodes,
  IdempotencyEventNames,
  RESULT_UNAVAILABLE_PAYLOAD,
} from './constants.js';
import { fingerprintOf } from './encoding.js';
import { type IdempotencyCompletion, runPreparedIdempotent } from './engine.js';
import { idempotencyErrors } from './errors.js';
import { idempotencyKeys, isValidIdempotencyKey } from './keys.js';
import {
  type IdempotencyDefaults,
  type IdempotencySettings,
  profileOf,
  type ResolvedIdempotencySettings,
  resolveSettings,
  type UnscopedKeyBehavior,
} from './options.js';
import type { IdempotencyScope } from './scopes.js';

/**
 * Turns an operation's value into the stored payload and back. `classify` decides what happens to
 * the record: `store` keeps it for `retentionMs`, `storeAsFailure` for `serverErrorRetentionMs`
 * (and releases it after a lost lease, like a failure result), `release` deletes it so the next
 * call runs again. Default: `store`.
 */
export interface IdempotencyCodec<T> {
  serialize(value: T): string;
  deserialize(payload: string): T;
  classify?(value: T): 'store' | 'storeAsFailure' | 'release';
}

/** Why a call did not run and got no stored value. */
export type IdempotencyRejectionStatus =
  | 'inFlight'
  | 'keyReused'
  | 'scopeRequired'
  | 'reservationLost'
  | 'resultUnavailable';

/** A call that did not run: `error` is the matching `idempotencyErrors` error. */
export interface IdempotencyRejection {
  readonly status: IdempotencyRejectionStatus;
  readonly error: AppError;
}

/**
 * Outcome of {@link executeIdempotent}: the operation ran (`executed`), its stored value came back
 * (`replayed`), or the call was rejected.
 */
export type IdempotencyExecution<T> =
  | { readonly status: 'executed'; readonly value: T }
  | { readonly status: 'replayed'; readonly value: T }
  | IdempotencyRejection;

/** Options of {@link executeIdempotent}. */
export interface ExecuteIdempotentOptions<T> extends IdempotencySettings {
  /** Identity of the operation; the same key in another namespace is another record. */
  readonly namespace: string;
  /**
   * The key, usually from `idempotencyKeys.for(...)`. `undefined` runs the operation without
   * idempotency. A key that is not a valid idempotency key throws `TypeError`.
   */
  readonly key: string | undefined;
  /** Whose key it is. Use `idempotencyScopes.global` explicitly for a shared scope. */
  readonly scope: IdempotencyScope | null | undefined;
  /** Value whose hash detects a reused key, usually the request. Default: none (never `keyReused`). */
  readonly fingerprint?: unknown;
  /**
   * Default: plain JSON, every value stored. A replay then has the JSON shape: a `Date` comes back
   * as a string, a `Map` as `{}`, a class instance as a plain object. A value the codec cannot
   * serialize (a `BigInt`, a cycle) stores a marker, and later calls answer `resultUnavailable`.
   */
  readonly codec?: IdempotencyCodec<T> | undefined;
  /** The caller's abort signal, passed to the store and to the operation. */
  readonly signal?: AbortSignal | undefined;
  /** Profile of the `createIdempotency` defaults to apply. */
  readonly profile?: string | undefined;
  /** What a key without a scope does. Default: `reject` (`scopeRequired`). */
  readonly unscopedKeyBehavior?: UnscopedKeyBehavior | undefined;
}

// KeyMissing and KeyInvalid never reach `reject` here: the key is a value, checked up front.
type RejectedCode = Exclude<
  IdempotencyErrorCode,
  typeof IdempotencyErrorCodes.KeyMissing | typeof IdempotencyErrorCodes.KeyInvalid
>;

const statusOf: Readonly<Record<RejectedCode, IdempotencyRejectionStatus>> = {
  [IdempotencyErrorCodes.InFlight]: 'inFlight',
  [IdempotencyErrorCodes.KeyReused]: 'keyReused',
  [IdempotencyErrorCodes.ScopeRequired]: 'scopeRequired',
  [IdempotencyErrorCodes.ReservationLost]: 'reservationLost',
  [IdempotencyErrorCodes.ResultUnavailable]: 'resultUnavailable',
};

// `{ value }` so that `undefined` survives the round trip.
const jsonCodec: IdempotencyCodec<unknown> = {
  serialize: (value) => JSON.stringify({ value }),
  deserialize: (payload) => (JSON.parse(payload) as { value: unknown }).value,
};

function completion<T>(
  value: T,
  codec: IdempotencyCodec<T>,
  settings: ResolvedIdempotencySettings,
): IdempotencyCompletion {
  const kind = codec.classify?.(value) ?? 'store';
  if (kind === 'release') return { action: 'release' };
  const failure = kind === 'storeAsFailure';
  const retentionMs = failure ? settings.serverErrorRetentionMs : settings.retentionMs;
  try {
    return { action: 'store', payload: codec.serialize(value), retentionMs, failure };
  } catch {
    // The operation ran: a marker makes a retry answer resultUnavailable instead of running again.
    return {
      action: 'store',
      payload: RESULT_UNAVAILABLE_PAYLOAD,
      retentionMs,
      failure,
      notice: { name: IdempotencyEventNames.ResponseNotReplayable, reason: 'serialize_failed' },
    };
  }
}

/** @internal Shared by `executeIdempotent`, `processMessage` and `createIdempotency`. */
export async function runExecute<T>(
  operation: (signal?: AbortSignal) => T | Promise<T>,
  options: ExecuteIdempotentOptions<T>,
  defaults: IdempotencyDefaults | undefined,
  fallback?: IdempotencySettings,
): Promise<IdempotencyExecution<T>> {
  if (typeof options.namespace !== 'string' || options.namespace === '') {
    throw new TypeError('executeIdempotent: namespace must be a non-empty string');
  }
  if (options.key !== undefined && !isValidIdempotencyKey(options.key)) {
    throw new TypeError('executeIdempotent: the key is not a valid idempotency key');
  }
  const settings = resolveSettings([
    options,
    profileOf(defaults, options.profile),
    defaults,
    fallback,
  ]);
  const codec = (options.codec ?? jsonCodec) as IdempotencyCodec<T>;
  const execute = async (signal: AbortSignal | undefined): Promise<IdempotencyExecution<T>> => ({
    status: 'executed',
    value: await operation(signal),
  });
  return runPreparedIdempotent<IdempotencyExecution<T>>(
    { settings, source: 'function', target: options.namespace, signal: options.signal },
    () => ({
      settings,
      source: 'function',
      target: options.namespace,
      namespace: options.namespace,
      unscopedKeyBehavior: options.unscopedKeyBehavior ?? 'reject',
      signal: options.signal,
      key: () => options.key,
      scope: () => options.scope,
      fingerprint: () => fingerprintOf(options.fingerprint),
      run: (signal) => execute(signal ?? options.signal),
      receivesSignal: true,
      // `run` only returns `executed`; rejections and replays never reach `complete`.
      complete: (output) => completion((output as { value: T }).value, codec, settings),
      unavailable: (payload) => payload === RESULT_UNAVAILABLE_PAYLOAD,
      replay: (payload) => ({ status: 'replayed', value: codec.deserialize(payload) }),
      reject: (code) => ({
        status: statusOf[code as RejectedCode],
        error: idempotencyErrors.forCode(code, settings.retryAfterMs),
      }),
    }),
    () => execute(options.signal),
  );
}

/**
 * Runs an operation that does not return a `Result` once per key; later calls get the stored
 * value back, decoded by the codec.
 *
 * ```ts
 * const outcome = await executeIdempotent((signal) => sendEmail(to, signal), {
 *   store,
 *   namespace: 'welcome-email',
 *   key: await idempotencyKeys.for('welcome', userId),
 *   scope: idempotencyScopes.user(userId),
 * });
 * if (outcome.status === 'executed' || outcome.status === 'replayed') use(outcome.value);
 * else retryLater(outcome.error);
 * ```
 *
 * - The operation gets the lease signal (aborted when the reservation is lost) or, without one,
 *   `options.signal`.
 * - An operation that throws keeps the key in flight until the lease ends; the error propagates.
 * - `off` and `observe` always run the operation and answer `executed`.
 * - Rejected statuses: `inFlight` (retry later), `keyReused` (other `fingerprint`), `scopeRequired`
 *   (no scope with `unscopedKeyBehavior: 'reject'`), `reservationLost` (the key was released,
 *   retry), `resultUnavailable` (the operation ran but the codec could not serialize its value).
 *
 * Rejects with `TypeError` for an empty namespace or an invalid key, and when no store is given
 * or a duration is out of range.
 */
export function executeIdempotent<T>(
  operation: (signal?: AbortSignal) => T | Promise<T>,
  options: ExecuteIdempotentOptions<T>,
): Promise<IdempotencyExecution<T>> {
  return runExecute(operation, options, undefined);
}

/** Profile that {@link processMessage} uses when the `createIdempotency` defaults define it. */
export const MESSAGING_PROFILE = 'messaging';

/**
 * Retention of {@link processMessage} when neither the call, a profile nor the
 * `createIdempotency` defaults set one: 7 days.
 */
export const DEFAULT_MESSAGING_RETENTION_MS = 604_800_000;

/** Options of {@link processMessage}. */
export interface ProcessMessageOptions extends IdempotencySettings {
  /** Name of the consumer; two consumers of the same message are deduplicated apart. */
  readonly consumer: string;
  /** The message id from the broker or the event. */
  readonly messageId: string;
  /**
   * The owner of the message (tenant, account), or `idempotencyScopes.global`. A missing scope
   * rejects with `TypeError`: a message is never deduplicated across owners by accident.
   */
  readonly scope: IdempotencyScope | null | undefined;
  /** Profile of the `createIdempotency` defaults. Default: `messaging` when it is defined. */
  readonly profile?: string | undefined;
  /** The caller's abort signal, passed to the store and to the handler. */
  readonly signal?: AbortSignal | undefined;
}

/**
 * Outcome of {@link processMessage}. `executed` and `replayed` carry the handler's result; a
 * rejection (most often `inFlight`: another delivery is processing the message) means redeliver
 * later.
 */
export type InboxOutcome<T> =
  | { readonly status: 'executed'; readonly result: Result<T> }
  | { readonly status: 'replayed'; readonly result: Result<T> }
  | IdempotencyRejection;

const resultCodec: IdempotencyCodec<Result<unknown>> = {
  serialize: (result) => jsonResultSerializer.serialize(result),
  deserialize: (payload) => {
    const result = jsonResultSerializer.deserialize(payload);
    if (result === undefined) throw new TypeError('idempotency: the stored record is not a result');
    return result;
  },
  // A failure is released, so a redelivery runs the handler again.
  classify: (result) => (result.ok ? 'store' : 'release'),
};

/** @internal Shared by `processMessage` and `createIdempotency`. */
export async function runProcessMessage<T>(
  handler: (signal?: AbortSignal) => Result<T> | Promise<Result<T>>,
  options: ProcessMessageOptions,
  defaults: IdempotencyDefaults | undefined,
): Promise<InboxOutcome<T>> {
  if (options.scope == null) throw new TypeError('processMessage: a scope is required');
  for (const [name, value] of [
    ['consumer', options.consumer],
    ['messageId', options.messageId],
  ] as const) {
    if (typeof value !== 'string' || value === '') {
      throw new TypeError(`processMessage: ${name} must be a non-empty string`);
    }
  }
  const profile =
    options.profile ??
    (defaults?.profiles !== undefined && Object.hasOwn(defaults.profiles, MESSAGING_PROFILE)
      ? MESSAGING_PROFILE
      : undefined);
  const outcome = await runExecute<Result<T>>(
    handler,
    {
      ...options,
      profile,
      namespace: `messaging:${options.consumer}`,
      key: await idempotencyKeys.fromMessage(options.messageId, options.consumer),
      // The message id is authoritative: a redelivery serialized differently is still a duplicate.
      fingerprint: 'message',
      codec: resultCodec as IdempotencyCodec<Result<T>>,
    },
    defaults,
    profile === undefined ? { retentionMs: DEFAULT_MESSAGING_RETENTION_MS } : undefined,
  );
  if (outcome.status === 'executed' || outcome.status === 'replayed') {
    return { status: outcome.status, result: outcome.value };
  }
  return outcome;
}

/**
 * Inbox for a message consumer: runs the handler once per `(consumer, scope, messageId)`. Brokers
 * deliver at least once; a duplicate gets the stored result back without running the handler.
 *
 * ```ts
 * const outcome = await processMessage((signal) => applyInvoice(message, signal), {
 *   store,
 *   consumer: 'billing.invoice-created',
 *   messageId: message.id,
 *   scope: idempotencyScopes.tenant(message.tenantId),
 * });
 * if (outcome.status === 'executed' || outcome.status === 'replayed') {
 *   if (outcome.result.ok) ack(); else nack();
 * } else nack(); // inFlight: another delivery is processing it
 * ```
 *
 * - Namespace `messaging:{consumer}`, key `idempotencyKeys.fromMessage(messageId, consumer)` and a
 *   constant fingerprint.
 * - A success is stored; a failure is released, so a redelivery runs the handler again. A handler
 *   that throws keeps the message in flight until the lease ends.
 * - Retention: the call's `retentionMs`, then the `messaging` profile of `createIdempotency`, then
 *   the instance's `retentionMs`, otherwise {@link DEFAULT_MESSAGING_RETENTION_MS} (7 days).
 *
 * Rejects with `TypeError` for a missing scope, an empty consumer, a message id that is not a
 * well-formed string, and when no store is given.
 */
export function processMessage<T>(
  handler: (signal?: AbortSignal) => Result<T> | Promise<Result<T>>,
  options: ProcessMessageOptions,
): Promise<InboxOutcome<T>> {
  return runProcessMessage(handler, options, undefined);
}
