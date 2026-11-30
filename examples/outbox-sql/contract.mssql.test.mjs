// Start SQL Server first:
//   docker run --rm -e ACCEPT_EULA=Y -e 'MSSQL_SA_PASSWORD=Str0ng!Passw0rd' -p 1433:1433 mcr.microsoft.com/mssql/server:2022-latest
// Then: npm install && npm run test:mssql
// (MSSQL_URL overrides Server=localhost,1433;User Id=sa;Password=Str0ng!Passw0rd;Encrypt=false)
import { readFile } from 'node:fs/promises';
import { after, before, describe, it } from 'node:test';
import sql from 'mssql';
import { describeOutboxStoreContract } from 'tsentials/outbox';
import { createSqlOutboxStore } from 'tsentials/outbox-sql';

const pool = await sql.connect(
  process.env.MSSQL_URL ?? 'Server=localhost,1433;User Id=sa;Password=Str0ng!Passw0rd;Encrypt=false',
);
const client = {
  query: async (text, values) => {
    const request = pool.request();
    values.forEach((value, i) => {
      // The mssql default type for a Date is datetime, which rounds milliseconds.
      if (value instanceof Date) request.input(`p${i + 1}`, sql.DateTimeOffset, value);
      else request.input(`p${i + 1}`, value);
    });
    return (await request.query(text)).recordset ?? [];
  },
};

before(async () => {
  await pool.request().query('DROP TABLE IF EXISTS outbox_messages');
  await pool.request().query(await readFile(new URL('./schema.mssql.sql', import.meta.url), 'utf8'));
});
after(() => pool.close());

// Every scenario claims all due messages, so each one starts from an empty table.
describeOutboxStoreContract(
  'createSqlOutboxStore (mssql)',
  async () => {
    await pool.request().query('TRUNCATE TABLE outbox_messages');
    return createSqlOutboxStore({ client, dialect: 'sqlServer' });
  },
  { describe, it },
);
