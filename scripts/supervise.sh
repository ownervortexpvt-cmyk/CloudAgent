#!/usr/bin/env bash
# Keeps the standalone server alive. systemd does this on a VPS; this loop is
# the in-sandbox equivalent so a crash never leaves the site dead.
cd "$(dirname "$0")/../.next/standalone" || exit 1
set -a; . /workspace/project/.env; set +a
export HOSTNAME=0.0.0.0 PORT=12000

# Hang detection runs alongside the restart loop: the supervisor cannot see a
# process that is alive but not answering, so the watchdog kills it for us.
rm -f /tmp/vortex-watchdog.pid
setsid nohup bash /workspace/project/scripts/watchdog.sh >/dev/null 2>&1 < /dev/null &
while true; do
  [ -f /tmp/vortex-supervise.stop ] && exit 0
  node server.js >> /tmp/server.log 2>&1
  echo "[supervise] server exited ($?) at $(date -u +%FT%TZ) — restarting in 2s" >> /tmp/server.log
  sleep 2
done
