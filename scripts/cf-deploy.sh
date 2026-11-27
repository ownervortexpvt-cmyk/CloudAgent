#!/usr/bin/env bash
# Deploy the Cloudflare Pages worker proxy (deploy/pages-dist) for Vortex Cloud Agent.
#
# The worker is a pure reverse proxy: it forwards every request to BACKEND_URL.
# That origin has to be given on every deploy, because a quick tunnel
# (*.trycloudflare.com) gets a new hostname on every restart.
#
#   BACKEND_URL=https://origin.example.com bash scripts/cf-deploy.sh
#
# Required env: BACKEND_URL, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID
# Optional env: CF_PAGES_PROJECT (default vortex-cloud-agent), CF_PAGES_BRANCH (default main)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORKER="$ROOT/deploy/pages-dist/_worker.js"
PROJECT="${CF_PAGES_PROJECT:-vortex-cloud-agent}"
BRANCH="${CF_PAGES_BRANCH:-main}"

: "${BACKEND_URL:?BACKEND_URL is required — public URL of the running backend}"
: "${CLOUDFLARE_API_TOKEN:?CLOUDFLARE_API_TOKEN is required}"
: "${CLOUDFLARE_ACCOUNT_ID:?CLOUDFLARE_ACCOUNT_ID is required}"

BACKEND_URL="${BACKEND_URL%/}"

# Rotating the salt makes every cache entry written by the previous deploy
# unreachable, so the edge never serves a stale shell after a redeploy.
sed -i "s|^const DEFAULT_BACKEND = \"[^\"]*\"|const DEFAULT_BACKEND = \"$BACKEND_URL\"|" "$WORKER"
sed -i "s|^const CACHE_SALT = \"[^\"]*\"|const CACHE_SALT = \"$(date +%s)\"|" "$WORKER"

if ! grep -q "^const DEFAULT_BACKEND = \"$BACKEND_URL\"" "$WORKER"; then
  echo "worker patch failed — DEFAULT_BACKEND line not found in $WORKER" >&2
  exit 1
fi

echo "deploying $PROJECT ($BRANCH) → origin $BACKEND_URL"
npx --yes wrangler pages deploy "$ROOT/deploy/pages-dist" \
  --project-name "$PROJECT" \
  --branch "$BRANCH" \
  --commit-dirty=true \
  --no-bundle
