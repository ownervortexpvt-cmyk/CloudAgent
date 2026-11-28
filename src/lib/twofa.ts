/**
 * v173 — 2FA LOGIN CHALLENGE TOKENS (purpose-bound, 60s TTL).
 *
 * Lives in a lib (NOT in a route file) because Next.js generated route
 * type-checks only allow HTTP-handler exports on route modules.
 *
 * Same HMAC discipline as src/lib/auth.ts session tokens, but with a
 * distinct purpose prefix so a challenge can never be replayed as a session:
 *   token shape  `2fa.<userId>.<expiresAtMs>.<hmac>`
 *   signed data  `2fa.<userId>.<expiresAtMs>`  (HMAC-SHA256, session_secret)
 * Minted by /api/auth/login after the PASSWORD factor is verified; consumed
 * (once, within 60s) by /api/auth/login/2fa after the TOTP factor verifies.
 */
import crypto from 'crypto'
import { db } from '@/lib/db'

export const CHALLENGE_TTL_MS = 60 * 1000
export const CHALLENGE_PURPOSE = '2fa'
const SESSION_SECRET_KEY = 'session_secret' // same key src/lib/auth.ts uses

/** Same secret auth.ts signs sessions with (UserSetting 'session_secret'). */
async function getOrCreateSessionSecret(): Promise<string> {
  const existing = await db.userSetting.findUnique({ where: { key: SESSION_SECRET_KEY } }).catch(() => null)
  if (existing?.value) return existing.value
  const secret = crypto.randomBytes(32).toString('hex')
  await db.userSetting.create({ data: { key: SESSION_SECRET_KEY, value: secret } }).catch(async () => {
    // concurrent mint race — re-read
    const again = await db.userSetting.findUnique({ where: { key: SESSION_SECRET_KEY } })
    return again
  })
  return secret
}

/** Mint a 60-second challenge for a password-verified user. */
export async function mint2faChallenge(userId: string): Promise<string> {
  const secret = await getOrCreateSessionSecret()
  const exp = Date.now() + CHALLENGE_TTL_MS
  const mac = crypto.createHmac('sha256', secret).update(`${CHALLENGE_PURPOSE}.${userId}.${exp}`).digest('hex')
  return `${CHALLENGE_PURPOSE}.${userId}.${exp}.${mac}`
}

/**
 * Verify a challenge: exact shape, correct HMAC, purpose match, not expired
 * (and never valid for more than its TTL behind `now`). Constant-time MAC
 * compare. Returns the verified userId or null.
 */
export async function verify2faChallenge(challenge: string): Promise<{ userId: string } | null> {
  const parts = String(challenge || '').split('.')
  if (parts.length !== 4 || parts[0] !== CHALLENGE_PURPOSE) return null
  const [, userId, exp, mac] = parts
  const expMs = Number(exp)
  if (!userId || !Number.isFinite(expMs) || !mac) return null
  if (expMs < Date.now() || Date.now() - expMs > CHALLENGE_TTL_MS) return null
  const secretRow = await db.userSetting.findUnique({ where: { key: SESSION_SECRET_KEY } }).catch(() => null)
  if (!secretRow?.value) return null
  const expected = crypto.createHmac('sha256', secretRow.value).update(`${CHALLENGE_PURPOSE}.${userId}.${expMs}`).digest('hex')
  try {
    if (!crypto.timingSafeEqual(Buffer.from(mac, 'hex'), Buffer.from(expected, 'hex'))) return null
  } catch {
    return null
  }
  return { userId }
}
