#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  VORTEX on a Joy Cloud VPS — one command, run as root on a fresh server.
#
#      curl -fsSL https://raw.githubusercontent.com/ownervortexpvt-cmyk/CloudAgent/fix/restore-runtime/deploy/joy/bootstrap.sh | sudo bash
#
#  Joy free tier needs no card (email + phone), so this is the whole install.
#  Tested flow: Ubuntu 22.04 / 24.04, 1 GB RAM or more.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

REPO="${REPO:-https://github.com/ownervortexpvt-cmyk/CloudAgent.git}"
BRANCH="${BRANCH:-fix/restore-runtime}"

[ "$(id -u)" = 0 ] || { echo "run as root:  curl … | sudo bash"; exit 1; }

echo "▸ packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq git curl ca-certificates

echo "▸ fetching Vortex"
rm -rf /srv/vca-kit
git clone --depth=1 -b "$BRANCH" "$REPO" /srv/vca-kit

echo "▸ installing (systemd, node 22, build, firewall)"
REPO_URL="$REPO" BRANCH="$BRANCH" bash /srv/vca-kit/deploy/vps/install.sh

IP=$(hostname -I | awk '{print $1}')
cat <<EOF

────────────────────────────────────────────────
 Vortex is live on this server.
   http://${IP}:12000

 Next (2 minutes):
   1. sudo nano /opt/vortex/shared/.env      # Joy keys, Razorpay, git token
      sudo systemctl restart vortex-cloud-agent
   2. Restore your data: open the site → Admin → Vault → newest backup → Restore
   3. Never worry about restarts again:
      sudo systemctl status vortex-cloud-agent
      cd /opt/vortex/current && ./scripts/vortex.sh doctor
────────────────────────────────────────────────
EOF
