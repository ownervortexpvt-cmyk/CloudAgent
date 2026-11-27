#!/usr/bin/env node
/**
 * v171 — DB SNAPSHOT + JOY OFF-BOX BACKUP (anti-destroy, owner order:
 * "permanent server — kokhono dhongso hobe na").
 *
 * Every run:
 *   1. Copies db/custom.db → runtime-store/db-snapshots/db-<ts>.db
 *      (keeps the newest 12, prunes the rest).
 *   2. --upload: pushes the latest snapshot to the owner's JOY SERVICE S3
 *      bucket `vortex-vault` (PRIVATE — no public ACL) so a full machine
 *      wipe can be restored from the owner's own storage. Also uploads the
 *      sealed-vault bundle as a second copy.
 *   3. --restore: when the live DB is MISSING, pulls the newest Joy snapshot
 *      back into db/custom.db (boot-guard calls this before the server
 *      starts). Local snapshots win when Joy is unreachable.
 *
 * Never prints credentials. Exit codes: 0 ok / 1 hard failure.
 */
'use strict'
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

// v176c: dynamic repo root (fresh clone at /home/z/my-project/cloud-agent)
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
const LIVE_DB = process.env.CA_DB_FILE || path.join(ROOT, 'db', 'custom.db')
const SNAP_DIR = path.join(ROOT, 'runtime-store', 'db-snapshots')
/** /home/sync = the sandbox's OSS object-storage mount — SURVIVES recycles. */
const SYNC_DB_DIR = '/home/sync/db-snapshots'
const SYNC_SECRET_DIR = '/home/sync/vortex-secrets'
const JOY_ENDPOINT = 'https://nz.in.s3.joy.services'
const VAULT_BUCKET = 'vortex-vault'
const SEAL_FILE = path.join(ROOT, 'deploy', 'sealed-vault', 'vortex-vault.bin')
const KEEP = 12

function log(msg) {
  try { fs.appendFileSync(path.join(ROOT, 'vault.log'), `[${new Date().toISOString()}] [db-snapshot] ${msg}\n`) } catch {}
}

/* ── credentials (secrets file → env; never printed) ── */
function joyCreds() {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(ROOT, '.secrets', 'vortex-secrets.json'), 'utf8'))
    if (s.joyAccessKey && s.joySecretKey) return { access: s.joyAccessKey, secret: s.joySecretKey }
  } catch {}
  if (process.env.JOY_S3_ACCESS_KEY && process.env.JOY_S3_SECRET_KEY) {
    return { access: process.env.JOY_S3_ACCESS_KEY, secret: process.env.JOY_S3_SECRET_KEY }
  }
  return null
}

/* ── SigV4 (region default) ── */
function hmac(key, data) { return crypto.createHmac('sha256', key).update(data, 'utf8').digest() }

