#!/usr/bin/env node
// Deploy Vortex to an Altare sandbox with nothing but the team API token.
//
//   ALTARE_TOKEN=alt_... ALTARE_APP=vortex node deploy/altare/api-deploy.mjs
//
// The token cannot create servers ("Use the console" — 403 TOKEN_ROUTE_NOT_ALLOWED),
// so the sandbox has to exist first. Everything after that is here: upload the
// source tarball and .env, install the build script, point the start command at
// it, restart, and wait for the app to answer.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const API = 'https://console.altare.gg/api'
const TOKEN = process.env.ALTARE_TOKEN || readEnv('ALTARE_TOKEN')
const APP_NAME = process.env.ALTARE_APP || process.argv[2] || 'vortex'
const PORT = process.env.APP_PORT || '3000'
const TARBALL = '/tmp/vortex-app.tgz'

function readEnv(key) {
  const m = readFileSync('.env', 'utf8').match(new RegExp(`^${key}=(.*)$`, 'm'))
  return m ? m[1] : ''
}

async function api(path, init = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  })
  const text = await res.text()
  let body
  try { body = text ? JSON.parse(text) : {} } catch { body = { raw: text } }
  if (!res.ok) {
    throw new Error(`${init.method || 'GET'} ${path} → ${res.status} ${body.error || body.raw || ''}`)
  }
  return body
}

const self = await api('/api-tokens/self')
const team = self.team.id
console.log('team:', self.team.name, team, '| token:', self.name)

const { items } = await api(`/tenants/${team}/servers`)
const server = items.find(s => s.name === APP_NAME)
if (!server) {
  console.error(`no app named "${APP_NAME}" yet. Names present:`,
    items.map(i => i.name).join(', ') || '(none)')
  console.error('Create it in the console: Apps → New app → Software → Sandboxes → Ubuntu 24.04')
  process.exit(1)
}
const app = server.id
console.log('app:', server.name, app, `| ${server.memoryMb}MB ${server.cpuPercent}% ${server.diskMb}MB disk`)

console.log('== pack source ==')
execFileSync('bash', ['-c', `
  rm -rf /tmp/vortex-stage && mkdir -p /tmp/vortex-stage
  git archive HEAD | tar -x -C /tmp/vortex-stage \
    --exclude='vortex-platform' --exclude='runtime-store' --exclude='*.zip'
  tar czf ${TARBALL} -C /tmp/vortex-stage .
`], { stdio: 'inherit' })

console.log('== upload tarball ==')
const { url } = await api(`/tenants/${team}/servers/${app}/files/uploads/url`, {
  method: 'POST', body: JSON.stringify({ directory: '/' }),
})
const form = new FormData()
form.append('files', new Blob([readFileSync(TARBALL)]), 'vortex-app.tgz')
const up = await fetch(url, { method: 'POST', body: form })
if (!up.ok) throw new Error(`upload → ${up.status} ${await up.text()}`)

console.log('== write .env and setup.sh ==')
const local = readFileSync('.env', 'utf8')
const keep = local.split('\n')
  .filter(l => /^[A-Z0-9_]+=/.test(l))
  .filter(l => !/^(ALTARE_TOKEN|UPSTASH_BOX_API_KEY|VORTEX_LIVE_DIR|VORTEX_GIT_DIR|VORTEX_STATE_DIR|PORT|HOSTNAME|NODE_ENV|PUBLIC_URL|PROJECTS_DIR|DATABASE_URL)=/.test(l))
  .join('\n')
const env = `ALTARE_TOKEN=${TOKEN}
${keep}
DATABASE_URL=file:/root/vortex/db/custom.db
NODE_ENV=production
PORT=${PORT}
HOSTNAME=0.0.0.0
PROJECTS_DIR=/root/vortex/projects
`
await api(`/tenants/${team}/servers/${app}/files/write`, {
  method: 'POST', body: JSON.stringify({ path: '/vortex.env', content: env }),
})
for (const [name, path] of [['setup.sh', '/setup.sh'], ['boot.sh', '/boot.sh']]) {
  const body = readFileSync(new URL(`./${name}`, import.meta.url), 'utf8')
  await api(`/tenants/${team}/servers/${app}/files/write`, {
    method: 'POST', body: JSON.stringify({ path, content: body }),
  })
}

console.log('== point startup at the installer ==')
const current = await api(`/tenants/${team}/servers/${app}/startup`)
await api(`/tenants/${team}/servers/${app}/startup`, {
  method: 'PATCH',
  body: JSON.stringify({
    startup: 'bash /boot.sh; exec ./.sandbox/start.sh',
    dockerImage: current.dockerImage,
  }),
})

console.log('== restart ==')
await api(`/tenants/${team}/servers/${app}/power`, {
  method: 'POST', body: JSON.stringify({ signal: 'restart' }),
})

for (let i = 0; i < 60; i++) {
  await new Promise(r => setTimeout(r, 10000))
  const { items: lines } = await api(
    `/tenants/${team}/servers/${app}/logs?since=${new Date(Date.now() - 900000).toISOString()}`,
  ).catch(() => ({ items: [] }))
  const tail = (lines || []).map(l => l.line || l.message || '').join('\n')
  const marker = tail.match(/done — app on [^\n]+/)
  console.log(`[${i}] ${tail.split('\n').filter(Boolean).slice(-2).join(' | ').slice(0, 160)}`)
  if (marker) { console.log(marker[0]); break }
}

const tunnel = await api(`/tenants/${team}/servers/${app}/files/contents?path=/root/tunnel.log`)
  .then(r => (r.content || '').match(/https:\/\/[a-z0-9-]+\.go\.altare\.global/))
  .catch(() => null)
if (tunnel) console.log('TUNNEL:', tunnel[0])

const details = await api(`/tenants/${team}/servers/${app}/details`)
console.log('address:', details.ip || '(no port yet)')
if (details.ip) {
  const [host, port] = details.ip.split(':')
  const res = await fetch(`http://${host}:${port}/`).catch(e => ({ status: 'ERR ' + e.message }))
  console.log('http:', res.status)
}
