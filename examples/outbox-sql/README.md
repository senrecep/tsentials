# Outbox SQL store on PostgreSQL

Runs the outbox store contract against a real PostgreSQL database with `pg`. The table comes from `schema.sql`, the same DDL as in [docs/OUTBOX.md](../../docs/OUTBOX.md).

```sh
docker run --rm -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:17-alpine
npm install
npm test
```

Set `DATABASE_URL` to use another database.
