#!/bin/sh
# Replaces the 3DCityDB setup scripts EPSq ships (packages/db/citydb) with those of another
# 3DCityDB release, taken unchanged from its GitHub release archive, and prints the archive's
# SHA-256 for packages/db/citydb/README.md. The steps that follow are in that README.
#
#   vendor-citydb.sh <version>      e.g. vendor-citydb.sh 5.2.0
set -eu

version=${1:?usage: vendor-citydb.sh <version>}
target=$(cd "$(dirname "$0")/.." && pwd)/citydb
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

archive="3dcitydb-$version.zip"
url="https://github.com/3dcitydb/3dcitydb/releases/download/v$version/$archive"
curl -sSL --fail -o "$work/$archive" "$url"
unzip -q "$work/$archive" -d "$work"
release="$work/3dcitydb-$version"
test "$(cat "$release/version.txt")" = "$version"

rm -rf "$target/sql-scripts"
cp -R "$release/postgresql/sql-scripts" "$target/sql-scripts"
cp "$release/LICENSE" "$release/version.txt" "$target/"

echo "3DCityDB $version is in $target"
echo "Source: $url"
echo "SHA-256: $(shasum -a 256 "$work/$archive" | cut -d ' ' -f 1)"
