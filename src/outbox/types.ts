/**
 * An event written to the outbox. `eventId` is the message id (a UUIDv7 from
 * {@link createOutboxEvent}), `type` selects the codec in the registry, and `occurredAt` orders
 * the messages. Extend it with your own fields.
 */
export interface OutboxEvent<TType extends string = string> {
  readonly eventId: string;
  readonly type: TType;
  readonly occurredAt: Date;
}

/** A message to add to the outbox: one serialised event. */
export interface NewOutboxMessage {
  readonly id: string;
  readonly type: string;
  readonly content: string;
  readonly occurredAt: Date;
  /** The message is claimed only when `nextAttemptAt <= now`. */
  readonly nextAttemptAt: Date;
}

/** A stored message as `claim` returns it. */
export interface OutboxMessage extends NewOutboxMessage {
  /** Number of claims so far, including the current one. */
  readonly attempts: number;
  readonly claimToken?: string | undefined;
  readonly leaseUntil?: Date | undefined;
  readonly processedAt?: Date | undefined;
  readonly deadLetteredAt?: Date | undefined;
  /** Text of the last failure, cut to the processor's `maxErrorLength`. */
  readonly error?: string | undefined;
}

/** What {@link OutboxStore.claim} takes. */
export interface OutboxClaimRequest {
  /** Fences every later call: only the holder of the token can complete, retry or release. */
  readonly token: string;
  readonly batchSize: number;
  readonly now: Date;
  readonly leaseUntil: Date;
}

/** Options of {@link OutboxStore.add}. */
export interface OutboxAddOptions<Tx> {
  /** The transaction of the business write. A SQL store must write the messages in it. */
  readonly tx?: Tx | undefined;
  readonly signal?: AbortSignal | undefined;
}

/**
 * Storage of outbox messages. `Tx` is the transaction type of your database client; the
 * in-memory store ignores it.
 *
 * - `add` writes new messages, in the caller's transaction when `tx` is given. A duplicate id
 *   rejects.
 * - `claim` takes up to `batchSize` messages that are not processed, not dead-lettered, due
 *   (`nextAttemptAt <= now`) and not under an unexpired lease, ordered by `occurredAt` then
 *   `id`. It sets `claimToken` and `leaseUntil` and adds 1 to `attempts`. Parallel claims never
 *   return the same message.
 * - `complete`, `retry` and `deadLetter` clear the claim and return `false` when the message is
 *   not held by `token` (another claim took it over, or it is finished).
 * - `release` clears the claim of unstarted messages and takes the attempt back.
 *
 * Check a store with `describeOutboxStoreContract`.
 */
export interface OutboxStore<Tx = unknown> {
  add(messages: readonly NewOutboxMessage[], options?: OutboxAddOptions<Tx>): Promise<void>;
  claim(request: OutboxClaimRequest, signal?: AbortSignal): Promise<OutboxMessage[]>;
  complete(id: string, token: string, now: Date, signal?: AbortSignal): Promise<boolean>;
  retry(
    id: string,
    token: string,
    nextAttemptAt: Date,
    error: string,
    signal?: AbortSignal,
  ): Promise<boolean>;
  deadLetter(
    id: string,
    token: string,
    now: Date,
    error: string,
    signal?: AbortSignal,
  ): Promise<boolean>;
  /** Returns the number of messages released. */
  release(ids: readonly string[], token: string, signal?: AbortSignal): Promise<number>;
}
