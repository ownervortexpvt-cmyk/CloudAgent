#!/usr/bin/env bash
# Sandbox entrypoint, started by the app's startup command:
#   nohup bash ./boot.sh > ./boot.log 2>&1 & exec ./.sandbox/start.sh
# Builds/starts the app, then gets a public HTTPS address.
set -u
BASE=$(cd "$(dirname "$0")" && pwd)
cd "$BASE" || exit 1
export PATH="$BASE/node/bin:/usr/local/bin:$HOME/.local/bin:/usr/bin:/bin:$PATH"
[ -f "$BASE/vortex.env" ] && { set -a; . "$BASE/vortex.env"; set +a; }
TUNNEL_LOG="$BASE/tunnel.log"
URL_STATE="$BASE/tunnel-urls"
echo "=== boot $(date -Is) in $BASE ==="

# The boot script is also reachable from a scheduler, so make it single-flight.
if command -v flock >/dev/null 2>&1; then
  exec 9>"$BASE/.boot.lock"
  flock -n 9 || { echo "[boot] another boot holds the lock — exiting"; exit 0; }
fi

if ! command -v altr >/dev/null 2>&1; then
  echo "[boot] installing altr"
  curl -fsSL https://altare.gg/install.sh | sh >"$BASE/altr-install.log" 2>&1 || echo "[boot] altr install failed"
  export PATH="$HOME/.local/bin:$PATH"
fi

bash "$BASE/setup.sh" || echo "[boot] setup failed — see above"

# Public address.
# 1. altr tunnel: needs a logged-in session (team API tokens are refused). The
#    session lasts 90 days, so one approval from the owner is enough.
# 2. cloudflared quick tunnel: no account, but Cloudflare rate-limits it (429).
start_cloudflared() {
  if [ ! -x "$BASE/cloudflared" ]; then
    case "$(uname -m)" in
      aarch64) cf=cloudflared-linux-arm64 ;;
      *) cf=cloudflared-linux-amd64 ;;
    esac
    curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/$cf" -o "$BASE/cloudflared" \
      && chmod +x "$BASE/cloudflared" || { echo "[boot] cloudflared download failed"; return 1; }
  fi
  pgrep -f "cloudflared tunnel" >/dev/null 2>&1 && return 0
  echo "[boot] opening cloudflare quick tunnel"
  nohup "$BASE/cloudflared" tunnel --url http://127.0.0.1:3000 --no-autoupdate >>"$TUNNEL_LOG" 2>&1 &
}

# Two tunnels, not one: the client drops its edge connection now and then and
# every request in that window gets an instant 502. With two, the door retries
# against a second, independent connection.
TUNNEL_COUNT=${TUNNEL_COUNT:-2}
OFF=$(stat -c%s "$TUNNEL_LOG" 2>/dev/null || echo 0)

start_tunnel() {
  local n="$1" pidf="$BASE/.tunnel-$n.pid"
  if [ -f "$pidf" ] && kill -0 "$(cat "$pidf")" 2>/dev/null; then
    echo "[boot] tunnel $n already running"
    return 0
  fi
  echo "[boot] opening altare tunnel $n/$TUNNEL_COUNT"
  nohup env -u ALTARE_TOKEN altr tunnel 3000 >>"$TUNNEL_LOG" 2>&1 &
  echo $! > "$pidf"
  sleep 8
}

if command -v altr >/dev/null 2>&1; then
  # ALTARE_TOKEN in the env makes the CLI act as a team token, which tunnels
  # refuse; drop it so the saved login session is used.
  if env -u ALTARE_TOKEN altr whoami >/dev/null 2>&1; then
    for n in $(seq 1 "$TUNNEL_COUNT"); do start_tunnel "$n"; done
  elif ! pgrep -f "altr login" >/dev/null 2>&1; then
    echo "[boot] altr is not signed in — starting device login"
    nohup bash -c "env -u ALTARE_TOKEN altr login --no-browser && exec env -u ALTARE_TOKEN altr tunnel 3000" >>"$TUNNEL_LOG" 2>&1 &
  fi
else
  start_cloudflared
fi

# The public door (vortex-cloud-agent-dti.pages.dev) reads its origin from KV,
# so publish whatever address this boot got. Harmless when it is unchanged.
sync_door() {
  local addr="$1"
  [ -n "${CLOUDFLARE_API_TOKEN:-}" ] && [ -n "${CLOUDFLARE_ACCOUNT_ID:-}" ] || return 0
  curl -fsS -m 20 -X PUT \
    -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
    -H "Content-Type: text/plain" --data "$addr" \
    "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/storage/kv/namespaces/${VORTEX_KV_NAMESPACE:-e16a5739ca33443ca14ffcd9c655a3ac}/values/url" \
    >/dev/null && echo "[boot] door origin updated → $addr"
}

sleep 15
# Keep only addresses that answer right now; a restart can leave dead ones behind.
live=""
for u in $( { tail -c +$((OFF+1)) "$TUNNEL_LOG" 2>/dev/null; cat "$URL_STATE" 2>/dev/null; } \
  | grep -oE 'https://[a-z0-9-]+\.(trycloudflare\.com|go\.altare\.global)' | awk '!seen[$0]++' | head -4 ); do
  if curl -fsS -o /dev/null -m 8 "$u/api/version" 2>/dev/null; then
    live="${live:+$live,}$u"
  fi
done
printf '%s\n' "$live" | tr ',' '\n' | sed '/^$/d' > "$URL_STATE"
url="$live"
[ -n "$url" ] && sync_door "$url"
if [ -n "$url" ]; then
  echo "[boot] PUBLIC URL(S): $url"
  echo "[boot] DOOR: https://vortex-cloud-agent-dti.pages.dev"
else
  echo "[boot] no public url yet — tail $TUNNEL_LOG"
  grep -oE 'https://[^ ]*console[^ ]*' "$TUNNEL_LOG" | head -3
fi
echo "=== boot done $(date -Is) ==="
