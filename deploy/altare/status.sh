#!/usr/bin/env bash
# Prints the sandbox's current public URL and checks it end to end.
# The Altare tunnel gets a new address on some restarts, so read it from the log
# rather than trusting a URL copied into a doc.
#   ALTARE_TOKEN=alt_… deploy/altare/status.sh
set -uo pipefail
TEAM=${ALTARE_TEAM:-c133fe81-38a2-4747-b09c-f836dff3595d}
APP=${ALTARE_APP:-e12b7b40-f1bd-48b5-a90d-6d7b30f5fe8b}
API=${ALTARE_API:-https://console.altare.gg/api}
: "${ALTARE_TOKEN:?set ALTARE_TOKEN}"

log=$(curl -s -m 45 -G -H "Authorization: Bearer $ALTARE_TOKEN" \
  "$API/tenants/$TEAM/servers/$APP/files/contents" --data-urlencode "path=/tunnel.log")
url=$(printf '%s' "$log" | grep -oE 'https://[a-z0-9-]+\.(go\.altare\.global|trycloudflare\.com)' | tail -1)

if [ -z "$url" ]; then
  echo "no tunnel address yet — check /boot.log and /tunnel.log in the console"
  exit 1
fi

echo "public url: $url"
for p in / /login /legal /privacy /terms /pricing /manifest.webmanifest; do
  printf '%-22s %s\n' "$p" "$(curl -s -o /dev/null -m 30 -w '%{http_code} %{time_total}s' "$url$p")"
done
