/**
 * v171 — JOY SERVICE S3 STORE (owner order: "bootex server theke ekta bootex
 * add koro jekhane sorashori publish korte parbe — joy service er endpoint
 * ar bucket age thekei create kora ache, amake je api key dishe seta diye
 * toiri, shekhanei ache").
 *
 * Joy S3 = AWS-SigV4-compatible object storage (endpoint proven in v150:
 * https://nz.in.s3.joy.services, region "default"). Powers:
 *   • BOOTEX direct publish  → bucket vortex-websites, public-read objects
 *   • DB snapshots (anti-destroy) → bucket vortex-vault (private)
 *
 * Credentials resolution order (first hit wins, values never logged):
 *   1. UserSetting 'joy_storage_v1' (admin panel / save-joy-storage.js)
 *   2. .secrets/vortex-secrets.json (joyAccessKey / joySecretKey)
 *   3. env JOY_S3_ACCESS_KEY / JOY_S3_SECRET_KEY
 */
import crypto from 'crypto'
import fs from 'fs'
import { db } from './db'

export interface JoyConfig {
  accessKeyId: string
  secretAccessKey: string
  endpoint: string
  region: string
}

export const JOY_WEBSITE_BUCKET = 'vortex-websites'
export const JOY_VAULT_BUCKET = 'vortex-vault'

const CONFIG_KEY = 'joy_storage_v1'
let cfgCache: { cfg: JoyConfig | null; at: number } = { cfg: null, at: 0 }
const CFG_TTL_MS = 30_000

function fromSecretsFile(): JoyConfig | null {
  try {
    const s = JSON.parse(fs.readFileSync('/home/z/my-project/.secrets/vortex-secrets.json', 'utf8'))
    if (s.joyAccessKey && s.joySecretKey) {
      return {
        accessKeyId: String(s.joyAccessKey),
        secretAccessKey: String(s.joySecretKey),
        endpoint: String(s.joyEndpoint || 'https://nz.in.s3.joy.services'),
        region: 'default',
      }
    }
  } catch {}
  return null
}

export async function getJoyConfig(): Promise<JoyConfig | null> {
  if (cfgCache.cfg && Date.now() - cfgCache.at < CFG_TTL_MS) return cfgCache.cfg
  let cfg: JoyConfig | null = null
  try {
    const row = await db.userSetting.findUnique({ where: { key: CONFIG_KEY } })
    if (row?.value) {
      const parsed = JSON.parse(row.value)
      if (parsed?.accessKeyId && parsed?.secretAccessKey) {
        cfg = {
          accessKeyId: parsed.accessKeyId,
          secretAccessKey: parsed.secretAccessKey,
          endpoint: parsed.endpoint || 'https://nz.in.s3.joy.services',
          region: parsed.region || 'default',
        }
      }
    }
  } catch {}
  if (!cfg) cfg = fromSecretsFile()
  if (!cfg) {
    const ak = process.env.JOY_S3_ACCESS_KEY
    const sk = process.env.JOY_S3_SECRET_KEY
    if (ak && sk) {
      cfg = { accessKeyId: ak, secretAccessKey: sk, endpoint: process.env.JOY_S3_ENDPOINT || 'https://nz.in.s3.joy.services', region: 'default' }
    }
  }
  cfgCache = { cfg, at: Date.now() }
  return cfg
}

export function joyConfigured(cfg: JoyConfig | null): cfg is JoyConfig {
  return !!(cfg && cfg.accessKeyId && cfg.secretAccessKey)
}

/* ── SigV4 (region "default", service s3, UNSIGNED-PAYLOAD streaming) ── */

function hmac(key: crypto.BinaryLike | Buffer, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest()
}

function sigv4Headers(method: string, url: URL, body: Buffer | null, cfg: JoyConfig, extra: Record<string, string> = {}): Record<string, string> {
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '')
  const dateStamp = amzDate.slice(0, 8)
  const payloadHash = body ? crypto.createHash('sha256').update(body).digest('hex') : 'UNSIGNED-PAYLOAD'
  const headers: Record<string, string> = {
    host: url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    ...extra,
  }
  const sorted = Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim()] as const).sort(([a], [b]) => (a < b ? -1 : 1))
  const canonicalHeaders = sorted.map(([k, v]) => `${k}:${v}\n`).join('')
  const signedHeaders = sorted.map(([k]) => k).join(';')
  const canonicalRequest = [method, url.pathname, url.search.replace(/^\?/, ''), canonicalHeaders, signedHeaders, payloadHash].join('\n')
  const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, crypto.createHash('sha256').update(canonicalRequest).digest('hex')].join('\n')
  const kDate = hmac(`AWS4${cfg.secretAccessKey}`, dateStamp)
  const kRegion = hmac(kDate, cfg.region)
  const kService = hmac(kRegion, 's3')
  const kSigning = hmac(kService, 'aws4_request')
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex')
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
  return headers
}

