/**
 * v171 — PREVIEW ROOT GUARD: the bare `/preview` path (no port) used to fall
 * through to Next's 404 page — the exact "Server returned a non-JSON
 * response (HTTP 404, text/html)" report on the phone. Now it answers with
 * a friendly, self-explaining response (JSON for API callers, a small HTML
 * card for navigations) and never a raw 404 page.
 */
import { NextRequest } from 'next/server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

async function handler(req: NextRequest) {
  const wantsHtml = (req.headers.get('accept') || '').includes('text/html')
  const msg = 'Preview needs a port — open the app from the builder (Preview tab) and it will mount at /preview/<port>/.'
  if (wantsHtml) {
    return new Response(
      `<!doctype html><title>Preview</title><body style="font-family:system-ui;background:#0b0e14;color:#e5e7eb;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0"><div style="max-width:420px;text-align:center;line-height:1.6"><div style="font-size:34px">👁️</div><h1 style="font-size:17px;color:#f59e0b;margin:8px 0">Preview is ready — pick an app</h1><p style="color:#9ca3af;font-size:14px;margin:0">${msg}</p></div></body>`,
      { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } },
    )
  }
  return Response.json({ ok: false, message: msg, hint: 'use /preview/<port>/' }, { status: 200 })
}

export const GET = handler
export const POST = handler
export const PUT = handler
export const PATCH = handler
export const DELETE = handler
export const HEAD = handler
export const OPTIONS = handler
