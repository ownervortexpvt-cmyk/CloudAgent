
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
