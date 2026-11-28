/**
 * v171 — RAM-FIRST CACHE (owner order: "ram processing power ta use hobe,
 * response gati 5ms"). The platform's hottest reads (intent analysis,
 * lane status, prompts, project metadata, admin channel tail) are served
 * straight from process RAM — no SQLite round-trip, no provider call.
 *
 * Design:
 *   • LRU map capped at MAX_ENTRIES (protects RAM on the 16GB box)
 *   • per-key TTL
 *   • hit/miss counters + rolling p50/p95 hit latency (honest 5ms proof
 *     surfaced by /api/lanes and the admin channel)
 *   • every getter is throw-safe: a failing loader returns null, never
 *     crashes the request path.
 */

const MAX_ENTRIES = 600

interface Entry {
  value: unknown
  expiresAt: number
  lastHit: number
}

interface CacheStats {
  hits: number
  misses: number
  hitLatencyUsP50: number
  hitLatencyUsP95: number
  entries: number
}

const g = globalThis as unknown as {
  __caRamCache?: Map<string, Entry>
  __caRamStats?: { hits: number; misses: number; lat: number[] }
}

function store(): Map<string, Entry> {
  if (!g.__caRamCache) g.__caRamCache = new Map()
  return g.__caRamCache
}

function stats() {
  if (!g.__caRamStats) g.__caRamStats = { hits: 0, misses: 0, lat: [] }
  return g.__caRamStats
}

function touchLatency(us: number) {
  const s = stats()
  s.lat.push(us)
  if (s.lat.length > 500) s.lat.splice(0, s.lat.length - 500)
}

function percentile(arr: number[], p: number): number {
  if (!arr.length) return 0
  const sorted = [...arr].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]
}

/** Get a cached value (or null). O(1). */
export function ramGet<T = unknown>(key: string): T | null {
  const t0 = process.hrtime.bigint()
  const m = store()
  const e = m.get(key)
  if (!e) { stats().misses++; return null }
  if (e.expiresAt < Date.now()) { m.delete(key); stats().misses++; return null }
  e.lastHit = Date.now()
  // LRU: re-insert so Map iteration order = most-recent-first
  m.delete(key)
  m.set(key, e)
  stats().hits++
  touchLatency(Number(process.hrtime.bigint() - t0) / 1000)
  return e.value as T
}

/** Set a cached value with TTL. Evicts the least-recently-used over cap. */
export function ramSet(key: string, value: unknown, ttlMs = 60_000): void {
  const m = store()
  m.set(key, { value, expiresAt: Date.now() + ttlMs, lastHit: Date.now() })
  if (m.size > MAX_ENTRIES) {
    // evict oldest-by-lastHit (the map is NOT fully ordered after sets, so
    // scan — 600 entries, microseconds)
    let oldestKey = ''
    let oldest = Infinity
    for (const [k, v] of m) {
      if (v.lastHit < oldest) { oldest = v.lastHit; oldestKey = k }
    }
    if (oldestKey) m.delete(oldestKey)
  }
}

/**
 * Read-through: RAM hit → sub-ms return; miss → run `loader`, cache, return.
 * The loader may return null (cached as a short negative entry to stop
 * stampedes).
 */
export async function ramGetOr<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T | null>,
  negativeTtlMs = 3_000,
): Promise<T | null> {
  const hit = ramGet<T & { __neg?: boolean }>(key)
  if (hit !== null) return hit
  let value: T | null = null
  try { value = await loader() } catch { value = null }
  if (value === null || value === undefined) {
    ramSet(key, { __neg: true } as unknown, negativeTtlMs)
    return null
  }
  ramSet(key, value, ttlMs)
  return value
}

/** Drop one key (after a write that invalidates it). */
export function ramDel(key: string): void {
  store().delete(key)
}

export function ramStats(): CacheStats {
  const s = stats()
  return {
    hits: s.hits,
    misses: s.misses,
    hitLatencyUsP50: Math.round(percentile(s.lat, 50)),
    hitLatencyUsP95: Math.round(percentile(s.lat, 95)),
    entries: store().size,
  }
}
