#!/usr/bin/env node
/**
 * v168 — DUAL-PUSH SYNC: Vortex CodeHub (primary) + GitHub (backup).
 *
 * OWNER ORDER: "shob code ebong jabotiya shob kisu vortex cloud agent er
 * CODEHUB e push koro are shathe shathe GitHub eu push koro" — and the
 * GitHub repo is BACKUP ONLY: "amar sob kisu amar vortex cloud agent
 * (CODEHUB) ei thakbe, backup ta shudhu GitHub rekhechi".
 *
 * What it does:
 *   1. optional commit   — `--commit "message"` stages + commits everything
 *                          except the never-commit list (db, projects, .env,
 *                          .secrets, logs — gitignored anyway);
 *   2. push PRIMARY      → CodeHub  http://localhost:3000/api/ecosystem-git/
 *                          vortex-ecosystem.git (token = ecosystem token from
 *                          .secrets/vortex-secrets.json or $ECOSYSTEM_GIT_TOKEN);
 *   3. push BACKUP       → GitHub   github.com/alihonab189-bit/CloudAgent.git
 *                          (token = $GITHUB_TOKEN / .secrets githubToken);
 *   4. prints an honest summary; exits non-zero only when a push that was
 *      ATTEMPTED failed. If the CodeHub is unreachable (backend down), it is
 *      reported as SKIPPED so a backup-only push still succeeds — run it
 *      again on the server once the platform is up.
 *
 * Targets are env-overridable so the script also runs off the sandbox
 * (CI, another machine, an automation runner):
 *      CODEHUB_URL         (default http://localhost:3000/api/ecosystem-git/vortex-ecosystem.git)
 *      GITHUB_BACKUP_URL   (default https://github.com/ownervortexpvt-cmyk/CloudAgent.git)
 *      VORTEX_SECRETS_FILE (default /home/z/my-project/.secrets/vortex-secrets.json)
 *
 * Usage:
 *      node scripts/sync-remotes.mjs                       # push what exists
 *      node scripts/sync-remotes.mjs --commit "v168 ..."   # commit, then push
 *      node scripts/sync-remotes.mjs --github-only         # backup only
 *      node scripts/sync-remotes.mjs --codehub-only        # primary only
 *
 * Secrets NEVER print and are never written anywhere — they are used
 * transiently in the git push URL only.
 */
'use strict'
import fs from 'node:fs'
import path from 'node:path'
import { execSync, spawnSync } from 'node:child_process'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const SECRETS_FILE = process.env.VORTEX_SECRETS_FILE || '/home/z/my-project/.secrets/vortex-secrets.json'
const CODEHUB_URL = process.env.CODEHUB_URL || 'http://localhost:3000/api/ecosystem-git/vortex-ecosystem.git'
const GITHUB_URL = process.env.GITHUB_BACKUP_URL || 'https://github.com/ownervortexpvt-cmyk/CloudAgent.git'

const args = process.argv.slice(2)
const commitMsg = (() => {
  const i = args.indexOf('--commit')
  return i >= 0 ? args[i + 1] : null
})()
const githubOnly = args.includes('--github-only')
const codehubOnly = args.includes('--codehub-only')

function log(m) { console.log(`[sync] ${m}`) }

function loadSecrets() {
  try { return JSON.parse(fs.readFileSync(SECRETS_FILE, 'utf8')) } catch { return {} }
}

/** First non-empty candidate key from an object (name variations tolerated). */
function pick(obj, keys) {
  for (const k of keys) {
    const v = obj?.[k]
    if (typeof v === 'string' && v.trim()) return v.trim()
  }
  return null
}

function sh(cmd, opts = {}) {
  return execSync(cmd, { cwd: ROOT, stdio: opts.quiet ? 'pipe' : ['ignore', 'pipe', 'inherit'], encoding: 'utf8', ...opts })
}

function gitPush(url, ref) {
  const r = spawnSync('git', ['push', url, ref], { cwd: ROOT, encoding: 'utf8' })
  return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}`.trim() }
}

function redact(s, ...secrets) {
  let out = s
  for (const sec of secrets) {
    if (sec && sec.length > 6) out = out.split(sec).join('<redacted>')
  }
  return out
}

async function main() {
  const secrets = loadSecrets()
  const env = process.env
  const ghToken = pick(env, ['GITHUB_TOKEN', 'GH_TOKEN', 'GH_PAT']) || pick(secrets, ['githubToken', 'ghToken', 'github_token', 'githubPat'])
  const chToken = pick(env, ['ECOSYSTEM_GIT_TOKEN', 'CODEHUB_TOKEN']) || pick(secrets, ['ecosystemToken', 'codehubToken', 'ecosystem_token', 'gitAccessToken'])

  sh('git rev-parse --show-toplevel', { quiet: true }) // sanity: inside a repo

  // 1. optional commit
  if (commitMsg) {
    const dirty = sh('git status --porcelain', { quiet: true }).trim().length > 0
    if (!dirty) {
      log('nothing to commit — tree clean')
    } else {
      sh('git add -A', { quiet: true })
      sh(`git commit -m ${JSON.stringify(commitMsg)}`, { quiet: true })
      log(`committed: ${commitMsg}`)
    }
  } else {
    const dirty = sh('git status --porcelain', { quiet: true }).trim().length > 0
    if (dirty) log('NOTE: working tree has uncommitted changes — pass --commit "msg" to include them')
  }
  const ref = 'HEAD:refs/heads/main'

  const results = []
  const t0 = Date.now()

  // 2. PRIMARY — CodeHub (self-hosted git server inside Vortex)
  if (!githubOnly) {
    if (!chToken) {
      results.push({ name: 'CodeHub (primary)', status: 'SKIPPED — no ecosystem token (.secrets/vortex-secrets.json ecosystemToken or $ECOSYSTEM_GIT_TOKEN)' })
    } else {
      const url = CODEHUB_URL.replace('://', `://vortex:${encodeURIComponent(chToken)}@`)
      const r = gitPush(url, ref)
      results.push({ name: 'CodeHub (primary)', status: r.code === 0 ? 'PUSHED' : `FAILED — ${redact(r.out, chToken).split('\n').slice(-2).join(' | ')}` })
    }
  }

  // 3. BACKUP — GitHub
  if (!codehubOnly) {
    if (!ghToken) {
      results.push({ name: 'GitHub (backup)', status: 'SKIPPED — no GitHub token ($GITHUB_TOKEN or .secrets githubToken)' })
    } else {
      const url = GITHUB_URL.replace('://', `://${encodeURIComponent(ghToken)}@`)
      const r = gitPush(url, ref)
      results.push({ name: 'GitHub (backup)', status: r.code === 0 ? 'PUSHED' : `FAILED — ${redact(r.out, ghToken).split('\n').slice(-2).join(' | ')}` })
    }
  }

  // 4. summary
  log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s`)
  let failed = false
  for (const r of results) {
    log(`${r.name}: ${r.status}`)
    if (/^FAILED/.test(r.status)) failed = true
  }
  process.exit(failed ? 1 : 0)
}

main().catch((e) => { log(`fatal: ${e.message}`); process.exit(2) })