function urlFor(cfg: JoyConfig, bucket: string, key: string, query = ''): URL {
  const base = cfg.endpoint.replace(/\/+$/, '')
  return new URL(`${base}/${bucket}/${encodeURI(key)}${query}`)
}

/* ── public ops ─────────────────────────────────────────────────────────── */

export interface JoyPutResult {
  ok: boolean
  status: number
  url: string
  vhostUrl: string
  error?: string
}

/** PUT an object. `publicRead` sets x-amz-acl: public-read (Bootex sites). */
export async function joyPut(bucket: string, key: string, body: Buffer, mime = 'application/octet-stream', publicRead = false): Promise<JoyPutResult> {
  const cfg = await getJoyConfig()
  if (!joyConfigured(cfg)) return { ok: false, status: 0, url: '', vhostUrl: '', error: 'joy storage not configured' }
  const url = urlFor(cfg, bucket, key)
  const extra: Record<string, string> = { 'content-type': mime }
  if (publicRead) extra['x-amz-acl'] = 'public-read'
  if (body.length) extra['content-length'] = String(body.length)
  const headers = sigv4Headers('PUT', url, body, cfg, extra)
  try {
    const res = await fetch(url, { method: 'PUT', headers, body: body as unknown as BodyInit })
    const vhost = vhostUrl(cfg, bucket, key)
    if (res.status >= 300) {
      const text = await res.text().catch(() => '')
      return { ok: false, status: res.status, url: url.toString(), vhostUrl: vhost, error: text.slice(0, 200) }
    }
    return { ok: true, status: res.status, url: url.toString(), vhostUrl: vhost }
  } catch (e: any) {
    return { ok: false, status: 0, url: url.toString(), vhostUrl: vhostUrl(cfg, bucket, key), error: String(e?.message || e) }
  }
}

function vhostUrl(cfg: JoyConfig, bucket: string, key: string): string {
  try {
    const host = new URL(cfg.endpoint).host // nz.in.s3.joy.services
    const sub = host.replace('.s3.joy.services', '')
    return `https://${bucket}.${sub}.s3.joy.services/${key}`
  } catch {
    return ''
  }
}

export async function joyGet(bucket: string, key: string): Promise<Buffer | null> {
  const cfg = await getJoyConfig()
  if (!joyConfigured(cfg)) return null
  const url = urlFor(cfg, bucket, key)
  const headers = sigv4Headers('GET', url, null, cfg)
  try {
    const res = await fetch(url, { method: 'GET', headers })
    if (res.status >= 300) return null
    return Buffer.from(await res.arrayBuffer())
  } catch {
    return null
  }
}

export async function joyList(bucket: string, prefix = ''): Promise<Array<{ key: string; size: number; lastModified: string }>> {
  const cfg = await getJoyConfig()
  if (!joyConfigured(cfg)) return []
  const q = `?list-type=2&prefix=${encodeURIComponent(prefix)}`
  const url = new URL(`${cfg.endpoint.replace(/\/+$/, '')}/${bucket}${q}`)
  const headers = sigv4Headers('GET', url, null, cfg)
  try {
    const res = await fetch(url, { method: 'GET', headers })
    if (res.status >= 300) return []
    const xml = await res.text()
    const items: Array<{ key: string; size: number; lastModified: string }> = []
    const re = /<Contents>([\s\S]*?)<\/Contents>/g
    let m: RegExpExecArray | null
    while ((m = re.exec(xml))) {
      const block = m[1]
      const key = /<Key>([\s\S]*?)<\/Key>/.exec(block)?.[1] || ''
      const size = Number(/<Size>([\s\S]*?)<\/Size>/.exec(block)?.[1] || 0)
      const lm = /<LastModified>([\s\S]*?)<\/LastModified>/.exec(block)?.[1] || ''
      if (key) items.push({ key, size, lastModified: lm })
    }
    return items
  } catch {
    return []
  }
}

/** Anonymous reachability check for a published object. */
export async function joyPublicCheck(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(8000) })
    return res.ok
  } catch {
    return false
  }
}
