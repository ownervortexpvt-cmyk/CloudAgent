'use client'

/**
 * v173 — VORTEX APP STORE (/store). Public, dark, minimal: browse every app
 * published through BOOTEX (web) plus .apk / .exe artifact entries from the
 * store registry. Open web apps in a new tab; download native artifacts
 * directly from their URL. Reachable signed-out (middleware PUBLIC_PATHS).
 */
import { useEffect, useState } from 'react'
import { ExternalLink, Download, Globe, Smartphone, Monitor, PackageOpen, Loader2 } from 'lucide-react'

interface StoreItem {
  slug: string
  name: string
  url: string
  type: 'web' | 'apk' | 'exe'
  projectId?: string
  at: string
}

const TYPE_STYLE: Record<StoreItem['type'], { cls: string; icon: typeof Globe; label: string }> = {
  web: { cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30', icon: Globe, label: 'web' },
  apk: { cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', icon: Smartphone, label: 'apk' },
  exe: { cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30', icon: Monitor, label: 'exe' },
}

export default function StorePage() {
  const [items, setItems] = useState<StoreItem[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    fetch('/api/store', { cache: 'no-store' })
      .then(async (r) => {
        const d = await r.json().catch(() => null)
        if (r.ok && d?.ok && Array.isArray(d.items)) setItems(d.items)
        else setError(d?.error || 'The store is temporarily unavailable.')
      })
      .catch(() => setError('Network error — please try again.'))
  }, [])

  return (
    <div className="min-h-screen w-full bg-[#0b0f14] text-slate-200">
      <div className="mx-auto max-w-5xl px-6 py-12">
        <header className="mb-10">
          <h1 className="text-3xl font-bold tracking-tight text-white">Vortex App Store</h1>
          <p className="mt-2 text-sm text-slate-400">
            Apps published from the Vortex CloudAgent builder — open web apps instantly, download .apk / .exe builds.
          </p>
        </header>

        {error && (
          <div className="rounded-lg border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>
        )}

        {!items && !error && (
          <div className="flex items-center gap-3 text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin" /> Loading the store…
          </div>
        )}

        {items && items.length === 0 && (
          <div className="rounded-xl border border-slate-800 bg-[#10151c] px-6 py-12 text-center">
            <PackageOpen className="mx-auto mb-4 h-10 w-10 text-slate-600" />
            <div className="font-medium text-slate-300">No apps published yet</div>
            <div className="mt-1 text-sm text-slate-500">
              Publish any project with the BOOTEX target and it appears here automatically.
            </div>
          </div>
        )}

        {items && items.length > 0 && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((it) => {
              const t = TYPE_STYLE[it.type] || TYPE_STYLE.web
              const Icon = t.icon
              return (
                <div key={`${it.slug}-${it.at}`} className="flex flex-col rounded-xl border border-slate-800 bg-[#10151c] p-5 transition hover:border-slate-600">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-white">{it.name}</div>
                      <div className="mt-0.5 truncate text-xs text-slate-500">{it.slug}</div>
                    </div>
                    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${t.cls}`}>
                      <Icon className="h-3 w-3" /> {t.label}
                    </span>
                  </div>
                  {it.at && <div className="mt-2 text-[11px] text-slate-600">{new Date(it.at).toLocaleString()}</div>}
                  <div className="mt-4 flex items-center gap-2">
                    {it.type === 'web' ? (
                      <a
                        href={it.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-sky-500"
                      >
                        <ExternalLink className="h-3.5 w-3.5" /> Open
                      </a>
                    ) : it.url ? (
                      <a
                        href={it.url}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-500"
                      >
                        <Download className="h-3.5 w-3.5" /> Download .{it.type}
                      </a>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>
        )}

        <footer className="mt-14 text-center text-xs text-slate-600">Vortex CloudAgent — published via BOOTEX / JOY SERVICE</footer>
      </div>
    </div>
  )
}
