#!/usr/bin/env bash
# Runs the database examples (examples/idempotency-redis, examples/idempotency-sql, examples/outbox-sql)
# against a running Redis and PostgreSQL, and the outbox SQL store against SQL Server when MSSQL_URL is set. CI runs the same steps in the "examples" job.
#
# Environment:
#   REDIS_URL     default redis://localhost:6379
#   DATABASE_URL  default postgres://postgres:postgres@localhost:5432/postgres
#   MSSQL_URL     optional, for example Server=localhost,1433;User Id=sa;Password=Str0ng!Passw0rd;Encrypt=false
#                 docker run -d --rm --name tsentials-mssql -e ACCEPT_EULA=Y -e 'MSSQL_SA_PASSWORD=Str0ng!Passw0rd' -p 1433:1433 mcr.microsoft.com/mssql/server:2022-latest
#
# Start both servers with Docker:
#   docker run -d --rm --name tsentials-redis -p 6379:6379 redis:7-alpine && docker run -d --rm --name tsentials-pg -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:17-alpine
#
# Usage: scripts/check-examples.sh   (from any directory)
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export REDIS_URL="${REDIS_URL:-redis://localhost:6379}"
export DATABASE_URL="${DATABASE_URL:-postgres://postgres:postgres@localhost:5432/postgres}"

cd "$root"
[ -d node_modules ] || npm ci
npm run build

# The two PostgreSQL examples share one database, so they run one after the other.
for example in idempotency-redis idempotency-sql outbox-sql; do
  echo "== examples/$example"
  (cd "examples/$example" && npm install --no-package-lock --no-audit --no-fund && npm test)
done

if [ -n "${MSSQL_URL:-}" ]; then
  echo "== examples/outbox-sql on SQL Server"
  (cd examples/outbox-sql && npm run test:mssql)
fi
