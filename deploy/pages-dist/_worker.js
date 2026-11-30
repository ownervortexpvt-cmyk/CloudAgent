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
// While every origin is failing, stop spending 40 s on retries and answer the
// waiting page instead. Cleared by the next successful sweep.
let deadUntil = 0;
const DEAD_COOL_MS = 20_000;


function wantsHtml(request) {
  return (request.headers.get("accept") || "").includes("text/html");
}

function unreachable(request, err, retrySeconds) {
  const isApi = new URL(request.url).pathname.startsWith("/api/");
  if (isApi || !wantsHtml(request)) {
    return new Response(
      JSON.stringify({ ok: false, error: "backend starting", detail: err ? err.message : "origin unreachable" }),
      { status: 503, headers: { "content-type": "application/json", "retry-after": "15", "cache-control": "no-store" } },
    );
  }
  const wait = retrySeconds || 20;
  return new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="${wait}">
<title>Vortex Cloud Agent — starting up</title>
<style>
  :root{color-scheme:dark}
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#08090c;color:#e9e9ee;
       font:16px/1.55 ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
  .card{max-width:520px;padding:40px 32px;text-align:center}
  .dot{width:12px;height:12px;border-radius:50%;background:#f5b942;display:inline-block;margin-right:10px;
       animation:pulse 1.4s ease-in-out infinite}
  @keyframes pulse{0%,100%{opacity:.35;transform:scale(.85)}50%{opacity:1;transform:scale(1.15)}}
  h1{font-size:26px;margin:18px 0 10px;letter-spacing:-.02em}
  h1 span{color:#f5b942}
  p{color:#9a9aa8;margin:0 0 22px}
  .bar{height:4px;border-radius:99px;background:#171922;overflow:hidden;margin:26px 0}
  .bar i{display:block;height:100%;width:35%;background:linear-gradient(90deg,#f5b942,#ffd97a);
         border-radius:99px;animation:slide 1.8s ease-in-out infinite}
  @keyframes slide{0%{transform:translateX(-100%)}100%{transform:translateX(390%)}}
  a{color:#f5b942;text-decoration:none;border-bottom:1px solid rgba(245,185,66,.35)}
  small{display:block;color:#5f6070;margin-top:26px;font-size:12.5px}
</style></head>
<body><div class="card">
  <div><span class="dot"></span><strong style="letter-spacing:.16em;font-size:12px;color:#9a9aa8">VORTEX CLOUD AGENT</strong></div>
  <h1>The server is <span>starting up</span></h1>
  <p>Your workspace is waking. This page retries by itself every ${wait} seconds — nothing is lost.</p>
  <div class="bar"><i></i></div>
  <p style="font-size:14px">Taking longer than a minute? <a href="${new URL(request.url).pathname}">Refresh now</a></p>
  <small>Hosting node is recovering. Projects, logins and data stay on the server.</small>
</div></body></html>`, {
    status: 503,
    headers: { "content-type": "text/html; charset=utf-8", "retry-after": String(wait), "cache-control": "no-store" },
  });
}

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

async function forward(request, origin, timeoutMs) {
  const url = new URL(request.url);
  const target = origin.replace(/\/$/, "") + url.pathname + url.search;

  const headers = new Headers();
  for (const [k, v] of request.headers) {
    if (!HOP_HEADERS.has(k.toLowerCase())) headers.set(k, v);
  }
  headers.set("x-forwarded-host", url.host);
  headers.set("x-forwarded-proto", "https");

  const init = {
    method: request.method,
    headers,
    redirect: "manual",
    // Without a signal an unreachable origin holds the request for ~100 s.
    signal: AbortSignal.timeout(timeoutMs || 8000),
  };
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

    if (Date.now() < deadUntil && !url.pathname.startsWith("/api/")) {
      return unreachable(request, null, 15);
    }

    // GET/HEAD can be raced across origins: first good answer wins, so a dead
    // tunnel costs one timeout instead of a serial chain. Everything else goes
    // out once, in order — a retried POST could create two projects.
    const idempotent = request.method === "GET" || request.method === "HEAD";
    if (idempotent) {
      const tasks = [];
      for (let round = 0; round < 2; round++) {
        for (const origin of list) {
          tasks.push(
            forward(request.clone(), origin, 6000).then((r) => {
              if (RETRY_STATUS.has(r.status)) throw new Error(`retry ${r.status}`);
              return r;
            }),
          );
        }
      }
      try {
        const response = await Promise.any(tasks);
        deadUntil = 0;
        return response;
      } catch (e) {
        lastError = e;
      }
    } else {
      for (const origin of list) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const response = await forward(request.clone(), origin, 8000);
            if (!RETRY_STATUS.has(response.status)) {
              deadUntil = 0;
              return response;
            }
            lastResponse = response;
          } catch (e) {
            lastError = e;
          }
        }
      }
    }

    if (lastResponse) {
      deadUntil = Date.now() + DEAD_COOL_MS;
      return lastResponse;
    }
    deadUntil = Date.now() + DEAD_COOL_MS;
    return unreachable(request, lastError);
  },
};
