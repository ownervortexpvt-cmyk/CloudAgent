/**
 * Puts Vortex Cloud Agent into its own project list.
 *
 * After this, admin → project list shows "vortex-cloud-agent": a working copy
 * of this server's own source that the built-in agents can edit, extend and
 * push to CodeHub — the platform working on the platform.
 */
import { PrismaClient } from '@prisma/client'
import fs from 'node:fs'
import path from 'node:path'

const prisma = new PrismaClient()
const APP = process.env.VORTEX_LIVE_DIR || '/workspace/project'
const PROJECTS = process.env.PROJECTS_DIR || path.join(APP, 'projects')
const NAME = process.env.SYSTEM_PROJECT_NAME || 'vortex-cloud-agent'
const SKIP = new Set(['node_modules', '.next', '.git', 'projects', 'db', 'vortex-git', 'backups', 'uploads', '.turbo'])

function copyTree(src, dst) {
  let files = 0
  fs.mkdirSync(dst, { recursive: true })
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue
    const from = path.join(src, e.name)
    const to = path.join(dst, e.name)
    try {
      if (e.isDirectory()) files += copyTree(from, to)
      else if (e.isFile()) {
        if (fs.statSync(from).size > 2 * 1024 * 1024) continue
        fs.copyFileSync(from, to)
        files++
      }
    } catch {
      /* unreadable file — skip, the copy goes on */
    }
  }
  return files
}

const owner = await prisma.authUser.findFirst({ where: { email: 'owner.vortex.pvt@gmail.com' } })

let project = await prisma.project.findFirst({ where: { name: NAME } })
if (!project) {
  project = await prisma.project.create({
    data: {
      name: NAME,
      description: 'Vortex Cloud Agent building itself — the live source of this server.',
      framework: 'next',
      language: 'ts',
      runtime: 'node',
      entryPort: Number(process.env.PORT || 12000),
      status: 'running',
      userId: owner?.id ?? null,
    },
  })
  console.log(`created project ${project.id}`)
} else {
  console.log(`project already exists ${project.id}`)
}

const dir = path.join(PROJECTS, project.id)
const marker = path.join(dir, 'package.json')
if (!fs.existsSync(marker)) {
  const n = copyTree(APP, dir)
  console.log(`copied ${n} source files into ${dir}`)
} else {
  console.log(`source already present in ${dir}`)
}

console.log(`\nopen it: /projects/${project.id}`)
await prisma.$disconnect()
