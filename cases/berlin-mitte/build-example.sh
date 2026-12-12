#!/bin/sh
# Builds the data of EPSq Desktop's Berlin Mitte example (ADR-0033) into .cache/example.sql:
# the tile, the terrain and map layers of references.json and the colleague's draft, as rows
# to load into a project EPSq has just prepared. Works in a database of its own, removed at
# the end: the case's stack is never touched. Needs Docker, and the repository installed.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
cache="$here/.cache"
tile=LoD2_392_5819
sum=2ee22ab8f9780e47100d332771d11ad72f8eaaa4b06168ad398819f5092282fc
name=epsq-example-build
image=$(sed -n 's/.*image: \(3dcitydb\/3dcitydb-pg:.*\)/\1/p' "$root/compose-dev.yaml")
tool=$(sed -n 's/.*\(3dcitydb\/citydb-tool:[0-9.]*\).*/\1/p' "$here/load.sh" | head -1)

mkdir -p "$cache"
if [ ! -f "$cache/$tile.zip" ]; then
  curl -fsS -o "$cache/$tile.zip.part" "https://gdi.berlin.de/data/a_lod2/atom/$tile.zip"
  mv "$cache/$tile.zip.part" "$cache/$tile.zip"
fi
actual=$( (sha256sum "$cache/$tile.zip" 2>/dev/null || shasum -a 256 "$cache/$tile.zip") | cut -d' ' -f1)
if [ "$actual" != "$sum" ]; then
  echo "$tile.zip is not the file this case was written against (SHA-256 $actual)." >&2
  exit 1
fi
unzip -o -q "$cache/$tile.zip" -d "$cache"

cleanup() {
  docker rm -f -v "$name" >/dev/null 2>&1 || true
  docker network rm "$name" >/dev/null 2>&1 || true
}
trap cleanup EXIT
cleanup
docker network create "$name" >/dev/null
docker run -d --name "$name" --network "$name" -p 127.0.0.1::5432 -e POSTGRES_DB=epsq \
  -e POSTGRES_USER=epsq -e POSTGRES_PASSWORD=build-only -e SRID=25833 "$image" >/dev/null
# TCP only: the image sets 3DCityDB up listening on its socket alone.
tries=0
until docker exec "$name" pg_isready -q -h 127.0.0.1 -U epsq -d epsq; do
  tries=$((tries + 1))
  [ "$tries" -lt 120 ] || { echo "The build database did not start." >&2; exit 1; }
  sleep 1
done
PGPORT=$(docker port "$name" 5432/tcp | head -1 | sed 's/.*://')
export PGPORT PGHOST=127.0.0.1 PGUSER=epsq PGPASSWORD=build-only PGDATABASE=epsq

docker run --rm --network "$name" -v "$cache:/data:ro" "$tool" import citygml \
  -H "$name" -d epsq -u epsq -p build-only /data/LoD2_33_392_5819_1_BE.xml
node "$root/packages/db/scripts/migrate.ts"
node "$root/apps/server/scripts/add-references.ts" "$here/references.json"
node "$root/apps/server/scripts/open-draft.ts" "$here/draft.json"

# The rows 3DCityDB's setup and EPSq's migrations do not make. The AdV code lists are not among
# them (README, "The code lists"). What only newer servers or psqls know is left out: the
# example loads from PostgreSQL 15 on.
docker exec "$name" pg_dump -U epsq -d epsq --data-only --disable-triggers --no-owner \
  --schema=citydb --schema=epsq \
  --exclude-table=citydb.ade --exclude-table=citydb.aggregation_info \
  --exclude-table='citydb.codelist*' --exclude-table=citydb.database_srs \
  --exclude-table=citydb.datatype --exclude-table=citydb.namespace \
  --exclude-table=citydb.objectclass --exclude-table=epsq.schema_migration >"$cache/example.dump"
sed -e '/^\\restrict /d' -e '/^\\unrestrict /d' -e '/^SET transaction_timeout /d' \
  "$cache/example.dump" >"$cache/example.sql"
rm "$cache/example.dump"
echo "Built $cache/example.sql ($(du -h "$cache/example.sql" | cut -f1 | tr -d ' '))."
