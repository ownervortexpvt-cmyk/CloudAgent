#!/usr/bin/env node
// Ship Vortex to an Upstash Box and keep it reachable on a permanent HTTPS URL.
//
//   UPSTASH_BOX_API_KEY=box_... node deploy/upstash-box/deploy.mjs          # start / repair
//   UPSTASH_BOX_API_KEY=box_... node deploy/upstash-box/deploy.mjs --rebuild # ship current HEAD
//
// Box layout: /workspace/home/vortex (source, .env, db/custom.db),
// .next/standalone (the server). The platform init script runs start.sh on
// every wake, so a paused free-tier box answers the next request in ~2s.
import { Box } from '@upstash/box'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const BOX_ID = process.env.UPSTASH_BOX_ID || 'stirring-horse-10530'
const START = '/workspace/home/vortex/start.sh'
const PORT = 3000

const startSh = readFileSync(new URL('./start.sh', import.meta.url), 'utf8')
const box = await Box.get(BOX_ID)
const publicUrl = (await box.getPublicURL(PORT)).url

if (process.argv.includes('--rebuild')) {
  execFileSync('bash', ['-c', `
    rm -rf /tmp/vortex-stage && mkdir -p /tmp/vortex-stage
    git archive HEAD | tar -x -C /tmp/vortex-stage \
      --exclude='vortex-platform' --exclude='runtime-store' --exclude='*.zip'
    tar czf /tmp/vortex-app.tgz -C /tmp/vortex-stage .
  `], { stdio: 'inherit' })

  await box.files.upload([{ path: '/tmp/vortex-app.tgz', destination: '/workspace/home/app.tgz' }])

  const local = readFileSync('.env', 'utf8')
  const secrets = local.split('\n')
    .filter(l => /^[A-Z0-9_]+=/.test(l) && !/^UPSTASH_BOX_API_KEY=/.test(l))
    .join('\n')

  await box.files.write({ path: '/workspace/home/deploy.sh', content: `#!/usr/bin/env bash
cd /workspace/home && rm -rf vortex && mkdir -p vortex && tar xzf app.tgz -C vortex
cd vortex && mkdir -p db projects
cat > .env <<ENV
${secrets}
DATABASE_URL=file:/workspace/home/vortex/db/custom.db
NODE_ENV=production
PORT=${PORT}
HOSTNAME=0.0.0.0
PUBLIC_URL=${publicUrl}
PROJECTS_DIR=/workspace/home/vortex/projects
ENV
npm install --no-audit --no-fund
npx --no-install prisma generate
npx --no-install prisma db push --skip-generate
DEPLOY_BUILD=1 ./node_modules/.bin/next build --webpack
cp -r .next/static .next/standalone/.next/
cp -r public .next/standalone/
cp .env .next/standalone/.env
mkdir -p .next/standalone/db
echo BUILD_OK
` })
  const job = await box.exec.command('nohup bash /workspace/home/deploy.sh > /workspace/home/deploy.log 2>&1 & echo started')
  console.log('rebuild started:', job._stdout?.trim(), '— tail /workspace/home/deploy.log in the box')
}

await box.files.write({ path: START, content: startSh })
await box.setInitCommand(`bash ${START}`)
const probe = await box.exec.command(`bash ${START}; sleep 10; curl -s -o /dev/null -w '%{http_code}' -m 20 http://127.0.0.1:${PORT}/`)
console.log('local:', probe._stdout?.trim(), '| public:', publicUrl)
