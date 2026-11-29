#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  VORTEX — one command to run the whole infrastructure.
#
#    ./scripts/vortex.sh start | stop | restart | status | logs
#    ./scripts/vortex.sh build | update | backup | restore <file> | doctor
#    ./scripts/vortex.sh tunnel      # free public HTTPS URL, no card, no account
#    ./scripts/vortex.sh publish     # commit + push to CodeHub and the GitHub backup
#
#  Everything Vortex needs lives in this directory: web, API, SQLite, CodeHub
#  (own git), inbox/OTP, agent lanes, vault. No external service is required.
#
#  On a machine with systemd it drives the unit; anywhere else it drives the
#  self-healing supervisor loop (scripts/supervise.sh).
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${PORT:-12000}"
LOG_DIR="${LOG_DIR:-/tmp}"
DB="${DATABASE_URL#file:}"
DB="${DB:-$APP_DIR/db/custom.db}"
BACKUP_DIR="${BACKUP_DIR:-$APP_DIR/backups}"
UNIT="vortex-cloud-agent"

say()  { printf '\033[1;36m▸ %s\033[0m\n' "$*"; }
ok()   { printf '\033[1;32m  ✓ %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m  ! %s\033[0m\n' "$*"; }
bad()  { printf '\033[1;31m  ✗ %s\033[0m\n' "$*"; }

has_systemd() { [ -d /run/systemd/system ] && command -v systemctl >/dev/null; }

load_env() { [ -f "$APP_DIR/.env" ] && { set -a; . "$APP_DIR/.env"; set +a; }; }

running() {
  curl -fsS -o /dev/null --max-time 3 "http://127.0.0.1:$PORT/" 2>/dev/null
}

cmd_build() {
  say "build"
  load_env
  cd "$APP_DIR" || exit 1
  DEPLOY_BUILD=1 NODE_OPTIONS=--max-old-space-size=3072 npx next build --webpack || { bad "build failed"; exit 1; }
  cp -r .next/static .next/standalone/.next/ 2>/dev/null
  cp -r public .next/standalone/ 2>/dev/null
  cp -r prisma .next/standalone/ 2>/dev/null
  ok "build ready"
}

cmd_start() {
  load_env
  if running; then ok "already running on :$PORT"; return 0; fi
  if has_systemd && systemctl list-unit-files | grep -q "^$UNIT.service"; then
    sudo systemctl start "$UNIT" && ok "started via systemd"
  else
    rm -f /tmp/vortex-supervise.stop
    ( setsid nohup bash "$APP_DIR/scripts/supervise.sh" > "$LOG_DIR/supervise.log" 2>&1 < /dev/null & ) 
    ok "started via supervisor"
  fi
  for _ in $(seq 1 30); do running && { ok "up on :$PORT"; return 0; }; sleep 1; done
  bad "did not come up — see $LOG_DIR/server.log"; return 1
}

cmd_stop() {
  if has_systemd && systemctl list-unit-files | grep -q "^$UNIT.service"; then
    sudo systemctl stop "$UNIT" && ok "stopped (systemd)"
  fi
  touch /tmp/vortex-supervise.stop
  pkill -f "server\.js" 2>/dev/null && ok "stopped (supervisor)"
  pkill -f "scripts/supervise.sh" 2>/dev/null
  return 0
}

cmd_restart() { cmd_stop; sleep 2; cmd_start; }

cmd_status() {
  say "status"
  printf '  dir      %s\n' "$APP_DIR"
  printf '  port     %s\n' "$PORT"
  if running; then ok "http    reachable"; else bad "http    DOWN"; fi
  local pid
  pid=$(pgrep -f "server\.js" | head -1)
  if [ -n "$pid" ]; then ok "process pid $pid"
  elif running; then printf '  process  hidden by sandbox (http answers fine)\n'
  else warn "no node process"; fi
  if has_systemd && systemctl list-unit-files 2>/dev/null | grep -q "^$UNIT.service"; then
    printf '  unit     %s\n' "$(systemctl is-active $UNIT 2>/dev/null)"
  else
    printf '  unit     supervisor loop\n'
  fi
  [ -f "$DB" ] && ok "db      $(du -h "$DB" 2>/dev/null | cut -f1)  $DB" || warn "db missing: $DB"
  printf '  uptime   %s\n' "$(ps -o etime= -p "${pid:-0}" 2>/dev/null | tr -d ' ' || echo '-')"
}

