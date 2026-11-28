/**
 * v173 — APP STORE API (owner order: "add a store for publishing .apk .exe
 * web apps").
 *
 * GET /api/store → { ok, items } — PUBLIC read (anonymous browsing OK).
 *
 * Item sources, merged newest-first (dedupe by slug, cap 200):
 *   1. DB registry — UserSetting 'store_items' = JSON array of
 *      { slug, name, url, type: 'web'|'apk'|'exe', projectId?, at }
 *      (written by /api/publish on every successful BOOTEX upload, plus
 *      future apk/exe artifact flows)
 *   2. Live BOOTEX web apps — joyList(JOY_WEBSITE_BUCKET, 'bootex/') on the
 *      owner's JOY SERVICE S3 (SigV4 inside the lib); each
 *      bootex/<slug>-<id6>/ prefix becomes a web item pointing at its
 *      index.html
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireUser, type SessionUser } from '@/lib/auth'
import { getJoyConfig, joyConfigured, joyList, JOY_WEBSITE_BUCKET } from '@/lib/joystore'

export const dynamic = 'force-dynamic'

export interface StoreItem {
  slug: string
  name: string
  url: string
  type: 'web' | 'apk' | 'exe'
  projectId?: string
  at: string
}

const REGISTRY_KEY = 'store_items'
const CAP = 200

/** Parse + sanitize a stored registry entry (defensive: bad rows are skipped). */
function normRegistry(v: unknown): StoreItem | null {
  const it = v as Record<string, unknown> | null
  if (!it || typeof it !== 'object') return null
  const type = it.type === 'apk' || it.type === 'exe' ? it.type : 'web'
  const slug = String(it.slug || '').slice(0, 80)
  const url = String(it.url || '').slice(0, 500)
  if (!slug || !url) return null
  return {
    slug,
    name: String(it.name || slug).slice(0, 120),
    url,
    type: type as StoreItem['type'],
    projectId: typeof it.projectId === 'string' ? it.projectId : undefined,
    at: String(it.at || ''),
  }
}

/** Discover live BOOTEX web apps on JOY SERVICE (no config → empty). */
async function joyStoreItems(): Promise<StoreItem[]> {
  const cfg = await getJoyConfig()
  if (!joyConfigured(cfg)) return []
  try {
    const objs = await joyList(JOY_WEBSITE_BUCKET, 'bootex/')
    const prefixes = new Map<string, { indexKey: string; at: string }>()
    for (const o of objs) {
      const seg = o.key.split('/')
      if (seg.length < 3) continue // bootex/<slug>-<id6>/<file…>
      const prefix = `${seg[0]}/${seg[1]}/`
      const isIndex = seg[seg.length - 1] === 'index.html'
      const prev = prefixes.get(prefix)
      if (!prev) {
        prefixes.set(prefix, { indexKey: isIndex ? o.key : '', at: o.lastModified })
      } else {
        if (isIndex && !prev.indexKey) prev.indexKey = o.key
        if (o.lastModified > prev.at) prev.at = o.lastModified
      }
    }
    const base = cfg.endpoint.replace(/\/+$/, '')
    const items: StoreItem[] = []
    for (const [prefix, meta] of prefixes) {
      const slug = (prefix.split('/')[1] || '').replace(/\/+$/, '') || 'site'
      const key = meta.indexKey || prefix
      items.push({
        slug,
        name: slug,
        url: `${base}/${JOY_WEBSITE_BUCKET}/${key}`,
        type: 'web',
        at: meta.at,
      })
    }
    return items
  } catch {
    return []
  }
}

export async function GET(req: NextRequest) {
  // Optional auth: anonymous browsing is fine, a signed-in user may later
  // get a personal section — keep `user` in scope for that without ever
  // blocking the read.
  let user: SessionUser | null = null
  try {
    user = await requireUser(req)
  } catch {
    user = null
  }

  // 1) DB registry
  const registry: StoreItem[] = []
  try {
    const row = await db.userSetting.findUnique({ where: { key: REGISTRY_KEY } })
    const parsed = row?.value ? (JSON.parse(row.value) as unknown[]) : []
    if (Array.isArray(parsed)) {
      for (const raw of parsed) {
        const it = normRegistry(raw)
        if (it) registry.push(it)
      }
    }
  } catch { /* first boot / corrupt row → registry stays empty */ }

  // 2) live web apps straight from JOY SERVICE
  const live = await joyStoreItems()

  // merge — newest entry per slug wins
  const bySlug = new Map<string, StoreItem>()
  for (const it of [...registry, ...live]) {
    const prev = bySlug.get(it.slug)
    if (!prev || String(it.at || '') > String(prev.at || '')) bySlug.set(it.slug, it)
  }
  const items = [...bySlug.values()]
    .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))
    .slice(0, CAP)

  return NextResponse.json({ ok: true, items, personal: user ? { email: user.email } : null })
}
