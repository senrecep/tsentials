import { throwIfAborted } from '../result/abort.js';
import type {
  NewOutboxMessage,
  OutboxAddOptions,
  OutboxClaimRequest,
  OutboxMessage,
  OutboxStore,
} from './types.js';

type Row = {
  -readonly [K in keyof OutboxMessage]: OutboxMessage[K];
};

const copy = (row: Row): OutboxMessage => {
  const out: Row = {
    ...row,
    occurredAt: new Date(row.occurredAt),
    nextAttemptAt: new Date(row.nextAttemptAt),
  };
  if (row.leaseUntil) out.leaseUntil = new Date(row.leaseUntil);
  if (row.processedAt) out.processedAt = new Date(row.processedAt);
  if (row.deadLetteredAt) out.deadLetteredAt = new Date(row.deadLetteredAt);
  return out;
};

/**
 * An {@link OutboxStore} that keeps messages in memory, for tests and single-process demos. It
 * ignores `tx`, so it gives no atomicity with your database; use a store in your database for
 * that.
 */
export class InMemoryOutboxStore implements OutboxStore<unknown> {
  private readonly rows = new Map<string, Row>();

  async add(
    messages: readonly NewOutboxMessage[],
    options?: OutboxAddOptions<unknown>,
  ): Promise<void> {
    throwIfAborted(options?.signal);
    const ids = new Set<string>();
    for (const m of messages) {
      if (this.rows.has(m.id) || ids.has(m.id)) {
        throw new Error(`Outbox message '${m.id}' already exists.`);
      }
      ids.add(m.id);
    }
    for (const m of messages) {
      this.rows.set(m.id, {
        id: m.id,
        type: m.type,
        content: m.content,
        occurredAt: new Date(m.occurredAt),
        nextAttemptAt: new Date(m.nextAttemptAt),
        attempts: 0,
      });
    }
  }

  async claim(request: OutboxClaimRequest, signal?: AbortSignal): Promise<OutboxMessage[]> {
    throwIfAborted(signal);
    const now = request.now.getTime();
    const due = [...this.rows.values()]
      .filter(
        (r) =>
          !r.processedAt &&
          !r.deadLetteredAt &&
          r.nextAttemptAt.getTime() <= now &&
          (!r.leaseUntil || r.leaseUntil.getTime() <= now),
      )
      .sort(
        (a, b) =>
          // Ids are unique, so two rows never compare equal.
          a.occurredAt.getTime() - b.occurredAt.getTime() || (a.id < b.id ? -1 : 1),
      )
      .slice(0, request.batchSize);
    for (const r of due) {
      r.claimToken = request.token;
      r.leaseUntil = new Date(request.leaseUntil);
      r.attempts += 1;
    }
    return due.map(copy);
  }

  async complete(id: string, token: string, now: Date, signal?: AbortSignal): Promise<boolean> {
    throwIfAborted(signal);
    return this.finish(id, token, (r) => {
      r.processedAt = new Date(now);
    });
  }

  async retry(
    id: string,
    token: string,
    nextAttemptAt: Date,
    error: string,
    signal?: AbortSignal,
  ): Promise<boolean> {
    throwIfAborted(signal);
    return this.finish(id, token, (r) => {
      r.nextAttemptAt = new Date(nextAttemptAt);
      r.error = error;
    });
  }

  async deadLetter(
    id: string,
    token: string,
    now: Date,
    error: string,
    signal?: AbortSignal,
  ): Promise<boolean> {
    throwIfAborted(signal);
    return this.finish(id, token, (r) => {
      r.deadLetteredAt = new Date(now);
      r.error = error;
    });
  }

  async release(ids: readonly string[], token: string, signal?: AbortSignal): Promise<number> {
    throwIfAborted(signal);
    let released = 0;
    for (const id of new Set(ids)) {
      if (this.finish(id, token, (r) => (r.attempts -= 1))) released += 1;
    }
    return released;
  }

  /** Copies of every stored message, in insertion order. */
  messages(): OutboxMessage[] {
    return [...this.rows.values()].map(copy);
  }

  private finish(id: string, token: string, apply: (row: Row) => void): boolean {
    const row = this.rows.get(id);
    // A finished message has no claim token, so no token matches it.
    if (row === undefined || row.claimToken !== token) return false;
    apply(row);
    delete row.claimToken;
    delete row.leaseUntil;
    return true;
  }
}
