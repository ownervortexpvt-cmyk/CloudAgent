
## Build and deploy notes (learned the hard way)

- **Always build with `--webpack`.** Turbopack panics on this tree with
  `TurbopackInternalError: Dependency tracking is disabled ... invalidation is not allowed`
  even after removing `.next`; the webpack path builds clean. `scripts/vortex.sh build`
  and `deploy/termux/install.sh` are both pinned to it.
- **The running server may not be killable from the shell** (different PID
  namespace). Deploy a new build with `POST /api/system/restart` (admin only) —
  it exits cleanly and the supervisor brings up the new build in ~2s.
- Compliance logs (`compliance.log`) are written next to the database, i.e.
  `/workspace/project/db/`. Create `.next/standalone/db/` if an older build
  writes there instead.

## Hosting on Upstash Box (deploy/upstash-box)

`UPSTASH_BOX_ID=stirring-horse-10530`, public URL
`https://stirring-horse-10530-3000.preview.box.upstash.com`.

- Free plan: 10 boxes, 5 CPU hours/month, no card. `keepAlive` is paid-only (403).
- A paused box wakes on the next HTTPS request (~2s) and the platform init script
  reruns `/workspace/home/vortex/start.sh`, which is what makes the site reachable
  24/7 without paying for a running server.
- Ship code with `deploy/upstash-box/deploy.mjs --rebuild`; never edit files inside
  the box by hand, a rebuild overwrites them.
- The box DB is its own SQLite file (`/workspace/home/vortex/db/custom.db`). It is
  empty on first deploy; transferring the sandbox DB means moving user personal data
  to Upstash's AWS us-east-1, so ask the owner first.
- The root lockfile is not usable in the box (`npm ci` fails); use `npm install`.
- Traps: `npx next` upgrades silently, `pkill -f "node server.js"` kills your own
  exec session, and `baseUrl` is required in tsconfig for the `@/*` alias on stock
  toolchains.
