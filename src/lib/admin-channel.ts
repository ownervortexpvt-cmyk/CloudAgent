/**
 * v171 — ADMIN CHANNEL (owner order: "admin panel shob kichu save koro,
 * admin channel e aro onek bostu rakhte hobe").
 *
 * One append-only event channel that captures EVERYTHING significant that
 * happens on the platform, so the admin panel is a complete flight recorder:
 *   logins · registrations · plan changes · payments · project creates ·
 *   agent runs (start/finish/fail) · publishes (all targets incl. BOOTEX) ·
 *   lane errors · vault/DB restores · snapshots · preview restarts ·
 *   gate/maintenance flips · boot events.
 *
 * Design:
 *   • RAM ring buffer (last 2000) — reading the admin panel is a 5ms RAM hit
 *   • durable mirror in UserSetting('admin_channel_log') — capped at 6000,
 *     flushed in small batches (never blocks a request path)
 *   • fire-and-forget: logAdminEvent NEVER throws, NEVER awaits on the hot path
 *   • boot events + crash-free counters surface in GET
 */
import { db } from './db'

export type AdminEventType =
  | 'boot' | 'heal' | 'vault_restore' | 'db_restore' | 'db_snapshot'
  | 'auth_login' | 'auth_register' | 'auth_logout' | 'auth_failed'
  | 'plan_change' | 'payment_order' | 'payment_verified'
  | 'project_create' | 'project_delete'
  | 'agent_run_start' | 'agent_run_finish' | 'agent_run_fail' | 'agent_clarify'
  | 'publish' | 'publish_fail' | 'bootex_publish'
  | 'lane_error' | 'lane_throttle' | 'lane' | 'intent'
  | 'preview_restart' | 'gate_change' | 'maintenance_change'
  | 'admin_note' | 'joy_storage' | 'tunnel' | 'pages_deploy'

export interface AdminEvent {
  id: string
  at: string
  type: AdminEventType
  msg: string
  data?: Record<string, unknown>
}

// v172 — capacity raised 400→2000 / 1200→6000 (owner: "admin panel must
// hold more objects"). The ring/trim logic below is cap-agnostic.
const RAM_CAP = 2000
const DB_CAP = 6000
const SETTING_KEY = 'admin_channel_log'
const FLUSH_EVERY_MS = 6_000

const g = globalThis as unknown as {
  __caAdminChannel?: AdminEvent[]
  __caAdminPending?: number
  __caAdminFlushTimer?: ReturnType<typeof setInterval>
  __caAdminBootedAt?: string
}

function ring(): AdminEvent[] {
  if (!g.__caAdminChannel) g.__caAdminChannel = []
  return g.__caAdminChannel
}

function mkId(): string {
  return `ev_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
}

/** Fire-and-forget event — never throws, never blocks. */
export function logAdminEvent(type: AdminEventType, msg: string, data?: Record<string, unknown>): void {
  try {
    const ev: AdminEvent = { id: mkId(), at: new Date().toISOString(), type, msg: String(msg).slice(0, 300), data }
    const r = ring()
    r.unshift(ev)
    if (r.length > RAM_CAP) r.length = RAM_CAP
    g.__caAdminPending = (g.__caAdminPending || 0) + 1
    ensureFlusher()
  } catch { /* swallow — the channel must never break a request */ }
}

let flushing = false
async function flush(): Promise<void> {
  if (flushing) return
  const pending = g.__caAdminPending || 0
  if (!pending) return
  flushing = true
  g.__caAdminPending = 0
  try {
    const merged = ring().slice(0, DB_CAP)
    await db.userSetting.upsert({
      where: { key: SETTING_KEY },
      update: { value: JSON.stringify(merged) },
      create: { key: SETTING_KEY, value: JSON.stringify(merged) },
    })
  } catch {
    // DB hiccup → re-arm the pending count, next tick retries
    g.__caAdminPending = (g.__caAdminPending || 0) + 1
  } finally {
    flushing = false
  }
}

function ensureFlusher(): void {
  if (g.__caAdminFlushTimer) return
  g.__caAdminFlushTimer = setInterval(() => { void flush() }, FLUSH_EVERY_MS)
  try { (g.__caAdminFlushTimer as any).unref?.() } catch {}
}

/** Boot-time hydrate from the durable mirror (after a recycle the RAM ring is empty). */
export async function hydrateAdminChannel(): Promise<number> {
  try {
    const row = await db.userSetting.findUnique({ where: { key: SETTING_KEY } })
    if (row?.value) {
      const parsed = JSON.parse(row.value) as AdminEvent[]
      if (Array.isArray(parsed) && parsed.length) {
        const have = new Set(ring().map((e) => e.id))
        for (const ev of parsed.reverse()) if (!have.has(ev.id)) ring().unshift(ev)
        if (ring().length > RAM_CAP) g.__caAdminChannel!.length = RAM_CAP
      }
    }
  } catch { /* first boot — empty channel is fine */ }
  logAdminEvent('boot', 'admin channel hydrated')
  return ring().length
}

/** Admin panel read — RAM hit, returns newest-first + counters. */
export function readAdminChannel(limit = 200): {
  events: AdminEvent[]
  total: number
  counters: Record<string, number>
  bootedAt: string
} {
  const r = ring()
  const counters: Record<string, number> = {}
  for (const e of r) counters[e.type] = (counters[e.type] || 0) + 1
  return {
    events: r.slice(0, Math.max(1, Math.min(limit, RAM_CAP))),
    total: r.length,
    counters,
    bootedAt: (g.__caAdminBootedAt ||= new Date().toISOString()),
  }
}

/** Owner note (POST from the admin panel). */
export function addAdminNote(text: string): AdminEvent {
  const ev: AdminEvent = { id: mkId(), at: new Date().toISOString(), type: 'admin_note', msg: text.slice(0, 300) }
  ring().unshift(ev)
  g.__caAdminPending = (g.__caAdminPending || 0) + 1
  ensureFlusher()
  return ev
}

export function clearAdminChannel(): void {
  g.__caAdminChannel = []
  g.__caAdminPending = 1
  ensureFlusher()
}
