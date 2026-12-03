#!/bin/sh
# Applies <dir>/*.sql in name order, each exactly once, tracked in groma.schema_migration.
# Connection comes from libpq variables (PGHOST, PGUSER, PGPASSWORD, PGDATABASE).
set -eu
export PGOPTIONS="-c client_min_messages=warning"
dir="${1:?usage: migrate.sh <migrations-dir>}"

psql -v ON_ERROR_STOP=1 -q <<'SQL'
create schema if not exists groma;
create table if not exists groma.schema_migration (
  name        text primary key,
  applied_at  timestamptz not null default now()
);
SQL

for file in "$dir"/*.sql; do
  name="$(basename "$file")"
  if [ -n "$(psql -tAc "select 1 from groma.schema_migration where name = '$name'")" ]; then
    continue
  fi
  echo "applying $name"
  psql -v ON_ERROR_STOP=1 -q -f "$file"
  psql -v ON_ERROR_STOP=1 -q -c "insert into groma.schema_migration (name) values ('$name')"
done
echo "migrations up to date"
