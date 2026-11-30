import type { AppError } from '../errors/index.js';
import type { MediatorLogger } from '../mediator/behaviors.js';
import { throwIfAborted } from '../result/abort.js';
import type { VoidResult } from '../result/result.js';
import { type DateTimeProvider, SystemDateTimeProvider } from '../time/date-time-provider.js';
import { uuidv7 } from '../uuid/index.js';
import type { OutboxEventRegistry } from './registry.js';
import type { OutboxEvent, OutboxMessage, OutboxStore } from './types.js';

/** Error text written when a message's last attempt ended without a result (a crash). */
export const OUTBOX_LAST_LEASE_ENDED = 'The lease of the last attempt ended without a result.';

/** What a handler gets besides the event. */
export interface OutboxHandlerContext {
  readonly message: OutboxMessage;
  /** The caller's signal of `processBatch`. */
  readonly signal?: AbortSignal | undefined;
}

/** Publishes one event. A failure or a throw is a failed attempt. */
export type OutboxHandler<E extends OutboxEvent> = (
  event: E,
  context: OutboxHandlerContext,
) => VoidResult | Promise<VoidResult>;

/** Logger of the outbox module; same shape as the mediator logger. */
export type OutboxLogger = MediatorLogger;

/** Options of {@link createOutboxProcessor}. */
export interface OutboxProcessorOptions<E extends OutboxEvent> {
  readonly store: OutboxStore<never>;
  readonly registry: OutboxEventRegistry<E>;
  readonly handler: OutboxHandler<E>;
  readonly clock?: DateTimeProvider | undefined;
  /** Messages per claim. Default: 50. */
  readonly batchSize?: number | undefined;
  /** Attempts before a message is dead-lettered. Default: 10. */
  readonly maxAttempts?: number | undefined;
  /** How long a claim holds its messages. Default: 300 000 (5 minutes). */
  readonly leaseMs?: number | undefined;
  /** Delay after the first failed attempt; doubles each attempt. Default: 5 000. */
  readonly retryBaseDelayMs?: number | undefined;
  /** Largest retry delay. Default: 600 000 (10 minutes). */
  readonly retryMaxDelayMs?: number | undefined;
  /** Scales each retry delay by a random factor in [0.75, 1.25). Default: `true`. */
  readonly jitter?: boolean | undefined;
  /**
   * Replaces the default backoff: the delay in ms after failed attempt `attempt` (1-based). A
   * result that is not a finite number >= 0 falls back to the default backoff with a warning.
   */
  readonly retryDelay?: ((attempt: number) => number) | undefined;
  /** The stored error text is cut to this many characters. Default: 2 000. */
  readonly maxErrorLength?: number | undefined;
  /**
   * The text stored (and logged) for a thrown value. The default keeps only the error name, so
   * driver or broker messages with hosts or payload data are not stored; return
   * `${e.name}: ${e.message}` to keep the message.
   */
  readonly describeError?: ((error: unknown) => string) | undefined;
  readonly logger?: OutboxLogger | undefined;
}

/** Claims and publishes messages. Create one with {@link createOutboxProcessor}. */
export interface OutboxProcessor {
  readonly batchSize: number;
  /** Processes one batch. Returns the number of messages claimed. */
  processBatch(options?: { readonly signal?: AbortSignal | undefined }): Promise<number>;
}

/**
 * Exponential backoff: `baseMs * 2^(attempt - 1)`, capped at `maxMs`. With `jitter`, the
 * delay is scaled by a random factor in [0.75, 1.25) and capped again.
 */
export function outboxRetryBackoff(
  attempt: number,
  baseMs: number,
  maxMs: number,
  jitter = false,
): number {
  const delay = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt - 1));
  return Math.floor(jitter ? Math.min(maxMs, delay * (0.75 + 0.5 * Math.random())) : delay);
}

function checkRange(name: string, value: number, min: number, integer: boolean): number {
  if (!(value >= min) || !Number.isFinite(value) || (integer && !Number.isInteger(value))) {
    throw new RangeError(`${name} must be ${integer ? 'an integer' : 'a number'} >= ${min}.`);
  }
  return value;
}

const describeErrors = (errors: readonly AppError[]): string =>
  errors.map((e) => `${e.code}: ${e.description}`).join('; ');

const describeThrown = (error: unknown): string =>
  error instanceof Error ? error.name : `Thrown ${typeof error}`;

/**
 * Creates a processor that claims due messages, ordered by `occurredAt` then `id`, and passes
 * each event to `handler` one at a time.
 *
 * - Success: the message is completed.
 * - Failure, throw, unknown type or unreadable content: the message is retried after the
 *   backoff, or dead-lettered on attempt `maxAttempts`.
 * - A message claimed again after its last attempt ended without a result (a crash) is
 *   dead-lettered with {@link OUTBOX_LAST_LEASE_ENDED} and the handler does not run.
 * - When the lease ends before a message starts, the rest of the batch is released.
 * - A caller abort, or a store call that throws, rejects and records nothing for the message in
 *   progress (its claim stays until the lease ends); the messages not started yet are released.
 *
 * Delivery is at least once: handlers must be idempotent.
 */
