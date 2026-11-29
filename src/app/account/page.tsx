'use client'

import { useState } from 'react'

export default function AccountPrivacyPage() {
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const erase = async () => {
    setBusy(true)
    setMsg('')
    try {
      const r = await fetch('/api/account/delete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ confirm }),
      })
      if (r.status === 401) throw new Error('Please log in first — open /login, then come back to this page.')
      const j = await r.json()
      if (!r.ok || !j.ok) throw new Error(j.error || `HTTP ${r.status}`)
      setMsg(j.message || 'Account erased.')
      setTimeout(() => (window.location.href = '/login'), 2500)
    } catch (e: any) {
      setMsg(String(e?.message || e))
    } finally {
      setBusy(false)
    }
  }

  const box = { background: '#0f1319', border: '1px solid #1f2937', borderRadius: 12, padding: 16, marginBottom: 14 } as const
  const h2 = { fontSize: 14, color: '#f3f4f6', margin: '0 0 6px' } as const
  const p = { fontSize: 12, color: '#9ca3af', margin: '0 0 12px', lineHeight: 1.7 } as const
  const btn = { border: '1px solid #374151', background: 'transparent', color: '#e5e7eb', borderRadius: 8, padding: '9px 14px', fontSize: 13, cursor: 'pointer' } as const

  return (
    <main style={{ maxWidth: 640, margin: '0 auto', padding: '32px 18px 70px', fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ fontSize: 20, color: '#f3f4f6', margin: '0 0 4px' }}>Your data</h1>
      <p style={{ ...p, marginBottom: 20 }}>
        Both actions below run immediately, without contacting support. See <a href="/legal" style={{ color: '#60a5fa' }}>/legal</a> for what is stored.
      </p>

      <div style={box}>
        <h2 style={h2}>Download my data</h2>
        <p style={p}>One JSON file with your account, projects, sessions and payment history.</p>
        <button style={btn} onClick={() => (window.location.href = '/api/account/export')}>Download my data</button>
      </div>

      <div style={{ ...box, borderColor: '#7f1d1d' }}>
        <h2 style={{ ...h2, color: '#fca5a5' }}>Delete my account</h2>
        <p style={p}>
          Projects and their files are deleted, every session is signed out and the account is anonymised. This cannot be undone.
          Type <strong style={{ color: '#f3f4f6' }}>DELETE MY ACCOUNT</strong> to enable the button.
        </p>
        <input
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          placeholder="DELETE MY ACCOUNT"
          aria-label="Type DELETE MY ACCOUNT to confirm"
          style={{ width: '100%', boxSizing: 'border-box', background: '#0b0f14', border: '1px solid #374151', borderRadius: 8, color: '#f3f4f6', padding: '10px 12px', fontSize: 13, marginBottom: 10 }}
        />
        <button
          style={{ ...btn, background: '#b91c1c', borderColor: '#b91c1c', color: '#fff', opacity: confirm.trim().toUpperCase() === 'DELETE MY ACCOUNT' && !busy ? 1 : 0.45 }}
          disabled={confirm.trim().toUpperCase() !== 'DELETE MY ACCOUNT' || busy}
          onClick={erase}
        >
          {busy ? 'Deleting…' : 'Delete my account permanently'}
        </button>
      </div>

      {msg && <p style={{ fontSize: 13, color: '#fbbf24' }}>{msg}</p>}
    </main>
  )
}
