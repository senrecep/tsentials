import { throwIfAborted } from '../result/abort.js';
import type { Result } from '../result/result.js';
import type { DateTimeProvider } from '../time/date-time-provider.js';
import { type OutboxEventRegistry, toOutboxMessages } from './registry.js';
import type { OutboxEvent, OutboxStore } from './types.js';

/**
 * An object that records events, such as an aggregate with
 * `pullEvents() { return this.events.splice(0); }`.
 */
export interface OutboxEventSource<E extends OutboxEvent = OutboxEvent> {
  /** Returns the recorded events and forgets them. */
  pullEvents(): readonly E[];
  /** Optional. Puts pulled events back when the save does not commit. */
  restoreEvents?(events: readonly E[]): void;
}

/** Options of {@link saveWithOutbox}. */
export interface SaveWithOutboxOptions<E extends OutboxEvent, Tx, R> {
  readonly store: OutboxStore<Tx>;
  readonly registry: OutboxEventRegistry<E>;
  /**
   * Runs `work` in one database transaction: commit when it resolves, roll back when it
   * rejects. The rejection must reach the caller unchanged.
   */
  readonly transaction: (work: (tx: Tx) => Promise<Result<R>>) => Promise<Result<R>>;
  /** The business write, in `tx`. A failure rolls the transaction back. */
  readonly save: (tx: Tx) => Result<R> | Promise<Result<R>>;
  readonly clock?: DateTimeProvider | undefined;
  readonly signal?: AbortSignal | undefined;
}

class Rollback<R> {
  constructor(readonly result: Result<R>) {}
}

/**
 * Pulls the events of `sources`, then runs `save(tx)` and `store.add(messages, { tx })` in one
 * transaction, so the business change and its messages commit together or not at all. The
 * store must write in the given `tx`; `InMemoryOutboxStore` ignores it.
 *
 * Returns the result of `save`. When `save` fails, the transaction is rolled back and the
 * failure is returned. A throw (including a caller abort) rejects after the rollback. In both
 * cases the pulled events are given back to sources that have `restoreEvents`; others lose
 * them, so load such objects again before you retry.
 */
export async function saveWithOutbox<E extends OutboxEvent, Tx, R>(
  sources: readonly OutboxEventSource<E>[],
  options: SaveWithOutboxOptions<E, Tx, R>,
): Promise<Result<R>> {
  const { store, registry, transaction, save, clock, signal } = options;
  throwIfAborted(signal);
  const pulled = sources.map((source) => [source, source.pullEvents()] as const);
  let committed = false;
  try {
    const messages = toOutboxMessages(
      pulled.flatMap(([, events]) => events),
      registry,
      clock,
    );
    const result = await transaction(async (tx) => {
      const saved = await save(tx);
      if (!saved.ok) throw new Rollback(saved);
      if (messages.length > 0) await store.add(messages, { tx, signal });
      return saved;
    });
    committed = true;
    return result;
  } catch (error) {
    if (error instanceof Rollback) return error.result as Result<R>;
    throw error;
  } finally {
    if (!committed) {
      for (const [source, events] of pulled) source.restoreEvents?.(events);
    }
  }
}
