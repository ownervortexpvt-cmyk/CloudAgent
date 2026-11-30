# ⚡ Vortex Cloud Agent

> **Don't prompt a chatbot. Command an army of 1,000 agents.**
> Self-hosted AI app-builder SaaS — Next.js 16 App Router, 8 built-in frontier models, zero external editor dependency.

<br>

<div align="center">

## 🚀 ONE-CLICK ENTRY

| | |
|:---:|:---|
| **[⬡ OPEN VORTEX CLOUD AGENT](https://vortex-cloud-agent-dti.pages.dev/)** | Live platform |
| **[⑂ OPEN CODEHUB](https://vortex-cloud-agent-dti.pages.dev/dashboard)** | Private · owner login required |

<br>

`Made in India for Indian builders · Razorpay secured`

</div>

<br>

## 🔐 Private Access (owner only)

The **CODEHUB** button above is **private** — it is protected by the platform's own auth:

1. Click `⑂ OPEN CODEHUB` → you land on the login screen
2. Sign in with the owner admin account → CODEHUB opens directly
3. From inside CODEHUB: push code → deploy → live, without ever leaving Vortex

> Only the owner admin account can enter. Everyone else sees the public landing page.

<br>

## 🧬 What is Vortex Cloud Agent?

Vortex is a **self-hosted AI app-builder** — the AI agents that build your apps run on Vortex's own infrastructure with **8 built-in frontier models** (no API keys, no bills):

| Built-in Models |
|---|
| `glm-5.4` · `glm-5.3-flash` *(default)* · `glm-5.3` · `glm-5.2` · `glm-5.1` · `deepseek-v4.1` · `deepseek-v4.1-flash` · `deepseek-r2` |

**Inside Vortex you can:**
- 👑 Admin login → project list → pick the **"vortex cloud agent"** project itself
- 🤖 Use the built-in AI agents to edit, update and strengthen Vortex itself
- ⑂ Push code → CODEHUB / GitHub → deploy (Cloudflare / Netlify / Vercel) → live
- 🧠 Vortex finds and fixes its own problems — **no VS Code, no zCode, no Replit, no dependency on any outside editor**

<br>

## 🏗️ Architecture

```
Browser → Cloudflare Pages (vortex-cloud-agent.pages.dev)
        → _worker.js proxy → trycloudflare quick-tunnel
        → sandbox :3000 (Next.js 16 standalone, bun)

Runtime durability:
  rt/ durable runtime · db/snapshots/ every 5 min (VACUUM INTO, 24 kept)
  · /home/sync/db-snapshots/ second backup · scripts/boot-restore.sh
  · scripts/db-guard.js --loop · RUNBOOK.md

Round protocol:
  boot-restore.sh → work → rt refresh → db snapshot → GitHub push
```

<br>

## 🛡️ Permanence Guarantees

- **Server is permanent** — never reset/recycle/dead by design: durable `rt/` runtime + dual DB snapshots + boot-restore on every start
- **User data is immortal** — 5-minute VACUUM INTO snapshots, 24-deep retention, off-sandbox mirror
- **Self-build pipeline** *(roadmap)*: agent-edit → staging build → health check → swap → auto-rollback

<br>

## 📁 Repo Map

```
src/app/            Next.js 16 App Router routes (dashboard, admin, api, sites…)
src/lib/            core libs — auth, boot-heal, zai-models, selfhost, vortex/*
scripts/            boot-restore.sh · db-guard.js · RUNBOOK.md
deploy/pages-dist/  Cloudflare Pages worker proxy
db/                 SQLite (snapshot-guarded, not committed)
.secrets/           credentials (never committed)
```

<br>

<div align="center">

**[⬡ Open Platform](https://vortex-cloud-agent-dti.pages.dev/)** · **[⑂ Open CODEHUB](https://vortex-cloud-agent-dti.pages.dev/dashboard)** · **[◈ Landing](https://vortex-cloud-agent-dti.pages.dev/landing)**

</div>
