'use client'

/**
 * v171 — ADMIN CHANNEL PANEL (owner order: "admin panel e shob kichu save
 * koro, admin channel e aro onek bostu rakhte hobe").
 *
 * The platform's flight recorder: every login, payment, project, agent run,
 * publish (incl. BOOTEX), lane error, vault restore, DB snapshot and boot
 * event — newest first — plus a live platform digest (8 lanes, RAM cache
 * hit latency, tunnel URL, DB size, disk free) and owner notes.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { afetch } from './admin-client'

interface AdminEvent {
  id: string
  at: string
  type: string
  msg: string
  data?: Record<string, unknown>
}

interface Digest {
  lanes: Array<{ role: string; model: string; backend: string; warm: boolean; calls: number; busy: boolean; errors: number; lastError: string | null }>
  ramCache: { hits: number; misses: number; hitLatencyUsP50: number; hitLatencyUsP95: number; entries: number }
  tunnelUrl: string
  dbKb: number
  diskFreeMb: number
  nodeVersion: string
  uptimeSec: number
}

const TYPE_COLORS: Record<string, string> = {
  boot: 'text-sky-400',
  auth_login: 'text-emerald-400',
  auth_register: 'text-emerald-300',
  auth_failed: 'text-rose-400',
  payment_order: 'text-amber-300',
  payment_verified: 'text-emerald-400',
  agent_run_start: 'text-violet-300',
  agent_run_finish: 'text-violet-400',
  agent_run_fail: 'text-rose-400',
  agent_clarify: 'text-cyan-300',
  intent: 'text-cyan-400',
  bootex_publish: 'text-orange-300',
  publish: 'text-orange-400',
  publish_fail: 'text-rose-400',
  db_snapshot: 'text-teal-300',
  vault_restore: 'text-teal-400',
  db_restore: 'text-teal-400',
  admin_note: 'text-yellow-300',
  lane_error: 'text-rose-300',
  preview_restart: 'text-indigo-300',
}

function timeAgo(iso: string): string {
  const d = Date.now() - new Date(iso).getTime()
  if (d < 60_000) return `${Math.max(1, Math.round(d / 1000))}s ago`
  if (d < 3_600_000) return `${Math.round(d / 60_000)}m ago`
  if (d < 86_400_000) return `${Math.round(d / 3_600_000)}h ago`
  return `${Math.round(d / 86_400_000)}d ago`
}

export function ChannelPanel() {
  const [events, setEvents] = useState<AdminEvent[]>([])
  const [counters, setCounters] = useState<Record<string, number>>({})
  const [digest, setDigest] = useState<Digest | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState('')
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await afetch('/api/admin/panel/channel?limit=300')
      const j = await r.json()
      if (j?.ok) {
        setEvents(j.events || [])
        setCounters(j.counters || {})
        setDigest(j.digest || null)
      }
    } catch { /* keep last snapshot */ }
  }, [])

  useEffect(() => {
    load()
    timer.current = setInterval(load, 10_000)
    return () => { if (timer.current) clearInterval(timer.current) }
  }, [load])

  const post = async (body: Record<string, unknown>) => {
    setBusy(true)
    try {
      await afetch('/api/admin/panel/channel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      await load()
    } catch {}
    setBusy(false)
  }

  const shown = events.filter((e) => !filter || e.type === filter || (e.msg || '').toLowerCase().includes(filter.toLowerCase()))

  return (
    <div className="space-y-4">
      {/* live digest */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-lg border border-white/10 bg-white/5 p-3">
          <div className="text-xs text-white/50">8 Specialist Lanes</div>
          <div className="text-lg font-semibold text-emerald-400">
            {digest ? `${digest.lanes.filter((l) => l.warm).length}/8 warm` : '…'}
          </div>
          <div className="text-[11px] text-white/40">{digest ? `${digest.lanes.reduce((a, l) => a + l.calls, 0)} total calls` : ''}</div>
        </div>
        <div className="rounded-lg border border-white/10 bg-white/5 p-3">
          <div className="text-xs text-white/50">RAM Cache (5ms layer)</div>
          <div className="text-lg font-semibold text-cyan-300">{digest ? `${digest.ramCache.hits} hits` : '…'}</div>
          <div className="text-[11px] text-white/40">{digest ? `p50 ${digest.ramCache.hitLatencyUsP50}µs · p95 ${digest.ramCache.hitLatencyUsP95}µs · ${digest.ramCache.entries} keys` : ''}</div>
        </div>
        <div className="rounded-lg border border-white/10 bg-white/5 p-3">
          <div className="text-xs text-white/50">Database</div>
          <div className="text-lg font-semibold text-teal-300">{digest ? `${digest.dbKb} KB` : '…'}</div>
          <div className="text-[11px] text-white/40">{digest ? `disk free ${digest.diskFreeMb} MB · up ${Math.round(digest.uptimeSec / 60)}m` : ''}</div>
        </div>
        <div className="rounded-lg border border-white/10 bg-white/5 p-3">
          <div className="text-xs text-white/50">Public Tunnel</div>
          <div className="text-sm font-semibold text-amber-300 break-all">{digest?.tunnelUrl ? 'LIVE' : 'DOWN'}</div>
          <div className="text-[11px] text-white/40 break-all">{digest?.tunnelUrl || ''}</div>
        </div>
      </div>

      {/* note + clear */}
      <div className="flex gap-2">
        <Input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Write a note into the admin channel…"
          onKeyDown={(e) => { if (e.key === 'Enter' && note.trim()) { post({ action: 'note', text: note.trim() }); setNote('') } }}
        />
        <Button size="sm" disabled={busy || !note.trim()} onClick={() => { post({ action: 'note', text: note.trim() }); setNote('') }}>Note</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => post({ action: 'snapshot' })}>Snapshot DB</Button>
        <Button size="sm" variant="destructive" disabled={busy} onClick={() => post({ action: 'clear' })}>Clear</Button>
      </div>

      {/* counters */}
      <div className="flex flex-wrap gap-1.5">
        {Object.entries(counters).sort((a, b) => b[1] - a[1]).map(([t, n]) => (
          <button key={t} onClick={() => setFilter(filter === t ? '' : t)} className={`text-[11px] px-2 py-0.5 rounded-full border ${filter === t ? 'border-amber-400 text-amber-300' : 'border-white/15 text-white/60'} hover:border-white/40`}>
            {t} · {n}
          </button>
        ))}
      </div>

      {/* event stream */}
      <div className="rounded-lg border border-white/10 divide-y divide-white/5 max-h-[520px] overflow-y-auto">
        {shown.length === 0 && <div className="p-6 text-center text-white/40 text-sm">No events yet — the channel records everything from now on.</div>}
        {shown.map((e) => (
          <div key={e.id} className="px-3 py-2 flex items-start gap-3 text-sm">
            <span className="text-[10px] text-white/35 whitespace-nowrap pt-0.5 w-16 text-right">{timeAgo(e.at)}</span>
            <span className={`text-[11px] font-mono pt-0.5 w-36 shrink-0 ${TYPE_COLORS[e.type] || 'text-white/50'}`}>{e.type}</span>
            <span className="text-white/80 break-all">{e.msg}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
