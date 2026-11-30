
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

## Hosting on Altare sandbox (deploy/altare)

Always-on host: the sandbox keeps running with no idle pause. Share
<https://vortex-cloud-agent-dti.pages.dev> — a Pages worker that proxies to whatever tunnel the sandbox
currently has (origin in KV `vortex-backend` key `url`, updated by `boot.sh`).
`ALTARE_TOKEN=… deploy/altare/status.sh` prints the tunnel behind it.

- Sandbox `vortex` (`e12b7b40-f1bd-48b5-a90d-6d7b30f5fe8b`), server dir
  `/home/container`, 4 GB RAM / 125% CPU / 20 GB disk.
- Startup command is
  `nohup bash ./boot.sh > ./boot.log 2>&1 & exec ./.sandbox/start.sh` — the
  background `&` matters, otherwise the sandbox init never gets PID 1 and the
  container crash-loops.
- There is no exec endpoint. Do shell work through `boot.sh` and read the result
  with `GET /files/contents?path=/boot.log` (`/logs` is GitHub-deploy only).
- The public address is an Altare tunnel: team API tokens are refused, so the
  sandbox holds an `altr login` session (90 days). `boot.sh` unsets `ALTARE_TOKEN`
  before calling `altr`, or the CLI picks the token and the tunnel fails.
- Traps: root filesystem is read-only (node goes in `./node`, no apt), the env
  file's `NODE_ENV=production` skips devDependencies and breaks the build,
  `sed -i` fails silently so rewrite `.env` instead, and Python `urllib` gets a
  Cloudflare 1010 while `curl` works.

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
