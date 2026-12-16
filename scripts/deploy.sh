#!/usr/bin/env bash
# Deploys main on the VPS. Backs up the database first, so a bad migration or
# build can be rolled back to the moment before the deploy.
# Run on the VPS: bash ~/Albahar-Perfumes-Ecommerce/scripts/deploy.sh
set -euo pipefail

cd "$(dirname "$0")/.."

echo "Backing up before deploy..."
bash scripts/backup-db.sh

git pull --ff-only origin main
docker compose up -d --build

for i in $(seq 1 30); do
  if curl -fsS http://localhost:3001/api/health >/dev/null; then
    echo "Deploy healthy."
    exit 0
  fi
  sleep 2
done

echo "Health check failed. The pre-deploy backup is the newest file in ~/backups." >&2
exit 1
