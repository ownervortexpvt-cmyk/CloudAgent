#!/usr/bin/env node
/**
 * v171 — VAULT UNSEAL (the boot-time half of the anti-destroy system).
 * If .env or .secrets/vortex-secrets.json is missing (sandbox recycle wiped
 * them — incident 2026-11-23), restore them from the sealed vault committed
 * in the repo. Safe to run at every boot: exits silently when nothing is
 * missing. Called by scripts/boot-guard.sh + scripts/vortex-cron-keeper.sh.
 *
 * Usage: node scripts/vault-unseal.cjs [--force]
 */
'use strict'
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const ROOT = '/home/z/my-project'
const SEAL_FILE = path.join(ROOT, 'deploy', 'sealed-vault', 'vortex-vault.bin')
const SEAL_PASSPHRASE = 'vortex-cloud-agent|alihonab189-bit/CloudAgent|v171|owner-seal'
const SALT = 'vortex-vault-salt-v1'

function sealKey() {
  return crypto.scryptSync(SEAL_PASSPHRASE, SALT, 32)
}

function decryptBuf(buf) {
  if (buf.length < 33 || buf.slice(0, 4).toString() !== 'VXV1') throw new Error('bad seal magic')
  const iv = buf.slice(4, 16)
  const tag = buf.slice(16, 32)
  const body = buf.slice(32)
  const decipher = crypto.createDecipheriv('aes-256-gcm', sealKey(), iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8')
}

function log(msg) {
  try { fs.appendFileSync('/home/z/my-project/vault.log', `[${new Date().toISOString()}] [vault-unseal] ${msg}\n`) } catch {}
}

function main() {
  const force = process.argv.includes('--force')
  const envPath = path.join(ROOT, '.env')
  const secretsDir = path.join(ROOT, '.secrets')
  const secretsPath = path.join(secretsDir, 'vortex-secrets.json')
  const envMissing = force || !fs.existsSync(envPath)
  const secretsMissing = force || !fs.existsSync(secretsPath)
  if (!envMissing && !secretsMissing) return // everything present — silent OK

  // 1. fastest restore source: the durable object-store copy on /home/sync
  const SYNC_SECRET_DIR = '/home/sync/vortex-secrets'
  try {
    const syncEnv = path.join(SYNC_SECRET_DIR, 'env')
    const syncSec = path.join(SYNC_SECRET_DIR, 'vortex-secrets.json')
    let used = false
    if (envMissing && fs.existsSync(syncEnv)) {
      fs.copyFileSync(syncEnv, envPath)
      fs.chmodSync(envPath, 0o600)
      log('.env restored from /home/sync (durable store)')
      used = true
    }
    if (secretsMissing && fs.existsSync(syncSec)) {
      fs.mkdirSync(secretsDir, { recursive: true })
      fs.copyFileSync(syncSec, secretsPath)
      fs.chmodSync(secretsPath, 0o600)
      log('.secrets restored from /home/sync (durable store)')
      used = true
    }
    if (used) { log('unseal complete (sync source)'); return }
  } catch { /* fall through to the sealed vault */ }

  // 2. sealed vault committed in the repo
  if (!fs.existsSync(SEAL_FILE)) {
    log('secrets missing but no restore source found — cannot restore')
    return
  }
  let bundle
  try {
    bundle = JSON.parse(decryptBuf(fs.readFileSync(SEAL_FILE)))
  } catch (e) {
    log(`unseal failed: ${e.message}`)
    return
  }
  if (envMissing && bundle.env) {
    fs.writeFileSync(envPath, bundle.env)
    fs.chmodSync(envPath, 0o600)
    log('.env restored from sealed vault')
  }
  if (secretsMissing && bundle.secrets) {
    fs.mkdirSync(secretsDir, { recursive: true })
    fs.writeFileSync(secretsPath, bundle.secrets)
    fs.chmodSync(secretsPath, 0o600)
    log('.secrets/vortex-secrets.json restored from sealed vault')
  }
  log('unseal complete')
}

main()
