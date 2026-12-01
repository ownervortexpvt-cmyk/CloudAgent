#!/usr/bin/env bash
# Vortex Cloud Agent — permanent VPS install (Ubuntu 22.04/24.04 or Debian 12)
#
#   sudo REPO_URL=https://<token>@github.com/ownervortexpvt-cmyk/CloudAgent.git bash install.sh
#
# What it gives you: a server that comes back by itself after a crash, an
# OOM kill, a reboot or a bad deploy, and a URL that never changes.
set -euo pipefail

REPO_URL="${REPO_URL:?set REPO_URL to your git remote (CodeHub or GitHub)}"
BRANCH="${BRANCH:-main}"
DOMAIN="${DOMAIN:-}"          # optional: vortex.yourdomain.com — see step 6
APP_USER=vortex
ROOT=/opt/vortex
PORT=12000

say() { printf '\n\033[1;33m▸ %s\033[0m\n' "$*"; }

[ "$(id -u)" = 0 ] || { echo "run as root (sudo)"; exit 1; }

say "1/7 packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl ca-certificates git rsync build-essential python3 sqlite3 ufw
if ! command -v node >/dev/null || [ "$(node -v | cut -c2-3)" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y -qq nodejs
fi
node -v

say "2/7 user + directories"
id -u "$APP_USER" >/dev/null 2>&1 || useradd --system --create-home --shell /bin/bash "$APP_USER"
mkdir -p "$ROOT/shared/db" "$ROOT/shared/uploads" "$ROOT/shared/projects" /var/log/vortex
chown -R "$APP_USER:$APP_USER" "$ROOT" /var/log/vortex

say "3/7 code"
if [ "${SKIP_CLONE:-0}" = "1" ]; then
  # go-live.sh already unpacked the tree here; nothing to fetch.
  mkdir -p "$ROOT/current"
  chown -R "$APP_USER:$APP_USER" "$ROOT/current"
elif [ -d "$ROOT/current/.git" ]; then
  sudo -u "$APP_USER" git -C "$ROOT/current" fetch --depth=1 origin "$BRANCH"
  sudo -u "$APP_USER" git -C "$ROOT/current" reset --hard "origin/$BRANCH"
else
  rm -rf "$ROOT/current"
  sudo -u "$APP_USER" git clone --depth=1 -b "$BRANCH" "$REPO_URL" "$ROOT/current"
fi
cd "$ROOT/current"

# secrets live OUTSIDE the checkout so a deploy never overwrites them
if [ ! -f "$ROOT/shared/.env" ]; then
  say "   creating $ROOT/shared/.env — fill in your keys, then re-run"
  cat > "$ROOT/shared/.env" <<ENV
NODE_ENV=production
DATABASE_URL=file:$ROOT/shared/db/custom.db
PORT=$PORT
# generated below if empty
JWT_SECRET=$(openssl rand -hex 32)
CLOUD_AGENT_SECRET=$(openssl rand -hex 32)
ADMIN_TOKEN=$(openssl rand -hex 24)
VORTEX_LIVE_DIR=$ROOT/current
VORTEX_GIT_DIR=$ROOT/shared/vortex-git
VORTEX_STATE_DIR=$ROOT/shared/.ecosystem
# Razorpay
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=
# Joy S3 (vault + backups)
JOY_S3_ACCESS_KEY=
JOY_S3_SECRET_KEY=
JOY_S3_ENDPOINT=https://nz.in.s3.joy.services
JOY_S3_BUCKET=vortex-cloud-agent
JOY_S3_REGION=default
# CodeHub
ECOSYSTEM_GIT_TOKEN=
ENV
  chown "$APP_USER:$APP_USER" "$ROOT/shared/.env"; chmod 600 "$ROOT/shared/.env"
fi

say "4/7 build"
sudo -u "$APP_USER" npm install --include=dev --no-audit --no-fund
sudo -u "$APP_USER" npx prisma generate
sudo -u "$APP_USER" env DEPLOY_BUILD=1 NODE_OPTIONS=--max-old-space-size=3072 npx next build --webpack
sudo -u "$APP_USER" bash -c "cp -r .next/static .next/standalone/.next/ && cp -r public .next/standalone/ && cp -r prisma .next/standalone/"
# data lives in shared/, the standalone dir only symlinks to it
rm -rf .next/standalone/db .next/standalone/uploads .next/standalone/projects
ln -sfn "$ROOT/shared/db" .next/standalone/db
ln -sfn "$ROOT/shared/uploads" .next/standalone/uploads
ln -sfn "$ROOT/shared/projects" .next/standalone/projects
[ -f "$ROOT/shared/db/custom.db" ] || sudo -u "$APP_USER" npx prisma db push

say "5/7 systemd (auto-restart + boot start)"
install -m 644 "$ROOT/current/deploy/vps/vortex-cloud-agent.service" /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now vortex-cloud-agent.service

say "6/7 firewall + health"
ufw allow OpenSSH >/dev/null 2>&1 || true
ufw --force enable >/dev/null 2>&1 || true
for i in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:$PORT/" -o /dev/null; then echo "   app is up on :$PORT"; break; fi
  sleep 2
done

say "7/7 done"
cat <<NEXT

Permanent server is running. It restarts itself after a crash or reboot.

Next:
  1. If you left keys empty:  sudo nano $ROOT/shared/.env  &&  sudo systemctl restart vortex-cloud-agent
  2. Restore your data from Joy:  open the site → Admin → Vault → pick the newest backup → Restore
  3. Public URL that never changes (pick one):
       a) Cloudflare named tunnel:  see deploy/vps/README.md § tunnel
       b) plain ports: open 22 + $PORT in your cloud firewall and use http://<server-ip>:$PORT

Logs:      journalctl -u vortex-cloud-agent -f     |     tail -f /var/log/vortex/app.log
Restart:   sudo systemctl restart vortex-cloud-agent
Status:    systemctl status vortex-cloud-agent
NEXT
