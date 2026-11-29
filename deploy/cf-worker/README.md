# A permanent address for a phone-hosted Vortex

The phone's tunnel URL changes on every restart. This Worker gives you one fixed
address that never changes: `https://vortex-door.<your-subdomain>.workers.dev`.

Cost: **0**. Free Workers plan (100k requests/day). No card, email account only.

## One-time setup (5 minutes, on any browser)

```bash
npm install -g wrangler
wrangler login                     # opens the browser, email-only Cloudflare account

cd deploy/cf-worker
wrangler kv namespace create VORTEX # copy the printed id into wrangler.toml
wrangler secret put REGISTER_SECRET # type a long random string, remember it
wrangler deploy                     # prints your permanent https://vortex-door....workers.dev
```

Then on the phone, add to `.env`:

```
VORTEX_DOOR=https://vortex-door.<subdomain>.workers.dev
VORTEX_DOOR_SECRET=<the same random string>
```

From then on every `./scripts/vortex.sh tunnel` registers itself automatically,
and the door forwards to the live tunnel.

## How it behaves

- Nobody registered yet → `503` with a plain explanation, not a timeout.
- Phone offline → the Worker's fetch fails; Cloudflare returns 502 quickly.
- The app sees requests as if they came directly; cookies work (they are set for
  the workers.dev host, so keep using that one address).

## No PC? Do it entirely from the phone browser (still free, no card)

1. **dash.cloudflare.com** → sign up with just an email (no card asked).
2. **Storage & Databases → KV → Create namespace** → name it `VORTEX`. Copy its ID.
3. **Compute (Workers) → Create → Worker** → name it `vortex-door` → **Edit code** →
   paste the whole of `worker.js` → Deploy.
4. In the worker: **Settings → Variables and Secrets**
   - KV namespace binding: variable `VORTEX` → the namespace from step 2
   - Secret: `REGISTER_SECRET` → a long random string (notes app me rakhো)
5. Copy your address: `https://vortex-door.<something>.workers.dev`
6. Open `https://that-address/__status` — you should see `{"ok":true,"target":null}`.
