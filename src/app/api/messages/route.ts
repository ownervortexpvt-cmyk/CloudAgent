/**
 * VORTEX MESSAGES — the server's own delivery channel.
 *
 * GET  → messages for this browser (cookie `vortex_inbox`; minted on demand)
 * POST { action: 'read', id? }      → mark one / all as read
 * POST { action: 'send', title, body, kind? }  → admin-only broadcast to every
 *                                                 inbox this server knows
 */
import { NextRequest, NextResponse } from 'next/server'
import { INBOX_COOKIE, broadcast, isDeviceId, listMessages, markRead, newDeviceId, unreadCount } from '@/lib/inbox'
import { requireAdminUnlocked } from '@/lib/admin-lock'

export const dynamic = 'force-dynamic'

function device(req: NextRequest): { id: string; minted: boolean } {
  const c = req.cookies.get(INBOX_COOKIE)?.value
  if (isDeviceId(c)) return { id: c, minted: false }
  return { id: newDeviceId(), minted: true }
}

function withCookie(res: NextResponse, id: string, minted: boolean) {
  if (minted) {
    res.cookies.set(INBOX_COOKIE, id, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
    })
  }
  return res
}

export async function GET(req: NextRequest) {
  const d = device(req)
  const messages = await listMessages(d.id)
  return withCookie(
    NextResponse.json({ ok: true, messages, unread: messages.filter(m => !m.read).length }),
    d.id,
    d.minted,
  )
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const d = device(req)

  if (body?.action === 'send') {
    try {
      await requireAdminUnlocked(req)
    } catch (e: any) {
      if (e instanceof Response) return e as any
      throw e
    }
    const title = String(body?.title || '').trim().slice(0, 80)
    const text = String(body?.body || '').trim().slice(0, 2000)
    if (!title || !text) return NextResponse.json({ ok: false, error: 'title and body are required' }, { status: 400 })
    const sent = await broadcast({ kind: body?.kind || 'system', title, body: text })
    return NextResponse.json({ ok: true, sent })
  }

  if (body?.action === 'read') {
    const changed = await markRead(d.id, body?.id ? String(body.id) : undefined)
    return withCookie(NextResponse.json({ ok: true, changed, unread: await unreadCount(d.id) }), d.id, d.minted)
  }

  return NextResponse.json({ ok: false, error: 'unknown action — use read or send' }, { status: 400 })
}
