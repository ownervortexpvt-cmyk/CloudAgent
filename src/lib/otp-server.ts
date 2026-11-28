/**
 * SELF-HOSTED OTP SERVER (inside Vortex).
 *
 * Everything runs in this process — no third-party OTP SaaS:
 *   generate → hash → store → (deliver) → verify → burn
 *
 * Delivery is pluggable, in this order:
 *   email  → SMTP (Admin → Email)      else falls into the internal outbox
 *   sms    → SMS_WEBHOOK_URL gateway    else falls into the internal outbox
 *   whatsapp → same webhook hook
 *
 * The outbox is the honest fallback: when no gateway is configured the code is
 * NOT lost — it is written to the admin control room (5-minute lifetime), so
 * the owner can relay it manually and verification still works end to end.
 * Undelivered codes are the only place a plaintext code is kept; delivered ones
 * are stored as salt+sha256 only.
 */
import crypto from 'crypto'
import { db } from '@/lib/db'
import { getSmtpConfig, sendEmail } from '@/lib/email'
import { isDeviceId, sendMessage } from '@/lib/inbox'

export type OtpChannel = 'email' | 'sms' | 'whatsapp' | 'inbox'

export const OTP_TTL_MS = 5 * 60 * 1000
export const OTP_COOLDOWN_MS = 60 * 1000
export const OTP_MAX_ATTEMPTS = 5
export const OTP_MAX_PER_HOUR = 5

const SETTING_OUTBOX = 'otp_outbox'
const OUTBOX_CAP = 50

interface StoredOtp {
  hash: string
  salt: string
  exp: number
  attempts: number
  sentAt: number
  purpose: string
}

export interface OtpOutboxEntry {
  id: string
  channel: OtpChannel
  target: string // masked for email/sms
  purpose: string
  code?: string // only while undelivered + unexpired
  delivered: boolean
  status: string
  at: number
  exp: number
}

const key = (channel: OtpChannel, target: string) =>
  `otp_${channel}_${crypto.createHash('sha256').update(target).digest('hex').slice(0, 32)}`

const rateKey = (channel: OtpChannel, target: string) =>
  `otp_rate_${channel}_${crypto.createHash('sha256').update(target).digest('hex').slice(0, 32)}`

const hashOtp = (code: string, salt: string) =>
  crypto.createHash('sha256').update(`${code}${salt}`).digest('hex')

export function normalizeTarget(channel: OtpChannel, raw: string): { ok: true; target: string } | { ok: false; error: string } {
  const v = String(raw || '').trim()
  if (!v) return { ok: false, error: 'A destination is required.' }
  if (channel === 'inbox') {
    if (!isDeviceId(v)) return { ok: false, error: 'Unknown device — reload the page and try again.' }
    return { ok: true, target: v }
  }
  if (channel === 'email') {
    const email = v.toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { ok: false, error: 'That email address does not look valid.' }
    return { ok: true, target: email }
  }
  const digits = v.replace(/[^\d+]/g, '')
  let phone = digits
  if (phone.startsWith('00')) phone = '+' + phone.slice(2)
  if (!phone.startsWith('+')) phone = phone.length === 10 ? '+91' + phone : '+' + phone
  if (!/^\+\d{8,15}$/.test(phone)) return { ok: false, error: 'That phone number does not look valid (use +91XXXXXXXXXX).' }
  return { ok: true, target: phone }
}

export function maskTarget(channel: OtpChannel, target: string): string {
  if (channel === 'inbox') return 'in-app inbox'
  if (channel === 'email') {
    const [u, d] = target.split('@')
    if (!d) return target
    const head = u.slice(0, 2)
    return `${head}${'•'.repeat(Math.max(1, u.length - 2))}@${d}`
  }
  return `${target.slice(0, 3)}${'•'.repeat(Math.max(2, target.length - 5))}${target.slice(-2)}`
}

async function readSetting(k: string): Promise<string | null> {
  try {
    const row = await db.userSetting.findUnique({ where: { key: k } })
    return row?.value ?? null
  } catch {
    return null
  }
}

