# Vortex on Joy Services — no card needed

Joy is the right home: same company that already stores your backups, and their
free tier is explicitly **"start without a card"**.

From their own free-tier page:

> Register with an email address and a phone number, and the account receives
> starter credit to try a server. **No card is required**; fund the wallet later
> from ₹150 by **UPI**, or by card, PayPal or Bitcoin.

So: email + phone → starter credit → a real VPS → hourly billing from the
wallet. Nothing here needs a card.

## Step 1 — account (2 min)

1. joy.services → **Create account**
2. Verify email + phone. Starter credit lands in the wallet.
3. Check balance: console → **Wallet**.

## Step 2 — deploy the VPS (~90 seconds)

Console → **Cloud VPS** → *Deploy*

| Field | Value |
|---|---|
| Region | **Noida** or **Mumbai** (closest to you) |
| OS | **Ubuntu 22.04** (or 24.04) |
| Plan | smallest that has **≥ 1 GB RAM** (1 vCPU / 1 GB is enough) |
| Auth | paste your SSH public key (or use the password the console shows) |

Note the **public IPv4** when it turns green.

> A stopped server still meters (disk + IP stay). Destroy servers you do not use.

## Step 3 — install Vortex (one command)

SSH in as root, then:

```bash
curl -fsSL https://raw.githubusercontent.com/ownervortexpvt-cmyk/CloudAgent/fix/restore-runtime/deploy/joy/bootstrap.sh | sudo bash
```

It installs Node 22, builds the app, registers the systemd unit
(`Restart=always`, boot start), opens the firewall, and prints:

```
Vortex is live on this server.
  http://<public-ip>:12000
```

## Step 4 — secrets + data (2 min)

```bash
sudo nano /opt/vortex/shared/.env    # Joy S3 keys, Razorpay, git token
sudo systemctl restart vortex-cloud-agent
```

Then open the site → **Admin → Vault → newest backup → Restore**. Your data is
already in Joy (`vortex-cloud-agent` bucket, auto-backup on).

## Step 5 — HTTPS without opening ports (optional, free)

```bash
cloudflared tunnel login                # browser link, email-only account
cloudflared tunnel create vortex
cloudflared tunnel route dns vortex vortex.yourdomain.duckdns.org
cloudflared tunnel run --url http://127.0.0.1:12000 vortex
```

## Let the agent do all of it

Joy exposes the whole console over an API (`/api/v1/…`): wallet, quote,
instances, jobs, snapshots, tickets.

Give me one **API token** — Developer hub → Tokens → create with scopes
`read` + `instances.write` — and I will:

1. `GET /api/v1/me` → read the wallet and confirm the credit
2. `POST /api/v1/quote` → pick the cheapest plan in Noida/Mumbai
3. `POST /api/v1/instances` → deploy Ubuntu, wait for the job to finish
4. run the bootstrap above, fill `.env`, restore from Joy
5. verify `/api/health` and hand you the URL

No card is used at any point — only the free-tier credit you already have.

## Cost reality

| Item | Cost |
|---|---|
| Starter credit | free, one per person/org |
| Smallest VPS | billed hourly from that credit |
| Top-up when it runs out | from **₹150 via UPI** (no card) |
| Storage (S3) | first **100 GB free** (`WELCOME100`) |
| Database / CodeHub / git | inside the app — ₹0 |
| HTTPS URL | Cloudflare tunnel — ₹0, email-only account |
