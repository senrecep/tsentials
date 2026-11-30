// Start Postgres first: docker run --rm -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:17-alpine
// Then: npm install && npm test   (DATABASE_URL overrides postgres://postgres:postgres@localhost:5432/postgres)
import { after, before, describe, it } from 'node:test';
import pg from 'pg';
import {
  describeIdempotencyStoreContract,
  SqlIdempotencyScripts,
  SqlIdempotencyStore,
} from 'tsentials/idempotency';

const pool = new pg.Pool({
  connectionString:
    process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres',
});

before(async () => {
  for (const statement of SqlIdempotencyScripts.postgres.createTable) await pool.query(statement);
});
after(() => pool.end());

// The store uses the database clock, so the suite waits in real time with short leases.
describeIdempotencyStoreContract(
  'SqlIdempotencyStore (pg)',
  () => new SqlIdempotencyStore(pool),
  { describe, it },
  {
    leaseMs: 100,
    retentionMs: 300,
    advance: (ms) => new Promise((resolve) => setTimeout(resolve, ms + 50)),
  },
);

it('purges expired records', async () => {
  const store = new SqlIdempotencyStore(pool);
  await store.reserve({ namespace: 'purge', scope: 'global', key: 'k' }, 'fp', 10);
  await new Promise((resolve) => setTimeout(resolve, 50));
  if ((await store.purgeExpired()) < 1) throw new Error('expected at least one purged record');
});
