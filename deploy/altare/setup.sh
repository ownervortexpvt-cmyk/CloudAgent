#!/usr/bin/env bash
# Run as root inside a fresh Altare sandbox (Ubuntu 24.04 / Debian 13).
#   scp /tmp/vortex-app.tgz root@<sandbox>:~ && ssh root@<sandbox> 'bash -s' < deploy/altare/setup.sh
# Installs Node 22, unpacks the app, builds it, and starts it under a supervisor
# that restarts the server if it ever exits.
set -euo pipefail

APP_DIR=${APP_DIR:-/root/vortex}
PORT=${PORT:-3000}
NODE_VERSION=${NODE_VERSION:-22.20.0}

if ! command -v node >/dev/null 2>&1 || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 20 ]; then
  echo "== node $NODE_VERSION =="
  apt-get update -qq && apt-get install -y -qq curl xz-utils >/dev/null
  arch=$(uname -m); case "$arch" in x86_64) a=x64 ;; aarch64) a=arm64 ;; *) echo "unsupported $arch"; exit 1 ;; esac
  curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-$a.tar.xz" -o /tmp/node.tar.xz
  tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1
fi
node -v

if [ -f "$APP_DIR/.next/standalone/server.js" ] && [ "${FORCE:-0}" != "1" ]; then
  echo "== already built ($APP_DIR) — skipping install/build, set FORCE=1 to rebuild =="
  exit 0
fi

echo "== unpack =="
rm -rf "$APP_DIR" && mkdir -p "$APP_DIR"
tar xzf /root/vortex-app.tgz -C "$APP_DIR"
cd "$APP_DIR"
mkdir -p db projects
[ -f .env ] || { [ -f /vortex.env ] && cp /vortex.env .env; }

if [ ! -f .env ]; then
  echo "!! $APP_DIR/.env missing — copy it up first, then rerun" >&2
  exit 1
fi
# The sandbox owns its own database file.
sed -i "s#^DATABASE_URL=.*#DATABASE_URL=file:$APP_DIR/db/custom.db#" .env
grep -q '^PROJECTS_DIR=' .env || echo "PROJECTS_DIR=$APP_DIR/projects" >> .env
sed -i "s#^PORT=.*#PORT=$PORT#" .env

echo "== install =="
npm install --no-audit --no-fund
npx --no-install prisma generate
npx --no-install prisma db push --skip-generate

echo "== build =="
DEPLOY_BUILD=1 ./node_modules/.bin/next build --webpack
cp -r .next/static .next/standalone/.next/
cp -r public .next/standalone/
cp .env .next/standalone/.env
mkdir -p .next/standalone/db

cat > "$APP_DIR/supervise.sh" <<'SUP'
#!/usr/bin/env bash
APP_DIR=${APP_DIR:-/root/vortex}
PORT=${PORT:-3000}
cd "$APP_DIR/.next/standalone" || exit 1
while true; do
  echo "[supervise] start $(date -Is)"
  HOSTNAME=0.0.0.0 PORT="$PORT" NODE_ENV=production node server.js >> "$APP_DIR/server.log" 2>&1
  echo "[supervise] exited ($?) — restarting in 3s"
  sleep 3
done
SUP
chmod +x "$APP_DIR/supervise.sh"

pkill -f "vortex/.next/standalone" 2>/dev/null || true
sleep 1
APP_DIR="$APP_DIR" PORT="$PORT" nohup "$APP_DIR/supervise.sh" > "$APP_DIR/supervisor.log" 2>&1 &
sleep 12
curl -s -o /dev/null -w "local http=%{http_code}\n" "http://127.0.0.1:$PORT/"

# Survive a sandbox reboot, where available.
if command -v crontab >/dev/null 2>&1; then
  (crontab -l 2>/dev/null | grep -v 'vortex/supervise.sh'; \
   echo "@reboot APP_DIR=$APP_DIR PORT=$PORT nohup $APP_DIR/supervise.sh > $APP_DIR/supervisor.log 2>&1 &") | crontab -
  echo "cron @reboot installed"
fi
echo "done — app on 0.0.0.0:$PORT, logs: $APP_DIR/server.log"