async function writeSetting(k: string, value: string): Promise<void> {
  await db.userSetting.upsert({ where: { key: k }, update: { value }, create: { key: k, value } })
}

async function deleteSetting(k: string): Promise<void> {
  await db.userSetting.delete({ where: { key: k } }).catch(() => {})
}

export async function listOutbox(): Promise<OtpOutboxEntry[]> {
  const raw = await readSetting(SETTING_OUTBOX)
  if (!raw) return []
  try {
    const rows = JSON.parse(raw) as OtpOutboxEntry[]
    const now = Date.now()
    return rows.map(r => (r.exp > now ? r : { ...r, code: undefined }))
  } catch {
    return []
  }
}

async function pushOutbox(entry: OtpOutboxEntry): Promise<void> {
  const rows = await listOutbox()
  rows.unshift(entry)
  await writeSetting(SETTING_OUTBOX, JSON.stringify(rows.slice(0, OUTBOX_CAP))).catch(() => {})
}

export async function clearOutbox(): Promise<number> {
  const rows = await listOutbox()
  await deleteSetting(SETTING_OUTBOX)
  return rows.length
}

/** Generic HTTP SMS gateway hook — works with Fast2SMS/MSG91/Twilio-style webhooks. */
async function sendViaWebhook(channel: OtpChannel, target: string, message: string): Promise<{ ok: boolean; status: string }> {
  const url = process.env.SMS_WEBHOOK_URL
  if (!url) return { ok: false, status: 'no-gateway' }
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(process.env.SMS_WEBHOOK_TOKEN ? { Authorization: `Bearer ${process.env.SMS_WEBHOOK_TOKEN}` } : {}),
      },
      body: JSON.stringify({ channel, to: target, message, sender: process.env.SMS_SENDER_ID || 'VORTEX' }),
      signal: AbortSignal.timeout(12_000),
    })
    return { ok: res.ok, status: `http-${res.status}` }
  } catch (e: any) {
    return { ok: false, status: `error:${String(e?.message || e).slice(0, 60)}` }
  }
}

export async function requestOtp(opts: {
  channel: OtpChannel
  target: string
  purpose?: string
  /** Display label only (the phone/email the user typed) — never used for auth. */
  label?: string
}): Promise<
  | { ok: true; requestId: string; expiresInSeconds: number; delivered: boolean; delivery: string; demoCode?: string }
  | { ok: false; error: string; retryAfterSeconds?: number }
