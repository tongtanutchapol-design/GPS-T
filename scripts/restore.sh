#!/usr/bin/env bash
# Restores a database dump (and optionally the uploads archive) made by scripts/backup.sh.
# Usage: scripts/restore.sh backups/mileage-db-YYYYmmdd-HHMMSS.sql.gz [backups/mileage-uploads-YYYYmmdd-HHMMSS.tar.gz] [--yes]
set -euo pipefail
cd "$(dirname "$0")/.."

YES=0
ARGS=()
for a in "$@"; do
  if [ "$a" = "--yes" ]; then YES=1; else ARGS+=("$a"); fi
done
DB_FILE="${ARGS[0]:-}"
UP_FILE="${ARGS[1]:-}"
[ -n "$DB_FILE" ] || { echo "Usage: $0 <db-dump.sql.gz> [uploads.tar.gz] [--yes]" >&2; exit 1; }
[ -f "$DB_FILE" ] || { echo "Not found: $DB_FILE" >&2; exit 1; }
[ -z "$UP_FILE" ] || [ -f "$UP_FILE" ] || { echo "Not found: $UP_FILE" >&2; exit 1; }

# Check the archives before touching anything.
gzip -t "$DB_FILE"
[ -z "$UP_FILE" ] || tar -tzf "$UP_FILE" > /dev/null

echo "This REPLACES the current database${UP_FILE:+ and uploads} with:"
echo "  $DB_FILE"
[ -z "$UP_FILE" ] || echo "  $UP_FILE"
if [ "$YES" -ne 1 ]; then
  read -r -p "Type RESTORE to continue: " answer
  [ "$answer" = "RESTORE" ] || { echo "Aborted."; exit 1; }
fi

echo "Taking a safety backup of the current state first..."
bash scripts/backup.sh

echo "Stopping api..."
docker compose stop api
# On failure the api stays stopped: better than serving a half-restored database.
trap 'echo "RESTORE FAILED. api is stopped. The safety backup is the newest file in backups/. Fix the cause, re-run, then: docker compose start api" >&2' ERR

docker compose exec -T db sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -e \
  "DROP DATABASE IF EXISTS \`$MYSQL_DATABASE\`; CREATE DATABASE \`$MYSQL_DATABASE\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;"'
gunzip -c "$DB_FILE" | docker compose exec -T db sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot --default-character-set=utf8mb4 "$MYSQL_DATABASE"'
echo "Database restored."

if [ -n "$UP_FILE" ]; then
  if [ -d storage/uploads ]; then mv storage/uploads "storage/uploads.before-restore-$(date +%Y%m%d-%H%M%S)"; fi
  tar -xzf "$UP_FILE" -C storage
  echo "Uploads restored (previous folder kept as storage/uploads.before-restore-*)."
fi

docker compose start api
echo "Restore complete. Check: docker compose ps (api should become healthy)"
