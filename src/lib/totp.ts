/**
 * v173 — TOTP (RFC 6238) — self-contained two-factor verification.
 *
 * SHA-1 · 30-second steps · 6 digits · ±1 step verification window (allows
 * modest clock drift, standard for authenticator apps). Pure node:crypto —
 * no new npm deps, per the owner's rule.
 *
 * Exports:
 *   base32Encode(buf) / base32Decode(str)   RFC 4648, no padding emitted
 *   generateSecret(bytes?)                  default 20 random bytes → base32
 *   totpCode(secret, timeStepOffset?)       current 6-digit code (tests/debug)
 *   verifyTotp(secret, code, window=1)      boolean, timing-safe
 *   otpauthUrl(label, secret, issuer?)      for QR provisioning
 */
import crypto from 'crypto'

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/** RFC 4648 base32 encode (uppercase, unpadded). */
export function base32Encode(buf: Buffer): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of buf) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31]
  return out
}

/** RFC 4648 base32 decode (tolerates padding, spaces, lowercase). */
export function base32Decode(s: string): Buffer {
  const clean = String(s || '').toUpperCase().replace(/=+$/, '').replace(/\s+/g, '')
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const ch of clean) {
    const idx = B32.indexOf(ch)
    if (idx < 0) continue // skip any non-alphabet char defensively
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

/** Random secret, base32 — ready to paste into any authenticator app. */
export function generateSecret(bytes = 20): string {
  return base32Encode(crypto.randomBytes(Math.max(10, Math.min(64, bytes))))
}

/** HOTP (RFC 4226) counter → 6 digits, SHA-1. */
function hotp(secretBuf: Buffer, counter: number): string {
  const msg = Buffer.alloc(8)
  msg.writeUInt32BE(Math.floor(counter / 0x1_0000_0000), 0)
  msg.writeUInt32BE(counter >>> 0, 4)
  const h = crypto.createHmac('sha1', secretBuf).update(msg).digest()
  const off = h[h.length - 1] & 0x0f
  const bin =
    ((h[off] & 0x7f) << 24) | ((h[off + 1] & 0xff) << 16) | ((h[off + 2] & 0xff) << 8) | (h[off + 3] & 0xff)
  return String(bin % 1_000_000).padStart(6, '0')
}

/** Current (or offset-step) 6-digit TOTP for a base32 secret. */
export function totpCode(secret: string, stepOffset = 0, stepSecs = 30): string {
  const counter = Math.floor(Date.now() / 1000 / stepSecs) + stepOffset
  return hotp(base32Decode(secret), counter)
}

/**
 * Verify a user-typed 6-digit code against the current time step,
 * accepting ±`window` steps for clock drift. Constant-time string compare.
 */
export function verifyTotp(secret: string, code: string, window = 1, stepSecs = 30): boolean {
  const typed = String(code || '').replace(/\D/g, '')
  if (typed.length !== 6) return false
  const counter = Math.floor(Date.now() / 1000 / stepSecs)
  for (let i = -window; i <= window; i++) {
    const expected = hotp(base32Decode(secret), counter + i)
    const a = Buffer.from(expected)
    const b = Buffer.from(typed)
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true
  }
  return false
}

/** otpauth:// provisioning URL for QR codes (Google Authenticator, Aegis…). */
export function otpauthUrl(label: string, secret: string, issuer = 'Vortex CloudAgent'): string {
  const q = new URLSearchParams({ secret, issuer, algorithm: 'SHA1', digits: '6', period: '30' })
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(label)}?${q.toString()}`
}