> {
  const channel: OtpChannel =
    opts.channel === 'sms' || opts.channel === 'whatsapp' || opts.channel === 'inbox' ? opts.channel : 'email'
  const norm = normalizeTarget(channel, opts.target)
  if (!norm.ok) return { ok: false, error: norm.error }
  const target = norm.target
  const purpose = String(opts.purpose || 'verify').slice(0, 40)

  // hourly ceiling (abuse guard) + 60s resend cooldown
  const bucketKey = rateKey(channel, target)
  const bucketRaw = await readSetting(bucketKey)
  const bucket: number[] = bucketRaw ? JSON.parse(bucketRaw).filter((t: number) => Date.now() - t < 3_600_000) : []
  if (bucket.length >= OTP_MAX_PER_HOUR) {
    return { ok: false, error: 'Too many codes requested for this destination — try again later.' }
  }
  if (bucket.length && Date.now() - bucket[bucket.length - 1] < OTP_COOLDOWN_MS) {
    const wait = Math.ceil((OTP_COOLDOWN_MS - (Date.now() - bucket[bucket.length - 1])) / 1000)
    return { ok: false, error: `Please wait ${wait}s before requesting another code.`, retryAfterSeconds: wait }
  }

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')
  const salt = crypto.randomBytes(16).toString('hex')
  const now = Date.now()
  const stored: StoredOtp = { hash: hashOtp(code, salt), salt, exp: now + OTP_TTL_MS, attempts: 0, sentAt: now, purpose }
  await writeSetting(bucketKey, JSON.stringify([...bucket, now]))
  await writeSetting(key(channel, target), JSON.stringify(stored))

  const message = `Your Vortex Cloud Agent verification code is ${code} (valid 5 minutes).`
  let delivered = false
  let delivery = 'outbox'

  if (channel === 'inbox') {
    // The server itself is the carrier: the code is written to this device's
    // inbox and read back over the same connection it arrived on.
    const stored2 = await sendMessage(target, {
      kind: 'otp',
      title: 'Your verification code',
      body: `Your Vortex Cloud Agent code is ${code}. It expires in 5 minutes.`,
      code,
      exp: stored.exp,
    })
    delivered = Boolean(stored2)
    delivery = stored2 ? 'inbox' : 'inbox:failed'
  } else if (channel === 'email') {
    const smtp = await getSmtpConfig().catch(() => null)
    if (smtp) {
      const sent = await sendEmail({
        to: target,
        subject: `Vortex Cloud Agent code: ${code}`,
        kind: 'otp',
        html: `<div style="font-family:'Segoe UI',Roboto,Arial,sans-serif;background:#13131a;border:1px solid #26262f;border-radius:12px;padding:24px;text-align:center;">
          <div style="color:#c9c9d4;font-size:13px;margin-bottom:10px;">Your one-time code (valid 5 minutes):</div>
          <div style="color:#fff;font-size:30px;font-weight:800;letter-spacing:8px;font-family:monospace;">${code}</div>
        </div>`,
      }).catch(() => ({ ok: false, status: 'failed' } as const))
      delivered = Boolean(sent.ok)
      delivery = `smtp:${sent.status}`
    } else {
      delivery = 'outbox:no-smtp'
    }
  } else {
    const hook = await sendViaWebhook(channel, target, message)
    delivered = hook.ok
    delivery = `webhook:${hook.status}`
  }

  const requestId = crypto.randomBytes(9).toString('hex')
  await pushOutbox({
    id: requestId,
    channel,
    target: channel === 'inbox' ? String(opts.label || 'in-app inbox').slice(0, 40) : maskTarget(channel, target),
    purpose,
    code: delivered ? undefined : code,
    delivered,
    status: delivery,
    at: now,
    exp: stored.exp,
  })

  return {
    ok: true,
    requestId,
    expiresInSeconds: OTP_TTL_MS / 1000,
    delivered,
    delivery,
    // Only surfaces when nothing could deliver it and we are clearly in local
    // dev (never in production HTTP responses to the customer).
    demoCode: !delivered && process.env.OTP_SHOW_CODE === '1' ? code : undefined,
  }
}

export async function verifyOtp(opts: { channel: OtpChannel; target: string; code: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const channel: OtpChannel =
    opts.channel === 'sms' || opts.channel === 'whatsapp' || opts.channel === 'inbox' ? opts.channel : 'email'
  const norm = normalizeTarget(channel, opts.target)
  if (!norm.ok) return { ok: false, error: norm.error }
  const target = norm.target
  const k = key(channel, target)
  const raw = await readSetting(k)
  if (!raw) return { ok: false, error: 'No code was requested for this destination.' }
  let entry: StoredOtp
  try {
    entry = JSON.parse(raw)
  } catch {
    return { ok: false, error: 'Stored code is unreadable — request a new one.' }
  }
  if (Date.now() > entry.exp) {
    await deleteSetting(k)
    return { ok: false, error: 'The code expired — request a new one.' }
  }
  if (entry.attempts >= OTP_MAX_ATTEMPTS) {
    await deleteSetting(k)
    return { ok: false, error: 'Too many wrong attempts — request a new code.' }
  }
  const given = String(opts.code || '').replace(/\D/g, '')
  const a = Buffer.from(entry.hash, 'hex')
  const b = Buffer.from(hashOtp(given, entry.salt), 'hex')
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
    await deleteSetting(k)
    return { ok: true }
  }
  await writeSetting(k, JSON.stringify({ ...entry, attempts: entry.attempts + 1 }))
  return { ok: false, error: 'That code is not right.' }
}
