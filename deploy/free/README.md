# Vortex without buying a VPS

Three free routes. Ordered by how well they actually fit this app.

## 1. Oracle Cloud "Always Free" — the real answer (free forever)

Ampere A1: **4 ARM cores, 24 GB RAM, 200 GB disk**, no expiry, no monthly bill.
This is more machine than the €4 Hetzner box and it never stops being free.

Steps (~10 minutes):

1. Sign up at cloud.oracle.com (card is used for identity check only; Always
   Free resources are never charged).
2. Compute → Instances → **Create Instance**
   - Shape: `VM.Standard.A1.Flex` → 4 OCPU / 24 GB (marked *Always Free eligible*)
   - Image: **Canonical Ubuntu 22.04**
   - Add SSH key (or let it generate one and download it)
3. **Advanced options → Management → Paste cloud-init script** and paste
   [`deploy/oracle/cloud-init.yaml`](../oracle/cloud-init.yaml)
4. Create. Wait ~6 minutes (first boot installs Node and builds the app).
5. Networking → VCN → Security List → add Ingress rule:
   source `0.0.0.0/0`, TCP, destination port **12000**
6. Open `http://<public-ip>:12000` — that is your Vortex, running on your server.

Check progress any time:

```bash
ssh ubuntu@<public-ip>
sudo tail -f /var/log/vortex-bootstrap.log
cd /opt/vortex/current && ./scripts/vortex.sh doctor
```

Then fill the secrets once:

```bash
sudo nano /opt/vortex/shared/.env     # Joy keys, Razorpay, git token
sudo systemctl restart vortex-cloud-agent
```

## 2. Google Cloud e2-micro — always free (1 vCPU / 1 GB)

Same cloud-init file, same flow. It has only 1 GB RAM, so the 4 GB swap the
bootstrap creates is doing real work; the build takes ~10 minutes.
Choose region `us-central1 / us-west1 / us-east1` (the always-free ones),
and open port 12000 in the VPC firewall.

## 3. AWS t3.micro — free for 12 months

Same cloud-init, Ubuntu 22.04 AMI, open 12000 in the security group.
After 12 months it starts billing — migrate to Oracle before then.

## What stays free after that

- **Database** — SQLite inside the app (no managed DB, no bill).
- **CodeHub** — the app's own git server (no GitHub org plan needed).
- **Backups** — Joy S3 bucket (already wired, auto-backup on).
- **Domain / TLS** — Cloudflare named tunnel gives you `https://…` on a free
  Cloudflare account, no open ports at all. See `deploy/vps/README.md` §5.

## Why the sandbox cannot be this server

An agent sandbox is recycled: the process, `/tmp` and the supervisor die with
it, so the URL 502s until the next session starts. It is fine for building,
never for hosting. The machine above is the permanent part — the code does not
change, only where it runs.

## Moving between machines

Everything the app owns is inside its own directory, so a move is:

```bash
# old box
./scripts/vortex.sh backup          # backups/vortex-<stamp>.db.gz
# or straight from Joy: Admin → Vault → Restore

# new box
git clone <repo> /opt/vortex/current && sudo bash deploy/vps/install.sh
./scripts/vortex.sh restore backups/vortex-<stamp>.db.gz
```
