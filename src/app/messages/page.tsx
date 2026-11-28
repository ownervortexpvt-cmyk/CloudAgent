'use client'

/**
 * Vortex Messages — the server's own delivery channel.
 * Anything this server wants to tell this device (OTP codes, agent events,
 * payment updates) lands here. No SMS gateway, no email provider.
 */
import { useCallback, useEffect, useState } from 'react'

interface Msg {
  id: string
  kind: string
  title: string
  body: string
  code?: string
  at: number
  read: boolean
}

const ago = (t: number) => {
  const s = Math.round((Date.now() - t) / 1000)
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return `${Math.round(s / 86400)}d ago`
}

export default function MessagesPage() {
  const [messages, setMessages] = useState<Msg[]>([])
  const [unread, setUnread] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/messages', { cache: 'no-store' })
      const data = await res.json()
      if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`)
      setMessages(data.messages || [])
      setUnread(data.unread || 0)
      setError('')
    } catch (e: any) {
      setError(String(e?.message || e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
    const t = setInterval(load, 5000)
    return () => clearInterval(t)
  }, [load])

  const markAll = async () => {
    await fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'read' }),
    })
    load()
  }

  return (
    <main style={{ maxWidth: 640, margin: '0 auto', padding: '28px 18px 60px', fontFamily: 'system-ui, sans-serif' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 20, margin: 0, color: '#f3f4f6' }}>Vortex Messages</h1>
          <p style={{ margin: '4px 0 0', fontSize: 12, color: '#9ca3af' }}>
            Delivered by your own server — no SMS gateway needed.
          </p>
        </div>
        {unread > 0 && (
          <button
            onClick={markAll}
            style={{ background: '#1f2937', color: '#e5e7eb', border: '1px solid #374151', borderRadius: 8, padding: '8px 12px', fontSize: 12, cursor: 'pointer' }}
          >
            Mark all read ({unread})
          </button>
        )}
      </div>

      {loading && <p style={{ color: '#9ca3af', fontSize: 13, marginTop: 24 }}>Loading…</p>}
      {error && <p style={{ color: '#f87171', fontSize: 13, marginTop: 24 }}>{error}</p>}
      {!loading && !error && messages.length === 0 && (
        <p style={{ color: '#6b7280', fontSize: 13, marginTop: 24 }}>
          Nothing here yet. Request a code and it will appear in this list within seconds.
        </p>
      )}

      <div style={{ display: 'grid', gap: 10, marginTop: 20 }}>
        {messages.map((m) => (
          <article
            key={m.id}
            style={{
              background: m.read ? '#0f1319' : '#131a24',
              border: `1px solid ${m.read ? '#1f2937' : '#2563eb55'}`,
              borderRadius: 12,
              padding: 14,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
              <strong style={{ fontSize: 14, color: '#f3f4f6' }}>{m.title}</strong>
              <span style={{ fontSize: 11, color: '#6b7280', whiteSpace: 'nowrap' }}>{ago(m.at)}</span>
            </div>
            <p style={{ margin: '6px 0 0', fontSize: 13, color: '#9ca3af', lineHeight: 1.5 }}>{m.body}</p>
            {m.code && (
              <div
                onClick={() => navigator.clipboard?.writeText(m.code || '')}
                title="Tap to copy"
                style={{ marginTop: 10, display: 'inline-block', background: '#0b0e14', border: '1px dashed #374151', borderRadius: 8, padding: '8px 14px', fontFamily: 'monospace', fontSize: 20, letterSpacing: 6, color: '#fbbf24', cursor: 'pointer' }}
              >
                {m.code}
              </div>
            )}
          </article>
        ))}
      </div>
    </main>
  )
}
