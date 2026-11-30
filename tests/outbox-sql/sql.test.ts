import { outboxClaimSql } from '../../src/outbox-sql/index.js';
import { outboxStatements } from '../../src/outbox-sql/sql.js';

const now = new Date('2026-01-01T00:00:00Z');
const leaseUntil = new Date('2026-01-01T00:05:00Z');
const request = { token: 'tok', batchSize: 50, now, leaseUntil };

const RETURNED =
  '"id" AS "id", "type" AS "type", "content" AS "content", "occurred_at" AS "occurredAt", ' +
  '"next_attempt_at" AS "nextAttemptAt", "attempts" AS "attempts", "claim_token" AS "claimToken", ' +
  '"lease_until" AS "leaseUntil", "error" AS "error"';

describe('outboxClaimSql', () => {
  it('builds the postgres claim with SKIP LOCKED and numbered placeholders', () => {
    expect(outboxClaimSql('postgres', request)).toEqual({
      sql:
        'UPDATE "outbox_messages" SET "claim_token" = $1, "lease_until" = $2, "attempts" = "attempts" + 1 ' +
        'WHERE "id" IN (SELECT "id" FROM "outbox_messages" WHERE "processed_at" IS NULL AND ' +
        '"dead_lettered_at" IS NULL AND "next_attempt_at" <= $3 AND ("lease_until" IS NULL OR ' +
        '"lease_until" <= $4) ORDER BY "occurred_at", "id" LIMIT $5 FOR UPDATE SKIP LOCKED) ' +
        `RETURNING ${RETURNED}`,
      values: ['tok', leaseUntil, now, now, 50],
    });
  });

  it('builds the sqlite claim with ? placeholders and ISO dates', () => {
    const { sql, values } = outboxClaimSql('sqlite', request);
    expect(sql).not.toContain('FOR UPDATE');
    expect(sql).toContain('LIMIT ?)');
    expect(sql.match(/\?/g)).toHaveLength(5);
    expect(values).toEqual([
      'tok',
      '2026-01-01T00:05:00.000Z',
      '2026-01-01T00:00:00.000Z',
      '2026-01-01T00:00:00.000Z',
      50,
    ]);
  });

  it('builds the sqlServer claim as an updatable CTE with OUTPUT', () => {
    const { sql, values } = outboxClaimSql('sqlServer', request, {
      table: 'dbo.outbox',
      columns: { occurredAt: 'OccurredAt' },
    });
    expect(sql).toBe(
      'WITH due AS (SELECT TOP (@p1) * FROM [dbo].[outbox] WITH (ROWLOCK, UPDLOCK, READPAST) ' +
        'WHERE [processed_at] IS NULL AND [dead_lettered_at] IS NULL AND [next_attempt_at] <= @p2 ' +
        'AND ([lease_until] IS NULL OR [lease_until] <= @p3) ORDER BY [OccurredAt], [id]) ' +
        'UPDATE due SET [claim_token] = @p4, [lease_until] = @p5, [attempts] = [attempts] + 1 ' +
        'OUTPUT inserted.[id] AS [id], inserted.[type] AS [type], inserted.[content] AS [content], ' +
        'inserted.[OccurredAt] AS [occurredAt], inserted.[next_attempt_at] AS [nextAttemptAt], ' +
        'inserted.[attempts] AS [attempts], inserted.[claim_token] AS [claimToken], ' +
        'inserted.[lease_until] AS [leaseUntil], inserted.[error] AS [error]',
    );
    expect(values).toEqual([50, now, now, 'tok', leaseUntil]);
  });

  it.each([
    ['a table with a quote', { table: 'out"box' }],
    ['a table with three parts', { table: 'a.b.c' }],
    ['an empty table', { table: '' }],
    ['a column starting with a digit', { columns: { id: '1id' } }],
    ['a column with a space', { columns: { error: 'last error' } }],
  ])('throws TypeError for %s', (_, options) => {
    expect(() => outboxClaimSql('postgres', request, options)).toThrow(TypeError);
  });

  it('throws TypeError when two fields map to the same column', () => {
    const columns = { processedAt: 'done_at', deadLetteredAt: 'DONE_AT' };
    expect(() => outboxClaimSql('sqlServer', request, { columns })).toThrow(
      'Two outbox fields map to the column [DONE_AT].',
    );
    expect(() => outboxClaimSql('sqlite', request, { columns })).toThrow(TypeError);
    expect(() => outboxClaimSql('postgres', request, { columns })).not.toThrow();
    expect(() => outboxClaimSql('postgres', request, { columns: { error: 'id' } })).toThrow(
      TypeError,
    );
  });

  it('throws TypeError for an unknown dialect', () => {
    expect(() => outboxClaimSql('mysql' as 'postgres', request)).toThrow(
      "Unknown outbox SQL dialect 'mysql'",
    );
  });
});

describe('outbox write statements', () => {
  it('fences sqlServer writes by token and outputs the id before WHERE', () => {
    const s = outboxStatements('sqlServer');
    expect(s.finish('m', 'tok', [['processedAt', now]])).toEqual({
      sql:
        'UPDATE [outbox_messages] SET [processed_at] = @p1, [claim_token] = NULL, [lease_until] = NULL ' +
        'OUTPUT inserted.[id] AS [id] WHERE [id] = @p2 AND [claim_token] = @p3',
      values: [now, 'm', 'tok'],
    });
    expect(s.release(['a', 'b'], 'tok').sql).toBe(
      'UPDATE [outbox_messages] SET [claim_token] = NULL, [lease_until] = NULL, [attempts] = [attempts] - 1 ' +
        'OUTPUT inserted.[id] AS [id] WHERE [claim_token] = @p1 AND [id] IN (@p2, @p3)',
    );
  });

  it('inserts every message in one postgres statement', () => {
    const at = new Date(0);
    const m = { id: 'a', type: 'T', content: '{}', occurredAt: at, nextAttemptAt: at };
    expect(outboxStatements('postgres').insert([m, { ...m, id: 'b' }])).toEqual({
      sql:
        'INSERT INTO "outbox_messages" ("id", "type", "content", "occurred_at", "next_attempt_at", "attempts") ' +
        'VALUES ($1, $2, $3, $4, $5, 0), ($6, $7, $8, $9, $10, 0)',
      values: ['a', 'T', '{}', at, at, 'b', 'T', '{}', at, at],
    });
  });
});
