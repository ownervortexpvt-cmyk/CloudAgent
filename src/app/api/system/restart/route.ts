import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/auth'

export const dynamic = 'force-dynamic'

/**
 * The app restarts itself.
 *
 * Without this, deploying a new build needs shell access to kill the old
 * process — which is exactly what a phone-hosted install does not have. Exit
 * cleanly and let the supervisor bring the new build up two seconds later.
 */
export async function POST(req: NextRequest) {
  try {
    await requireAdmin(req)
  } catch (e) {
    return e as Response
  }

  const delay = Number(new URL(req.url).searchParams.get('delay') || 400)
  setTimeout(() => process.exit(0), Math.max(100, Math.min(5000, delay)))

  return NextResponse.json({ ok: true, message: `restarting in ${delay} ms — the supervisor brings it back`, buildId: process.env.BUILD_ID || null })
}
