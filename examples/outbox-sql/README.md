# Outbox SQL store on PostgreSQL and SQL Server

Runs the outbox store contract against a real database: PostgreSQL with `pg`, and SQL Server with `mssql`. The tables come from `schema.sql` and `schema.mssql.sql`, the same DDL as in [docs/OUTBOX.md](../../docs/OUTBOX.md).

PostgreSQL:

```sh
docker run --rm -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:17-alpine
npm install
npm test
```

SQL Server:

```sh
docker run --rm -e ACCEPT_EULA=Y -e 'MSSQL_SA_PASSWORD=Str0ng!Passw0rd' -p 1433:1433 mcr.microsoft.com/mssql/server:2022-latest
npm install
npm run test:mssql
```

Set `DATABASE_URL` or `MSSQL_URL` to use another database.
