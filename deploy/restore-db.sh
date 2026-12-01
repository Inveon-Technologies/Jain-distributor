#!/usr/bin/env bash
# Restores the production database from a backup made by backup-db.sh.
#   ./restore-db.sh backups/jain_distributor-20261201-023000.sql.gz
# Takes a fresh safety backup first, stops the API and web app while restoring, then starts them again.
set -euo pipefail

APP_DIR="${APP_DIR:-$(cd "$(dirname "$0")" && pwd)}"
cd "$APP_DIR"
COMPOSE=(docker compose -f docker-compose.prod.yml)

file="${1:-}"
[ -f "$file" ] || { echo "usage: $0 backups/<file>.sql.gz" >&2; exit 2; }
gzip -t "$file"
if [ -f "$file.sha256" ]; then (cd "$(dirname "$file")" && sha256sum -c --quiet "$(basename "$file").sha256"); fi

set -a
# shellcheck disable=SC1091
. ./.env
set +a

if [ "${FORCE:-}" != "1" ]; then
  read -r -p "This replaces ALL data in ${POSTGRES_DB:-jain_distributor} with $file. Type 'restore' to continue: " answer
  [ "$answer" = "restore" ] || { echo "Cancelled."; exit 1; }
fi

# Work from a private copy so nothing written during the restore can change what is restored.
work=$(mktemp)
trap 'rm -f "$work"' EXIT
cp "$file" "$work"

echo "==> Safety backup of the current data"
bash ./backup-db.sh

echo "==> Stopping api and web"
"${COMPOSE[@]}" stop web api

echo "==> Restoring $file"
gunzip -c "$work" | "${COMPOSE[@]}" exec -T db \
  psql -v ON_ERROR_STOP=1 -q -U "${POSTGRES_USER:-jain}" -d "${POSTGRES_DB:-jain_distributor}"

echo "==> Starting api and web"
"${COMPOSE[@]}" up -d api web
echo "Restored. Check: curl -fsS http://127.0.0.1:4000/health/ready"
