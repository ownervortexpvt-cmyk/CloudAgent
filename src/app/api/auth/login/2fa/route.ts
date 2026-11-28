/**
 * v173 — POST /api/auth/login/2fa  { challenge, code } → session.
 *
 * Second half of the two-factor login: the challenge token minted by
 * /api/auth/login (after the PASSWORD was verified correct) proves the first
 * factor for 60 seconds. Here the second factor (a live TOTP code from the
 * authenticator) is verified against the account's stored secret, and THEN —
 * and only then — the exact same createSession / createDeviceToken /
 * cookie flow the normal login uses runs, so the response shape is identical
 * ({ ok, token, user, isAdmin } + ca_session / ca_device cookies).
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { createSession, createDeviceToken, sessionCookieHeader, deviceCookieHeader } from '@/lib/auth'
import { rateLimit, rateLimitResponse } from '@/lib/ratelimit'
import { verifyTotp } from '@/lib/totp'
import { verify2faChallenge } from '@/lib/twofa'
import { logAdminEvent } from '@/lib/admin-channel'

/**
 * The challenge token minted by /api/auth/login (after the PASSWORD was
 * verified correct) proves the first factor for 60 seconds. See
 * src/lib/twofa.ts for the exact shape + HMAC discipline.
 */

export async function POST(req: NextRequest) {
  // same brute-force discipline as the password step
  const rl = rateLimit(req, 'auth-login-2fa', 20)
  if (!rl.ok) return rateLimitResponse(rl) as any

  let body: { challenge?: string; code?: string }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid JSON body' }, { status: 400 })
  }
  const challenge = String(body?.challenge || '')
  const code = String(body?.code || '')
  if (!challenge || !code) {
    return NextResponse.json({ ok: false, error: 'challenge and code are required' }, { status: 400 })
  }

  const verified = await verify2faChallenge(challenge)
  if (!verified) {
    return NextResponse.json({ ok: false, error: 'This verification request expired — sign in again.' }, { status: 401 })
  }

  const user = await db.authUser.findUnique({ where: { id: verified.userId } })
  if (!user || user.status !== 'active') {
    return NextResponse.json({ ok: false, error: 'This account is suspended. Please contact support.' }, { status: 403 })
  }

  // second factor: the stored, confirmed TOTP secret
  let secret = ''
  try {
    const totpRow = await db.userSetting.findUnique({ where: { key: `totp_${user.id}` } })
    const parsed = totpRow?.value ? JSON.parse(totpRow.value) : null
    if (parsed?.enabled && parsed?.secret) secret = String(parsed.secret)
  } catch { /* fall through with empty secret */ }
  if (!secret || !verifyTotp(secret, code)) {
    logAdminEvent('auth_failed', `2FA code rejected for ${user.email}`, { userId: user.id, kind: 'totp_reject' })
    return NextResponse.json({ ok: false, error: 'That code is not right — try the next one from your authenticator.' }, { status: 401 })
  }

  // ✅ both factors verified — IDENTICAL session issuance to /api/auth/login
  await db.authUser.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }).catch(() => {})
  const device = (req.headers.get('user-agent') || 'Unknown device').slice(0, 120)
  const ip = (req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || '').split(',')[0].trim()
  const { token, expiresAt } = await createSession(user.id, device, ip)
  let deviceToken: { token: string; expiresAt: Date } | null = null
  try {
    deviceToken = await createDeviceToken(user.id, device, ip)
  } catch { /* session alone still works */ }

  logAdminEvent('auth_login', `${user.email} signed in with 2FA (${user.role}/${user.plan})`, { userId: user.id })

  const res = NextResponse.json({
    ok: true,
    token,
    user: { id: user.id, email: user.email, name: user.name, role: user.role, plan: user.plan },
    isAdmin: user.role === 'admin',
  })
  res.headers.append('Set-Cookie', sessionCookieHeader(token, expiresAt))
  if (deviceToken) res.headers.append('Set-Cookie', deviceCookieHeader(deviceToken.token, deviceToken.expiresAt))
  return res
}