cmd_logs() {
  tail -n "${1:-60}" "$LOG_DIR/server.log" 2>/dev/null || echo "(no log yet at $LOG_DIR/server.log)"
}

cmd_backup() {
  load_env
  mkdir -p "$BACKUP_DIR"
  local stamp file
  stamp=$(date -u +%Y%m%dT%H%M%SZ)
  file="$BACKUP_DIR/vortex-$stamp.db"
  [ -f "$DB" ] || { bad "no database at $DB"; return 1; }
  if command -v sqlite3 >/dev/null; then
    sqlite3 "$DB" ".backup '$file'" && ok "sqlite snapshot -> $file"
  else
    cp "$DB" "$file" && ok "file copy -> $file"
  fi
  gzip -f "$file" 2>/dev/null
  # The database alone cannot bring a machine back: the keys live in .env.
  if [ -f "$APP_DIR/.env" ]; then
    gzip -c "$APP_DIR/.env" > "$BACKUP_DIR/vortex-$stamp.env.gz" && ok "secrets -> $BACKUP_DIR/vortex-$stamp.env.gz"
    ls -1t "$BACKUP_DIR"/vortex-*.env.gz 2>/dev/null | tail -n +4 | xargs -r rm -f
  fi
  ls -1t "$BACKUP_DIR"/vortex-*.db.gz 2>/dev/null | tail -n +8 | xargs -r rm -f
  ok "kept newest 7 in $BACKUP_DIR"
  printf '  off-site copies are uploaded to Joy by the app (Admin → Vault, auto)\n'
}

cmd_restore() {
  local src="${1:-}"
  [ -n "$src" ] || { bad "usage: vortex.sh restore <file.db|file.db.gz>"; return 1; }
  [ -f "$src" ] || { bad "not found: $src"; return 1; }
  cmd_stop
  local tmp="$src.tmp"
  case "$src" in *.gz) gunzip -c "$src" > "$tmp";; *) cp "$src" "$tmp";; esac
  mkdir -p "$(dirname "$DB")"
  mv "$tmp" "$DB" && ok "restored $DB"
  cmd_start
}

cmd_update() {
  say "update"
  cd "$APP_DIR" || exit 1
  git rev-parse --git-dir >/dev/null 2>&1 || { bad "not a git checkout"; return 1; }
  local before after
  before=$(git rev-parse --short HEAD)
  git pull --ff-only || { bad "git pull failed"; return 1; }
  after=$(git rev-parse --short HEAD)
  [ "$before" = "$after" ] && { ok "already up to date ($after)"; return 0; }
  ok "$before -> $after"
  npm install --no-audit --no-fund >/dev/null 2>&1
  npx prisma generate >/dev/null 2>&1
  npx prisma db push --skip-generate >/dev/null 2>&1
  cmd_build
  cmd_restart
}

