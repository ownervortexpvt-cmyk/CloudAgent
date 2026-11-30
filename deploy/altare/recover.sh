#!/usr/bin/env bash
# Bring the sandbox back after an Altare outage.
#
#   ./deploy/altare/recover.sh            # wait for the panel, start, verify
#   ./deploy/altare/recover.sh --once     # single attempt, exit 1 if not up
#
# The console API answers 429 TRAFFIC_BUSY, 500 or 504 while a node is saturated
# or the control plane is under load. A queued start runs on its own once the
# node frees a slot, so this loop keeps asking and then confirms the door.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1

[ -f .env ] && set -a && . ./.env && set +a
TEAM=${ALTARE_TEAM_ID:-c133fe81-38a2-4747-b09c-f836dff3595d}
APP=${ALTARE_APP_ID:-e12b7b40-f1bd-48b5-a90d-6d7b30f5fe8b}
DOOR=${VORTEX_DOOR:-https://vortex-cloud-agent-dti.pages.dev}
API=https://console.altare.gg/api
TRIES=${TRIES:-120}
SLEEP=${SLEEP:-45}

api() {
  curl -s -m 25 -H "Authorization: Bearer $ALTARE_TOKEN" \
    -H "Content-Type: application/json" "$@"
}

probe_files() {
  curl -s -o /dev/null -m 20 -w '%{http_code}' -G -H "Authorization: Bearer $ALTARE_TOKEN" \
    "$API/tenants/$TEAM/servers/$APP/files/contents" --data-urlencode "path=/boot.log"
}

probe_door() {
  curl -s -o /dev/null -m 30 -w '%{http_code}' "$DOOR/api/version"
}

for i in $(seq 1 "$TRIES"); do
  echo "$(date -u +%H:%M:%S) try $i"
  files=$(probe_files)
  echo "  panel=$files"

  if [ "$files" != "200" ]; then
    api -X POST "$API/tenants/$TEAM/servers/$APP/power" -d '{"signal":"start"}' >/dev/null
    [ "${1:-}" = "--once" ] && exit 1
    sleep "$SLEEP"
    continue
  fi

  door=$(probe_door)
  echo "  door=$door"
  if [ "$door" = "200" ]; then
    echo "UP — $DOOR"
    exit 0
  fi
  [ "${1:-}" = "--once" ] && exit 1
  sleep "$SLEEP"
done
echo "gave up after $TRIES tries"
exit 1
