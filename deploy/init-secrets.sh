#!/bin/sh
# Run from any directory before the first Compose start. Keep these files with the volume's backup.
set -eu
cd "$(dirname "$0")/.."
umask 077
secret_dir="$HOME/dev-code/poke-route"
mkdir -p "$secret_dir"
case "$(cd "$secret_dir" && pwd -P)/" in
  "$(pwd -P)/"*) echo 'Keep the poke-route secret directory outside the project checkout.' >&2; exit 1 ;;
esac
chmod 700 "$secret_dir"
if [ -s "$secret_dir/mongo-root" ] && [ -s "$secret_dir/mongo-uri" ]; then
  exit 0
fi
if [ -e .secrets/mongo-root ] || [ -e .secrets/mongo-uri ]; then
  echo "Existing credentials found in .secrets/. Migrate the pair to $secret_dir before starting MongoDB." >&2
  exit 1
fi
if [ -e "$secret_dir/mongo-root" ] || [ -e "$secret_dir/mongo-uri" ]; then
  echo 'Incomplete secret files: restore the matching credentials before starting MongoDB.' >&2
  exit 1
fi
staging=$(mktemp -d "$secret_dir/init.XXXXXX")
trap 'rm -rf "$staging"' EXIT
openssl rand -hex 32 > "$staging/mongo-root"
password=$(openssl rand -hex 32)
printf 'mongodb://pokepoke:%s@mongo:27017/wildroute?authSource=wildroute\n' "$password" > "$staging/mongo-uri"
# Standalone Compose bind-mounts these files for mongodb and node (different UIDs).
chmod 444 "$staging/mongo-root" "$staging/mongo-uri"
ln "$staging/mongo-root" "$secret_dir/mongo-root"
ln "$staging/mongo-uri" "$secret_dir/mongo-uri"
