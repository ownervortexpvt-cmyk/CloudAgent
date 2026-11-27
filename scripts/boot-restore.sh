#!/bin/bash
# v174 PERMANENT BOOT — protocol step 1 of every session ("vortex shorashori").
# v176c: resolve the repo root dynamically (fresh clone lives at
# /home/z/my-project/cloud-agent; the legacy parent layout still works).
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 1
# 1. DB guard restore
(bun scripts/db-guard.js restore || node scripts/db-guard.js restore) >/dev/null 2>&1
# 2. Durable runtime from rt/ when the recycle wiped .next
if [ ! -f .next/BUILD_ID ] && [ -f rt/standalone/.next/standalone/server.js ]; then
  mkdir -p .next
  rm -rf .next/standalone .next/static
  cp -a rt/standalone/.next/standalone .next/standalone
  cp -a rt/standalone/.next/static .next/static
fi
# 3. Kill any stray dev server, then start production server if not up
pkill -f "next dev" 2>/dev/null; pkill -f "bunx next dev" 2>/dev/null
if ! curl -s -o /dev/null --max-time 3 http://127.0.0.1:3000/; then
  ( set -a; . ./.env 2>/dev/null; set +a
    export PORT=3000 HOSTNAME=0.0.0.0 DATABASE_URL="file:$ROOT/db/custom.db" NODE_ENV=production
    nohup setsid bun .next/standalone/server.js > server.log 2>&1 < /dev/null & )
fi
for i in $(seq 1 20); do curl -s -o /dev/null --max-time 2 http://127.0.0.1:3000/ && break; sleep 1; done
echo "server: $(curl -s -o /dev/null -w "%{http_code}" --max-time 3 http://127.0.0.1:3000/)"
# 4. tunnel-keeper (worker+tunnel) if dead
pgrep -f tunnel-keeper.js >/dev/null || { nohup node scripts/tunnel-keeper.js > tunnel-keeper.log 2>&1 < /dev/null & }
# 5. db-guard snapshot loop if dead
pgrep -f "db-guard.js --loop" >/dev/null || { nohup bun scripts/db-guard.js --loop > db-guard.log 2>&1 < /dev/null & }
echo "boot-restore done"
