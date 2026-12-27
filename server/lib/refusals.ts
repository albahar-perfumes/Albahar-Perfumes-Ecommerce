import { getDb } from '../db/index.js'
import { matchesRevision, record } from './orderState.js'

export function phoneDigits(value: unknown) {
  return String(value ?? '').replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) & 15)).replace(/\D/g, '')
}

export function deliveryPhone(value: unknown) {
  const digits = phoneDigits(value).replace(/^00/, '')
  return digits.length === 8 ? `+965${digits}` : digits ? `+${digits}` : ''
}

export function validPhone(phone: string | undefined) {
  return /^\+[1-9]\d{7,14}$/.test(phone ?? '')
}

export const orderPhone = `COALESCE(o.booking_phone, CASE WHEN json_valid(o.shipping_address)
  THEN nullif(json_extract(o.shipping_address, '$.phone'),'') END,
  CASE WHEN o.status <> 'delivery_failed' THEN u.phone END)`

export function blockedPhones(phones: string[]) {
  if (!phones.length) return new Set<string>()
  const rows = getDb().prepare(`SELECT phone FROM delivery_refusals WHERE cleared=0
    AND phone IN (${phones.map(() => '?').join(',')}) GROUP BY phone HAVING count(*) >= 2`).pluck().all(...phones)
  return new Set(rows)
}

export function updateRefusals(id: number, staffId: number, action: 'refuse' | 'clear', revision?: string, shownPhone?: unknown) {
  const db = getDb()
  return db.transaction(() => {
    if (revision !== undefined && !matchesRevision(id, revision)) return 'STALE_ORDER'
    const order = db.prepare(`SELECT o.status, ${orderPhone} AS phone FROM orders o JOIN users u ON u.id=o.user_id
      WHERE o.id=?`).get(id) as { status: string; phone: string | null } | undefined
    if (!order) return false
    const phone = deliveryPhone(order.phone)
    if (!validPhone(phone)) return false
    // Customers can change their number, which leaves no event on the order.
    if (shownPhone !== undefined && deliveryPhone(shownPhone) !== phone) return 'STALE_ORDER'
    if (action === 'clear') {
      if (!blockedPhones([phone]).has(phone)) return false
      db.prepare('UPDATE delivery_refusals SET cleared=1 WHERE phone=? AND cleared=0').run(phone)
      record(id, 'payment', null, 'cash_restored', { staffId })
    } else {
      if (order.status !== 'delivery_failed') return false
      // A new courier attempt can fail again on the same order. Clearing a block
      // must never let staff count an old attempt twice.
      const inserted = db.prepare(`INSERT INTO delivery_refusals(order_id, failure_id, phone)
        SELECT ?, coalesce(max(id),0), ? FROM order_history WHERE order_id=? AND field='fulfilment'
        AND new_value='delivery_failed' ON CONFLICT DO NOTHING`).run(id, phone, id)
      if (!inserted.changes) return false
      record(id, 'fulfilment', null, 'refused', { staffId })
    }
    return true
  }).immediate()
}
