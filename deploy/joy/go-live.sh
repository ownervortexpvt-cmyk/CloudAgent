#!/usr/bin/env bash
# Ship the current HEAD to a fresh Joy VPS and install it there.
#
#   VPS_HOST=root@203.0.113.10 ./deploy/joy/go-live.sh
#
# Needs the matching key (default .deploy/vps_key, generated here and pasted
# into Joy when the server is created). No git remote is involved: the tree is
# streamed over SSH, so a read-only GitHub token does not block the deploy.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1

VPS_HOST="${VPS_HOST:?set VPS_HOST=root@<public-ip>}"
KEY="${KEY:-.deploy/vps_key}"
SSH=(ssh -i "$KEY" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 -o ServerAliveInterval=20 "$VPS_HOST")
COPY_ENV="${COPY_ENV:-1}"

say() { printf '\n\033[1;33m▸ %s\033[0m\n' "$*"; }

say "0/4 reachability"
"${SSH[@]}" 'id -u' || { echo "cannot ssh to $VPS_HOST with $KEY"; exit 1; }

say "1/4 streaming the tree"
git ls-files -z | tar czf - --null --exclude='vortex-platform/*' --exclude='runtime-store/*' --exclude='*.zip' -T - \
  | "${SSH[@]}" 'mkdir -p /opt/vortex/current && rm -rf /opt/vortex/current/* && tar xzf - -C /opt/vortex/current'

say "2/4 install (node, build, systemd, firewall)"
"${SSH[@]}" 'cd /opt/vortex/current && SKIP_CLONE=1 bash deploy/vps/install.sh' || exit 1

if [ "$COPY_ENV" = "1" ] && [ -f .env ]; then
  say "3/4 secrets → /opt/vortex/shared/.env"
  # Only keys the server needs; never the tunnel/session ones.
  KEYS='^(JWT_SECRET|CLOUD_AGENT_SECRET|ADMIN_TOKEN|RAZORPAY_[A-Z_]+|JOY_S3_[A-Z_]+|GITHUB_TOKEN|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY|OPENROUTER_API_KEY)='
  grep -E "$KEYS" .env | "${SSH[@]}" 'cat >> /opt/vortex/shared/.env && systemctl restart vortex-cloud-agent'
  echo "   copied: $(grep -cE "$KEYS" .env) keys"
fi

say "4/4 health"
sleep 5
for i in $(seq 1 20); do
  code=$("${SSH[@]}" 'curl -s -o /dev/null -m 8 -w "%{http_code}" http://127.0.0.1:12000/api/health' || true)
  [ "$code" = "200" ] && break
  sleep 6
done
ip="${VPS_HOST#*@}"
echo
echo "─────────────────────────────────────────────"
echo " Vortex is live:  http://${ip}:12000"
echo " health:          $code"
echo " logs:            ssh -i $KEY $VPS_HOST 'journalctl -u vortex-cloud-agent -n 50'"
echo "─────────────────────────────────────────────"
