#!/usr/bin/env bash
# Idempotent: safe on every box wake (the platform init script calls it).
pkill -f "vortex/.next/standalone" 2>/dev/null
sleep 1
cd /workspace/home/vortex/.next/standalone || exit 1
nohup env HOSTNAME=0.0.0.0 PORT=3000 NODE_ENV=production node server.js \
  > /workspace/home/vortex/server.log 2>&1 &
