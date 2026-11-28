'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

/**
 * v172.2 — branded not-found page. No deps, inline styles only.
 * Auto-redirects to home after 3s (cleanup-safe), with a manual link.
 */
export default function NotFound() {
  const router = useRouter()

  useEffect(() => {
    const t = setTimeout(() => router.push('/'), 3000)
    return () => clearTimeout(t)
  }, [router])

  const screen: React.CSSProperties = {
    minHeight: '100vh',
    width: '100%',
    background: '#0b0f14',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    margin: 0,
    padding: 16,
  }

  const card: React.CSSProperties = {
    background: '#111827',
    border: '1px solid #1f2937',
    borderRadius: 16,
    padding: '40px 44px',
    maxWidth: 440,
    width: '100%',
    textAlign: 'center',
    boxShadow: '0 24px 64px rgba(0,0,0,0.45)',
  }

  const title: React.CSSProperties = {
    margin: 0,
    fontSize: 34,
    fontWeight: 800,
    letterSpacing: '-0.02em',
    color: '#f9fafb',
  }

  const body: React.CSSProperties = {
    margin: '14px 0 0',
    fontSize: 15,
    lineHeight: 1.6,
    color: '#d1d5db',
  }

  const muted: React.CSSProperties = {
    margin: '10px 0 0',
    fontSize: 13,
    color: '#6b7280',
  }

  const link: React.CSSProperties = {
    display: 'inline-block',
    marginTop: 22,
    padding: '10px 20px',
    borderRadius: 10,
    background: '#1f2937',
    border: '1px solid #374151',
    color: '#93c5fd',
    fontSize: 14,
    fontWeight: 600,
    textDecoration: 'none',
  }

  return (
    <div style={screen}>
      <div style={card}>
        <h1 style={title}>Page not found — or Vortex is restarting</h1>
        <p style={body}>This page moved, or the server is waking up after maintenance. Taking you home in a few seconds…</p>
        <p style={muted}>Redirecting…</p>
        <a href="/" style={link}>Go to home</a>
      </div>
    </div>
  )
}
