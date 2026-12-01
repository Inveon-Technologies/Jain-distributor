#!/usr/bin/env bash
# Dumps the production database to $APP_DIR/backups, verifies the dump, keeps the last $KEEP_DAYS days
# and, when BACKUP_S3_URI is set in .env (e.g. s3://my-bucket/jain-distributor), copies it off the server.
# Installed as a nightly cron job by setup-server.sh and run before every deploy by deploy.sh.
# Restore with:  ./restore-db.sh backups/<file>.sql.gz
#
# Off-site copies use the EC2 instance's IAM role (no keys on disk): give the instance a role that may
# s3:PutObject on that bucket/prefix. A failed upload is reported but does not fail a deploy.
set -euo pipefail
umask 077

APP_DIR="${APP_DIR:-$(cd "$(dirname "$0")" && pwd)}"
cd "$APP_DIR"

set -a
# shellcheck disable=SC1091
. ./.env
set +a
KEEP_DAYS="${KEEP_DAYS:-${BACKUP_KEEP_DAYS:-14}}"

mkdir -p backups
chmod 700 backups
stamp="${POSTGRES_DB:-jain_distributor}-$(date +%Y%m%d-%H%M%S)"
file="backups/$stamp.sql.gz"
# Two backups in the same second (e.g. restore-db.sh's safety backup) must never overwrite each other.
n=1
while [ -e "$file" ]; do file="backups/$stamp-$n.sql.gz"; n=$((n + 1)); done
tmp="$file.partial"

docker compose -f docker-compose.prod.yml exec -T db \
  pg_dump -U "${POSTGRES_USER:-jain}" -d "${POSTGRES_DB:-jain_distributor}" --no-owner --clean --if-exists \
  | gzip -9 >"$tmp"

# A dump that is empty, truncated or missing its end marker is not a backup.
gzip -t "$tmp"
if ! gunzip -c "$tmp" | tail -n 5 | grep -q 'PostgreSQL database dump complete'; then
  rm -f "$tmp"
  echo "$(date -Is) backup FAILED: dump incomplete" >&2
  exit 1
fi
mv "$tmp" "$file"
(cd backups && sha256sum "$(basename "$file")" >"$(basename "$file").sha256")
find backups -name '*.sql.gz*' -mtime +"$KEEP_DAYS" -delete
echo "$(date -Is) backup written to $file ($(du -h "$file" | cut -f1))"

if [ -n "${BACKUP_S3_URI:-}" ]; then
  if docker run --rm --network host -v "$APP_DIR/backups:/backups:ro" amazon/aws-cli \
      s3 cp "/backups/$(basename "$file")" "${BACKUP_S3_URI%/}/$(basename "$file")" --only-show-errors; then
    echo "$(date -Is) uploaded to ${BACKUP_S3_URI%/}/$(basename "$file")"
  else
    echo "$(date -Is) WARNING: off-site upload to $BACKUP_S3_URI failed" >&2
  fi
fi
