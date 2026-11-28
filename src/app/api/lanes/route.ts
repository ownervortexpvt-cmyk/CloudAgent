import { NextResponse } from 'next/server'
import { laneStatus } from '@/lib/ai/lanes'

/**
 * v170 — 8 permanent specialist agents status endpoint.
 * GET /api/lanes — public 8-agent status. Live proof that all 8 residents
 * are loaded, warm and which engine chain each lane uses. Exposes stats
 * only — no secrets. Whitelisted in middleware PUBLIC_PATHS + GATE_PUBLIC.
 */
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const lanes = laneStatus()
    return NextResponse.json({
      ok: true,
      count: lanes.length,
      roles: lanes.map((l) => l.role),
      lanes,
    })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e) }, { status: 500 })
  }
}
