#!/usr/bin/env bash
# Minimal curl wrapper for the Altare API. Python/urllib gets blocked by
# Cloudflare bot protection (error 1010), curl does not.
#   deploy/altare/altare-api.sh GET  /tenants/$TEAM/servers
#   deploy/altare/altare-api.sh POST /tenants/$TEAM/servers/$APP/files/write '{"path":"/x","content":"y"}'
set -uo pipefail
: "${ALTARE_TOKEN:?set ALTARE_TOKEN}"
API=${ALTARE_API:-https://console.altare.gg/api}
method=${1:?method}; path=${2:?path}; body=${3:-}
if [ -n "$body" ]; then
  curl -s -m 45 -X "$method" -H "Authorization: Bearer $ALTARE_TOKEN" \
    -H "Content-Type: application/json" -d "$body" "$API$path"
else
  curl -s -m 45 -X "$method" -H "Authorization: Bearer $ALTARE_TOKEN" "$API$path"
fi
