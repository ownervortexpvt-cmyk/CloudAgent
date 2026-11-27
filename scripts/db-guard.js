#!/usr/bin/env bun
// v174 DB GUARD — durable snapshots so users/projects/logins NEVER die with
// a sandbox recycle. restore: bring back newest snapshot if main DB missing.
// --loop: consistent snapshot every 5 min (SQLite VACUUM INTO), keep 24.
import fs from 'fs'
import path from 'path'
// v176c — repo layout moved to /home/z/my-project/cloud-agent (fresh clone):
// resolve the repo root by walking up from this script until a package.json
// with a scripts/ dir is found. CA_ROOT env overrides. Falls back to the
// legacy parent layout so old deployments keep working.
function findRoot() {
  if (process.env.CA_ROOT && fs.existsSync(path.join(process.env.CA_ROOT, 'package.json'))) return process.env.CA_ROOT
  let dir = __dirname
  for (let i = 0; i < 4; i++) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir
    dir = path.dirname(dir)
  }
  return '/home/z/my-project'
}
const ROOT = findRoot()
const DB = process.env.CA_DB_FILE || path.join(ROOT, 'db', 'custom.db')
const DIR = path.join(ROOT, 'db', 'snapshots')
fs.mkdirSync(DIR, { recursive: true })

function newestSnap() {
  const files = fs.readdirSync(DIR).filter((f) => f.startsWith('custom-') && f.endsWith('.db')).sort()
  return files.length ? path.join(DIR, files[files.length - 1]) : null
}
function vacuumSnapshot(out) {
  try {
    const { Database } = require('bun:sqlite')
    const db = new Database(DB, { readonly: true })
    db.exec(`VACUUM INTO '${out}'`)
    db.close()
    return true
  } catch (e) {
    try { fs.copyFileSync(DB, out); return true } catch { return false }
  }
}
const mode = process.argv[2] || 'restore'
if (mode === 'restore') {
  const ok = fs.existsSync(DB) && fs.statSync(DB).size > 4096
  if (ok) { console.log('[db-guard] main DB present, no restore needed'); process.exit(0) }
  const snap = newestSnap()
  if (!snap) { console.log('[db-guard] no snapshot to restore'); process.exit(0) }
  fs.copyFileSync(snap, DB)
  console.log(`[db-guard] RESTORED main DB from ${path.basename(snap)}`)
} else if (mode === '--loop') {
  const tick = async () => {
    try {
      if (fs.existsSync(DB) && fs.statSync(DB).size > 4096) {
        const ts = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 17)
        vacuumSnapshot(path.join(DIR, `custom-${ts}.db`))
        const files = fs.readdirSync(DIR).filter((f) => f.startsWith('custom-') && f.endsWith('.db')).sort()
        while (files.length > 24) fs.unlinkSync(path.join(DIR, files.shift()))
      }
    } catch (e) { console.error('[db-guard] snapshot failed:', e?.message) }
  }
  await tick()
  setInterval(tick, 5 * 60 * 1000)
  console.log('[db-guard] loop started (5 min interval, keep 24)')
}
