#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  Hang detector. The supervisor restarts a *crashed* server; this restarts a
#  server that is alive but no longer answering (event loop stuck in a build,
#  deadlock, or a socket in a bad state) — the failure the supervisor cannot
#  see, and the one that used to leave the site dead until a manual restart.
#
#  Three failed probes in a row (45s) -> kill node; the supervisor brings it
#  back in two seconds. Single instance, idempotent, exits on the stop flag.
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail

PORT="${PORT:-12000}"
PROBE="/api/version"
PIDF=/tmp/vortex-watchdog.pid
STOP=/tmp/vortex-supervise.stop
LOG="${LOG_DIR:-/tmp}/server.log"

if [ -f "$PIDF" ] && kill -0 "$(cat "$PIDF" 2>/dev/null)" 2>/dev/null; then
  exit 0
fi
echo $$ > "$PIDF"
echo "[watchdog] armed (pid $$, probe :$PORT$PROBE every 15s)" >> "$LOG"

fails=0
while [ ! -f "$STOP" ]; do
  sleep 15
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "http://127.0.0.1:$PORT$PROBE" 2>/dev/null)
  code=${code:-000}
  if [ "$code" = "000" ] || { [ "$code" -ge 500 ] 2>/dev/null; }; then
    fails=$((fails + 1))
    echo "[watchdog] probe $code (${fails}/3) $(date -u +%FT%TZ)" >> "$LOG"
    if [ "$fails" -ge 3 ]; then
      echo "[watchdog] server is hung — killing node, supervisor will restart it" >> "$LOG"
      pkill -f "standalone/server.js" 2>/dev/null
      fails=0
      sleep 25
    fi
  else
    [ "$fails" -ne 0 ] && echo "[watchdog] recovered (probe $code)" >> "$LOG"
    fails=0
  fi
done

rm -f "$PIDF"
echo "[watchdog] stopped" >> "$LOG"
