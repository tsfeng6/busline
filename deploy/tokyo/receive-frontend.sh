#!/usr/bin/env bash
set -euo pipefail

root=/var/www/busline-frontend
command=${SSH_ORIGINAL_COMMAND:-}
if [[ ! "$command" =~ ^deploy\ ([0-9a-f]{40}-[0-9]+-[0-9]+)$ ]]; then
  echo 'Invalid frontend deployment command' >&2
  exit 2
fi
release=${BASH_REMATCH[1]}
next="$root/releases/$release"
mkdir "$next"
python3 -c '
import sys, tarfile
with tarfile.open(fileobj=sys.stdin.buffer, mode="r|gz") as archive:
    for file in archive:
        if not (file.isfile() or file.isdir()):
            raise ValueError("Frontend package contains a special file")
        archive.extract(file, path=sys.argv[1], filter="data")
' "$next"
test -f "$next/index.html"
test ! -e "$next/city-data"
ln -s "releases/$release" "$root/.next-$release"
mv -Tf "$root/.next-$release" "$root/current"
