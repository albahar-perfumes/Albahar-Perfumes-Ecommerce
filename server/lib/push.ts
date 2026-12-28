import { createECDH } from 'node:crypto'
import { sendNotification, WebPushError } from 'web-push'
import { getDb } from '../db/index.js'

type Kind = 'confirmed' | 'delivery_failed' | 'wallet_low'
type PushEvent = { id: number; kind: Kind; order_id: number | null }
type Device = { id: number; endpoint: string; p256dh: string; auth: string; locale: 'ar' | 'en' }

// A phone that was off overnight still gets the alert in the morning.
const TTL_SECONDS = 24 * 60 * 60

function vapidKeys() {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, SERVER_URL } = process.env
  if (!publicKey || !privateKey) return null
  try {
    const pair = createECDH('prime256v1')
    pair.setPrivateKey(Buffer.from(privateKey, 'base64url'))
    if (pair.getPublicKey('base64url') !== publicKey) return null
  } catch { return null }
  // Push services accept only an https or mailto contact, so a local http address cannot be used.
  return { publicKey, privateKey, subject: SERVER_URL?.startsWith('https://') ? SERVER_URL : 'https://albaharperfumes.com' }
}

/** The key that browsers need to subscribe, or null when the server cannot send notifications. */
export function pushKey() {
  return vapidKeys()?.publicKey ?? null
}

/** Call once the database is ready. Also sends what the last stop left behind. */
export function startPush() {
  if (pushKey()) return void setImmediate(() => { void sendQueued() })
  console.warn(process.env.VAPID_PUBLIC_KEY || process.env.VAPID_PRIVATE_KEY
    ? '⚠️  VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are not a valid pair. Staff notifications are off.'
    : '⚠️  VAPID_PUBLIC_KEY/PRIVATE_KEY not set. Staff notifications are off.')
}

// The server posts to this address, so accept only the push services of the browsers.
const PUSH_HOSTS = ['push.services.mozilla.com', 'notify.windows.com', 'push.apple.com']

export function isPushEndpoint(value: string) {
  if (!URL.canParse(value)) return false
  const { protocol, hostname, port, username, password } = new URL(value)
  return protocol === 'https:' && !port && !username && !password && (hostname === 'fcm.googleapis.com' || PUSH_HOSTS.some(host => hostname === host || hostname.endsWith(`.${host}`)))
}

/**
 * Saves the event with the change that caused it, so a change that is rolled back sends nothing. Sending starts after
 * the current transaction and never delays or fails it. An event with a key is saved only once.
 */
function queue(kind: Kind, orderId: number | null, key: string | null) {
  if (!pushKey()) return
  try {
    getDb().prepare('INSERT OR IGNORE INTO push_events (kind, order_id, event_key) VALUES (?, ?, ?)').run(kind, orderId, key)
    setImmediate(() => { void sendQueued() })
  } catch (error) {
    console.warn('Staff notification not saved', { kind, reason: error instanceof Error ? error.message : 'Unknown error' })
  }
}

export function pushOrderStatus(orderId: number, status: 'confirmed' | 'delivery_failed') {
  queue(status, orderId, null)
}

export function pushWalletLow(webhookId: string) {
  queue('wallet_low', null, `wallet:${webhookId}`)
}

function message({ id, kind, order_id: order }: PushEvent, locale: Device['locale']) {
  const t = (ar: string, en: string) => locale === 'ar' ? ar : en
  const [title, body] = {
    confirmed: [t('تم تأكيد الطلب', 'Order confirmed'), t(`الطلب رقم ${order}`, `Order ${order}`)],
    delivery_failed: [t('تعذّر التوصيل', 'Delivery failed'), t(`الطلب رقم ${order}`, `Order ${order}`)],
    wallet_low: [t('رصيد محفظة أرمادا منخفض', 'Low Armada wallet balance'), t('اشحن المحفظة.', 'Top up the wallet.')],
  }[kind]
  return JSON.stringify({ title, body, locale, tag: `alert-${id}`, url: order ? `/admin/orders?order=${order}` : '/admin?alert=wallet' })
}

async function sendQueued() {
  try {
    const db = getDb()
    db.prepare("DELETE FROM push_events WHERE created_at < datetime('now', '-30 days')").run()
    // Claiming before sending means that no event is sent twice. One left by a stopped server is soon out of date.
    const events = db.prepare(`UPDATE push_events SET claimed = 1
      WHERE claimed = 0 AND created_at > datetime('now', '-1 hour') RETURNING id, kind, order_id`).all() as PushEvent[]
    if (!events.length) return
    const devices = db.prepare(`SELECT s.id, s.endpoint, s.p256dh, s.auth, s.locale FROM push_subscriptions s JOIN users u ON u.id = s.user_id
      WHERE u.disabled = 0 AND (u.role = 'owner' OR (u.role = 'staff' AND EXISTS (
        SELECT 1 FROM staff_permissions p WHERE p.user_id = u.id AND p.permission = 'view_orders')))`).all() as Device[]
    await Promise.all(events.flatMap(event => devices.map(device => send(event, device))))
  } catch (error) {
    console.warn('Staff notifications failed', { reason: error instanceof Error ? error.message : 'Unknown error' })
  }
}

async function send(event: PushEvent, { id, endpoint, p256dh, auth, locale }: Device) {
  try {
    await sendNotification({ endpoint, keys: { p256dh, auth } }, message(event, locale),
      { vapidDetails: vapidKeys()!, TTL: TTL_SECONDS, urgency: 'high', timeout: 10_000 })
  } catch (error) {
    const status = error instanceof WebPushError ? error.statusCode : undefined
    // The device may have subscribed again while this was on its way.
    if (status === 404 || status === 410) getDb().prepare('DELETE FROM push_subscriptions WHERE id = ? AND p256dh = ? AND auth = ?').run(id, p256dh, auth)
    // Anyone who has the endpoint can address the device, so leave it out of the log.
    else console.warn('Staff notification not sent', { event: event.id, status, reason: error instanceof Error ? error.message : 'Unknown error' })
  }
}
