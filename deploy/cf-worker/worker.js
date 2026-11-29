/**
 * Vortex permanent door.
 *
 * The phone gets a random trycloudflare URL every time the tunnel restarts.
 * This Worker sits at a fixed *.workers.dev address and forwards everything
 * to whatever URL the phone last registered — so the address you bookmark
 * never changes. Free plan, no card: Workers allow 100k requests/day.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url)

    if (url.pathname === '/__register' && request.method === 'POST') {
      if (request.headers.get('x-vortex-secret') !== env.REGISTER_SECRET) {
        return new Response('forbidden', { status: 403 })
      }
      const body = await request.json().catch(() => null)
      if (!body?.url?.startsWith('https://')) {
        return new Response('bad url', { status: 400 })
      }
      await env.VORTEX.put('target', body.url)
      return Response.json({ ok: true, target: body.url })
    }

    if (url.pathname === '/__status') {
      const target = await env.VORTEX.get('target')
      return Response.json({ ok: true, target, now: new Date().toISOString() })
    }

    const target = await env.VORTEX.get('target')
    if (!target) {
      return new Response(
        'Vortex is not registered right now — the phone has not started its tunnel yet.',
        { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } },
      )
    }

    const dest = new URL(url.pathname + url.search, target)
    dest.pathname = url.pathname
    return fetch(new Request(dest, request))
  },
}
