#!/bin/sh
# Loads the case's model, Berlin's LoD 2 tile 392_5819, into the case stack's database, with
# the AdV code lists its functions and roof types come from and a colleague's draft
# (draft.json). Downloads each file once into .cache, checks it is the file the case was
# written against, imports the tile with citydb-tool, registers the lists and opens the draft. Starts the database if it is not running yet. Run
# again: it does nothing twice.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
set -a
. "$root/.env.case"
set +a

tile=LoD2_392_5819
adv=https://repository.gdi-de.org/schemas/adv/citygml/Codelisten
cache="$here/.cache"
compose="docker compose -p epsq-case -f $root/compose-dev.yaml --env-file $root/.env.case"

sql() {
  $compose exec -T db psql -U "$EPSQ_DB_USER" -d "$EPSQ_DB_NAME" -Atc "$1"
}

# fetch <url> <file> <sha256>: downloads into .cache once and refuses another file.
fetch() {
  if [ ! -f "$cache/$2" ]; then
    echo "Downloading $1…"
    curl -fsS -o "$cache/$2.part" "$1"
    mv "$cache/$2.part" "$cache/$2"
  fi
  actual=$( (sha256sum "$cache/$2" 2>/dev/null || shasum -a 256 "$cache/$2") | cut -d' ' -f1)
  if [ "$actual" != "$3" ]; then
    echo "$2 is not the file this case was written against (SHA-256 $actual)." >&2
    echo "It may have been republished; see cases/berlin-mitte/README.md." >&2
    exit 1
  fi
}

$compose up -d --wait db
mkdir -p "$cache"

loaded=$(sql "select count(*) from citydb.feature where objectid like 'DEBE%'")
if [ "$loaded" -gt 0 ]; then
  echo "The Berlin tile is already in the case database ($loaded features)."
else
  fetch "https://gdi.berlin.de/data/a_lod2/atom/$tile.zip" "$tile.zip" \
    2ee22ab8f9780e47100d332771d11ad72f8eaaa4b06168ad398819f5092282fc
  unzip -o -q "$cache/$tile.zip" -d "$cache"
  echo "Importing with citydb-tool…"
  docker run --rm --network epsq-case_default -v "$cache:/data:ro" 3dcitydb/citydb-tool:1.4.1 \
    import citygml -H db -d "$EPSQ_DB_NAME" -u "$EPSQ_DB_USER" -p "$EPSQ_DB_PASSWORD" \
    /data/LoD2_33_392_5819_1_BE.xml
fi

registered=$(sql "select count(*) from citydb.codelist where url like '$adv/%'")
if [ "$registered" -ge 2 ]; then
  echo "The AdV code lists are already registered."
else
  fetch "$adv/BuildingFunctionTypeAdV.xml" BuildingFunctionTypeAdV.xml \
    0acfebac564b31ce212496e07779ae5044bba74f54e548de0e7183bb3d476e58
  fetch "$adv/RoofTypeTypeAdV.xml" RoofTypeTypeAdV.xml \
    8b2e2c9eba33f383b9fcd4b6a3f28c8804347c58547b4c2349eeacf394970254
  for list in BuildingFunctionTypeAdV:bldg:BuildingFunctionValue RoofTypeTypeAdV:bldg:RoofTypeValue; do
    name=${list%%:*}
    $compose run --rm -T server node packages/db/scripts/register-codelist.ts \
      "/app/cases/berlin-mitte/.cache/$name.xml" "$adv/$name.xml" "${list#*:}"
  done
  # The server reads code lists, and the case's profile that names them, when it starts.
  $compose restart server
fi
# A colleague's draft on the court's storeys, open before the trainee commits theirs.
$compose run --rm -T server node apps/server/scripts/open-draft.ts /app/cases/berlin-mitte/draft.json
echo "Done. Start the stack with pnpm case:up if it is not running, open the editor at"
echo "http://localhost:$EPSQ_WEB_PORT and follow docs/tutorial/berlin-mitte.md."
