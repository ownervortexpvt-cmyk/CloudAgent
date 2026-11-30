# Altare — the always-on host (altare.gg)

Altare's Always Free plan keeps the app running: no idle pause, no cold start.

| | Altare Always Free | Upstash Box (free) |
| --- | --- | --- |
| price | $0, no card | $0, no card |
| memory / disk | 6 GB / 10 GB (team pool) | 4 GB / 10 GB per box |
| runs 24/7 | yes | wakes on request (~2s) |
| deploy source | GitHub app, Docker image, or template sandbox | SDK / SSH |
| public URL | Altare tunnel (owner login) | per-port preview URL |

**Live:** <https://t-byrjpwwm.go.altare.global>

## Why the sandbox path

App Hosting builds from a GitHub repository, and the deploy token here cannot
create or push repositories. The **sandbox** (a template server with a shell and
a persistent `/home/container`) works without GitHub, so that is the path.

## How the deploy works

Everything runs from the sandbox's server directory, `/home/container`:

| file | role |
| --- | --- |
| `vortex-app.tgz` | app source, uploaded through the files API |
| `vortex.env` | app environment, includes `ALTARE_TOKEN` for the CLI |
| `setup.sh` | installs Node into `./node`, builds once, starts `supervise.sh` |
| `boot.sh` | `setup.sh`, then brings up the public tunnel |
| `altare-api.sh` | curl wrapper for the API (Python gets blocked, see below) |
| `api-deploy.mjs` | optional end-to-end upload/restart driver |

The app's **startup command** is:

```bash
nohup bash ./boot.sh > ./boot.log 2>&1 & exec ./.sandbox/start.sh
```

`boot.sh` runs in the background so the platform's own init still gets PID 1 and
SSH keeps working. On every boot `setup.sh` sees `.next/standalone/server.js`
already present, skips the build, and only restarts the supervisor.

### First-time deploy

```bash
export ALTARE_TOKEN=alt_…            # team token, servers:* scopes
TEAM=c133fe81-38a2-4747-b09c-f836dff3595d
APP=e12b7b40-f1bd-48b5-a90d-6d7b30f5fe8b

# 1. source tarball (same excludes as the Upstash deploy)
rm -rf /tmp/vortex-stage && mkdir -p /tmp/vortex-stage
git archive HEAD | tar -x -C /tmp/vortex-stage \
  --exclude='vortex-platform' --exclude='runtime-store' --exclude='*.zip'
tar czf /tmp/vortex-app.tgz -C /tmp/vortex-stage .

# 2. upload: POST /files/upload → PUT the signed URL → POST /files/write for the scripts
node deploy/altare/api-deploy.mjs

# 3. point startup at boot.sh (dockerImage must be sent with it)
deploy/altare/altare-api.sh PATCH /tenants/$TEAM/servers/$APP/startup \
  '{"startup":"nohup bash ./boot.sh > ./boot.log 2>&1 & exec ./.sandbox/start.sh","dockerImage":"ghcr.io/pelican-eggs/yolks:debian"}'

# 4. restart and watch ./boot.log through the files API
deploy/altare/altare-api.sh POST /tenants/$TEAM/servers/$APP/power '{"signal":"restart"}'
```

There is no exec endpoint, so **all shell work happens through `boot.sh`** and its
output is read back with `GET /files/contents?path=/boot.log`.

### Public address

`altr tunnel 3000` prints `https://<name>.go.altare.global` and forwards to the
local port. Team API tokens are refused for tunnels, so the sandbox needs one
interactive approval:

```bash
altr login --no-browser      # prints a code and a console link; approve on a phone
```

The session lasts 90 days and survives restarts. `boot.sh` drops `ALTARE_TOKEN`
from the environment before calling `altr`, otherwise the CLI picks the token and
the tunnel fails again. A quick tunnel keeps its address on later runs as long as
it is used within 30 days.

`boot.sh` opens **two** tunnels (`TUNNEL_COUNT`, default 2) and publishes every
address that answers at boot, comma separated. One tunnel drops its edge
connection every few minutes; during that window each request fails instantly
with a bare `502` (0 s, no body). Two independent tunnels turn that into a rare
double failure instead of a visible error. PIDs live in `.tunnel-N.pid`, and a
`flock` on `.boot.lock` keeps overlapping boots from stacking tunnels.

### The public door

`https://vortex-cloud-agent-dti.pages.dev` is a Pages project (`vortex-cloud-agent`) running
`deploy/pages-dist/_worker.js` in Advanced Mode:

- It forwards every method, header, cookie and body to the origin, so login,
  register and admin POSTs behave exactly like the app.
- The origin is read from KV (`vortex-backend`, key `url`, binding `BACKEND`)
  with a 30 second in-memory cache. `boot.sh` writes the address on every boot,
  so the door follows the tunnel automatically.
- The tunnel drops a connection now and then (502 with no body), so each origin
  is tried five times with a short backoff, and every origin in the KV list is
  tried before the worker gives up.
- The KV value may be a comma-separated list; the worker splits it into
  candidate origins.
- `GET /__door` answers with the origin in use and whether it is healthy.

### When the sandbox will not start

Altare refuses to start a server while the node disk is above 90 %
(`queued`, `kind: disk`). That is a platform condition, not an app fault: the
start stays queued and runs on its own once the node frees space. While it is
queued, point KV at the Upstash box (`deploy/upstash-box`) so the door keeps
answering:

```bash
curl -X PUT -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H 'Content-Type: text/plain' \
  --data "https://stirring-horse-10530-3000.preview.box.upstash.com" \
  "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/storage/kv/namespaces/e16a5739ca33443ca14ffcd9c655a3ac/values/url"
```

The next `boot.sh` overwrites the value with the live tunnel, so the door returns
to the sandbox by itself.

Deploy the worker after editing it:

```bash
CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… \
  ./node_modules/.bin/wrangler pages deploy deploy/pages-dist \
  --project-name=vortex-cloud-agent --branch=main --commit-dirty=true
```

## Traps found the hard way

- **The root filesystem is read-only.** `apt-get`, `/usr/local` and `/root` all
  fail. Node is unpacked into `./node`, altr into `~/.local/bin`.
- **`NODE_ENV=production` in the env file skips devDependencies**, so the build
  dies on a missing PostCSS/Tailwind plugin. Install with
  `NODE_ENV=development npm install --include=dev`.
- **`sed -i` fails silently on this filesystem**, which left `DATABASE_URL`
  pointing at a path that does not exist. Rewrite `.env` instead of editing it.
- **Paths inside the container are not `/`.** The server directory is mounted at
  `/home/container`; a startup command using `/boot.sh` crash-loops the sandbox.
  Always use `./`-relative paths.
- **`GET /logs` only works for apps deployed from GitHub.** Log to a file and read
  it with the files API.
- **Cloudflare bot protection blocks Python `urllib`** (`error code: 1010`); the
  API works from `curl`, which is what `altare-api.sh` uses.
- **Cloudflare quick tunnels are rate-limited** (`429`), which is why the Altare
  tunnel is the primary path.

## Notes

- The free team pool is 6 GB memory / 10 GB disk across up to 4 servers.
- SQLite lives at `./vortex/db/custom.db` on the sandbox disk. The free Postgres
  (256 MB) is the better long-term answer: `provider = "postgresql"` plus a
  `DATABASE_URL` swap.
- Restart the app inside the sandbox with `POST /api/system/restart`; the
  supervisor brings the new build up in ~2s.
