import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { getDb } from '../db/index.js'
import { deliveryPhone, orderPhone } from './refusals.js'

const lifetime = 30 * 86400
const devKey = randomBytes(32)
const now = () => Math.floor(Date.now() / 1000)

function signature(id: number, payload: string) {
  return createHmac('sha256', process.env.TOKEN_SECRET || devKey).update(`invoice:${id}:${payload}`).digest('base64url')
}

function invoiceOrder(id: number) {
  if (!Number.isSafeInteger(id) || id < 1) return
  return getDb().prepare(`SELECT o.guest_locale, u.email, ${orderPhone} AS phone, coalesce(o.guest_locale,u.locale,'en') AS locale,
    unixepoch(coalesce((SELECT created_at FROM order_history WHERE order_id=o.id AND field='fulfilment'
      AND new_value='delivered' AND note IS NOT 'migration' ORDER BY id DESC LIMIT 1),o.created_at)) + ${lifetime} AS deadline
    FROM orders o LEFT JOIN users u ON u.id=o.user_id WHERE o.id=?`).get(id) as
    { guest_locale: string | null; email: string | null; phone: string | null; locale: 'ar' | 'en'; deadline: number } | undefined
}

export function confirmationLink(id: number, lang: unknown) {
  const order = invoiceOrder(id)
  if (!order?.guest_locale || now() >= order.deadline) return
  const locale = lang === 'en' || lang === 'ar' ? lang : order.locale
  return { url: signedUrl(id, locale, order.deadline) }
}

export function staffInvoiceLink(id: number) {
  const order = invoiceOrder(id)
  if (!order) return
  const expires = order.deadline > now() ? order.deadline : now() + lifetime
  const subject = order.locale === 'ar' ? `فاتورة البحر للعطور ALB-${id}` : `Al Bahar Perfumes invoice ALB-${id}`
  return { url: signedUrl(id, order.locale, expires), subject, email: order.email, locale: order.locale,
    phone: deliveryPhone(order.phone).slice(1) }
}

function signedUrl(id: number, locale: string, expires: number) {
  const payload = `${expires}.${randomBytes(12).toString('hex')}`
  const url = new URL(`/api/orders/${id}/guest-invoice`, process.env.SERVER_URL || 'http://localhost:3001')
  url.searchParams.set('lang', locale)
  url.searchParams.set('token', `${payload}.${signature(id, payload)}`)
  return url.href
}

export function validInvoiceLink(id: number, token: unknown) {
  if (typeof token !== 'string') return false
  const match = /^(\d+\.[0-9a-f]{24})\.([a-zA-Z0-9_-]{43})$/.exec(token)
  if (!match || !timingSafeEqual(Buffer.from(match[2]), Buffer.from(signature(id, match[1])))) return false
  const order = invoiceOrder(id)
  // A link issued before delivery follows the actual delivery date, even after a return.
  return !!order && now() < Math.max(Number.parseInt(match[1]), order.deadline)
}
