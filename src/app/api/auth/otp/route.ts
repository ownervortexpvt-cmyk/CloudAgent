/**
 * v173 — EMAIL / SMS ONE-TIME CODES (verification API for future flows).
 *
 * POST /api/auth/otp { email, channel?: 'email'|'sms' }
 *      → generate a 6-digit code, store ONLY a salted SHA-256 of it in
 *        UserSetting `otp_${sha256(email)}` { hash, salt, exp, attempts,
 *        sentAt } (5-minute lifetime), send via the existing SMTP outbox.
 *        60-second resend cooldown per email (429). Real SMS needs a provider
 *        key we don't have — the 'sms' channel answers honestly with
 *        { ok:false, error:'SMS provider not configured' } (hook ready).
 *
 * POST /api/auth/otp { email, code, action: 'verify' }
 *      → check hash + expiry + attempts (<5) → { ok:true } on success.
 *
 * Codes are never stored in plaintext; verification is constant-time.
 */
import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { db } from '@/lib/db'
import { getSmtpConfig, sendEmail } from '@/lib/email'

export const dynamic = 'force-dynamic'

const CODE_TTL_MS = 5 * 60 * 1000
const SEND_COOLDOWN_MS = 60 * 1000
const MAX_ATTEMPTS = 5

interface OtpEntry {
  hash: string // sha256(`${code}${salt}`)
  salt: string
  exp: number
  attempts: number
  sentAt: number
}

const otpKey = (email: string) => `otp_${crypto.createHash('sha256').update(email.toLowerCase()).digest('hex')}`

function hashOtp(code: string, salt: string): string {
  return crypto.createHash('sha256').update(`${code}${salt}`).digest('hex')
}

function validEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
}

async function readEntry(email: string): Promise<OtpEntry | null> {
  try {
    const row = await db.userSetting.findUnique({ where: { key: otpKey(email) } })
    return row?.value ? (JSON.parse(row.value) as OtpEntry) : null
  } catch {
    return null
  }
}

export async function POST(req: NextRequest) {
  let body: { email?: string; code?: string; action?: string; channel?: string }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid JSON body' }, { status: 400 })
  }

  const email = String(body?.email || '').trim().toLowerCase()
  if (!validEmail(email)) {
    return NextResponse.json({ ok: false, error: 'A valid email address is required.' }, { status: 400 })
  }

  // ── verify flow ──
  if (body?.action === 'verify') {
    const code = String(body?.code || '').replace(/\D/g, '')
    const entry = await readEntry(email)
    if (!entry?.hash) {
      return NextResponse.json({ ok: false, error: 'No verification code was sent to this address.' }, { status: 400 })
    }
    if (Date.now() > entry.exp) {
      await db.userSetting.delete({ where: { key: otpKey(email) } }).catch(() => {})
      return NextResponse.json({ ok: false, error: 'The code expired — request a new one.' }, { status: 400 })
    }
    if (entry.attempts >= MAX_ATTEMPTS) {
      return NextResponse.json({ ok: false, error: 'Too many wrong attempts — request a new code.' }, { status: 429 })
    }
    const a = Buffer.from(entry.hash, 'hex')
    const b = Buffer.from(hashOtp(code, entry.salt), 'hex')
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      await db.userSetting.delete({ where: { key: otpKey(email) } }).catch(() => {})
      return NextResponse.json({ ok: true })
    }
    await db.userSetting.update({
      where: { key: otpKey(email) },
      data: { value: JSON.stringify({ ...entry, attempts: entry.attempts + 1 }) },
    }).catch(() => {})
    return NextResponse.json({ ok: false, error: 'That code is not right.' }, { status: 401 })
  }

  // ── send flow ──
  if (body?.channel === 'sms') {
    // honest provider hook — no SMS provider key exists yet
    return NextResponse.json({ ok: false, error: 'SMS provider not configured' }, { status: 400 })
  }

  const existing = await readEntry(email)
  if (existing?.sentAt && Date.now() - existing.sentAt < SEND_COOLDOWN_MS && Date.now() < existing.exp) {
    const wait = Math.ceil((SEND_COOLDOWN_MS - (Date.now() - existing.sentAt)) / 1000)
    return NextResponse.json({ ok: false, error: `Please wait ${wait}s before requesting another code.` }, {
      status: 429,
      headers: { 'Retry-After': String(wait) },
    })
  }

  const smtp = await getSmtpConfig().catch(() => null)
  if (!smtp) {
    return NextResponse.json({ ok: false, error: 'SMTP not configured — set it in Admin → Email' }, { status: 400 })
  }

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')
  const salt = crypto.randomBytes(16).toString('hex')
  const entry: OtpEntry = {
    hash: hashOtp(code, salt),
    salt,
    exp: Date.now() + CODE_TTL_MS,
    attempts: 0,
    sentAt: Date.now(),
  }
  const value = JSON.stringify(entry)
  await db.userSetting.upsert({ where: { key: otpKey(email) }, update: { value }, create: { key: otpKey(email), value } })

  const sent = await sendEmail({
    to: email,
    subject: `Your CloudAgent verification code: ${code}`,
    kind: 'otp',
    html: `<div style="font-family:'Segoe UI',Roboto,Arial,sans-serif;background:#13131a;border:1px solid #26262f;border-radius:12px;padding:24px;text-align:center;">
      <div style="color:#c9c9d4;font-size:13px;margin-bottom:10px;">Your one-time verification code (valid for 5 minutes):</div>
      <div style="color:#ffffff;font-size:30px;font-weight:800;letter-spacing:8px;font-family:monospace;">${code}</div>
      <div style="color:#6b6b76;font-size:11px;margin-top:14px;">If you didn't request this, ignore this email — nothing changes.</div>
    </div>`,
  }).catch(() => ({ ok: false, status: 'failed' } as const))

  if (!sent.ok) {
    return NextResponse.json({ ok: false, error: `The email could not be delivered (status: ${sent.status}) — check SMTP settings in Admin → Email.` }, { status: 502 })
  }
  return NextResponse.json({ ok: true, expiresInSeconds: CODE_TTL_MS / 1000 })
}
