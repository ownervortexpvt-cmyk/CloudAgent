/**
 * OTP API — thin HTTP layer over the in-process OTP server (src/lib/otp-server).
 *
 * POST { channel?: 'email'|'sms'|'whatsapp', target | email | phone, purpose? }
 *      → 200 { ok, requestId, expiresInSeconds, delivered, delivery }
 * POST { ...same, action: 'verify', code }
 *      → 200 { ok:true } | 400/401/429 { ok:false, error }
 *
 * Works with zero external providers: undelivered codes land in the admin
 * control room (Admin → OTP) with a 5-minute life, and verification still
 * works — so phone verification is usable before you buy an SMS gateway.
 */
import { NextRequest, NextResponse } from 'next/server'
import { requestOtp, verifyOtp, type OtpChannel } from '@/lib/otp-server'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid JSON body' }, { status: 400 })
  }

  const channel: OtpChannel =
    body?.channel === 'sms' || body?.channel === 'whatsapp' ? body.channel : 'email'
  const target = String(body?.target || body?.email || body?.phone || '').trim()
  const purpose = body?.purpose ? String(body.purpose) : 'verify'

  if (body?.action === 'verify') {
    const result = await verifyOtp({ channel, target, code: String(body?.code || '') })
    if (result.ok) return NextResponse.json({ ok: true, verified: true })
    const status = /not right/.test(result.error) ? 401 : /Too many/.test(result.error) ? 429 : 400
    return NextResponse.json({ ok: false, error: result.error }, { status })
  }

  const result = await requestOtp({ channel, target, purpose })
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.retryAfterSeconds ? 429 : 400, headers: result.retryAfterSeconds ? { 'Retry-After': String(result.retryAfterSeconds) } : undefined },
    )
  }
  return NextResponse.json({
    ok: true,
    requestId: result.requestId,
    expiresInSeconds: result.expiresInSeconds,
    delivered: result.delivered,
    delivery: result.delivery,
    ...(result.demoCode ? { demoCode: result.demoCode } : {}),
  })
}
