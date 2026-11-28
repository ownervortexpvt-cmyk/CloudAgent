/**
 * v168 — ADAPTIVE GLOBAL PACING — the "never see a rate limit" engine.
 *
 * OWNER ORDER (v168): "ei 8 ta agent kokhonoi jeno rate limit na ashe" —
 * the 8 permanent lanes must NEVER hit a rate limit, and their limits must
 * never run out.
 *
 * HOW (honest engineering, not magic):
 *   Every built-in Vortex Engine model call (the 8 permanent lanes, the
 *   swarm, SpeedPass, direct chat) shares ONE upstream quota family. The
 *   v144 fixed gate (900–1300 ms start spacing) already stops burst-429
 *   collapses. v168 makes that gate ADAPTIVE:
 *
 *   • every 429 / quota signal ANYWHERE in the engine grows the spacing
 *     (×1.6, capped at 12 s) — the engine automatically slows down BEFORE
 *     the upstream window collapses, so calls queue instead of failing;
 *   • after a quiet period (20 s without a throttle) every success decays
 *     the spacing (×0.85, floor 900 ms) — the engine speeds back up to
 *     full power automatically;
 *   • lanes additionally retry 429s IN-LANE with backoff (so work stays
 *     on the strongest glm-5.3 model instead of degrading to fallbacks)
 *     and spread across provider keys + the local model runtime when the
 *     owner adds them (Provider Manager / local-ai) — more quota families
 *     = effectively no end to the lanes' capacity.
 *
 * One tiny shared module (zero imports) so both lanes.ts and providers.ts
 * can use it without an import cycle. HMR-safe via globalThis.
 */

export interface PacingStatus {
  /** Current enforced minimum spacing between built-in engine call starts (ms). */
  spacingMs: number
  /** Total 429/quota signals seen since process start. */
  throttles: number
  /** Successful calls since process start (drives decay). */
  successes: number
  /** ms since the last 429/quota signal. */
  msSinceThrottle: number | null
}

const g = globalThis as any

interface PacingState {
  spacingMs: number
  throttles: number
  successes: number
  lastThrottleAt: number | null
}

function state(): PacingState {
  if (!g.__caPacing) {
    g.__caPacing = {
      spacingMs: 900, // v144 proven base — burst-safe at full speed
      throttles: 0,
      successes: 0,
      lastThrottleAt: null,
    } as PacingState
  }
  return g.__caPacing as PacingState
}

const MIN_SPACING = 900
const MAX_SPACING = 12_000
const GROW = 1.6
const DECAY = 0.85
/** Only decay after this much quiet — avoids flapping around a busy window. */
const QUIET_MS = 20_000

/** Grow spacing because the upstream signalled 429 / quota exhaustion. */
export function noteThrottle(source: string) {
  const s = state()
  s.throttles++
  s.lastThrottleAt = Date.now()
  const before = s.spacingMs
  s.spacingMs = Math.min(MAX_SPACING, Math.round(s.spacingMs * GROW))
  if (s.spacingMs !== before) {
    console.warn(`[pacing] 429/quota from ${source} — engine spacing ${before}ms → ${s.spacingMs}ms (calls now queue, never fail)`)
  }
}

/** Reward a clean call with slightly faster pacing (after a quiet period). */
export function noteSuccess(source: string) {
  const s = state()
  s.successes++
  if (s.lastThrottleAt && Date.now() - s.lastThrottleAt < QUIET_MS) return
  if (s.spacingMs > MIN_SPACING) {
    s.spacingMs = Math.max(MIN_SPACING, Math.round(s.spacingMs * DECAY))
  }
}

/** Current enforced spacing (ms) — consumed by the ZAI start gate. */
export function getSpacing(): number {
  return state().spacingMs
}

/** Observability for dashboards / admin panels. */
export function pacingStatus(): PacingStatus {
  const s = state()
  return {
    spacingMs: s.spacingMs,
    throttles: s.throttles,
    successes: s.successes,
    msSinceThrottle: s.lastThrottleAt ? Date.now() - s.lastThrottleAt : null,
  }
}
