#!/usr/bin/env bash
# Vortex on an Altare sandbox. Path-agnostic on purpose: the sandbox's server
# directory is not mounted at / inside the container, so everything is resolved
# from the directory this script lives in.
#   bash ./setup.sh          # build if needed, then make sure the app runs
set -uo pipefail

BASE=$(cd "$(dirname "$0")" && pwd)
APP_DIR=${APP_DIR:-$BASE/vortex}
PORT=${PORT:-3000}
NODE_VERSION=${NODE_VERSION:-22.20.0}
echo "[setup] base=$BASE app=$APP_DIR node_version=$NODE_VERSION"

# The sandbox root filesystem is read-only, so node goes next to the app.
NODE_DIR=${NODE_DIR:-$BASE/node}
if [ ! -x "$NODE_DIR/bin/node" ]; then
  echo "[setup] installing node $NODE_VERSION into $NODE_DIR"
  arch=$(uname -m); case "$arch" in x86_64) a=x64 ;; aarch64) a=arm64 ;; *) echo "unsupported $arch"; exit 1 ;; esac
  url="https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-$a.tar.gz"
  curl -fsSL "$url" -o "$BASE/node.tar.gz" || exit 1
  mkdir -p "$NODE_DIR"
  tar -xzf "$BASE/node.tar.gz" -C "$NODE_DIR" --strip-components=1 || exit 1
  rm -f "$BASE/node.tar.gz"
fi
export PATH="$NODE_DIR/bin:$PATH"
echo "[setup] node $(node -v)"

DB_URL="file:$APP_DIR/db/custom.db"
if [ ! -f "$APP_DIR/.next/standalone/server.js" ]; then
  if [ ! -d "$APP_DIR/node_modules" ]; then
    echo "[setup] unpack"
    rm -rf "$APP_DIR" && mkdir -p "$APP_DIR"
    tar xzf "$BASE/vortex-app.tgz" -C "$APP_DIR" || exit 1
  fi
  cd "$APP_DIR" || exit 1
  mkdir -p db projects
  # Rewrite rather than sed in place: sed -i silently fails on this filesystem.
  grep -v -E '^(DATABASE_URL|PROJECTS_DIR)=' "$BASE/vortex.env" > .env
  echo "DATABASE_URL=$DB_URL" >> .env
  echo "PROJECTS_DIR=$APP_DIR/projects" >> .env
  echo "[setup] env: $(grep -c . .env) lines, db=$DB_URL"
  export DATABASE_URL="$DB_URL"
  # NODE_ENV=production is in the env file and would skip devDependencies, which
  # the build needs (tailwind, postcss, typescript).
  echo "[setup] npm install (including dev deps)"
  NODE_ENV=development npm install --include=dev --no-audit --no-fund 2>&1 | tail -4
  npx --no-install prisma generate || exit 1
  npx --no-install prisma db push --skip-generate || exit 1
  echo "[setup] next build"
  DEPLOY_BUILD=1 ./node_modules/.bin/next build --webpack || exit 1
  cp -r .next/static .next/standalone/.next/
  cp -r public .next/standalone/
  cp .env .next/standalone/.env
  mkdir -p .next/standalone/db
  echo "[setup] BUILD_OK"
else
  echo "[setup] already built"
fi

cat > "$APP_DIR/supervise.sh" <<'SUP'
#!/usr/bin/env bash
APP_DIR=${APP_DIR:-$(cd "$(dirname "$0")" && pwd)}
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

if ! pgrep -f "vortex/supervise.sh" >/dev/null 2>&1; then
  APP_DIR="$APP_DIR" PORT="$PORT" nohup "$APP_DIR/supervise.sh" >> "$BASE/supervisor.log" 2>&1 &
  echo "[setup] supervisor started"
fi

for _ in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 4 "http://127.0.0.1:$PORT/" || true)
  if [ "$code" = "200" ]; then echo "[setup] app up on :$PORT (200)"; break; fi
  sleep 3
done
echo "[setup] done — app on 0.0.0.0:$PORT"
