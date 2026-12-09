#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
cd "$APP_DIR"

LOCK_FILE="/tmp/word-antakshari-deploy.lock"
exec 9>"$LOCK_FILE"
if ! flock -w 300 9; then
  echo "ERROR: Timed out waiting for another deployment lock ($LOCK_FILE)."
  exit 1
fi

if [ ! -f ".env" ]; then
  echo "ERROR: Missing .env file in $APP_DIR"
  exit 1
fi

if docker compose version >/dev/null 2>&1; then
  COMPOSE=(docker compose)
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE=(docker-compose)
else
  echo "ERROR: Neither 'docker compose' nor 'docker-compose' is installed."
  exit 1
fi

echo "==> [1/4] Updating repository on branch main in $APP_DIR"
git fetch origin main
git checkout main
git pull --ff-only origin main

echo "==> [2/4] Building containers on server"
"${COMPOSE[@]}" build

echo "==> [3/4] Restarting updated services"
"${COMPOSE[@]}" up -d --remove-orphans
"${COMPOSE[@]}" exec -T nginx nginx -t
"${COMPOSE[@]}" exec -T nginx nginx -s reload

HTTP_PORT_VAL="$(grep -E '^HTTP_PORT=' .env | tail -n 1 | cut -d '=' -f 2- | tr -d '"\r' || true)"
HTTP_PORT_VAL="${HTTP_PORT_VAL:-8080}"
HEALTH_URL="http://127.0.0.1:${HTTP_PORT_VAL}/nginx-health"

echo "==> [4/4] Waiting for stack healthcheck ($HEALTH_URL)"
READY=0
for i in $(seq 1 30); do
  if command -v curl >/dev/null 2>&1; then
    if curl -fsS --max-time 3 "$HEALTH_URL" >/dev/null 2>&1; then
      READY=1
      break
    fi
  elif command -v wget >/dev/null 2>&1; then
    if wget -q -T 3 -O /dev/null "$HEALTH_URL" >/dev/null 2>&1; then
      READY=1
      break
    fi
  else
    # Fallback: wait briefly for running containers if neither curl nor wget is on host
    sleep 8
    READY=1
    break
  fi
  sleep 2
done

if [ "$READY" -ne 1 ]; then
  echo "ERROR: Deployment started containers, but healthcheck failed at $HEALTH_URL"
  "${COMPOSE[@]}" ps
  "${COMPOSE[@]}" logs --tail=60 backend frontend nginx || true
  exit 1
fi

# Clean up old unused image layers so EC2 disk does not fill over repeated builds
docker image prune -f >/dev/null 2>&1 || true

echo "==> Deploy succeeded! Active containers:"
"${COMPOSE[@]}" ps
