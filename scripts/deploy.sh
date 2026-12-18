#!/usr/bin/env bash
# Builds and (re)starts the stack, applying database migrations explicitly.
# Usage: scripts/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."

die() { echo "ERROR: $*" >&2; exit 1; }
warn() { echo "WARNING: $*" >&2; }
env_get() { grep -E "^$1=" .env | tail -n1 | cut -d= -f2- | sed -e "s/^['\"]//" -e "s/['\"]\$//" || true; }

[ -f .env ] || die ".env not found. Run: cp .env.example .env && chmod 600 .env, then edit it."
[ "$(stat -c %a .env)" = "600" ] || warn ".env is readable by other users. Run: chmod 600 .env"

for key in MYSQL_PASSWORD MYSQL_ROOT_PASSWORD JWT_SECRET; do
  value="$(env_get "$key")"
  [ -n "$value" ] && [ "$value" != "change-me" ] || die "$key in .env is empty or still 'change-me'."
done
jwt="$(env_get JWT_SECRET)"
[ "${#jwt}" -ge 32 ] || die "JWT_SECRET must be at least 32 characters (openssl rand -hex 32)."

mkdir -p storage/uploads backups osrm/data
# The api container runs as uid 1000 (user "node") and writes receipts here.
if [ "$(stat -c %u storage/uploads)" != "1000" ]; then
  if [ "$(id -u)" = "0" ]; then chown -R 1000:1000 storage/uploads; else warn "storage/uploads is not owned by uid 1000: sudo chown -R 1000:1000 storage/uploads"; fi
fi

SERVICES=(db api web)
DATASET="$(env_get OSRM_DATASET)"
DATASET="${DATASET:-thailand-latest}"
if [ -f "osrm/data/$DATASET.osrm.partition" ] && [ -f "osrm/data/$DATASET.osrm.mldgr" ]; then
  SERVICES+=(osrm)
else
  warn "OSRM dataset osrm/data/$DATASET.osrm.* not found: starting without routing (estimates unavailable, tracking unaffected). See docs/OSRM.md."
fi
if [ -n "$(env_get CLOUDFLARE_TUNNEL_TOKEN)" ]; then
  SERVICES+=(cloudflared)
else
  warn "CLOUDFLARE_TUNNEL_TOKEN is empty: starting without the tunnel (local access only on 127.0.0.1)."
fi

docker compose build
docker compose up -d db

echo "Waiting for MySQL to become healthy..."
for _ in $(seq 1 60); do
  status="$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q db)" 2>/dev/null || true)"
  [ "$status" = "healthy" ] && break
  sleep 3
done
[ "${status:-}" = "healthy" ] || die "MySQL did not become healthy. Check: docker compose logs db"

docker compose run --rm --no-deps api node dist/db/migrate.js up
docker compose up -d "${SERVICES[@]}"
docker compose ps
