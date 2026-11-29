import { NextRequest, NextResponse } from 'next/server'
import { appendCompliance } from '@/lib/compliance-log'

export const dynamic = 'force-dynamic'

const FLAG = 'vortex_consent'
const POLICY_VERSION = '2026-11-29'

/** Consent must be as easy to read back as it was to give (DPDP §6, GDPR Art. 7). */
export async function GET(req: NextRequest) {
  const raw = req.cookies.get(FLAG)?.value
  let consent: unknown = null
  try {
    consent = raw ? JSON.parse(decodeURIComponent(raw)) : null
  } catch {
    consent = null
  }
  return NextResponse.json({ ok: true, consent }, { headers: { 'cache-control': 'no-store' } })
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const consent = {
    necessary: true,
    analytics: !!body?.analytics,
    marketing: !!body?.marketing,
    policy: POLICY_VERSION,
    at: new Date().toISOString(),
  }

  const res = NextResponse.json({ ok: true, consent })
  res.cookies.set(FLAG, encodeURIComponent(JSON.stringify(consent)), {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
  })

  appendCompliance({ event: 'consent.recorded', ...consent, ua: (req.headers.get('user-agent') || '').slice(0, 140) })

  return res
}