function sigHeaders(method, urlStr, body, creds) {
  const url = new URL(urlStr)
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '')
  const dateStamp = amzDate.slice(0, 8)
  const payloadHash = body ? crypto.createHash('sha256').update(body).digest('hex') : 'UNSIGNED-PAYLOAD'
  const headers = { host: url.host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate }
  if (body && body.length) headers['content-length'] = String(body.length)
  const sorted = Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]).sort(([a], [b]) => (a < b ? -1 : 1))
  const canonicalHeaders = sorted.map(([k, v]) => `${k}:${v}\n`).join('')
  const signedHeaders = sorted.map(([k]) => k).join(';')
  const canonicalRequest = [method, url.pathname, '', canonicalHeaders, signedHeaders, payloadHash].join('\n')
  const scope = `${dateStamp}/default/s3/aws4_request`
  const sts = ['AWS4-HMAC-SHA256', amzDate, scope, crypto.createHash('sha256').update(canonicalRequest).digest('hex')].join('\n')
  const kD = hmac(`AWS4${creds.secret}`, dateStamp)
  const kR = hmac(kD, 'default')
  const kS = hmac(kR, 's3')
  const kSig = hmac(kS, 'aws4_request')
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${creds.access}/${scope}, SignedHeaders=${signedHeaders}, Signature=${crypto.createHmac('sha256', kSig).update(sts).digest('hex')}`
  return headers
}

async function joyPut(key, body) {
  const creds = joyCreds()
  if (!creds) return { ok: false, error: 'no joy creds' }
  const url = `${JOY_ENDPOINT}/${VAULT_BUCKET}/${key}`
  try {
    const res = await fetch(url, { method: 'PUT', headers: sigHeaders('PUT', url, body, creds), body })
    return { ok: res.status < 300, status: res.status }
  } catch (e) {
    return { ok: false, error: String(e.message || e) }
  }
}

async function joyList() {
  const creds = joyCreds()
  if (!creds) return []
  const url = `${JOY_ENDPOINT}/${VAULT_BUCKET}?list-type=2&prefix=db-snapshots/`
  try {
    const res = await fetch(url, { method: 'GET', headers: sigHeaders('GET', url, null, creds) })
    if (res.status >= 300) return []
    const xml = await res.text()
    const items = []
    const re = /<Contents>([\s\S]*?)<\/Contents>/g
    let m
    while ((m = re.exec(xml))) {
      const key = /<Key>([\s\S]*?)<\/Key>/.exec(m[1])?.[1] || ''
      const lm = /<LastModified>([\s\S]*?)<\/LastModified>/.exec(m[1])?.[1] || ''
      if (key) items.push({ key, lastModified: lm })
    }
    items.sort((a, b) => (a.lastModified < b.lastModified ? 1 : -1))
    return items
  } catch {
    return []
  }
}

async function joyGet(key) {
  const creds = joyCreds()
  if (!creds) return null
  const url = `${JOY_ENDPOINT}/${VAULT_BUCKET}/${key}`
  try {
    const res = await fetch(url, { method: 'GET', headers: sigHeaders('GET', url, null, creds) })
    if (res.status >= 300) return null
    return Buffer.from(await res.arrayBuffer())
  } catch {
    return null
  }
}

/* ── main ── */
async function main() {
  const doUpload = process.argv.includes('--upload')
  const doRestore = process.argv.includes('--restore')
  fs.mkdirSync(SNAP_DIR, { recursive: true })

  if (doRestore) {
    if (fs.existsSync(LIVE_DB)) {
      log('live DB present — restore not needed')
      return
    }
    // 1. newest /home/sync snapshot (durable object store — survives recycles)
    try {
      const syncSnaps = fs.readdirSync(SYNC_DB_DIR).filter((f) => f.startsWith('db-') && f.endsWith('.db')).sort().reverse()
      if (syncSnaps.length) {
        fs.mkdirSync(path.dirname(LIVE_DB), { recursive: true })
        fs.copyFileSync(path.join(SYNC_DB_DIR, syncSnaps[0]), LIVE_DB)
        log(`restored DB from SYNC snapshot ${syncSnaps[0]}`)
        return
      }
    } catch {}
    // 2. newest LOCAL snapshot
    const local = fs.readdirSync(SNAP_DIR).filter((f) => f.startsWith('db-') && f.endsWith('.db')).sort().reverse()
    if (local.length) {
      fs.copyFileSync(path.join(SNAP_DIR, local[0]), LIVE_DB)
      log(`restored DB from LOCAL snapshot ${local[0]}`)
      return
    }
    // 3. then Joy
    const items = await joyList()
    if (items.length) {
      const buf = await joyGet(items[0].key)
      if (buf) {
        fs.mkdirSync(path.dirname(LIVE_DB), { recursive: true })
        fs.writeFileSync(LIVE_DB, buf)
        log(`restored DB from JOY snapshot ${items[0].key} (${Math.round(buf.length / 1024)}KB)`)
        return
      }
    }
    log('no snapshot available — boot-heal will re-seed an empty DB')
    return
  }

  // snapshot path
  if (!fs.existsSync(LIVE_DB)) {
    log('live DB missing — nothing to snapshot')
    return
  }
  const ts = new Date().toISOString().replace(/[:.]/g, '-')
  const snap = path.join(SNAP_DIR, `db-${ts}.db`)
  try { fs.copyFileSync(LIVE_DB, snap) } catch (e) { log(`copy failed: ${e.message}`); process.exit(1) }
  log(`snapshot saved ${Math.round(fs.statSync(snap).size / 1024)}KB`)
  // durable copy to /home/sync (object storage — survives recycles)
  try {
    fs.mkdirSync(SYNC_DB_DIR, { recursive: true })
    fs.copyFileSync(snap, path.join(SYNC_DB_DIR, `db-${ts}.db`))
    const syncAll = fs.readdirSync(SYNC_DB_DIR).filter((f) => f.startsWith('db-') && f.endsWith('.db')).sort()
    while (syncAll.length > KEEP) {
      try { fs.unlinkSync(path.join(SYNC_DB_DIR, syncAll.shift())) } catch {}
    }
    log('durable copy saved to /home/sync/db-snapshots')
  } catch (e) { log(`sync copy failed: ${e.message}`) }
  // durable secrets copy too (.env + .secrets → /home/sync/vortex-secrets)
  try {
    fs.mkdirSync(SYNC_SECRET_DIR, { recursive: true })
    if (fs.existsSync(path.join(ROOT, '.env'))) fs.copyFileSync(path.join(ROOT, '.env'), path.join(SYNC_SECRET_DIR, 'env'))
    if (fs.existsSync(path.join(ROOT, '.secrets', 'vortex-secrets.json'))) fs.copyFileSync(path.join(ROOT, '.secrets', 'vortex-secrets.json'), path.join(SYNC_SECRET_DIR, 'vortex-secrets.json'))
    if (fs.existsSync(SEAL_FILE)) fs.copyFileSync(SEAL_FILE, path.join(SYNC_SECRET_DIR, 'vortex-vault.bin'))
    log('durable secrets copy saved to /home/sync/vortex-secrets')
  } catch (e) { log(`sync secrets copy failed: ${e.message}`) }
  // prune local
  const all = fs.readdirSync(SNAP_DIR).filter((f) => f.startsWith('db-') && f.endsWith('.db')).sort()
  while (all.length > KEEP) {
    try { fs.unlinkSync(path.join(SNAP_DIR, all.shift())) } catch {}
  }
  if (doUpload) {
    const body = fs.readFileSync(snap)
    const put = await joyPut(`db-snapshots/db-${ts}.db`, body)
    log(`joy upload: ${put.ok ? 'OK' : `FAIL ${put.status || put.error}`}`)
    if (fs.existsSync(SEAL_FILE)) {
      const sealPut = await joyPut('sealed-vault/vortex-vault.bin', fs.readFileSync(SEAL_FILE))
      log(`joy seal upload: ${sealPut.ok ? 'OK' : `FAIL ${sealPut.status || sealPut.error}`}`)
    }
  }
}

main().then(
  () => process.exit(0),
  (e) => { log(`fatal: ${e.message}`); process.exit(1) },
)
