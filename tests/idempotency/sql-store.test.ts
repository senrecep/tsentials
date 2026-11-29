import { describe, it } from 'vitest';
import { sha256Hex } from '../../src/idempotency/encoding.js';
import {
  describeIdempotencyStoreContract,
  idempotencyStorageKey,
  type SqlExecutor,
  SqlIdempotencyScripts,
  SqlIdempotencyStore,
  sqlIdempotencyStatements,
} from '../../src/idempotency/index.js';

// node:sqlite ships with Node 22.13 and later; older runtimes skip the real-database tests.
const sqlite = await import('node:sqlite').catch(() => undefined);

function sqliteExecutor(): SqlExecutor {
  const db = new sqlite!.DatabaseSync(':memory:');
  for (const statement of SqlIdempotencyScripts.sqlite.createTable) db.exec(statement);
  return {
    query: (sql, params) => ({
      rows: db.prepare(sql).all(...(params as import('node:sqlite').SQLInputValue[])),
    }),
  };
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe.skipIf(sqlite === undefined)(
  'SqlIdempotencyStore on node:sqlite (needs Node 22.13+)',
  () => {
    // The store reads the database clock, so the suite waits in real time with short leases.
    describeIdempotencyStoreContract(
      'SqlIdempotencyStore (sqlite)',
      () => new SqlIdempotencyStore(sqliteExecutor(), { dialect: 'sqlite' }),
      { describe, it },
      { leaseMs: 100, retentionMs: 300, advance: (ms) => sleep(ms + 50) },
    );

    it('purges expired records by the database clock', async () => {
      const store = new SqlIdempotencyStore(sqliteExecutor(), { dialect: 'sqlite' });
      const key = { namespace: 'n', scope: 'global', key: 'k' };
      await store.reserve(key, 'fp', 20);
      await store.reserve({ ...key, key: 'live' }, 'fp', 60_000);
      expect(await store.purgeExpired()).toBe(0);
      await sleep(40);
      expect(await store.purgeExpired()).toBe(1);
      expect((await store.reserve({ ...key, key: 'live' }, 'fp', 10)).status).toBe('inFlight');
    });

    it('accepts a reserved word as the table name', async () => {
      const db = new sqlite!.DatabaseSync(':memory:');
      for (const s of sqlIdempotencyStatements('sqlite', 'order').createTable) db.exec(s);
      const store = new SqlIdempotencyStore(
        { query: (sql, params) => ({ rows: db.prepare(sql).all(...(params as never[])) }) },
        { dialect: 'sqlite', table: 'order' },
      );
      expect(
        (await store.reserve({ namespace: 'n', scope: 's', key: 'k' }, 'fp', 1_000)).status,
      ).toBe('reserved');
    });

    it('uses a custom table', async () => {
      const db = new sqlite!.DatabaseSync(':memory:');
      for (const s of sqlIdempotencyStatements('sqlite', 'idem_custom').createTable) db.exec(s);
      const store = new SqlIdempotencyStore(
        { query: (sql, params) => ({ rows: db.prepare(sql).all(...(params as never[])) }) },
        { dialect: 'sqlite', table: 'idem_custom' },
      );
      expect(
        (await store.reserve({ namespace: 'n', scope: 's', key: 'k' }, 'fp', 1_000)).status,
      ).toBe('reserved');
      expect(db.prepare('SELECT count(*) AS n FROM idem_custom').get()).toEqual(
        expect.objectContaining({ n: 1 }),
      );
    });
  },
);

/** Records every query and answers with the queued rows. */
function fakeExecutor(...answers: { rows: unknown[]; rowCount?: number }[]) {
  const calls: { sql: string; params: readonly unknown[] }[] = [];
  const exec: SqlExecutor = {
    query: async (sql, params) => {
      calls.push({ sql, params });
      return answers.shift() ?? { rows: [] };
    },
  };
  return { exec, calls };
}

const key = { namespace: 'orders', scope: 'tenant:t1', key: 'k1' };

describe('SqlIdempotencyStore statements', () => {
  it('uses postgres by default, with the key hash and the database clock', async () => {
    const { exec, calls } = fakeExecutor({ rows: [{ ok: 1 }] });
    const store = new SqlIdempotencyStore(exec, { tokenFactory: () => 'tok' });
    expect(await store.reserve(key, 'fp', 1_000.5)).toEqual({ status: 'reserved', token: 'tok' });
    const hash = await sha256Hex(idempotencyStorageKey(key));
    expect(hash).toHaveLength(64);
    expect(calls[0]).toEqual({
      sql: SqlIdempotencyScripts.postgres.reserve,
      params: [hash, 'tok', 'fp', 1_001],
    });
    expect(calls[0]!.sql).toContain('clock_timestamp()');
    expect(calls[0]!.sql).toContain('$4::bigint');
    expect(SqlIdempotencyScripts.sqlite.reserve).toContain("julianday('now')");
    expect(SqlIdempotencyScripts.sqlite.reserve).toContain('?4');
  });

  it('classifies a conflict from the live row and retries when it vanished', async () => {
    const { exec } = fakeExecutor(
      { rows: [] },
      { rows: [] },
      { rows: [] },
      { rows: [{ fingerprint: 'fp', payload: 'done' }] },
    );
    const store = new SqlIdempotencyStore(exec);
    expect(await store.reserve(key, 'fp', 10)).toEqual({ status: 'completed', payload: 'done' });

    const live = fakeExecutor(
      { rows: [] },
      { rows: [{ fingerprint: 'other', payload: null }] },
      { rows: [] },
      { rows: [{ fingerprint: 'fp', payload: null }] },
      { rows: [{ ok: 1 }, { ok: 1 }] },
    );
    const liveStore = new SqlIdempotencyStore(live.exec);
    expect(await liveStore.reserve(key, 'fp', 10)).toEqual({ status: 'mismatch' });
    expect(await liveStore.reserve(key, 'fp', 10)).toEqual({ status: 'inFlight' });
    expect(await liveStore.purgeExpired()).toBe(2);

    const kept = fakeExecutor();
    await expect(new SqlIdempotencyStore(kept.exec).reserve(key, 'fp', 10)).rejects.toThrow(
      'kept changing',
    );
    expect(kept.calls).toHaveLength(6);
  });

  it('reports complete, release, extend and purge from the returned rows', async () => {
    const { exec, calls } = fakeExecutor(
      { rows: [{ ok: 1 }] },
      { rows: [] },
      { rows: [{ ok: 1 }] },
      { rows: [], rowCount: 7 },
    );
    const store = new SqlIdempotencyStore(exec, { table: 'idem' });
    expect(await store.complete(key, 't', 'fp', 'p', 99.2)).toBe(true);
    expect(await store.release(key, 't')).toBe(false);
    expect(await store.extend(key, 't', 50)).toBe(true);
    expect(await store.purgeExpired()).toBe(7);
    expect(calls.map((c) => c.params.length)).toEqual([5, 2, 3, 0]);
    expect(calls[0]!.params[4]).toBe(100);
    expect(calls.every((c) => c.sql.includes(' "idem" '))).toBe(true);
  });

  it('checks the signal and the table and dialect names', async () => {
    const store = new SqlIdempotencyStore(fakeExecutor().exec);
    const signal = AbortSignal.abort(new Error('stop'));
    await expect(store.purgeExpired(signal)).rejects.toThrow('stop');
    await expect(store.extend(key, 't', 10, signal)).rejects.toThrow('stop');
    await expect(store.reserve(key, 'fp', 10, signal)).rejects.toThrow('stop');
    expect(
      () => new SqlIdempotencyStore(fakeExecutor().exec, { table: 'x; DROP TABLE y' }),
    ).toThrow(TypeError);
    expect(() => sqlIdempotencyStatements('postgres', 1 as never)).toThrow(TypeError);
    expect(() => sqlIdempotencyStatements('mysql' as never)).toThrow('unknown dialect');
    expect(() => sqlIdempotencyStatements('toString' as never)).toThrow('unknown dialect');
    expect(() => sqlIdempotencyStatements('postgres', 'a'.repeat(49))).toThrow(TypeError);
    expect(sqlIdempotencyStatements('postgres', 'a'.repeat(48)).createTable[1]).toContain(
      `"${'a'.repeat(48)}_expires_at_idx"`,
    );
  });

  it('checks the signal before each reserve attempt', async () => {
    const controller = new AbortController();
    const exec: SqlExecutor = {
      query: async (sql) => {
        // The insert lost and the live row vanished: abort before the next attempt.
        if (sql.startsWith('SELECT')) controller.abort(new Error('stop'));
        return { rows: [] };
      },
    };
    await expect(
      new SqlIdempotencyStore(exec).reserve(key, 'fp', 10, controller.signal),
    ).rejects.toThrow('stop');
  });
});
