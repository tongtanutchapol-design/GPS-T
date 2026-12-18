#!/usr/bin/env bash
# Backs up the MySQL database (consistent snapshot, gzip) and the receipt uploads.
# Usage: scripts/backup.sh            (run from anywhere; cron-friendly)
set -euo pipefail
cd "$(dirname "$0")/.."

# Read one KEY=value from .env without executing it.
env_get() { [ -f .env ] && grep -E "^$1=" .env | tail -n1 | cut -d= -f2- | sed -e "s/^['\"]//" -e "s/['\"]\$//" || true; }

KEEP_DAYS="${BACKUP_KEEP_DAYS:-$(env_get BACKUP_KEEP_DAYS)}"
KEEP_DAYS="${KEEP_DAYS:-14}"
[[ "$KEEP_DAYS" =~ ^[0-9]+$ ]] || { echo "BACKUP_KEEP_DAYS must be a number" >&2; exit 1; }

umask 077
mkdir -p backups
TS="$(date +%Y%m%d-%H%M%S)"
DB_OUT="backups/mileage-db-$TS.sql.gz"
UP_OUT="backups/mileage-uploads-$TS.tar.gz"
trap 'rm -f "$DB_OUT.part" "$UP_OUT.part"' EXIT

# The password never leaves the container: mysqldump reads MYSQL_PWD from the db container's own env.
docker compose exec -T db sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump -uroot \
  --single-transaction --routines --triggers --no-tablespaces --set-gtid-purged=OFF \
  --default-character-set=utf8mb4 "$MYSQL_DATABASE"' | gzip -9 > "$DB_OUT.part"
gzip -t "$DB_OUT.part"
mv "$DB_OUT.part" "$DB_OUT"

tar -czf "$UP_OUT.part" -C storage uploads
mv "$UP_OUT.part" "$UP_OUT"

find backups -maxdepth 1 -type f -name 'mileage-*' -mtime +"$KEEP_DAYS" -delete

echo "Backup written:"
ls -lh "$DB_OUT" "$UP_OUT"
echo "Copy backups/ to another machine or disk: a backup on the same disk does not survive a disk failure."
