#!/bin/sh
# Exports a stack's 3DCityDB with citydb-tool and reads it back (ADR-0023): the history as
# CityGML 3.0 Versioning, one export per Version, and the current model as CityJSON. Each file
# is imported into a new, empty 3DCityDB on the same server and compared with the source, fact
# by fact (fingerprint.sql). Says what differs; exits 1 if the history does. CityJSON is known
# to keep less than CityGML: what it loses is listed, not failed.
#
#   exchange.sh <compose project> <env file> [--edits | --database=<name>] [objectid…]
#
# --edits first commits every editing function into a new database (exchange-edits.ts) and
# checks that one. Objectids limit the export to those features. Files go to .cache/exchange/.
set -eu

project=${1:?usage: exchange.sh <compose project> <env file> [--edits | --database=<name>] [objectid…]}
env_file=${2:?usage: exchange.sh <compose project> <env file> [--edits | --database=<name>] [objectid…]}
shift 2
root=$(cd "$(dirname "$0")/../../.." && pwd)
# Only the keys needed here are read, so other settings (keys, secrets) stay in the file.
setting() { sed -n "s/^$1=//p" "$root/$env_file" | tail -n 1; }
user=$(setting EPSQ_DB_USER)
CITYDB_PASSWORD=$(setting EPSQ_DB_PASSWORD)
export CITYDB_PASSWORD
source=$(setting EPSQ_DB_NAME)
edits=no
case "${1:-}" in
  --edits) edits=yes; shift ;;
  --database=*) source=${1#--database=}; shift ;;
esac

compose="docker compose -p $project -f $root/compose-dev.yaml --env-file $root/$env_file"
out="$root/.cache/exchange/$project"
# Exports write texture images into a folder beside the files: start from an empty one.
rm -rf "$out"
mkdir -p "$out"

sql() {
  $compose exec -T -e PGOPTIONS="-c client_min_messages=warning" db \
    psql -v ON_ERROR_STOP=1 -U "$user" -d "$1" -Atc "$2"
}
node_in() { db=$1; shift; $compose run --rm --no-deps -T -e PGDATABASE="$db" server node "$@"; }
citydb() {
  db=$1; shift
  docker run --rm --network "${project}_default" -e CITYDB_HOST=db -e CITYDB_NAME="$db" \
    -e CITYDB_USERNAME="$user" -e CITYDB_PASSWORD -v "$out:/out" 3dcitydb/citydb-tool:2.0.0 \
    "$@" --log-level=warn 2>&1 | grep -v '^WARNING: ' || true
}
# fresh <name>: a new, empty 3DCityDB with the source's CRS, made as the 3DCityDB image does.
fresh() {
  sql postgres "drop database if exists $1" >/dev/null
  sql postgres "create database $1 template template_postgis" >/dev/null
  $compose exec -T db sh -c "cd /3dcitydb && psql -v ON_ERROR_STOP=1 -q -U $user -d $1 \
    -f create-db.sql -v srid=$srid -v srs_name='$srs' -v changelog=no >/dev/null"
}
scratch=""
cleanup() { for db in $scratch; do sql postgres "drop database if exists $db" >/dev/null; done; }
trap cleanup EXIT

$compose up -d --wait db >/dev/null 2>&1
srid=$(sql "$source" "select srid from citydb.database_srs")
srs=$(sql "$source" "select srs_name from citydb.database_srs")

if [ "$edits" = yes ]; then
  source="${source}_edits"
  scratch="$source"
  echo "Committing every editing function into $source…"
  fresh "$source"
  $compose run --rm --no-deps -T -e PGDATABASE="$source" migrate >/dev/null
  node_in "$source" apps/server/scripts/exchange-edits.ts
fi

selection=""
for objectid in "$@"; do
  selection="$selection${selection:+, }'$(printf '%s' "$objectid" | sed "s/'/''/g")'"
done

echo "Exporting $source with citydb-tool, one export per Version…"
i=0
exports=""
node_in "$source" packages/db/scripts/versioning.ts exports "$@" >"$out/plan.tsv"
while IFS="$(printf '\t')" read -r at filter; do
  i=$((i + 1))
  file=$(printf 'version-%03d.gml' "$i")
  if [ "$at" = now ]; then validity=""; else validity="--validity-at=$at"; fi
  citydb "$source" export citygml $validity --sql-filter="$filter" -o "/out/$file"
  exports="$exports /app/.cache/exchange/$project/$file"
done <"$out/plan.tsv"
node_in "$source" packages/db/scripts/versioning.ts join \
  "/app/.cache/exchange/$project/history.gml" $exports
# citydb-tool (2.0.0 still) fails on an insert or a delete transaction (it expects both an old
# and a new feature), and 3DCityDB has no tables for transitions: the read back leaves them out.
awk '/<([a-z]+:)?versionTransitionMember>/ { skip = 1 } !skip { print }
  /<\/([a-z]+:)?versionTransitionMember>/ { skip = 0 }' "$out/history.gml" >"$out/readback.gml"
current="select id from citydb.feature${selection:+ where objectid in ($selection)}"
citydb "$source" export cityjson --sql-filter="$current" -o /out/current.json

# fingerprint <database> <file>: the database's facts, of the selected features only.
: >"$out/selection"
for objectid in "$@"; do echo "$objectid" >>"$out/selection"; done
fingerprint() {
  $compose exec -T db psql -v ON_ERROR_STOP=1 -q -U "$user" -d "$1" \
    <"$root/packages/db/scripts/fingerprint.sql" >"$2"
  if [ -s "$out/selection" ]; then
    awk 'NR == FNR { keep[$1]; next } $1 in keep' "$out/selection" "$2" >"$2.kept"
    mv "$2.kept" "$2"
  fi
}
differs=0
# compare <name> <what> <source facts> <read back facts> [loses]: says what differs, by
# property; "loses" when the format is known not to keep everything, so a difference is news,
# not a failure.
compare() {
  sort "$3" >"$3.sorted"
  sort "$4" >"$4.sorted"
  comm -3 "$3.sorted" "$4.sorted" |
    awk '{ if (sub(/^\t/, "")) print "+ " $0; else print "- " $0 }' >"$out/$1.diff"
  versions=$(cut -d'|' -f1 "$3.sorted" | uniq | wc -l | tr -d ' ')
  facts=$(wc -l <"$3.sorted" | tr -d ' ')
  if [ ! -s "$out/$1.diff" ]; then
    echo "$2: $versions versions, $facts facts, all read back the same."
    return
  fi
  if [ -z "${5:-}" ]; then differs=1; fi
  echo "$2: $versions versions, $facts facts; read back differently ($out/$1.diff:" \
    "- in the source only, + read back only), by property:"
  awk -F' [|] ' '{ split($2, f, " "); n[substr($1, 1, 1) " " f[2]]++ }
    END { for (k in n) printf "  %s  %d\n", k, n[k] }' "$out/$1.diff" | sort -k2,2 -k1,1
}
fingerprint "$source" "$out/source.facts"

for format in citygml cityjson; do
  back="${source}_back_$format"
  scratch="$scratch $back"
  fresh "$back"
  if [ "$format" = citygml ]; then file=readback.gml; else file=current.json; fi
  citydb "$back" import "$format" "/out/$file"
  fingerprint "$back" "$out/$format.facts"
  if [ "$format" = citygml ]; then
    compare history "History as CityGML 3.0 Versioning (history.gml)" "$out/source.facts" \
      "$out/$format.facts"
  else
    # CityJSON keeps no history: the current versions, by identity alone.
    current_only() { awk -F' [|] ' 'split($1, v, " ") == 3 { print v[1] " | " $2 }' "$1"; }
    current_only "$out/source.facts" >"$out/source.current"
    current_only "$out/$format.facts" >"$out/$format.current"
    compare current "Current model as CityJSON 2.0 ($file), which keeps no history" \
      "$out/source.current" "$out/$format.current" loses
  fi
done
echo "Files in $out"
exit "$differs"
