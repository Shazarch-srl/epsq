#!/bin/sh
# Applies <dir>/*.sql in name order, each exactly once, tracked in epsq.schema_migration.
# Connection comes from libpq variables (PGHOST, PGUSER, PGPASSWORD, PGDATABASE).
set -eu
export PGOPTIONS="-c client_min_messages=warning"
dir="${1:?usage: migrate.sh <migrations-dir>}"

psql -v ON_ERROR_STOP=1 -q <<'SQL'
-- The ledger was the `groma` schema until 2026-12-07: a database from before keeps its ledger,
-- tracking table included, under the new name, so applied migrations are not applied again.
do $$
begin
  if to_regnamespace('groma') is not null and to_regnamespace('epsq') is null then
    alter schema groma rename to epsq;
  end if;
end $$;
create schema if not exists epsq;
create table if not exists epsq.schema_migration (
  name        text primary key,
  applied_at  timestamptz not null default now()
);
SQL

for file in "$dir"/*.sql; do
  name="$(basename "$file")"
  if [ -n "$(psql -tAc "select 1 from epsq.schema_migration where name = '$name'")" ]; then
    continue
  fi
  echo "applying $name"
  psql -v ON_ERROR_STOP=1 -q -f "$file"
  psql -v ON_ERROR_STOP=1 -q -c "insert into epsq.schema_migration (name) values ('$name')"
done
echo "migrations up to date"
