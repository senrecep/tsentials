import { throwIfAborted } from '../result/abort.js';

/**
 * Work to run after a commit. A queued callback gets `undefined` as its signal: the request that
 * registered it may be gone by the time the transaction commits.
 */
export type CommitCallback = (signal: AbortSignal | undefined) => void | Promise<void>;

/** Registers work that must run only after the outermost transaction commits. */
export interface TransactionCallbacks {
  /**
   * Queues `callback` until the outermost open unit commits. A rollback drops it.
   * With no open unit, it runs now with `signal`, and the returned promise settles with it.
   * An aborted `signal` rejects with `signal.reason` in both cases.
   */
  onCommitted(callback: CommitCallback, signal?: AbortSignal | undefined): Promise<void>;
}

/** The queue behind {@link TransactionCallbacks}, driven by whoever opens and closes units. */
export interface CommitCallbacks extends TransactionCallbacks {
  /** Number of open units. */
  readonly depth: number;
  /** Opens a unit and returns its mark, to pass to {@link complete}. */
  begin(): number;
  /**
   * Closes the unit opened by `begin()`. `committed: false` drops the callbacks queued since
   * `mark`. When the outermost unit commits, the queued callbacks run in order, one at a time.
   * Every callback runs; when any fails, the promise rejects with an `AggregateError`
   * whose message ends with "The transaction is committed.".
   * Throws when no unit is open.
   */
  complete(mark: number, committed: boolean): Promise<void>;
}

/**
 * Creates an after-commit callback queue. Create one per request or unit of work; it is not
 * safe to share between concurrent requests.
 */
export function createCommitCallbacks(): CommitCallbacks {
  let queue: CommitCallback[] = [];
  let depth = 0;

  const drain = async (callbacks: readonly CommitCallback[]): Promise<void> => {
    const errors: unknown[] = [];
    for (const callback of callbacks) {
      try {
        await callback(undefined);
      } catch (e) {
        errors.push(e);
      }
    }
    if (errors.length > 0) {
      throw new AggregateError(
        errors,
        `${errors.length} of ${callbacks.length} after-commit callbacks failed. The transaction is committed.`,
      );
    }
  };

  return {
    get depth() {
      return depth;
    },
    begin() {
      depth++;
      return queue.length;
    },
    complete(mark, committed) {
      if (depth === 0) throw new Error('complete() was called without an open unit.');
      depth--;
      if (!committed) {
        queue.length = Math.min(mark, queue.length);
        return Promise.resolve();
      }
      if (depth > 0) return Promise.resolve();
      const callbacks = queue;
      queue = [];
      return drain(callbacks);
    },
    async onCommitted(callback, signal) {
      throwIfAborted(signal);
      if (depth > 0) {
        queue.push(callback);
        return;
      }
      await callback(signal);
    },
  };
}

/**
 * Connects the runner to a database client. `transaction` opens a top-level transaction, runs
 * `fn` and commits when `fn` resolves (rolls back when it rejects). `nested` opens a savepoint
 * inside `tx`. Without `nested`, an inner unit joins the outer transaction.
 *
 * An adapter may call `fn` again only for transient database errors (deadlock, serialization
 * failure); the callbacks of the failed attempt are dropped. It must not retry other errors,
 * including the value the runner throws to roll back, and must reject with the thrown value
 * unchanged.
 */
export interface TransactionAdapter<Tx> {
  transaction<T>(fn: (tx: Tx) => Promise<T>, signal: AbortSignal | undefined): Promise<T>;
  nested?<T>(tx: Tx, fn: (tx: Tx) => Promise<T>, signal: AbortSignal | undefined): Promise<T>;
}

/** Options of {@link TransactionRunner.execute}. */
export interface TransactionOptions<T> {
  /**
   * Commits when it returns true; otherwise the unit rolls back and `execute` still resolves
   * with the value. Default: commit unless the value is a failed `Result` (`ok === false`).
   */
  readonly shouldCommit?: ((value: T) => boolean) | undefined;
  readonly signal?: AbortSignal | undefined;
}

