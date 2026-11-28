/**
 * OTP API — thin HTTP layer over the in-process OTP server (src/lib/otp-server).
 *
 * POST { channel, target | email | phone, purpose?, label? }
 * POST { ...same, action: 'verify', code }
 *
 * channels:
 *   inbox            → the Vortex server delivers it to this browser's inbox
 *                      (cookie `vortex_inbox`). No gateway, no cost, and only
 *                      the requesting device can read or redeem it.
 *   email / sms / whatsapp → optional external delivery when keys exist.
 *
 * Default channel is `inbox`: the server is the carrier.
 */
import { NextRequest, NextResponse } from 'next/server'
import { requestOtp, verifyOtp, type OtpChannel } from '@/lib/otp-server'
import { INBOX_COOKIE, isDeviceId, newDeviceId } from '@/lib/inbox'

export const dynamic = 'force-dynamic'

const CHANNELS: OtpChannel[] = ['inbox', 'email', 'sms', 'whatsapp']

export async function POST(req: NextRequest) {
  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid JSON body' }, { status: 400 })
  }

  const channel: OtpChannel = CHANNELS.includes(body?.channel) ? body.channel : 'inbox'

  // device identity for in-app delivery (minted on first use)
  const cookieDevice = req.cookies.get(INBOX_COOKIE)?.value
  const minted = !isDeviceId(cookieDevice)
  const deviceId: string = minted ? newDeviceId() : cookieDevice

  const label = String(body?.label || body?.phone || body?.email || body?.target || '').trim().slice(0, 40)
  const target =
    channel === 'inbox' ? deviceId : String(body?.target || body?.email || body?.phone || '').trim()

  const withCookie = (res: NextResponse) => {
    if (minted) {
      res.cookies.set(INBOX_COOKIE, deviceId, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 60 * 60 * 24 * 365,
      })
    }
    return res
  }

  if (body?.action === 'verify') {
    const result = await verifyOtp({ channel, target, code: String(body?.code || '') })
    if (result.ok) {
      return withCookie(
        NextResponse.json({ ok: true, verified: true, ...(channel === 'inbox' ? { device: deviceId } : {}) }),
      )
    }
    const status = /not right/.test(result.error) ? 401 : /Too many/.test(result.error) ? 429 : 400
    return withCookie(NextResponse.json({ ok: false, error: result.error }, { status }))
  }

  const result = await requestOtp({ channel, target, purpose: body?.purpose, label })
  if (!result.ok) {
    const res = NextResponse.json(
      { ok: false, error: result.error },
      {
        status: result.retryAfterSeconds ? 429 : 400,
        headers: result.retryAfterSeconds ? { 'Retry-After': String(result.retryAfterSeconds) } : undefined,
      },
    )
    return withCookie(res)
  }
  return withCookie(
    NextResponse.json({
      ok: true,
      requestId: result.requestId,
      expiresInSeconds: result.expiresInSeconds,
      delivered: result.delivered,
      delivery: result.delivery,
      ...(channel === 'inbox' ? { readAt: '/messages', device: deviceId } : {}),
      ...(result.demoCode ? { demoCode: result.demoCode } : {}),
    }),
  )
}
