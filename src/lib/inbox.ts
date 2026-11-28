/**
 * VORTEX INBOX — messages delivered by this server to the device that asked.
 *
 * No SMS gateway, no email provider, no SaaS: the server is the carrier.
 * A browser that talks to Vortex gets a `vortex_inbox` cookie (random 32 bytes,
 * httpOnly, 1 year). Messages are stored under `inbox_<deviceId>`, so only the
 * browser that requested the code can read it — a stranger holding the phone
 * number cannot fetch someone else's OTP.
 *
 * This is deliberately different from SMS: SMS needs a telecom route (paid,
 * external). A message here needs nothing but the server the user is already
 * connected to.
 */
import crypto from 'crypto'
import { db } from '@/lib/db'

export const INBOX_COOKIE = 'vortex_inbox'
const CAP = 100

export type MessageKind = 'otp' | 'system' | 'payment' | 'agent' | 'chat'

export interface InboxMessage {
  id: string
  kind: MessageKind
  title: string
  body: string
  code?: string
  at: number
  read: boolean
  exp?: number
}

const keyFor = (deviceId: string) => `inbox_${deviceId}`

export function isDeviceId(v: unknown): v is string {
  return typeof v === 'string' && /^[a-f0-9]{32,64}$/i.test(v)
}

export function newDeviceId(): string {
  return crypto.randomBytes(24).toString('hex')
}

export async function listMessages(deviceId: string): Promise<InboxMessage[]> {
  if (!isDeviceId(deviceId)) return []
  try {
    const row = await db.userSetting.findUnique({ where: { key: keyFor(deviceId) } })
    if (!row?.value) return []
    const rows = JSON.parse(row.value) as InboxMessage[]
    const now = Date.now()
    return rows.map(m => (m.exp && m.exp < now ? { ...m, code: undefined, body: 'This message expired.' } : m))
  } catch {
    return []
  }
}

export async function sendMessage(
  deviceId: string,
  msg: Omit<InboxMessage, 'id' | 'at' | 'read'>,
): Promise<InboxMessage | null> {
  if (!isDeviceId(deviceId)) return null
  const entry: InboxMessage = { ...msg, id: crypto.randomBytes(9).toString('hex'), at: Date.now(), read: false }
  const rows = await listMessages(deviceId)
  rows.unshift(entry)
  const value = JSON.stringify(rows.slice(0, CAP))
  await db.userSetting
    .upsert({ where: { key: keyFor(deviceId) }, update: { value }, create: { key: keyFor(deviceId), value } })
    .catch(() => {})
  return entry
}

/** Broadcast to every inbox this server knows about (admin announcements). */
export async function broadcast(msg: Omit<InboxMessage, 'id' | 'at' | 'read'>): Promise<number> {
  const rows = await db.userSetting.findMany({ where: { key: { startsWith: 'inbox_' } }, select: { key: true } })
  let sent = 0
  for (const r of rows) {
    const deviceId = r.key.slice('inbox_'.length)
    if ((await sendMessage(deviceId, msg)) !== null) sent++
  }
  return sent
}

export async function markRead(deviceId: string, id?: string): Promise<number> {
  if (!isDeviceId(deviceId)) return 0
  const rows = await listMessages(deviceId)
  let changed = 0
  const next = rows.map(m => {
    if (!m.read && (!id || m.id === id)) {
      changed++
      return { ...m, read: true }
    }
    return m
  })
  if (changed) {
    await db.userSetting
      .update({ where: { key: keyFor(deviceId) }, data: { value: JSON.stringify(next) } })
      .catch(() => {})
  }
  return changed
}

export async function unreadCount(deviceId: string): Promise<number> {
  return (await listMessages(deviceId)).filter(m => !m.read).length
}
