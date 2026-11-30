// Start Postgres first: docker run --rm -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:17-alpine
// Then: npm install && npm test   (DATABASE_URL overrides postgres://postgres:postgres@localhost:5432/postgres)
import { readFile } from 'node:fs/promises';
import { after, before, describe, it } from 'node:test';
import pg from 'pg';
import { describeOutboxStoreContract } from 'tsentials/outbox';
import { createSqlOutboxStore } from 'tsentials/outbox-sql';

const pool = new pg.Pool({
  connectionString:
    process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres',
});
const client = { query: async (sql, values) => (await pool.query(sql, values)).rows };

before(async () => {
  await pool.query('DROP TABLE IF EXISTS outbox_messages');
  await pool.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
});
after(() => pool.end());

// Every scenario claims all due messages, so each one starts from an empty table.
describeOutboxStoreContract(
  'createSqlOutboxStore (pg)',
  async () => {
    await pool.query('TRUNCATE outbox_messages');
    return createSqlOutboxStore({ client, dialect: 'postgres' });
  },
  { describe, it },
);