cmd_doctor() {
  say "doctor"
  local fails=0
  command -v node >/dev/null && { local v; v=$(node -v); case "$v" in v2[0-9]*|v[3-9][0-9]*) ok "node $v";; *) warn "node $v — 20+ recommended";; esac; } || { bad "node missing"; fails=$((fails+1)); }
  command -v git >/dev/null && ok "git $(git --version | awk '{print $3}')" || { bad "git missing (CodeHub needs it)"; fails=$((fails+1)); }
  local free_mb
  free_mb=$(df -Pm "$APP_DIR" | awk 'NR==2{print $4}')
  [ "${free_mb:-0}" -ge 500 ] && ok "disk ${free_mb}MB free" || { warn "disk ${free_mb}MB free — low"; }
  local mem_mb
  mem_mb=$(( $(awk '/MemTotal/{print $2}' /proc/meminfo) / 1024 ))
  ok "ram ${mem_mb}MB"
  running && ok "app responding on :$PORT" || { bad "app DOWN"; fails=$((fails+1)); }
  if command -v curl >/dev/null && running; then
    # any answer under 500 means the route is mounted and the server is alive;
    # 401 is the healthy "you are not signed in" answer for private routes.
    probe() { curl -s -o /dev/null -w '%{http_code}' --max-time 6 "http://127.0.0.1:$PORT$1" 2>/dev/null || echo 000; }
    local c
    c=$(probe /api/health); case "$c" in 200) ok "api/health 200";; 4*) warn "api/health $c (auth gate)";; *) warn "api/health $c";; esac
    c=$(probe /api/lanes);  case "$c" in 200) ok "agent lanes 200";; 4*) warn "api/lanes $c — alive, needs a session";; *) warn "api/lanes $c";; esac
    c=$(probe /api/ecosystem-git/vortex-ecosystem.git/info/refs?service=git-upload-pack)
    case "$c" in 200) ok "codehub 200";; 401) ok "codehub alive (token required by design)";; *) warn "codehub $c";; esac
    c=$(probe /api/r2vault); case "$c" in 200|401) ok "vault route alive";; *) warn "vault route $c";; esac
  fi
  [ -f "$DB" ] && ok "database present" || { bad "database missing: $DB"; fails=$((fails+1)); }
  if command -v sqlite3 >/dev/null && [ -f "$DB" ]; then
    local ic
    ic=$(sqlite3 "$DB" 'pragma integrity_check;' 2>/dev/null | head -1)
    [ "$ic" = "ok" ] && ok "db integrity ok" || warn "db integrity: $ic"
  fi
  [ -d "$APP_DIR/vortex-git" ] && ok "own git repo (vortex-git)" || warn "vortex-git not provisioned yet (created on first push)"
  if grep -q '^JOY_S3_ACCESS_KEY=..*' "$APP_DIR/.env" 2>/dev/null; then ok "vault keys present"; else warn "vault keys empty — backups stay local"; fi
  echo
  if [ "$fails" -eq 0 ]; then ok "doctor: healthy"; else bad "doctor: $fails critical problem(s)"; fi
  return "$fails"
}

cmd_tunnel() {
  local bin="${CLOUDFLARED:-$(command -v cloudflared || true)}"
  if [ -z "$bin" ]; then
    bad "cloudflared not found"
    printf '  install it, then re-run:\n'
    printf '    termux:  pkg install cloudflared\n'
    printf '    linux:   curl -fsSL -o /usr/local/bin/cloudflared \\n'
    printf '               https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 && chmod +x /usr/local/bin/cloudflared\n'
    return 1
  fi
  pkill -f "cloudflared tunnel --url" 2>/dev/null
  say "opening a free public tunnel (no account, no card)"
  ( setsid nohup "$bin" tunnel --url "http://127.0.0.1:$PORT" --no-autoupdate > "$LOG_DIR/tunnel.log" 2>&1 < /dev/null & )
  local url=""
  for _ in $(seq 1 30); do
    url=$(grep -aoE 'https://[A-Za-z0-9.-]+trycloudflare\.com' "$LOG_DIR/tunnel.log" 2>/dev/null | head -1)
    [ -n "$url" ] && break
    sleep 2
  done
  if [ -n "$url" ]; then
    ok "public: $url"
    printf '%s\n' "$url" > "$LOG_DIR/tunnel_url.txt"

    # Tell the fixed-address door where we are now (deploy/cf-worker).
    load_env
    if [ -n "${VORTEX_DOOR:-}" ] && [ -n "${VORTEX_DOOR_SECRET:-}" ]; then
      if curl -fsS --max-time 15 -o /dev/null -X POST "$VORTEX_DOOR/__register" \
           -H "content-type: application/json" -H "x-vortex-secret: $VORTEX_DOOR_SECRET" \
           -d "{\"url\":\"$url\"}"; then
        ok "door: $VORTEX_DOOR  (permanent address, points here now)"
      else
        warn "door registration failed — check VORTEX_DOOR / VORTEX_DOOR_SECRET"
      fi
    else
      printf '  this URL changes when the tunnel restarts. For a permanent address,\n'
      printf '  deploy deploy/cf-worker once (free, email only) — see its README.\n'
    fi
  else
    bad "tunnel did not come up — see $LOG_DIR/tunnel.log"
    return 1
  fi
}

