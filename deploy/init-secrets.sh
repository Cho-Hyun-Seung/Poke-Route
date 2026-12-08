#!/bin/sh
# Run from any directory before the first Compose start. Keep these files with the volume's backup.
set -eu
cd "$(dirname "$0")/.."
umask 077
mkdir -p .secrets
chmod 700 .secrets
if [ -s .secrets/mongo-root ] && [ -s .secrets/mongo-uri ]; then
  exit 0
fi
if [ -e .secrets/mongo-root ] || [ -e .secrets/mongo-uri ]; then
  echo 'Incomplete secret files: restore the matching credentials before starting MongoDB.' >&2
  exit 1
fi
staging=$(mktemp -d .secrets/init.XXXXXX)
trap 'rm -rf "$staging"' EXIT
openssl rand -hex 32 > "$staging/mongo-root"
password=$(openssl rand -hex 32)
printf 'mongodb://pokepoke:%s@mongo:27017/wildroute?authSource=wildroute\n' "$password" > "$staging/mongo-uri"
# Standalone Compose bind-mounts these files for mongodb and node (different UIDs).
chmod 444 "$staging/mongo-root" "$staging/mongo-uri"
ln "$staging/mongo-root" .secrets/mongo-root
ln "$staging/mongo-uri" .secrets/mongo-uri
