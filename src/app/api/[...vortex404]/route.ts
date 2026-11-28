import { NextResponse } from 'next/server'

/**
 * v177 — API CATCH-ALL 404 GUARD (the HTML-404 class-kill).
 *
 * WHY THIS EXISTS: the owner kept hitting
 *   "Server returned a non-JSON response (HTTP 404, text/html).
 *    404: This page could not be found."
 * Root cause: when the frontend calls an /api/* path that does not exist in
 * the running build (route lost during a bad deploy, renamed route, version
 * skew between edge worker and backend, or a simple typo), Next.js falls
 * through to its HTML not-found page. `readApi()` in src/lib/http.ts then
 * chokes on HTML and users see the cryptic message above.
 *
 * FIX: this catch-all route fires for EVERY /api/* path that no other route
 * matched, in every HTTP method, and ALWAYS answers machine-readable JSON.
 * Specific routes still win over the catch-all (Next.js route precedence),
 * so this can never shadow a real endpoint — it only catches the holes.
 *
 * Contract (matches readApi expectations):
 *   status 404 · content-type application/json · body { ok:false, error }
 */

function json404(path: string, method: string) {
  return NextResponse.json(
    {
      ok: false,
      error: `API endpoint not found: ${method} ${path}`,
      hint:
        'The backend answered JSON instead of an HTML 404 page — this is the v177 API catch-all guard. ' +
        'If you expected this endpoint to exist, the running build may be older than the frontend.',
      endpoints: '/api/version (public) · /api/health · /api/auth/me · /api/projects',
    },
    {
      status: 404,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'x-vortex-api-guard': 'v177',
      },
    },
  )
}

export async function GET(req: Request) {
  return json404(new URL(req.url).pathname, 'GET')
}
export async function POST(req: Request) {
  return json404(new URL(req.url).pathname, 'POST')
}
export async function PUT(req: Request) {
  return json404(new URL(req.url).pathname, 'PUT')
}
export async function PATCH(req: Request) {
  return json404(new URL(req.url).pathname, 'PATCH')
}
export async function DELETE(req: Request) {
  return json404(new URL(req.url).pathname, 'DELETE')
}
export async function HEAD(req: Request) {
  return json404(new URL(req.url).pathname, 'HEAD')
}
export async function OPTIONS(req: Request) {
  return json404(new URL(req.url).pathname, 'OPTIONS')
}
