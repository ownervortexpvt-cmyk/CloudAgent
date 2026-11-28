'use client'

/**
 * Vortex is the server: this page is the control panel it used to rent.
 * Every number is read from the machine it runs on, every 3 seconds.
 */
import { useEffect, useState } from 'react'

type Snap = {
  host: { hostname: string; platform: string; arch: string; cores: number; uptimeSec: number }
  cpu: { load1: number; load5: number; load15: number; usagePct: number }
  mem: { totalMb: number; freeMb: number; usedPct: number; processRssMb: number; heapMb: number }
  disk: { path: string; totalGb: number; freeGb: number; usedPct: number }
  data: { dbMb: number | null; repoMb: number | null; backups: number; dbPath: string }
  services: { name: string; detail: string; ok: boolean }[]
  node: { version: string; pid: number }
  verdict: 'ok' | 'warn' | 'critical'
  notes: string[]
}

const bar = (pct: number) => ({ height: 8, borderRadius: 99, background: pct > 90 ? '#ef4444' : pct > 75 ? '#f59e0b' : '#22c55e', width: `${Math.min(100, Math.max(2, pct))}%` }) as const
const uptime = (s: number) => {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60)
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`
}

function Card({ title, value, sub, pct }: { title: string; value: string; sub: string; pct: number }) {
  return (
    <div style={{ background: '#0f1319', border: '1px solid #1f2937', borderRadius: 12, padding: 14 }}>
      <div style={{ fontSize: 11, color: '#6b7280', textTransform: 'uppercase', letterSpacing: 1 }}>{title}</div>
      <div style={{ fontSize: 22, color: '#f3f4f6', margin: '6px 0 2px', fontWeight: 600 }}>{value}</div>
      <div style={{ fontSize: 11, color: '#9ca3af', marginBottom: 8 }}>{sub}</div>
      <div style={{ height: 8, background: '#1f2937', borderRadius: 99 }}>
        <div style={bar(pct)} />
      </div>
    </div>
  )
}

export default function InfraPage() {
  const [s, setS] = useState<Snap | null>(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    const load = async () => {
      try {
        const r = await fetch('/api/infra', { cache: 'no-store' })
        const j = await r.json()
        if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`)
        setS(j); setErr('')
      } catch (e: any) { setErr(String(e?.message || e)) }
    }
    load(); const t = setInterval(load, 3000); return () => clearInterval(t)
  }, [])

  const tone = s?.verdict === 'critical' ? '#ef4444' : s?.verdict === 'warn' ? '#f59e0b' : '#22c55e'

  return (
    <main style={{ maxWidth: 900, margin: '0 auto', padding: '28px 18px 60px', fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ fontSize: 20, margin: 0, color: '#f3f4f6' }}>Vortex Infrastructure</h1>
      <p style={{ margin: '4px 0 18px', fontSize: 12, color: '#9ca3af' }}>
        This server runs itself — CPU, memory, disk, database, git and backups, with no external provider.
      </p>

      {err && <p style={{ color: '#f87171', fontSize: 13 }}>{err}</p>}
      {!s && !err && <p style={{ color: '#9ca3af', fontSize: 13 }}>Reading the machine…</p>}

      {s && (
        <>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', background: '#0f1319', border: `1px solid ${tone}55`, borderLeft: `3px solid ${tone}`, borderRadius: 10, padding: '10px 14px', marginBottom: 14 }}>
            <strong style={{ color: tone, fontSize: 13, textTransform: 'uppercase' }}>{s.verdict}</strong>
            <span style={{ fontSize: 12, color: '#9ca3af' }}>
              {s.host.hostname} · {s.host.arch} · {s.host.cores} cores · up {uptime(s.host.uptimeSec)} · node {s.node.version} · pid {s.node.pid}
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 10 }}>
            <Card title="CPU" value={`${s.cpu.usagePct}%`} sub={`load ${s.cpu.load1} / ${s.cpu.load5} / ${s.cpu.load15}`} pct={s.cpu.usagePct} />
            <Card title="Memory" value={`${s.mem.usedPct}%`} sub={`${(s.mem.totalMb - s.mem.freeMb).toLocaleString()} / ${s.mem.totalMb.toLocaleString()} MB · app ${s.mem.processRssMb} MB`} pct={s.mem.usedPct} />
            <Card title="Disk" value={`${s.disk.freeGb} GB free`} sub={`${s.disk.usedPct}% used of ${s.disk.totalGb} GB`} pct={s.disk.usedPct} />
            <Card title="Database" value={s.data.dbMb ? `${s.data.dbMb} MB` : 'missing'} sub={`sqlite · ${s.data.backups} local backup${s.data.backups === 1 ? '' : 's'}`} pct={s.data.dbMb ? Math.min(100, s.data.dbMb * 2) : 0} />
          </div>

          <h2 style={{ fontSize: 13, color: '#9ca3af', margin: '22px 0 8px', textTransform: 'uppercase', letterSpacing: 1 }}>Services it provides itself</h2>
          <div style={{ display: 'grid', gap: 6 }}>
            {s.services.map((v) => (
              <div key={v.name} style={{ display: 'flex', justifyContent: 'space-between', background: '#0f1319', border: '1px solid #1f2937', borderRadius: 9, padding: '9px 12px' }}>
                <span style={{ fontSize: 13, color: '#e5e7eb' }}>
                  <span style={{ color: v.ok ? '#22c55e' : '#ef4444', marginRight: 8 }}>{v.ok ? '●' : '○'}</span>
                  {v.name}
                </span>
                <span style={{ fontSize: 12, color: '#6b7280' }}>{v.detail}</span>
              </div>
            ))}
          </div>

          {s.notes.length > 0 && (
            <>
              <h2 style={{ fontSize: 13, color: '#9ca3af', margin: '22px 0 8px', textTransform: 'uppercase', letterSpacing: 1 }}>Notes</h2>
              <ul style={{ margin: 0, paddingLeft: 18, color: '#f59e0b', fontSize: 12, lineHeight: 1.7 }}>
                {s.notes.map((n) => <li key={n}>{n}</li>)}
              </ul>
            </>
          )}
        </>
      )}
    </main>
  )
}
