#!/bin/sh
# Says which steps of the case's assignment are done, reading the case database (check.sql).
set -eu

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
set -a
. "$root/.env.case"
set +a

docker compose -p epsq-case -f "$root/compose-dev.yaml" --env-file "$root/.env.case" \
  exec -T db psql -U "$GROMA_DB_USER" -d "$GROMA_DB_NAME" -q -P footer=off <"$here/check.sql"
