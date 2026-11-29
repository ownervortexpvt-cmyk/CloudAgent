'use client'

import { useEffect, useState } from 'react'

/**
 * Consent banner. Nothing optional runs before a choice is made: analytics and
 * marketing stay off until the visitor says yes, and "necessary only" is as
 * easy to click as "accept all" (GDPR Art. 7(3), DPDP §6(4)).
 */
export default function ConsentBanner() {
  const [show, setShow] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    fetch('/api/consent', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => setShow(!j?.consent))
      .catch(() => setShow(false))
  }, [])

  if (!show) return null

  const send = async (analytics: boolean, marketing: boolean) => {
    setSaving(true)
    try {
      await fetch('/api/consent', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ analytics, marketing }),
      })
      setShow(false)
    } finally {
      setSaving(false)
    }
  }

  const btn: React.CSSProperties = {
    border: '1px solid #374151', background: 'transparent', color: '#e5e7eb',
    borderRadius: 8, padding: '8px 14px', fontSize: 13, cursor: 'pointer',
  }

  return (
    <div
      role="dialog"
      aria-label="Privacy choices"
      style={{
        position: 'fixed', left: 12, right: 12, bottom: 12, zIndex: 9999,
        background: '#0f1319', border: '1px solid #1f2937', borderRadius: 12,
        padding: 14, boxShadow: '0 10px 30px rgba(0,0,0,.5)', maxWidth: 720, margin: '0 auto',
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      <p style={{ margin: '0 0 10px', fontSize: 13, color: '#d1d5db', lineHeight: 1.6 }}>
        We use necessary cookies to run your session. Analytics and marketing cookies stay <strong style={{ color: '#f3f4f6' }}>off</strong> unless you allow them.{' '}
        <a href="/legal" style={{ color: '#60a5fa' }}>Read the policy</a>.
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button style={{ ...btn, background: '#2563eb', borderColor: '#2563eb', color: '#fff' }} disabled={saving} onClick={() => send(true, true)}>
          Allow all
        </button>
        <button style={btn} disabled={saving} onClick={() => send(false, false)}>
          Necessary only
        </button>
        <button style={btn} disabled={saving} onClick={() => send(true, false)}>
          Analytics only
        </button>
      </div>
    </div>
  )
}
