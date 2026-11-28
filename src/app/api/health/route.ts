/**
 * v173 — LIGHTWEIGHT HEALTH PROBE (no DB, no auth — designed for the
 * watchdog and tunnel-keeper to hit every 30s without cost).
 * Returns 200 with the process uptime + memory so the permanent-server
 * watchdog (scripts/watchdog.sh) can tell "server up" from "server wedged".
 * Anything heavier lives in /api/admin/panel/stats.
 */
import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: 'vortex-cloud-agent',
    uptimeSec: Math.round(process.uptime()),
    memMB: Math.round(process.memoryUsage().rss / 1048576),
    at: new Date().toISOString(),
  })
}
