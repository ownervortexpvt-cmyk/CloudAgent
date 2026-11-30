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
echo "=== boot $(date -Is) in $BASE ==="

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

if command -v altr >/dev/null 2>&1; then
  # ALTARE_TOKEN in the env makes the CLI act as a team token, which tunnels
  # refuse; drop it so the saved login session is used.
  if env -u ALTARE_TOKEN altr whoami >/dev/null 2>&1; then
    if ! pgrep -f "altr tunnel" >/dev/null 2>&1; then
      echo "[boot] opening altare tunnel"
      nohup env -u ALTARE_TOKEN altr tunnel 3000 >>"$TUNNEL_LOG" 2>&1 &
    fi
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

sleep 25
url=$(grep -oE 'https://[a-z0-9-]+\.(trycloudflare\.com|go\.altare\.global)' "$TUNNEL_LOG" | tail -1)
[ -n "$url" ] && sync_door "$url"
if [ -n "$url" ]; then
  echo "[boot] PUBLIC URL: $url"
  echo "[boot] DOOR: https://vortex-cloud-agent-dti.pages.dev"
else
  echo "[boot] no public url yet — tail $TUNNEL_LOG"
  grep -oE 'https://[^ ]*console[^ ]*' "$TUNNEL_LOG" | head -3
fi
echo "=== boot done $(date -Is) ==="
