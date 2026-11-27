# Vortex runbook — owner protocol v176c (permanent server)

**Repo layout (v176c):** the canonical source is the GitHub clone at
`/home/z/my-project/cloud-agent`. The legacy parent tree
(`/home/z/my-project` — previous sandbox's working copy) still exists as a
reference/backup. Every boot script now resolves the repo root DYNAMICALLY
(`CA_ROOT` env → script location walk-up), so both layouts work.

1. ROUND START (first action of every session):
   `bash /home/z/my-project/cloud-agent/scripts/boot-restore.sh`
   Restores DB snapshot, starts production server (<1 min from rt/ durable runtime),
   starts tunnel-keeper + db-guard + boot-guard. Verify: 127.0.0.1:3000 → 200.

2. ROUND WORK: edit source → OOM-safe build → stage → restart server.
   Build: ( cd /home/z/my-project/cloud-agent && rm -rf .next && DEPLOY_BUILD=1 NODE_OPTIONS=--max-old-space-size=2048 nohup npx next build > build.log 2>&1 < /dev/null & )
   Stage: cp -r .next/static .next/standalone/.next/ && cp -r public .next/standalone/
   Start: kill stale `standalone/server.js` processes, then scripts/boot-restore.sh.

3. ROUND END (mandatory): refresh rt/ durable runtime, snapshot DB
   (`node scripts/db-snapshot.cjs --upload`), git add -A + commit + push
   GitHub. Never leave a round without pushing.

4. DATABASE (single canonical file): `file:/home/z/my-project/db/custom.db`
   — set in `.env` as DATABASE_URL **and** CA_DB_FILE so the app, db-guard,
   db-snapshot and boot-restore all agree. Off-box mirror: /home/sync/db-snapshots
   + Joy S3 vortex-vault bucket.

5. Secrets stay in .secrets/vortex-secrets.json + sealed vault
   (deploy/sealed-vault/vortex-vault.bin committed). Never print, never commit values.
   After any wipe: vault-unseal restores .env + .secrets at boot automatically.

v176c fixes shipped this round:
- src/app/api/projects/route.ts REBUILT (was lost — the HTML-404 bug)
- /api/admin/panel/projects + /api/sdks/upload rebuilt (same loss)
- dynamic repo root in boot-guard/boot-restore/db-guard/db-snapshot/
  tunnel-keeper/dev-watchdog/instrumentation.ts
- owner DB preserved (users=8, owner ultra_pro_max untouched)
