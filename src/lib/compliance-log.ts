import fs from 'node:fs'
import path from 'node:path'

/**
 * Append-only record of consent and erasure events.
 *
 * Written next to the database, not next to the process: the server runs from
 * .next/standalone, whose db/ directory does not exist, and a silently dropped
 * audit line is worse than no audit at all.
 */
export function logDir(): string {
  if (process.env.VORTEX_LOG_DIR) return process.env.VORTEX_LOG_DIR
  const url = process.env.DATABASE_URL || ''
  const file = url.startsWith('file:') ? url.slice(5) : url
  if (file) {
    const dir = path.dirname(path.resolve(file))
    if (fs.existsSync(dir)) return dir
  }
  return path.join(process.cwd(), 'db')
}

export function appendCompliance(event: Record<string, unknown>): boolean {
  const dir = logDir()
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.appendFileSync(path.join(dir, 'compliance.log'), JSON.stringify({ at: new Date().toISOString(), ...event }) + '\n')
    return true
  } catch (e: any) {
    console.error('[compliance-log] could not write:', e?.message)
    return false
  }
}
