import { describeOutboxStoreContract } from '../../src/outbox/index.js';
import { createSqlOutboxStore, type SqlClientLike } from '../../src/outbox-sql/index.js';

type Sqlite = typeof import('node:sqlite');
const sqlite: Sqlite | undefined = await import('node:sqlite').catch(() => undefined);
const title =
  sqlite === undefined
    ? 'createSqlOutboxStore on node:sqlite (skipped: node:sqlite needs Node 22.13 or later)'
    : 'createSqlOutboxStore on node:sqlite';

const DDL = (table: string, c: (name: string) => string) => `
  CREATE TABLE ${table} (
    ${c('id')} TEXT PRIMARY KEY,
    ${c('type')} TEXT NOT NULL,
    ${c('content')} TEXT NOT NULL,
    ${c('occurred_at')} TEXT NOT NULL,
    ${c('next_attempt_at')} TEXT NOT NULL,
    ${c('attempts')} INTEGER NOT NULL DEFAULT 0,
    ${c('claim_token')} TEXT,
    ${c('lease_until')} TEXT,
    ${c('processed_at')} TEXT,
    ${c('dead_lettered_at')} TEXT,
    ${c('error')} TEXT
  )`;

function sqliteClient(ddl: string): SqlClientLike {
  const db = new (sqlite as Sqlite).DatabaseSync(':memory:');
  db.exec(ddl);
  return {
    query: async (sql, values) =>
      db.prepare(sql).all(...(values as (string | number | null)[])) as Record<string, unknown>[],
  };
}

describe.skipIf(sqlite === undefined)(title, () => {
  describeOutboxStoreContract(
    'createSqlOutboxStore (sqlite)',
    () =>
      createSqlOutboxStore({
        client: sqliteClient(DDL('outbox_messages', (n) => n)),
        dialect: 'sqlite',
      }),
    { describe, it },
  );

  describeOutboxStoreContract(
    'createSqlOutboxStore (sqlite, custom table and columns)',
    () =>
      createSqlOutboxStore({
        client: sqliteClient(DDL('main.events_out', (n) => `x_${n}`)),
        dialect: 'sqlite',
        table: 'main.events_out',
        columns: {
          id: 'x_id',
          type: 'x_type',
          content: 'x_content',
          occurredAt: 'x_occurred_at',
          nextAttemptAt: 'x_next_attempt_at',
          attempts: 'x_attempts',
          claimToken: 'x_claim_token',
          leaseUntil: 'x_lease_until',
          processedAt: 'x_processed_at',
          deadLetteredAt: 'x_dead_lettered_at',
          error: 'x_error',
        },
      }),
    { describe, it },
  );
});

describe('createSqlOutboxStore with driver values', () => {
  it('adds with the tx client and not with the store client', async () => {
    const calls: string[] = [];
    const recording = (name: string): SqlClientLike => ({
      query: async () => {
        calls.push(name);
        return [];
      },
    });
    const store = createSqlOutboxStore({ client: recording('client'), dialect: 'sqlite' });
    const at = new Date(0);
    await store.add([{ id: 'a', type: 'T', content: '{}', occurredAt: at, nextAttemptAt: at }], {
      tx: recording('tx'),
    });
    expect(calls).toEqual(['tx']);
  });

  it('reads Date, number and string columns and passes the signal', async () => {
    const signals: (AbortSignal | undefined)[] = [];
    const client: SqlClientLike = {
      query: async (_sql, _values, signal) => {
        signals.push(signal);
        return [
          {
            id: 'b',
            type: 'T',
            content: '{}',
            occurredAt: new Date(5),
            nextAttemptAt: 5,
            attempts: '2',
            claimToken: 't',
            leaseUntil: '1970-01-01T00:01:00.000Z',
            error: null,
          },
          {
            id: 'a',
            type: 'T',
            content: '{}',
            occurredAt: new Date(5),
            nextAttemptAt: new Date(5),
            attempts: 1,
            claimToken: 't',
            leaseUntil: new Date(60_000),
            error: 'boom',
          },
        ];
      },
    };
    const store = createSqlOutboxStore({ client, dialect: 'postgres' });
    const { signal } = new AbortController();
    const claimed = await store.claim(
      { token: 't', batchSize: 2, now: new Date(5), leaseUntil: new Date(60_000) },
      signal,
    );
    expect(claimed).toEqual([
      {
        id: 'a',
        type: 'T',
        content: '{}',
        occurredAt: new Date(5),
        nextAttemptAt: new Date(5),
        attempts: 1,
        claimToken: 't',
        leaseUntil: new Date(60_000),
        error: 'boom',
      },
      {
        id: 'b',
        type: 'T',
        content: '{}',
        occurredAt: new Date(5),
        nextAttemptAt: new Date(5),
        attempts: 2,
        claimToken: 't',
        leaseUntil: new Date(60_000),
      },
    ]);
    expect(claimed[1]).not.toHaveProperty('error');
    expect(signals).toEqual([signal]);
  });

  it('sorts claimed rows by occurredAt, then id', async () => {
    const row = (id: string, at: number) => ({
      id,
      type: 'T',
      content: '{}',
      occurredAt: at,
      nextAttemptAt: 0,
      attempts: 1,
      claimToken: 't',
      leaseUntil: 1,
      error: null,
    });
    const rows = [row('b', 1), row('c', 1), row('a', 2), row('a2', 1)];
    const store = createSqlOutboxStore({ client: { query: async () => rows }, dialect: 'sqlite' });
    const claimed = await store.claim({
      token: 't',
      batchSize: 4,
      now: new Date(0),
      leaseUntil: new Date(1),
    });
    expect(claimed.map((m) => m.id)).toEqual(['a2', 'b', 'c', 'a']);
  });

  it('sends no statement for an empty release', async () => {
    let calls = 0;
    const store = createSqlOutboxStore({
      client: {
        query: async () => {
          calls += 1;
          return [];
        },
      },
      dialect: 'sqlServer',
    });
    expect(await store.release([], 't')).toBe(0);
    expect(calls).toBe(0);
  });

  it('releases in chunks of 500 ids and sums the counts', async () => {
    const sizes: number[] = [];
    const store = createSqlOutboxStore({
      client: {
        query: async (_, values) => {
          sizes.push(values.length - 1);
          return values.slice(1).map((id) => ({ id }));
        },
      },
      dialect: 'sqlServer',
    });
    const ids = Array.from({ length: 1201 }, (_, i) => `m${i}`);
    expect(await store.release(ids, 't')).toBe(1201);
    expect(sizes).toEqual([500, 500, 201]);
  });

  it('throws TypeError for a bad dialect or name', () => {
    const client: SqlClientLike = { query: async () => [] };
    expect(() => createSqlOutboxStore({ client, dialect: 'mysql' as 'sqlite' })).toThrow(TypeError);
    expect(() => createSqlOutboxStore({ client, dialect: 'sqlite', table: 'a;b' })).toThrow(
      TypeError,
    );
  });
});
