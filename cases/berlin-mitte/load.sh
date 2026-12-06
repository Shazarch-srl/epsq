#!/bin/sh
# Loads the case's model, Berlin's LoD 2 tile 392_5819, into the case stack's database
# (`pnpm case:up` first). Downloads the tile once into .cache, checks it is the file the case
# was written against, and imports it with citydb-tool. Run again: it does nothing twice.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
set -a
. "$root/.env.case"
set +a

tile=LoD2_392_5819
url="https://gdi.berlin.de/data/a_lod2/atom/$tile.zip"
sha256=2ee22ab8f9780e47100d332771d11ad72f8eaaa4b06168ad398819f5092282fc
cache="$here/.cache"
compose="docker compose -p epsq-case -f $root/compose-dev.yaml --env-file $root/.env.case"

loaded=$($compose exec -T db psql -U "$GROMA_DB_USER" -d "$GROMA_DB_NAME" -Atc \
  "select count(*) from citydb.feature where objectid like 'DEBE%'") || {
  echo "The case database is not running: start it with pnpm case:up, then run this again." >&2
  exit 1
}
if [ "$loaded" -gt 0 ]; then
  echo "The Berlin tile is already in the case database ($loaded features)."
  exit 0
fi

mkdir -p "$cache"
if [ ! -f "$cache/$tile.zip" ]; then
  echo "Downloading $url (3.9 MB)…"
  curl -fsS -o "$cache/$tile.zip.part" "$url"
  mv "$cache/$tile.zip.part" "$cache/$tile.zip"
fi
actual=$( (sha256sum "$cache/$tile.zip" 2>/dev/null || shasum -a 256 "$cache/$tile.zip") | cut -d' ' -f1)
if [ "$actual" != "$sha256" ]; then
  echo "$tile.zip is not the file this case was written against (SHA-256 $actual)." >&2
  echo "Berlin may have published a new version; see cases/berlin-mitte/README.md." >&2
  exit 1
fi
unzip -o -q "$cache/$tile.zip" -d "$cache"

echo "Importing with citydb-tool…"
docker run --rm --network epsq-case_default -v "$cache:/data:ro" 3dcitydb/citydb-tool:1.4.1 \
  import citygml -H db -d "$GROMA_DB_NAME" -u "$GROMA_DB_USER" -p "$GROMA_DB_PASSWORD" \
  /data/LoD2_33_392_5819_1_BE.xml
echo "Done. Open the editor at http://localhost:$GROMA_WEB_PORT and follow docs/tutorial/berlin-mitte.md."
