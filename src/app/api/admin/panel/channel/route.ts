/**
 * v171 — ADMIN CHANNEL API (owner order: "admin panel e shob kichu save koro,
 * admin channel e aro onek bostu rakhte hobe").
 *
 * GET  → the full event channel (RAM-hit, newest-first) + counters + a live
 *        platform digest (lanes, ram cache, tunnel, joy storage, db size).
 * POST → { action: 'note', text } append an owner note
 *      | { action: 'clear' } wipe the channel
 *      | { action: 'snapshot' } force a DB snapshot now
 * Admin-only (requireAdmin gate).
 */
import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/auth'
import { readAdminChannel, addAdminNote, clearAdminChannel, logAdminEvent } from '@/lib/admin-channel'
import { laneStatus } from '@/lib/ai/lanes'
import { ramStats } from '@/lib/ram-cache'
import fs from 'fs'
import { execSync } from 'child_process'

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req)
  } catch {
    return NextResponse.json({ ok: false, error: 'admin only' }, { status: 403 })
  }
  const url = new URL(req.url)
  const limit = Math.max(10, Math.min(400, Number(url.searchParams.get('limit') || 200)))
  const ch = readAdminChannel(limit)

  let tunnelUrl = ''
  try { tunnelUrl = JSON.parse(fs.readFileSync('/home/z/my-project/runtime-store/tunnel-state.json', 'utf8')).url || '' } catch {}
  let dbKb = 0
  try { dbKb = Math.round(fs.statSync('/home/z/my-project/db/custom.db').size / 1024) } catch {}

  const digest = {
    lanes: laneStatus().map((l) => ({ role: l.role, model: l.model, backend: l.backend, warm: l.warm, calls: l.calls, busy: l.busy, errors: l.errors, lastError: l.lastError })),
    ramCache: ramStats(),
    tunnelUrl,
    dbKb,
    diskFreeMb: (() => { try { return Math.round(parseInt(execSync('df -BM /home/z | tail -1 | awk \'{print $4}\'').toString().trim()) || 0) } catch { return 0 } })(),
    nodeVersion: process.version,
    uptimeSec: Math.round(process.uptime()),
  }
  return NextResponse.json({ ok: true, ...ch, digest })
}

export async function POST(req: NextRequest) {
  try {
    await requireAdmin(req)
  } catch {
    return NextResponse.json({ ok: false, error: 'admin only' }, { status: 403 })
  }
  let body: any
  try { body = await req.json() } catch { body = {} }
  const action = String(body?.action || '')
  if (action === 'note') {
    const text = String(body?.text || '').slice(0, 300)
    if (!text) return NextResponse.json({ ok: false, error: 'note text required' }, { status: 400 })
    const ev = addAdminNote(text)
    return NextResponse.json({ ok: true, event: ev })
  }
  if (action === 'clear') {
    clearAdminChannel()
    logAdminEvent('admin_note', 'channel cleared by owner')
    return NextResponse.json({ ok: true })
  }
  if (action === 'snapshot') {
    try {
      const { spawn } = await import('child_process')
      const p = spawn('node', ['scripts/db-snapshot.cjs', '--upload'], { cwd: '/home/z/my-project', detached: true, stdio: 'ignore' })
      p.unref?.()
      logAdminEvent('db_snapshot', 'manual snapshot requested by owner')
      return NextResponse.json({ ok: true, started: true })
    } catch (e: any) {
      return NextResponse.json({ ok: false, error: String(e?.message || e) }, { status: 500 })
    }
  }
  return NextResponse.json({ ok: false, error: 'unknown action' }, { status: 400 })
}
