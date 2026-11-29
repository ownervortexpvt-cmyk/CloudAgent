import { NextRequest, NextResponse } from 'next/server'
import fs from 'node:fs'
import path from 'node:path'
import { getSessionUser, UNAUTH_RESPONSE } from '@/lib/auth'
import { db } from '@/lib/db'
import { PROJECTS_DIR } from '@/lib/storage'
import { appendCompliance } from '@/lib/compliance-log'

export const dynamic = 'force-dynamic'

const CONFIRM = 'DELETE MY ACCOUNT'

/**
 * Right to erasure (DPDP §12, GDPR Art. 17) and the Google Play account
 * deletion requirement: an in-app path AND a public web path, both working
 * without contacting support.
 *
 * The last remaining admin cannot delete itself — that would leave the
 * installation unadministrable, which is a worse outcome than the request.
 */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req)
  if (!user) return UNAUTH_RESPONSE()

  const body = await req.json().catch(() => ({}))
  if (String(body?.confirm || '').trim().toUpperCase() !== CONFIRM) {
    return NextResponse.json(
      { ok: false, error: `type "${CONFIRM}" to confirm — nothing was deleted` },
      { status: 400 },
    )
  }

  if (user.role === 'admin') {
    const admins = await db.authUser.count({ where: { role: 'admin', status: { not: 'deleted' } } })
    if (admins <= 1) {
      return NextResponse.json(
        { ok: false, error: 'this is the only admin — create another admin first, then delete this one' },
        { status: 409 },
      )
    }
  }

  const projects = await db.project.findMany({ where: { userId: user.id }, select: { id: true } })
  const removed: string[] = []
  const failed: string[] = []

  for (const p of projects) {
    try {
      await db.project.delete({ where: { id: p.id } })
      removed.push(p.id)
    } catch {
      failed.push(p.id)
    }
    try {
      fs.rmSync(path.join(PROJECTS_DIR, p.id), { recursive: true, force: true })
    } catch {
      /* files already gone */
    }
  }

  await db.authSession.deleteMany({ where: { userId: user.id } }).catch(() => {})

  // Keep the row (audit + referential integrity) but strip everything that
  // identifies the person. This is what "erased" means we can still prove.
  await db.authUser.update({
    where: { id: user.id },
    data: {
      email: `deleted-${user.id}@vortex.invalid`,
      name: 'Deleted account',
      passwordHash: `erased-${crypto.randomUUID()}`,
      status: 'deleted',
      role: 'user',
    },
  })

  appendCompliance({ event: 'account.erased', userId: user.id, projects: removed.length, projectsFailed: failed.length })

  const res = NextResponse.json({
    ok: true,
    erased: { projects: removed.length, sessions: 'all' },
    failedProjects: failed,
    message: 'Your account and its data have been erased. This browser is now signed out.',
  })
  for (const c of ['ca_session', 'vortex_inbox', 'vortex_consent']) {
    res.cookies.set(c, '', { path: '/', maxAge: 0 })
  }
  return res
}
