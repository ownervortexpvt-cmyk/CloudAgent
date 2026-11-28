/**
 * v173 — TWO-FACTOR AUTH (TOTP) management API.
 *
 * GET  /api/auth/2fa          → { enabled, otpauthUrl? }  (requireUser)
 *      When setup is pending (or nothing stored yet) a secret is generated,
 *      persisted in UserSetting `totp_pending_${userId}` and returned as an
 *      otpauth:// provisioning URL — NOT enabled until confirmed.
 * POST { action: 'confirm',  code }  → verify pending secret → moves it to
 *      `totp_${userId}` { secret, enabled:true } → { ok:true }
 * POST { action: 'disable', code }  → verify against the enabled secret →
 *      deletes it → { ok:true }
 *
 * Errors always come back as { ok:false, error } with a proper status.
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireUser } from '@/lib/auth'
import { generateSecret, verifyTotp, otpauthUrl } from '@/lib/totp'
import { logAdminEvent } from '@/lib/admin-channel'

export const dynamic = 'force-dynamic'

const PENDING_PREFIX = 'totp_pending_'
const ENABLED_PREFIX = 'totp_'
const PENDING_TTL_MS = 15 * 60 * 1000 // unconfirmed setup secrets die after 15 min

interface TotpPending { secret: string; at: number }
interface TotpEnabled { secret: string; enabled: true; at: number }

async function readJson<T>(key: string): Promise<T | null> {
  try {
    const row = await db.userSetting.findUnique({ where: { key } })
    return row?.value ? (JSON.parse(row.value) as T) : null
  } catch {
    return null
  }
}

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser(req)
    const enabled = await readJson<TotpEnabled>(`${ENABLED_PREFIX}${user.id}`)
    if (enabled?.enabled && enabled.secret) {
      return NextResponse.json({ ok: true, enabled: true })
    }
    // setup pending: reuse a fresh-enough secret or mint a new one
    let pending = await readJson<TotpPending>(`${PENDING_PREFIX}${user.id}`)
    if (!pending?.secret || Date.now() - (pending.at || 0) > PENDING_TTL_MS) {
      pending = { secret: generateSecret(), at: Date.now() }
      await db.userSetting.upsert({
        where: { key: `${PENDING_PREFIX}${user.id}` },
        update: { value: JSON.stringify(pending) },
        create: { key: `${PENDING_PREFIX}${user.id}`, value: JSON.stringify(pending) },
      })
    }
    return NextResponse.json({ ok: true, enabled: false, otpauthUrl: otpauthUrl(user.email, pending.secret) })
  } catch (e) {
    const status = (e as Response)?.status || 401
    if (e instanceof Response) return e as unknown as NextResponse
    return NextResponse.json({ ok: false, error: 'could not read 2FA state' }, { status })
  }
}

export async function POST(req: NextRequest) {
  let user
  try {
    user = await requireUser(req)
  } catch (e) {
    if (e instanceof Response) return e as unknown as NextResponse
    return NextResponse.json({ ok: false, error: 'signed out' }, { status: 401 })
  }
  let body: { action?: string; code?: string }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid JSON body' }, { status: 400 })
  }
  const code = String(body?.code || '')

  if (body?.action === 'confirm') {
    const pending = await readJson<TotpPending>(`${PENDING_PREFIX}${user.id}`)
    if (!pending?.secret) {
      return NextResponse.json({ ok: false, error: 'No 2FA setup in progress — reload the security settings first.' }, { status: 400 })
    }
    if (!verifyTotp(pending.secret, code)) {
      return NextResponse.json({ ok: false, error: 'That code is not right — check your authenticator and try again.' }, { status: 400 })
    }
    const value = JSON.stringify({ secret: pending.secret, enabled: true, at: Date.now() } satisfies TotpEnabled)
    await db.userSetting.upsert({
      where: { key: `${ENABLED_PREFIX}${user.id}` },
      update: { value },
      create: { key: `${ENABLED_PREFIX}${user.id}`, value },
    })
    await db.userSetting.delete({ where: { key: `${PENDING_PREFIX}${user.id}` } }).catch(() => {})
    logAdminEvent('auth_login', `2FA enabled for ${user.email}`, { userId: user.id, kind: 'totp_enable' })
    return NextResponse.json({ ok: true })
  }

  if (body?.action === 'disable') {
    const enabled = await readJson<TotpEnabled>(`${ENABLED_PREFIX}${user.id}`)
    if (!enabled?.secret) {
      return NextResponse.json({ ok: false, error: 'Two-factor is not enabled on this account.' }, { status: 400 })
    }
    if (!verifyTotp(enabled.secret, code)) {
      return NextResponse.json({ ok: false, error: 'That code is not right — 2FA stays on.' }, { status: 400 })
    }
    await db.userSetting.delete({ where: { key: `${ENABLED_PREFIX}${user.id}` } }).catch(() => {})
    await db.userSetting.delete({ where: { key: `${PENDING_PREFIX}${user.id}` } }).catch(() => {})
    logAdminEvent('auth_login', `2FA disabled for ${user.email}`, { userId: user.id, kind: 'totp_disable' })
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ ok: false, error: 'unknown action — use confirm or disable' }, { status: 400 })
}
