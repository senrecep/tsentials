import type { OutboxMessage, OutboxStore } from '../outbox/types.js';
import { throwIfAborted } from '../result/abort.js';
import {
  type OutboxSqlDialect,
  type OutboxSqlOptions,
  outboxStatements,
  type SqlQuery,
} from './sql.js';

/**
 * The one method a SQL outbox store needs: run a statement and return its rows as objects
 * keyed by column name (or alias). Statements that return nothing resolve to `[]`.
 *
 * ```ts ignore
 * const client: SqlClientLike = { query: async (sql, values) => (await pool.query(sql, values)).rows };
 * ```
 */
export interface SqlClientLike {
  query(
    sql: string,
    values: readonly unknown[],
    signal?: AbortSignal,
  ): Promise<readonly Record<string, unknown>[]>;
}

/** Options of {@link createSqlOutboxStore}. */
export interface SqlOutboxStoreOptions extends OutboxSqlOptions {
  /** Runs the claim and the writes after it. `add` uses the `tx` it receives instead. */
  readonly client: SqlClientLike;
  readonly dialect: OutboxSqlDialect;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

const RELEASE_CHUNK = 500;

const toDate = (value: unknown) => new Date(value as string | number | Date);

type ClaimedRow = Record<
  | 'id'
  | 'type'
  | 'content'
  | 'occurredAt'
  | 'nextAttemptAt'
  | 'attempts'
  | 'claimToken'
  | 'leaseUntil'
  | 'error',
  unknown
>;

function toMessage(row: ClaimedRow): OutboxMessage {
  const message: Mutable<OutboxMessage> = {
    id: String(row.id),
    type: String(row.type),
    content: String(row.content),
    occurredAt: toDate(row.occurredAt),
    nextAttemptAt: toDate(row.nextAttemptAt),
    attempts: Number(row.attempts),
    claimToken: String(row.claimToken),
    leaseUntil: toDate(row.leaseUntil),
  };
  if (row.error != null) message.error = String(row.error);
  return message;
}

const byOrder = (a: OutboxMessage, b: OutboxMessage) =>
  // Ids are unique, so two rows never compare equal.
  a.occurredAt.getTime() - b.occurredAt.getTime() || (a.id < b.id ? -1 : 1);

/**
 * An {@link OutboxStore} over a SQL table, for postgres, sqlServer or sqlite. Every call is
 * one statement: the claim is {@link outboxClaimSql}, and `complete`, `retry`, `deadLetter`
 * and `release` update only rows the token still holds and count the returned ids.
 *
 * `Tx` is a {@link SqlClientLike} bound to your transaction: `add(messages, { tx })` inserts
 * with it, so the messages commit with your change. Without `tx`, `add` uses `client`.
 * `add` writes all messages in one `INSERT`; a duplicate id rejects with the driver's error.
 *
 * `release` sends one statement per 500 ids.
 *
 * Throws `TypeError` for an unknown dialect, a table or column name that is not an identifier,
 * or two fields mapped to the same column.
 */
export function createSqlOutboxStore(options: SqlOutboxStoreOptions): OutboxStore<SqlClientLike> {
  const sql = outboxStatements(options.dialect, options);
  const { client } = options;
  const run = async (query: SqlQuery, signal: AbortSignal | undefined, on = client) => {
    throwIfAborted(signal);
    return on.query(query.sql, query.values, signal);
  };
  const held = async (query: SqlQuery, signal: AbortSignal | undefined) =>
    (await run(query, signal)).length > 0;

  return {
    async add(messages, addOptions) {
      throwIfAborted(addOptions?.signal);
      if (messages.length === 0) return;
      await run(sql.insert(messages), addOptions?.signal, addOptions?.tx ?? client);
    },
    async claim(request, signal) {
      return (await run(sql.claim(request), signal))
        .map((row) => toMessage(row as ClaimedRow))
        .sort(byOrder);
    },
    complete: (id, token, now, signal) =>
      held(sql.finish(id, token, [['processedAt', now]]), signal),
    retry: (id, token, nextAttemptAt, error, signal) =>
      held(
        sql.finish(id, token, [
          ['nextAttemptAt', nextAttemptAt],
          ['error', error],
        ]),
        signal,
      ),
    deadLetter: (id, token, now, error, signal) =>
      held(
        sql.finish(id, token, [
          ['deadLetteredAt', now],
          ['error', error],
        ]),
        signal,
      ),
    async release(ids, token, signal) {
      throwIfAborted(signal);
      const unique = [...new Set(ids)];
      if (unique.length === 0) return 0;
      let released = 0;
      // One parameter per id: chunks stay under the sqlServer limit of 2 100 parameters.
      for (let i = 0; i < unique.length; i += RELEASE_CHUNK) {
        const chunk = unique.slice(i, i + RELEASE_CHUNK);
        released += (await run(sql.release(chunk, token), signal)).length;
      }
      return released;
    },
  };
}
