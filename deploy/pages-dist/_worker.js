/**
 * VORTEX CLOUD AGENT — Cloudflare Pages `_worker.js` (Advanced Mode)
 *
 * vortex-cloud-agent-dti.pages.dev  →  the running Vortex backend
 *
 * The backend is a full-stack Next.js server (Prisma + SQLite + auth + admin),
 * so this catch-all Worker forwards every request — all methods, headers,
 * cookies and bodies — to it. The origin is the Altare tunnel, whose address
 * can change when the sandbox restarts, so the address lives in KV (key "url")
 * and the sandbox writes it on every boot. A short in-memory cache keeps the
 * KV read off the hot path.
 *
 * The tunnel sometimes drops a connection (502/504 with no body), so each
 * origin is tried twice before moving to the next candidate.
 */

const KV_KEY = "url";
const KV_TTL_MS = 30_000;
const DEFAULT_BACKENDS = [
  "https://t-jsrzhycp.go.altare.global",
  "https://t-byrjpwwm.go.altare.global",
];
const RETRY_STATUS = new Set([502, 503, 504, 522, 523, 524]);

// Hop-by-hop headers must never be forwarded.
const HOP_HEADERS = new Set([
  "host", "connection", "keep-alive", "transfer-encoding", "upgrade",
  "proxy-authenticate", "proxy-authorization", "te", "trailer",
  "cf-connecting-ip", "cf-ipcountry", "cf-ray", "cf-visitor",
  "cf-worker", "cdn-loop", "x-real-ip", "x-forwarded-host",
  "x-forwarded-proto",
]);

let cache = { origin: null, at: 0 };

async function originFrom(env) {
  if (cache.origin && Date.now() - cache.at < KV_TTL_MS) return cache.origin;
  let origin = null;
  try {
    if (env && env.BACKEND && typeof env.BACKEND.get === "function") {
      origin = await env.BACKEND.get(KV_KEY);
    }
  } catch {}
  if (!origin || !/^https?:\/\//.test(origin)) origin = null;
  cache = { origin, at: Date.now() };
  return origin;
}

function candidates(primary) {
  // KV holds a comma-separated list: every tunnel that answered at boot.
  const fromKv = String(primary || "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  return [...new Set([...fromKv, ...DEFAULT_BACKENDS])];
}

async function forward(request, origin) {
  const url = new URL(request.url);
  const target = origin.replace(/\/$/, "") + url.pathname + url.search;

  const headers = new Headers();
  for (const [k, v] of request.headers) {
    if (!HOP_HEADERS.has(k.toLowerCase())) headers.set(k, v);
  }
  headers.set("x-forwarded-host", url.host);
  headers.set("x-forwarded-proto", "https");

  const init = { method: request.method, headers, redirect: "manual" };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = await request.arrayBuffer();
  }
  return fetch(target, init);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/__door") {
      const primary = await originFrom(env);
      const list = candidates(primary);
      const checks = [];
      for (const origin of list) {
        let status = 0;
        try {
          const r = await fetch(origin.replace(/\/$/, "") + "/api/version", {
            signal: AbortSignal.timeout(8000),
          });
          status = r.status;
        } catch (e) {
          status = -1;
        }
        checks.push({ origin, status });
      }
      const healthy = checks.filter((c) => c.status === 200);
      return Response.json({
        ok: healthy.length > 0,
        origin: healthy[0]?.origin || list[0],
        candidates: list,
        checks,
        at: new Date().toISOString(),
      });
    }

    const primary = await originFrom(env);
    const list = candidates(primary);
    let lastResponse = null;
    let lastError = null;

    for (const origin of list) {
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          const response = await forward(request.clone(), origin);
          if (!RETRY_STATUS.has(response.status)) return response;
          lastResponse = response;
        } catch (e) {
          lastError = e;
        }
        // The tunnel blips last a moment, so give it one before trying again.
        await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
      }
    }

    if (lastResponse) return lastResponse;
    return new Response(
      `Vortex backend unreachable${lastError ? `: ${lastError.message}` : ""}`,
      { status: 502, headers: { "content-type": "text/plain; charset=utf-8" } },
    );
  },
};
