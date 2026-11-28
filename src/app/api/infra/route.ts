import { NextResponse } from 'next/server'
import { infraSnapshot } from '@/lib/infra'

export const dynamic = 'force-dynamic'

export async function GET() {
  const snap = infraSnapshot()
  return NextResponse.json(
    { ok: true, ...snap },
    { headers: { 'Cache-Control': 'no-store' }, status: snap.verdict === 'critical' ? 200 : 200 },
  )
}