export function createOutboxProcessor<E extends OutboxEvent>(
  options: OutboxProcessorOptions<E>,
): OutboxProcessor {
  const { store, registry, handler, logger } = options;
  const clock = options.clock ?? SystemDateTimeProvider;
  const batchSize = checkRange('batchSize', options.batchSize ?? 50, 1, true);
  const maxAttempts = checkRange('maxAttempts', options.maxAttempts ?? 10, 1, true);
  const leaseMs = checkRange('leaseMs', options.leaseMs ?? 300_000, 1, false);
  const baseMs = checkRange('retryBaseDelayMs', options.retryBaseDelayMs ?? 5_000, 0, false);
  const maxMs = checkRange('retryMaxDelayMs', options.retryMaxDelayMs ?? 600_000, 0, false);
  const maxErrorLength = checkRange('maxErrorLength', options.maxErrorLength ?? 2_000, 1, true);
  const jitter = options.jitter ?? true;
  const describeError = options.describeError ?? describeThrown;
  const backoff = (attempt: number) => outboxRetryBackoff(attempt, baseMs, maxMs, jitter);

  const warn = (message: string, properties: Record<string, unknown>): void => {
    if (logger && (logger.isEnabled?.('warning') ?? true))
      logger.log('warning', message, properties);
  };

  const retryDelay = (attempt: number): number => {
    if (!options.retryDelay) return backoff(attempt);
    const delay = options.retryDelay(attempt);
    if (Number.isFinite(delay) && delay >= 0) return delay;
    warn('Outbox retryDelay returned an invalid delay; used the default backoff', { delay });
    return backoff(attempt);
  };

  const attempt = async (
    message: OutboxMessage,
    signal: AbortSignal | undefined,
  ): Promise<string | undefined> => {
    const parsed = registry.parse(message.type, message.content);
    if (!parsed.ok) return describeErrors(parsed.errors);
    try {
      const result = await handler(parsed.value, { message, signal });
      return result.ok ? undefined : describeErrors(result.errors);
    } catch (error) {
      return describeError(error);
    }
  };

  const processBatch = async (
    batchOptions: { readonly signal?: AbortSignal | undefined } = {},
  ): Promise<number> => {
    const { signal } = batchOptions;
    throwIfAborted(signal);
    const token = uuidv7(clock);
    const now = clock.utcNowMs();
    const leaseUntil = now + leaseMs;
    const messages = await store.claim(
      { token, batchSize, now: new Date(now), leaseUntil: new Date(leaseUntil) },
      signal,
    );

    // Index of the first message not started yet; released when the batch rejects.
    let next = 0;
    try {
      for (; next < messages.length; ) {
        const message = messages[next] as OutboxMessage;
        throwIfAborted(signal);
        if (clock.utcNowMs() >= leaseUntil) {
          const rest = messages.slice(next).map((m) => m.id);
          next = messages.length;
          const released = await store.release(rest, token, signal);
          warn('Outbox lease ended; released the rest of the batch', { released });
          break;
        }
        next += 1;

        let error: string | undefined;
        if (message.attempts > maxAttempts) {
          error = OUTBOX_LAST_LEASE_ENDED;
        } else {
          error = await attempt(message, signal);
          // Records nothing after a caller abort, whatever the handler did.
          throwIfAborted(signal);
        }

        const at = new Date(clock.utcNowMs());
        let held: boolean;
        if (error === undefined) {
          held = await store.complete(message.id, token, at, signal);
        } else {
          const text = error.length > maxErrorLength ? error.slice(0, maxErrorLength) : error;
          if (message.attempts >= maxAttempts) {
            held = await store.deadLetter(message.id, token, at, text, signal);
            if (held) {
              warn('Outbox message dead-lettered', {
                id: message.id,
                type: message.type,
                error: text,
              });
            }
          } else {
            const nextAttemptAt = new Date(at.getTime() + retryDelay(message.attempts));
            held = await store.retry(message.id, token, nextAttemptAt, text, signal);
          }
        }
        if (!held) warn('Outbox message lease lost', { id: message.id, type: message.type });
      }
    } catch (error) {
      // Gives the claim of unstarted messages back, with their attempt; writes no result.
      const rest = messages.slice(next).map((m) => m.id);
      if (rest.length > 0) await store.release(rest, token).catch(() => undefined);
      throw error;
    }
    return messages.length;
  };

  return { batchSize, processBatch };
}

/** Options of {@link runOutboxProcessor}. */
export interface RunOutboxProcessorOptions {
  /** Wait between batches when the last batch was not full. Default: 5 000. */
  readonly pollingIntervalMs?: number | undefined;
  /** Stops the loop: the returned promise rejects with `signal.reason`. */
  readonly signal?: AbortSignal | undefined;
  /**
   * Called when a batch rejects (for example, the database is down); the loop waits one
   * interval and goes on. Without it, the error stops the loop.
   */
  readonly onBatchError?: ((error: unknown) => void) | undefined;
}

const sleep = (ms: number, signal: AbortSignal | undefined): Promise<void> =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });

/**
 * Runs `processor` until `signal` aborts. A full batch is followed by the next one at once;
 * otherwise the loop waits `pollingIntervalMs`. The promise only settles by rejecting: with
 * `signal.reason` on abort, or with a batch error when there is no `onBatchError`.
 */
export async function runOutboxProcessor(
  processor: OutboxProcessor,
  options: RunOutboxProcessorOptions = {},
): Promise<never> {
  const { signal, onBatchError } = options;
  const pollingIntervalMs = checkRange(
    'pollingIntervalMs',
    options.pollingIntervalMs ?? 5_000,
    0,
    false,
  );
  for (;;) {
    throwIfAborted(signal);
    let claimed = 0;
    try {
      claimed = await processor.processBatch({ signal });
    } catch (error) {
      throwIfAborted(signal);
      if (!onBatchError) throw error;
      onBatchError(error);
    }
    if (claimed < processor.batchSize) await sleep(pollingIntervalMs, signal);
  }
}
