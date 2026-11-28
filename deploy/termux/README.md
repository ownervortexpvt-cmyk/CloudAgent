# Vortex on your own phone — no VPS, no credit card

Oracle/GCP/AWS all want a card. This path needs none: an old Android phone
(or any laptop/PC you already own) runs Vortex, and Cloudflare gives it a
public HTTPS URL for free, without even an account.

**Proved in this session:** a quick tunnel served the live app at
`https://<random>.trycloudflare.com` with `200` on `/` and `/landing`.

## What you need

- An Android phone, 4 GB RAM or more, Android 7+ (a spare phone is ideal)
- Wi-Fi and a charger
- 10 minutes

## Steps

### 1. Install Termux (from F-Droid, not Play Store)

f-droid.org → search **Termux** → install. Also install **Termux:API**
(same source) — it provides the wake lock.

### 2. Install and build

Open Termux and paste:

```bash
pkg update -y && pkg install -y git
git clone https://github.com/ownervortexpvt-cmyk/CloudAgent.git ~/vortex
bash ~/vortex/deploy/termux/install.sh
```

The script installs Node 22, SQLite, builds the app (~10–20 min on a phone,
be patient), starts the server, runs `doctor`, then opens a public tunnel and
prints the URL:

```
✓ public: https://xxxx-yyyy.trycloudflare.com
```

### 3. Keep it alive

- Termux notification → **Acquire wakelock**
- Android settings → Apps → Termux → Battery → **Unrestricted**
- Keep the phone on the charger, Wi-Fi on

The supervisor restarts the server 2 seconds after any crash:

```bash
./scripts/vortex.sh status
./scripts/vortex.sh logs 100
```

### 4. Make the URL permanent (still free, no card)

A quick tunnel URL changes each restart. For a fixed one:

1. Create a free Cloudflare account (email only, no card).
2. Add a domain you own — or use a free one from a registrar that does not
   ask for a card (`.is-a.dev`, `.js.org`, DuckDNS).
3. In Termux:

```bash
cloudflared tunnel login
cloudflared tunnel create vortex
cloudflared tunnel route dns vortex vortex.yourdomain.com
cloudflared tunnel run --url http://127.0.0.1:12000 vortex
```

Now `https://vortex.yourdomain.com` points at your phone, survives reboots,
and needs no open ports.

## Honest limits of phone hosting

| Good | Bad |
|---|---|
| ₹0 forever, no card, no signup | phone must stay on and online |
| full server: DB, git, agent, vault | home Wi-Fi upload speed is the bottleneck |
| BIOS-level control, no cloud ToS | Android may kill background apps if not configured |

If the phone dies, the site is down — but nothing is lost: the database backup
goes to Joy (`./scripts/vortex.sh backup` and the app's auto-backup), so a new
phone/laptop is a 2-command restore.

## A laptop is even better

Same script, no Termux needed — any Ubuntu/Debian machine:

```bash
git clone https://github.com/ownervortexpvt-cmyk/CloudAgent.git ~/vortex
bash ~/vortex/deploy/termux/install.sh     # detects non-Termux, skips pkg
```

## Why not a free PaaS (Render/Koyeb/HF Spaces)?

They give free containers with **no writable disk and no `child_process`**:
Vortex needs SQLite on disk, its own git repo, and build processes. It would
lose data on every restart. Phone/laptop + tunnel is the honest free answer.
