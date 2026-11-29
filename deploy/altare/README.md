# Altare — the always-on host (altare.gg)

Altare's Always Free plan is better than the Upstash Box for one reason: **apps
keep running**. There is no idle pause and no cold start.

| | Altare Always Free | Upstash Box (free) |
| --- | --- | --- |
| price | $0, no card | $0, no card |
| memory / disk | 6 GB / 10 GB (team pool) | 4 GB / 10 GB per box |
| runs 24/7 | yes | cold-starts in ~2s |
| deploy source | GitHub repo, Docker image, or SSH sandbox | SDK / SSH |
| extra ports | 1 per app | any port → public URL |
| database | Postgres 256 MB free, or SQLite on the sandbox disk | SQLite on the box disk |

## Two ways in, and which one we need

1. **App Hosting** — builds from a GitHub repository. Blocked for us: the code is
   not on a repo the deploy token can push to (our GitHub token is an App
   installation token with `pull` only, and cannot create repositories).
2. **Sandbox** — "a Linux system that keeps running on Altare", SSH as root,
   everything installed survives restarts. This is the path that works today and
   behaves like a normal small VPS.

## Setup (sandbox path)

1. Sign in at <https://altare.gg> with GitHub, open **Apps → New app → Software →
   Sandboxes**, pick **Ubuntu 24.04**, 2 GB memory / 10 GB disk, and choose
   password or SSH-key login.
2. Add the deploy key in **Team → Settings → SSH keys**:
   `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMqxZdDfGoh7wkNCx98Uo1ua76PA+XiaTcI9SsHrcLdV vortex-altare`
3. Upload the app and run the installer:

```bash
scp /tmp/vortex-app.tgz root@<sandbox-host>:~/
scp .env            root@<sandbox-host>:~/
ssh root@<sandbox-host> 'bash -s' < deploy/altare/setup.sh
```

`setup.sh` installs Node 22, unpacks, runs `npm install` + `prisma generate` +
`db push` + `next build --webpack`, then starts `supervise.sh` (a restart loop)
and adds a `@reboot` cron entry so the site comes back after a sandbox restart.

Build the tarball with the same excludes as the box deploy:

```bash
rm -rf /tmp/vortex-stage && mkdir -p /tmp/vortex-stage
git archive HEAD | tar -x -C /tmp/vortex-stage \
  --exclude='vortex-platform' --exclude='runtime-store' --exclude='*.zip'
tar czf /tmp/vortex-app.tgz -C /tmp/vortex-stage .
```

## Notes

- The free team pool is 6 GB memory / 10 GB disk across up to 4 servers, so this
  sandbox can take 2 GB / 10 GB and leave room for two more.
- Bolts are earned free (13–20 a day, plus AFK), and are only needed for extras:
  snapshots, extra ports, store upgrades. An app inside the pool costs none.
- For a durable database, the free Postgres (256 MB) is the better long-term
  answer than SQLite on the sandbox disk; it needs `provider = "postgresql"` in
  `prisma/schema.prisma` and a `DATABASE_URL` swap.
