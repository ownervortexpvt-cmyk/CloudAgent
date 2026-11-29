#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  VORTEX ON YOUR OWN PHONE (Termux) — no VPS, no card, no account.
#
#  Works on any old Android phone (4 GB RAM is enough) and on any Linux PC.
#  Run INSIDE Termux:
#      pkg update -y && pkg install -y git
#      git clone https://github.com/ownervortexpvt-cmyk/CloudAgent.git ~/vortex
#      bash ~/vortex/deploy/termux/install.sh
#
#  Ends with a public HTTPS URL (Cloudflare quick tunnel — free, no signup).
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

APP="${HOME}/vortex"
PORT="${PORT:-12000}"

say() { printf '\n\033[1;33m▸ %s\033[0m\n' "$*"; }

command -v pkg >/dev/null && TERMUX=1 || TERMUX=0

say "1/6 packages"
if [ "$TERMUX" = 1 ]; then
  pkg update -y >/dev/null 2>&1 || true
  pkg install -y git nodejs-lts sqlite python clang make openssl-tool cloudflared 2>/dev/null \
    || pkg install -y git nodejs-lts sqlite python clang make 2>/dev/null || true
else
  echo "  (not Termux — assuming node/git/sqlite3 already installed)"
fi
node -v

say "2/6 keep the phone awake"
if command -v termux-wake-lock >/dev/null; then
  termux-wake-lock && echo "  wake lock on"
else
  echo "  ! install the Termux:API app and run 'pkg install termux-api' for wake lock"
  echo "  ! also disable battery optimisation for Termux in Android settings"
fi

say "3/6 swap + build (4 GB phones OOM without this)"
if [ "$TERMUX" = 1 ] && [ ! -f "$HOME/vortex.swap" ]; then
  echo "  creating a 2 GB swap file"
  dd if=/dev/zero of="$HOME/vortex.swap" bs=1M count=2048 2>/dev/null || true
  mkswap "$HOME/vortex.swap" >/dev/null 2>&1 || true
  swapon "$HOME/vortex.swap" 2>/dev/null || echo "  (swap needs root on this device — continuing)"
fi
free -m 2>/dev/null | head -2 || true
cd "$APP"
npm install --no-audit --no-fund
npx prisma generate
DEPLOY_BUILD=1 NODE_OPTIONS=--max-old-space-size=1536 npx next build --webpack
cp -r .next/static .next/standalone/.next/ 2>/dev/null || true
cp -r public .next/standalone/ 2>/dev/null || true
cp -r prisma .next/standalone/ 2>/dev/null || true
[ -f .env ] || { cp .env.example .env; echo "  .env created — add your keys later"; }
npx prisma db push --skip-generate >/dev/null 2>&1 || true

say "4/6 start the server"
PORT="$PORT" bash scripts/vortex.sh start

say "5/6 health check"
bash scripts/vortex.sh doctor | tail -8

say "6/6 public URL"
CLOUDFLARED="$(command -v cloudflared || true)" bash scripts/vortex.sh tunnel || {
  if [ "$TERMUX" = 1 ]; then
    curl -fsSL -o "$PREFIX/bin/cloudflared" https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64 && chmod +x "$PREFIX/bin/cloudflared"
    bash scripts/vortex.sh tunnel
  fi
}

say "7/7 survive reboots and screen-off"
mkdir -p "$HOME/.termux/boot"
cat > "$HOME/.termux/boot/vortex-boot.sh" <<'BOOT'
#!/data/data/com.termux/files/usr/bin/bash
# Termux:Boot — runs after the phone restarts, before anyone opens the app.
termux-wake-lock
[ -f "$HOME/vortex.swap" ] && swapon "$HOME/vortex.swap" 2>/dev/null
cd "$HOME/vortex" || exit 1
./scripts/vortex.sh start
BOOT
chmod +x "$HOME/.termux/boot/vortex-boot.sh"
echo "  boot hook: ~/.termux/boot/vortex-boot.sh  (needs the Termux:Boot app)"
echo "  also: Android settings → Apps → Termux → Battery → Unrestricted"

cat <<NEXT

────────────────────────────────────────────────────────────
 Vortex is running on this device:  http://127.0.0.1:$PORT
 Keep Termux open; the supervisor restarts the server if it dies.
 Useful:
   ./scripts/vortex.sh status | logs | backup | doctor | tunnel
 To make the URL permanent (still free, email-only Cloudflare account):
   cloudflared tunnel login && cloudflared tunnel create vortex
   see deploy/vps/README.md §5
────────────────────────────────────────────────────────────
NEXT
