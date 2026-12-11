#!/bin/sh
# Loads a compatibility case, a model from another producer (docs/architecture/compatibility.md),
# into a stack of its own: the dev stack under the project epsq-<case>, with the CRS and ports
# of cases/<case>/stack.env read after .env.dev. Downloads each file of cases/<case>/files once
# into the case's .cache, refuses a file with another checksum, imports it with citydb-tool,
# then starts the server and the editor. Run again: it imports nothing twice.
#
#   sh cases/compat.sh <case>     e.g. 3dbag-tile, ogc-examples, plateau-chiyoda
set -eu

case_name=${1:?usage: compat.sh <case>}
root=$(cd "$(dirname "$0")/.." && pwd)
here="$root/cases/$case_name"
cache="$here/.cache"
[ -f "$here/files" ] || { echo "cases/$case_name has no files list." >&2; exit 1; }
mkdir -p "$cache"
# One env file for the stack, so exchange.sh can read the same settings.
cat "$root/.env.dev" "$here/stack.env" >"$cache/stack.env"
# Only the keys needed here are read, the last of each winning as in Compose.
setting() { sed -n "s/^$1=//p" "$cache/stack.env" | tail -n 1; }
db_name=$(setting EPSQ_DB_NAME)
db_user=$(setting EPSQ_DB_USER)
db_password=$(setting EPSQ_DB_PASSWORD)
project="epsq-$case_name"
compose="docker compose -p $project -f $root/compose-dev.yaml --env-file $cache/stack.env"

sql() { $compose exec -T db psql -U "$db_user" -d "$db_name" -Atc "$1"; }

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
    echo "It may have been republished; see cases/$case_name/README.md." >&2
    exit 1
  fi
}

$compose up -d --wait db
loaded=$(sql "select count(*) from citydb.feature")
if [ "$loaded" -gt 0 ]; then
  echo "The case is already loaded ($loaded features)."
else
  # Each line: SHA-256, URL, then citydb-tool's import format and options.
  grep -v '^#' "$here/files" | while read -r sha url format options; do
    [ -n "$sha" ] || continue
    file=${url##*/}
    fetch "$url" "$file" "$sha"
    case $file in
      *.gz) gunzip -kf "$cache/$file"; file=${file%.gz} ;;
    esac
    echo "Importing $file with citydb-tool…"
    # Options are words without spaces: split on purpose.
    # shellcheck disable=SC2086
    docker run --rm --network "${project}_default" -v "$cache:/data:ro" \
      3dcitydb/citydb-tool:2.0.0 import "$format" $options -H db -d "$db_name" \
      -u "$db_user" -p "$db_password" "/data/$file"
  done
fi
$compose up -d
echo "Open the editor at http://localhost:$(setting EPSQ_WEB_PORT). Export and read back with"
echo "sh packages/db/scripts/exchange.sh $project cases/$case_name/.cache/stack.env"
