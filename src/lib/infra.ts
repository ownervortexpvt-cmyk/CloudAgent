/**
 * Vortex as its own server.
 *
 * Everything the platform used to rent — a control panel, a monitoring agent,
 * a capacity report — is read straight off the machine Vortex is running on.
 * No external monitor, no cloud dashboard.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export type Verdict = 'ok' | 'warn' | 'critical'

export interface InfraSnapshot {
  at: number
  host: { hostname: string; platform: string; arch: string; cores: number; uptimeSec: number }
  cpu: { load1: number; load5: number; load15: number; usagePct: number }
  mem: { totalMb: number; freeMb: number; usedPct: number; processRssMb: number; heapMb: number }
  disk: { path: string; totalGb: number; freeGb: number; usedPct: number }
  data: { dbMb: number | null; dbPath: string; repoMb: number | null; backups: number }
  services: { name: string; detail: string; ok: boolean }[]
  node: { version: string; pid: number }
  verdict: Verdict
  notes: string[]
}

const MB = 1024 * 1024

function dirSizeMb(dir: string, maxFiles = 4000): number | null {
  let total = 0
  let seen = 0
  const walk = (d: string) => {
    if (seen > maxFiles) return
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (seen++ > maxFiles) return
      const p = path.join(d, e.name)
      try {
        if (e.isDirectory()) walk(p)
        else total += fs.statSync(p).size
      } catch {
        /* a file that vanished mid-walk is not an error worth reporting */
      }
    }
  }
  try {
    if (!fs.existsSync(dir)) return null
    walk(dir)
    return total / MB
  } catch {
    return null
  }
}

export function infraSnapshot(): InfraSnapshot {
  const cores = os.cpus()?.length || 1
  const [load1, load5, load15] = os.loadavg()
  const totalMb = Math.round(os.totalmem() / MB)
  const freeMb = Math.round(os.freemem() / MB)
  const memUsedPct = Math.round(((totalMb - freeMb) / totalMb) * 100)

  const diskPath = process.cwd()
  let disk = { path: diskPath, totalGb: 0, freeGb: 0, usedPct: 0 }
  try {
    const st = fs.statfsSync(diskPath)
    const totalB = st.blocks * st.bsize
    const freeB = st.bavail * st.bsize
    disk = {
      path: diskPath,
      totalGb: +(totalB / 1024 ** 3).toFixed(1),
      freeGb: +(freeB / 1024 ** 3).toFixed(1),
      usedPct: Math.round(((totalB - freeB) / totalB) * 100),
    }
  } catch {
    /* statfs unavailable on this platform — leave zeros */
  }

  const dbPath = (process.env.DATABASE_URL || 'file:./db/custom.db').replace(/^file:/, '')
  let dbMb: number | null = null
  try {
    dbMb = +(fs.statSync(dbPath).size / MB).toFixed(2)
  } catch {
    dbMb = null
  }

  const repoDir = process.env.VORTEX_GIT_DIR || path.join(process.cwd(), 'vortex-git')
  const repoMb = dirSizeMb(repoDir)

  let backups = 0
  for (const d of ['backups', '/opt/vortex/current/backups']) {
    try {
      backups += fs.readdirSync(d).filter((f) => f.endsWith('.db.gz')).length
    } catch {
      /* directory absent is normal before the first backup */
    }
  }

  const mem = process.memoryUsage()
  const cpuUsagePct = Math.round(Math.min(100, (load1 / cores) * 100))

  const notes: string[] = []
  let verdict: Verdict = 'ok'
  if (disk.freeGb > 0 && disk.freeGb < 0.5) {
    verdict = 'critical'
    notes.push(`disk ${disk.freeGb} GB free — backups and builds will fail`)
  } else if (disk.freeGb > 0 && disk.freeGb < 2) {
    verdict = 'warn'
    notes.push(`disk ${disk.freeGb} GB free — prune old backups`)
  }
  if (memUsedPct > 92) {
    verdict = 'critical'
    notes.push(`memory ${memUsedPct}% used — builds may be OOM-killed`)
  } else if (memUsedPct > 80 && verdict === 'ok') {
    verdict = 'warn'
    notes.push(`memory ${memUsedPct}% used`)
  }
  if (cpuUsagePct > 150) {
    if (verdict === 'ok') verdict = 'warn'
    notes.push(`load ${load1.toFixed(2)} on ${cores} cores — queued work is slowing down`)
  }
  if (!dbMb) {
    if (verdict === 'ok') verdict = 'warn'
    notes.push('database file not found at the configured path')
  }
  if (backups === 0) notes.push('no local backup snapshot yet')

  return {
    at: Date.now(),
    host: {
      hostname: os.hostname(),
      platform: `${os.type()} ${os.release()}`,
      arch: os.arch(),
      cores,
      uptimeSec: Math.round(os.uptime()),
    },
    cpu: { load1: +load1.toFixed(2), load5: +load5.toFixed(2), load15: +load15.toFixed(2), usagePct: cpuUsagePct },
    mem: {
      totalMb,
      freeMb,
      usedPct: memUsedPct,
      processRssMb: +(mem.rss / MB).toFixed(0),
      heapMb: +(mem.heapUsed / MB).toFixed(0),
    },
    disk,
    data: { dbMb, dbPath, repoMb: repoMb === null ? null : +repoMb.toFixed(1), backups },
    services: [
      { name: 'database', detail: dbMb ? `${dbMb} MB · sqlite` : 'missing', ok: !!dbMb },
      { name: 'codehub', detail: repoMb === null ? 'not provisioned' : `${repoMb.toFixed(1)} MB`, ok: repoMb !== null },
      { name: 'agent lanes', detail: 'built in', ok: true },
      { name: 'vault', detail: process.env.JOY_S3_ACCESS_KEY ? 'Joy S3 connected' : 'local only', ok: !!process.env.JOY_S3_ACCESS_KEY },
      { name: 'backups', detail: `${backups} local snapshot${backups === 1 ? '' : 's'}`, ok: backups > 0 },
    ],
    node: { version: process.version, pid: process.pid },
    verdict,
    notes,
  }
}
