/**
 * ADMIN → OTP CONTROL ROOM.
 *
 * The owner sees every code the self-hosted OTP server generated, which
 * matters when no SMS gateway is configured: the code still has to reach the
 * person somehow. GET is double-gated (admin session + room PIN).
 *
 * GET  → { ok, entries, stats }
 * POST { action: 'purge' } → clears the outbox
 */
import { NextRequest, NextResponse } from 'next/server'
import { requireAdminUnlocked } from '@/lib/admin-lock'
import { clearOutbox, listOutbox } from '@/lib/otp-server'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    await requireAdminUnlocked(req)
  } catch (e: any) {
    if (e instanceof Response) return e as any
    throw e
  }
  const entries = await listOutbox()
  const now = Date.now()
  return NextResponse.json({
    ok: true,
    entries,
    stats: {
      total: entries.length,
      pending: entries.filter(e => !e.delivered && (e.code ? true : false) && e.exp > now).length,
      delivered: entries.filter(e => e.delivered).length,
      smsGateway: Boolean(process.env.SMS_WEBHOOK_URL),
      smtpConfigured: entries.some(e => String(e.status).startsWith('smtp:')),
    },
  })
}

export async function POST(req: NextRequest) {
  try {
    await requireAdminUnlocked(req)
  } catch (e: any) {
    if (e instanceof Response) return e as any
    throw e
  }
  const body = await req.json().catch(() => null)
  if (body?.action === 'purge') {
    const removed = await clearOutbox()
    return NextResponse.json({ ok: true, removed })
  }
  return NextResponse.json({ ok: false, error: 'unknown action — use purge' }, { status: 400 })
}
