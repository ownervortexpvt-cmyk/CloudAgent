# Permanent server — Vortex Cloud Agent

The app cannot live in a sandbox: sandboxes are recycled, and every recycle
takes the process (and `/tmp` logs) with it. That is the whole reason the site
keeps showing 502 / "stale copy". A small VPS fixes it permanently.

## What you get

- process restarts itself 3 seconds after a crash, an OOM kill or a bad deploy
- starts on boot — a reboot is not an outage
- data (`db`, `uploads`, `projects`) lives outside the code checkout, so a
  deploy never touches it
- secrets live in `/opt/vortex/shared/.env` (mode 600), never in git
- one URL that never changes → the PWA stops nagging about stale copies

## Cost

Any 2 GB RAM / 2 vCPU box runs this comfortably: Hetzner CX22 (~€4/mo),
DigitalOcean 2 GB (~$12/mo), or an Indian provider (E2E / Hostinger VPS).

## Steps

### 1. Create the VPS and SSH in

```bash
ssh root@YOUR_SERVER_IP
```

### 2. Run the installer

```bash
apt-get update -qq && apt-get install -y git
git clone --depth=1 -b fix/restore-runtime \
  https://<YOUR_GITHUB_PAT>@github.com/ownervortexpvt-cmyk/CloudAgent.git /srv/vca-kit
sudo REPO_URL=https://<YOUR_GITHUB_PAT>@github.com/ownervortexpvt-cmyk/CloudAgent.git \
     BRANCH=fix/restore-runtime bash /srv/vca-kit/deploy/vps/install.sh
```

> The kit also works from CodeHub once that repo is reachable from the VPS:
> `REPO_URL=http://vortex:<ECOSYSTEM_GIT_TOKEN>@<your-domain>/api/ecosystem-git/vortex-ecosystem.git`

### 3. Fill in the secrets

```bash
sudo nano /opt/vortex/shared/.env      # Razorpay, Joy S3, CodeHub token
sudo systemctl restart vortex-cloud-agent
```

### 4. Restore your data from Joy

Open the site → Admin → Vault → newest backup → **Restore**.
(Auto-backup keeps writing to the `vortex-cloud-agent` bucket every cycle.)

### 5. Give it a permanent URL (Cloudflare named tunnel)

```bash
# one-time browser login, prints a link you open on your laptop
cloudflared tunnel login
cloudflared tunnel create vortex
cloudflared tunnel route dns vortex vortex.yourdomain.com
```

Then:

```bash
sudo cp /srv/vca-kit/deploy/vps/config.yml /etc/cloudflared/config.yml
sudo sed -i "s/REPLACE_WITH_TUNNEL_UUID/<uuid-from-tunnel-create>/g; \
             s/REPLACE_WITH_YOUR_DOMAIN/vortex.yourdomain.com/g" /etc/cloudflared/config.yml
sudo cp /srv/vca-kit/deploy/vps/cloudflared.service /etc/systemd/system/
sudo systemctl enable --now cloudflared
curl -I https://vortex.yourdomain.com
```

The tunnel is outbound-only: no open ports, no public IP needed, and it
survives IP changes.

### 6. Point the Pages worker (optional)

If you keep `vortex-cloud-agent-dti.pages.dev`, set its `DEFAULT_BACKEND` to
`https://vortex.yourdomain.com` — otherwise just use the domain directly.

## Operations

| Task | Command |
|---|---|
| status | `systemctl status vortex-cloud-agent` |
| logs | `journalctl -u vortex-cloud-agent -f` |
| restart | `sudo systemctl restart vortex-cloud-agent` |
| deploy new code | `cd /opt/vortex/current && git pull && npm install && npm run build && sudo systemctl restart vortex-cloud-agent` |
| DB snapshot now | Admin → Vault → Backup now (lands in Joy) |

## Why not Cloudflare Workers?

This app uses Prisma + SQLite, a writable filesystem, `child_process` (git,
builds) and long-running agent streams. Workers have none of those. Pages can
host the brain-less proxy (what it does today), never the builder itself.
