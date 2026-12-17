#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

# Build only from the commit. Local databases, uploads and .env files stay out.
stage=$(mktemp -d "${TMPDIR:-/tmp}/albahar-qa.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
git archive HEAD Dockerfile .dockerignore compose.qa.yaml client server data/imgs | tar -x -C "$stage"
cd "$stage"
mv data/imgs qa-images
printf '\nCOPY --chown=node:node qa-images/ /app/data/imgs/\nRUN mkdir /app/data/db\n' >> Dockerfile
touch qa.env
compose=(docker compose --env-file qa.env -p albahar-isolated-qa -f compose.qa.yaml)
case "${1:-up}" in
  up) "${compose[@]}" up --build --detach --wait --wait-timeout 180 ;;
  down) "${compose[@]}" down ;;
  *) echo 'Usage: bash scripts/qa.sh [up|down]' >&2; exit 2 ;;
esac
