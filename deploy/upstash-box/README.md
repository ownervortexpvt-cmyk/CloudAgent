# Upstash Box — the free, always-addressable host for Vortex

The phone install (`deploy/termux`) and the Cloudflare Worker (`deploy/cf-worker`)
both need a machine that is awake. This directory puts that machine in Upstash's
cloud instead: a Box with a permanent `https://<box>-3000.preview.box.upstash.com`
address, no card, no domain, no tunnel to babysit.

## Why it is always up

| Thing | Behaviour |
| --- | --- |
| Free plan | up to 10 boxes, **5 CPU hours/month**, no card |
| Idle box | auto-pauses after a while; state (disk, SQLite, project files) survives |
| Next request | wakes the box in ~2s, then the platform **init script** runs `start.sh` and the server answers |
| `keepAlive: true` | not on the free plan (403); needs the $8/month Small fixed box |

That is the whole trick: the site is not "running 24/7", it is *cold-startable* 24/7.
Idle costs nothing, and the first visitor after a nap waits ~2s.

## What lives where (inside the box)

```
/workspace/home/vortex/.env                 config (DATABASE_URL points at the file below)
/workspace/home/vortex/db/custom.db         SQLite database
/workspace/home/vortex/projects/            generated projects
/workspace/home/vortex/.next/standalone/    the server (node server.js)
/workspace/home/vortex/start.sh             idempotent start, wired as the box init command
/workspace/home/vortex/server.log           stdout of the running server
```

## Deploy

```bash
UPSTASH_BOX_API_KEY=box_... node deploy/upstash-box/deploy.mjs            # start / repair
UPSTASH_BOX_API_KEY=box_... node deploy/upstash-box/deploy.mjs --rebuild  # ship current HEAD
```

`--rebuild` packs `git archive HEAD` (minus `vortex-platform/`, `runtime-store/`,
`.zip` files), uploads it, then inside the box runs `npm install`, `prisma generate`,
`prisma db push`, `next build --webpack` and copies `.next/static` + `public` into
the standalone bundle. Watch it with `tail -f /workspace/home/deploy.log` in the box.

## Gotchas found the hard way

- `npx next` silently downloads a newer Next when `node_modules` is empty and then
  fails on exotic resolutions; always call `./node_modules/.bin/next` after install.
- `next build` needs `baseUrl` in `tsconfig.json` for the `@/*` alias on a stock
  toolchain (the local patched `.nm-store` hides that).
- `pkill -f "node server.js"` inside an exec session kills the session itself,
  because the pattern matches the shell's own command line. Use a script file with a
  narrower pattern (`vortex/.next/standalone`), which is what `start.sh` does.
- `npm ci` fails because the root lockfile in the repo is not what CI sees; use
  `npm install` in the box.

## Backups

The database is a file, so `gzip` it and push it to Joy storage on a schedule
(`box.schedule`), or pull it with `box.files.download({ folder: "vortex/db" })`.