/** Runs units of work in transactions and runs after-commit callbacks. */
export interface TransactionRunner<Tx> extends TransactionCallbacks {
  /**
   * Runs `work` in a transaction: a top-level one, or a savepoint (or the outer transaction)
   * when a unit is already open on this runner. Rejects with what `work` throws, after rolling
   * back. A caller abort before the start rejects with `signal.reason`.
   *
   * Without `nested`, an inner unit that rolls back (throws, or `shouldCommit` is false) cannot
   * undo its writes alone, so it marks the whole transaction for rollback: the outermost
   * `execute` then rolls back and rejects, unless its own `shouldCommit` already rolls back.
   *
   * An `AggregateError` means the data is committed and only after-commit callbacks failed:
   * never retry it. Retry only the outermost `execute`, and only on transient errors.
   */
  execute<T>(
    work: (tx: Tx, signal: AbortSignal | undefined) => Promise<T>,
    options?: TransactionOptions<T>,
  ): Promise<T>;
  /** The transaction of the innermost open unit, or `undefined`. */
  current(): Tx | undefined;
  /** Number of open units. */
  readonly depth: number;
}

const isFailedResult = (value: unknown): boolean =>
  typeof value === 'object' &&
  value !== null &&
  (value as { ok?: unknown }).ok === false &&
  Array.isArray((value as { errors?: unknown }).errors);

const commitUnlessFailed = (value: unknown): boolean => !isFailedResult(value);

/** Thrown inside the adapter's `fn` to roll back a unit whose `shouldCommit` returned false. */
class RollbackSignal {
  constructor(readonly value: unknown) {}
}

/**
 * Creates a transaction runner over `adapter`. Create one per request: `execute` calls on one
 * runner must not run concurrently (nested calls from inside `work`, awaited one at a time, are fine).
 */
export function createTransactionRunner<Tx>(
  adapter: TransactionAdapter<Tx>,
): TransactionRunner<Tx> {
  const callbacks = createCommitCallbacks();
  const stack: Tx[] = [];
  // Set when a joined unit (no `nested`) rolls back: its writes can only go with the whole transaction.
  let rollbackOnly = false;

  const open = <T>(fn: (tx: Tx) => Promise<T>, signal: AbortSignal | undefined): Promise<T> => {
    const outer = stack.at(-1);
    if (outer === undefined) return adapter.transaction(fn, signal);
    if (adapter.nested !== undefined) return adapter.nested(outer, fn, signal);
    return fn(outer);
  };

  return {
    get depth() {
      return callbacks.depth;
    },
    current: () => stack.at(-1),
    onCommitted: (callback, signal) => callbacks.onCommitted(callback, signal),
    async execute<T>(
      work: (tx: Tx, signal: AbortSignal | undefined) => Promise<T>,
      options?: TransactionOptions<T>,
    ): Promise<T> {
      const signal = options?.signal;
      const shouldCommit = options?.shouldCommit ?? commitUnlessFailed;
      throwIfAborted(signal);
      const top = stack.length === 0;
      const joined = !top && adapter.nested === undefined;
      let mark: number | undefined;
      let rollback: RollbackSignal | undefined;
      let value: T;
      try {
        value = await open(async (tx) => {
          if (mark !== undefined) await callbacks.complete(mark, false);
          mark = callbacks.begin();
          if (top) rollbackOnly = false;
          stack.push(tx);
          try {
            const result = await work(tx, signal);
            if (shouldCommit(result)) {
              if (top && rollbackOnly) {
                throw new Error(
                  'A joined unit rolled back, so the whole transaction was rolled back. Give the adapter nested() to roll back only the inner unit.',
                );
              }
              return result;
            }
            rollback = new RollbackSignal(result);
            throw rollback;
          } finally {
            stack.pop();
          }
        }, signal);
      } catch (e) {
        if (joined) rollbackOnly = true;
        if (mark !== undefined) await callbacks.complete(mark, false);
        if (rollback !== undefined && e === rollback) return rollback.value as T;
        throw e;
      }
      if (mark !== undefined) await callbacks.complete(mark, true);
      return value;
    },
  };
}
