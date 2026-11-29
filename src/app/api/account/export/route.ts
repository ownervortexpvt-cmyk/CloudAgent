import { NextRequest } from 'next/server'
import fs from 'node:fs'
import path from 'node:path'
import { getSessionUser, UNAUTH_RESPONSE } from '@/lib/auth'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

/**
 * Right of access / portability (DPDP Act 2023 §11, GDPR Art. 15 & 20).
 * One JSON file with everything this account owns — readable by a human,
 * importable by a script.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req)
  if (!user) return UNAUTH_RESPONSE()

  const [projects, sessions, payments] = await Promise.all([
    db.project.findMany({
      where: { userId: user.id, deletedAt: null },
      select: { id: true, name: true, description: true, framework: true, language: true, status: true, createdAt: true, updatedAt: true },
      orderBy: { createdAt: 'asc' },
    }),

    db.authSession.findMany({ where: { userId: user.id }, select: { device: true, ip: true, createdAt: true, lastSeenAt: true } }).catch(() => []),
    db.payment.findMany({ where: { userId: user.id }, select: { id: true, plan: true, amount: true, currency: true, status: true, createdAt: true } }).catch(() => []),
  ])

  const consent = req.cookies.get('vortex_consent')?.value || null

  const payload = {
    exportedAt: new Date().toISOString(),
    note: 'This file is your complete record. Keep it private — it identifies your account.',
    account: { id: user.id, email: user.email, name: user.name, plan: user.plan, planKind: user.planKind, status: user.status },
    consent,
    projects,
    activeSessions: sessions,
    payments,
  }

  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="vortex-data-${new Date().toISOString().slice(0, 10)}.json"`,
      'cache-control': 'no-store',
    },
  })
}