cmd_publish() {
  say "publish all code"
  cd "$APP_DIR" || exit 1
  load_env
  git rev-parse --git-dir >/dev/null 2>&1 || { bad "not a git checkout"; return 1; }

  if [ -n "$(git status --porcelain)" ]; then
    git add -A
    git -c user.name="${GIT_AUTHOR_NAME:-openhands}" -c user.email="${GIT_AUTHOR_EMAIL:-openhands@all-hands.dev}" \
      commit -q -m "publish: snapshot $(date -u +%FT%TZ)" && ok "committed working tree"
  else
    ok "working tree already clean"
  fi

  local branch
  branch=$(git rev-parse --abbrev-ref HEAD)
  local eco="${ECOSYSTEM_GIT_TOKEN:-}"
  if [ -n "$eco" ]; then
    # CodeHub is this app's own git server, so it can only accept a push while the
    # app is up. A dead server used to be reported as a stale token, which sent
    # people off to mint a new one for no reason.
    local hub="http://127.0.0.1:${PORT}/api/ecosystem-git/vortex-ecosystem.git"
    local probe
    probe=$(curl -s -o /dev/null -w '%{http_code}' --max-time 6 "$hub/info/refs?service=git-upload-pack" 2>/dev/null)
    [ -n "$probe" ] || probe=000
    if [ "$probe" = "000" ]; then
      warn "codehub skipped — app not answering on :${PORT} (run: ./scripts/vortex.sh start)"
    elif GIT_TERMINAL_PROMPT=0 git push "http://vortex:${eco}@127.0.0.1:${PORT}/api/ecosystem-git/vortex-ecosystem.git" "$branch:refs/heads/$branch" >/dev/null 2>&1; then
      ok "codehub  $branch $(git rev-parse --short HEAD)"
    else
      warn "codehub rejected the push ($probe) — token stale? Admin → Code Hub → create token"
    fi
  else
    warn "no ECOSYSTEM_GIT_TOKEN in .env — code hub skipped"
  fi

  if [ -n "${GITHUB_TOKEN:-}" ]; then
    if GIT_TERMINAL_PROMPT=0 git push "https://x-access-token:${GITHUB_TOKEN}@github.com/ownervortexpvt-cmyk/CloudAgent.git" "$branch:refs/heads/$branch" >/dev/null 2>&1; then
      ok "github backup  $branch"
    else
      warn "github backup push failed"
    fi
  else
    warn "no GITHUB_TOKEN — backup skipped"
  fi
}

cmd_urls() {
  say "urls"
  printf '  local   http://127.0.0.1:%s\n' "$PORT"
  local ip
  ip=$(hostname -I 2>/dev/null | awk '{print $1}')
  [ -n "${ip:-}" ] && printf '  lan     http://%s:%s\n' "$ip" "$PORT"
  [ -n "${VORTEX_PUBLIC_URL:-}" ] && printf '  public  %s\n' "$VORTEX_PUBLIC_URL"
}

case "${1:-status}" in
  start)   cmd_start ;;
  stop)    cmd_stop ;;
  restart) cmd_restart ;;
  status)  cmd_status ;;
  logs)    cmd_logs "${2:-60}" ;;
  build)   cmd_build ;;
  update)  cmd_update ;;
  backup)  cmd_backup ;;
  restore) cmd_restore "${2:-}" ;;
  doctor)  cmd_doctor ;;
  urls)    cmd_urls ;;
  publish) cmd_publish ;;
  tunnel)  cmd_tunnel ;;
  *) sed -n '2,16p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
