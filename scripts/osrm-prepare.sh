#!/usr/bin/env bash
# Builds the OSRM (car profile, MLD) dataset into osrm/data with the SAME image the stack runs.
#
# Usage:
#   scripts/osrm-prepare.sh                                    # whole Thailand extract
#   scripts/osrm-prepare.sh --bbox 99.5,12.5,101.5,14.5 --name central   # smaller region (needs less RAM)
#   options: --force (skip safety refusals), --skip-download (reuse the existing .osm.pbf)
#
# Preprocessing needs much more RAM than serving. Run it while the stack is stopped, or on a
# bigger machine and copy osrm/data/<name>.osrm* over (see docs/OSRM.md).
set -euo pipefail
cd "$(dirname "$0")/.."

PBF_URL="https://download.geofabrik.de/asia/thailand-latest.osm.pbf"
OSMIUM_IMAGE="iboates/osmium:1.19.0"
DATA=osrm/data
NAME=""
BBOX=""
FORCE=0
SKIP_DOWNLOAD=0
while [ $# -gt 0 ]; do
  case "$1" in
    --bbox) BBOX="$2"; shift 2 ;;
    --name) NAME="$2"; shift 2 ;;
    --force) FORCE=1; shift ;;
    --skip-download) SKIP_DOWNLOAD=1; shift ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done
if [ -n "$BBOX" ]; then
  [[ "$BBOX" =~ ^-?[0-9.]+,-?[0-9.]+,-?[0-9.]+,-?[0-9.]+$ ]] || { echo "--bbox must be minLon,minLat,maxLon,maxLat" >&2; exit 1; }
  NAME="${NAME:-region}"
else
  [ -z "$NAME" ] || echo "Note: --name only applies with --bbox; the full extract is named thailand-latest." >&2
  NAME=thailand-latest
fi
[[ "$NAME" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "--name may only contain letters, digits, . _ -" >&2; exit 1; }

refuse() { if [ "$FORCE" -eq 1 ]; then echo "WARNING (forced): $*" >&2; else echo "REFUSING: $* (re-run with --force to override)" >&2; exit 1; fi; }

# Same OSRM version for preprocessing and runtime: read it from docker-compose.yml.
OSRM_IMAGE="$(grep -oE 'ghcr\.io/project-osrm/osrm-backend:[^" ]+' docker-compose.yml | head -n1)"
[ -n "$OSRM_IMAGE" ] || { echo "OSRM image not found in docker-compose.yml" >&2; exit 1; }
echo "OSRM image: $OSRM_IMAGE"

# ---- resource checks (thresholds are rough guides, measure on your machine) ----
avail_mb=$(( $(awk '/^MemAvailable:/ {print $2}' /proc/meminfo) / 1024 ))
swap_mb=$(( $(awk '/^SwapFree:/ {print $2}' /proc/meminfo) / 1024 ))
need_mb=$([ -n "$BBOX" ] && echo 3072 || echo 6144)
echo "RAM available: ${avail_mb} MB (+ ${swap_mb} MB free swap); this run wants about ${need_mb} MB."
[ "$avail_mb" -ge "$need_mb" ] || refuse "only ${avail_mb} MB RAM available. Stop the stack (docker compose down), use --bbox for a smaller region, or build on another machine."

mkdir -p "$DATA"
free_mb=$(df -Pm "$DATA" | awk 'NR==2 {print $4}')
echo "Disk free in $DATA: ${free_mb} MB"
[ "$free_mb" -ge 10240 ] || refuse "less than 10 GB free disk in $DATA."

if [ -n "$(docker compose ps -q 2>/dev/null)" ]; then
  refuse "the production stack is running. Preprocessing competes with it for RAM: stop it first (docker compose down) or build elsewhere."
fi

# ---- download with checksum ----
PBF="$DATA/thailand-latest.osm.pbf"
if [ "$SKIP_DOWNLOAD" -eq 0 ]; then
  echo "Downloading $PBF_URL ..."
  curl -fL --retry 3 -o "$PBF.part" "$PBF_URL"
  curl -fsSL -o "$PBF.md5" "$PBF_URL.md5"
  expected="$(cut -d' ' -f1 "$PBF.md5")"
  actual="$(md5sum "$PBF.part" | cut -d' ' -f1)"
  [ "$expected" = "$actual" ] || { echo "MD5 mismatch (expected $expected, got $actual)" >&2; rm -f "$PBF.part"; exit 1; }
  mv "$PBF.part" "$PBF"
  echo "Checksum OK."
fi
[ -f "$PBF" ] || { echo "$PBF not found" >&2; exit 1; }

INPUT="$PBF"
if [ -n "$BBOX" ]; then
  # Untested here: osmium image entrypoint assumed to accept --entrypoint osmium.
  echo "Extracting bbox $BBOX -> $DATA/$NAME.osm.pbf"
  docker run --rm -v "$PWD/$DATA:/data" --entrypoint osmium "$OSMIUM_IMAGE" \
    extract -b "$BBOX" "/data/thailand-latest.osm.pbf" -o "/data/$NAME.osm.pbf" --overwrite
  INPUT="$DATA/$NAME.osm.pbf"
fi

# ---- preprocess, sampling the container's memory every 5 s ----
PEAK_LOG="$(mktemp)"
run_step() {
  local step="$1"; shift
  local cname="osrm-prepare-$step-$$"
  echo "== $step =="
  docker run -d --name "$cname" -v "$PWD/$DATA:/data" "$OSRM_IMAGE" "$@" > /dev/null
  while [ "$(docker inspect -f '{{.State.Running}}' "$cname")" = "true" ]; do
    docker stats --no-stream --format '{{.MemUsage}}' "$cname" 2>/dev/null | cut -d/ -f1 >> "$PEAK_LOG" || true
    sleep 5
  done
  local code; code="$(docker inspect -f '{{.State.ExitCode}}' "$cname")"
  docker logs --tail 20 "$cname"
  docker rm "$cname" > /dev/null
  if [ "$code" != "0" ]; then
    [ "$code" = "137" ] && echo "Exit 137: the process was killed, almost certainly out of memory. Use --bbox, add RAM/swap, or build on another machine." >&2
    echo "$step failed with exit code $code" >&2
    exit 1
  fi
  echo "$step peak memory (sampled): $(sort -h "$PEAK_LOG" | tail -n1)"
  : > "$PEAK_LOG"
}

DATASET="$(basename "$INPUT" .osm.pbf)"
base="/data/$DATASET"
run_step extract osrm-extract -p /opt/car.lua "/data/$(basename "$INPUT")"
run_step partition osrm-partition "$base.osrm"
run_step customize osrm-customize "$base.osrm"
rm -f "$PEAK_LOG"

echo
echo "Dataset ready: $DATA/$DATASET.osrm.*"
echo "Set OSRM_DATASET=$DATASET in .env, then: docker compose up -d osrm"
