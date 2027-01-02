import { getDb } from '../db/index.js'
import { courierTag } from './destinations.js'

const moves = {
  placed: ['confirmed', 'cancelled'],
  confirmed: ['packed', 'cancelled'],
  packed: ['dispatched', 'delivery_failed', 'cancelled'],
  dispatched: ['delivered', 'delivery_failed'],
  delivery_failed: ['confirmed', 'cancelled'],
  delivered: ['returned'],
  cancelled: [],
  returned: [],
} as const

type Fulfilment = keyof typeof moves
type Payment = 'pending' | 'paid' | 'refunded'
type Actor = 'armada' | 'pack_n_move' | 'gateway' | 'customer' | 'system' | { staffId: number }
type State = { status: Fulfilment; payment_status: Payment }

export function isValidTransition(current: string, next: string): boolean {
  return Object.hasOwn(moves, current) && moves[current as Fulfilment].some(status => status === next)
}

export function isFulfilment(value: unknown): value is Fulfilment {
  return typeof value === 'string' && Object.hasOwn(moves, value)
}

export function record(id: number, field: 'payment' | 'fulfilment' | 'settlement' | 'invoice', old: string | null, next: string, actor: Actor, note?: string) {
  const staff = typeof actor === 'object'
  return getDb().prepare(`INSERT INTO order_history (order_id, field, old_value, new_value, actor, staff_id, note)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, field, old, next, staff ? 'staff' : actor, staff ? actor.staffId : null, note ?? null).lastInsertRowid
}

// Called inside the stock and order creation transaction.
export function startOrder(id: number, staffId: number | undefined, method: 'online' | 'cash_on_delivery') {
  const actor = staffId ? { staffId } : 'customer'
  const initial = staffId || method === 'cash_on_delivery' ? 'confirmed' : 'placed'
  getDb().prepare('UPDATE orders SET status = ?, payment_method = ? WHERE id = ?').run(initial, method, id)
  record(id, 'fulfilment', null, initial, actor)
  record(id, 'payment', null, 'pending', actor)
  if (method === 'cash_on_delivery') record(id, 'settlement', null, 'pending', 'system')
}

export function changeOrder(id: number, change: Partial<State>, actor: Actor, note?: string) {
  const db = getDb()
  return db.transaction(() => {
    const old = db.prepare('SELECT status, payment_status FROM orders WHERE id = ?').get(id) as State
    const { status, payment_status: payment } = change
    if (payment && payment !== old.payment_status) {
      if (!(old.payment_status === 'pending' && payment === 'paid') && !(old.payment_status === 'paid' && payment === 'refunded')) {
        throw new Error('Invalid payment transition')
      }
      db.prepare('UPDATE orders SET payment_status = ? WHERE id = ?').run(payment, id)
      record(id, 'payment', old.payment_status, payment, actor, note)
    }
    if (status && status !== old.status) {
      if (!isValidTransition(old.status, status)) throw new Error('Invalid fulfilment transition')
      db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, id)
      if (status === 'cancelled') {
        // Older checkouts counted the coupon before redemptions existed. A voided row already released its use.
        const couponId = db.prepare(`UPDATE redemptions SET voided_at=datetime('now')
          WHERE order_id=? AND voided_at IS NULL RETURNING coupon_id`).pluck().get(id)
          ?? db.prepare(`SELECT coupon_id FROM orders WHERE id=?
            AND NOT EXISTS (SELECT 1 FROM redemptions WHERE order_id=orders.id)`).pluck().get(id)
        if (couponId) db.prepare('UPDATE coupons SET used_count=max(0,used_count-1) WHERE id=?').run(couponId)
      }
      return record(id, 'fulfilment', old.status, status, actor, note)
    }
  })()
}

/** Armada still owes the cash it collected even after a return or refund. */
export const OWED_SQL = "o.settlement_status='pending' AND o.status IN ('delivered','returned') AND o.payment_status<>'pending'"

// Armada marks cash as paid when it reports a delivery. Staff can correct that until money has moved on.
export function correctCashPayment(id: number, payment: 'pending' | 'paid', staffId: number, note: string, revision: string | undefined) {
  const db = getDb()
  return db.transaction(() => {
    if (!matchesRevision(id, revision)) return 'STALE_ORDER'
    const order = db.prepare(`SELECT status, payment_method, payment_status, settlement_status,
      EXISTS(SELECT 1 FROM refund_audit WHERE order_id=orders.id AND state<>'rejected') AS refunded
      FROM orders WHERE id=?`).get(id) as State & { payment_method: string; settlement_status: string | null; refunded: number } | undefined
    if (order?.payment_method !== 'cash_on_delivery') return 'NOT_CASH'
    if (order.refunded) return 'REFUND_RECORDED'
    if (order.settlement_status === 'received') return 'SETTLEMENT_RECEIVED'
    if (!['delivered', 'returned'].includes(order.status) || order.payment_status !== (payment === 'paid' ? 'pending' : 'paid')) return 'CORRECTION_UNAVAILABLE'
    db.prepare('UPDATE orders SET payment_status=? WHERE id=?').run(payment, id)
    record(id, 'payment', order.payment_status, payment, { staffId }, note)
  }).immediate()
}

export function receiveSettlements(ids: number[], receivedOn: string, staffId: number, revision: string | undefined) {
  const db = getDb()
  return db.transaction(() => {
    const selection = ids.map(() => '?').join(',')
    const pending = db.prepare(`SELECT count(*) FROM orders WHERE settlement_status='pending'
      AND date(created_at, '+3 hours') <= ? AND id IN (${selection})`).pluck().get(receivedOn, ...ids)
    if (pending !== ids.length) return false
    // Staff can settle before delivery, but a payment change requires a fresh decision for the whole transfer.
    const payment = db.prepare("SELECT coalesce(max(id),0) FROM order_history WHERE order_id=? AND field='payment'").pluck()
    const current = ids.map(id => `${id}:${payment.get(id)}`).join(',')
    if (revision !== `"${current}"`) return 'STALE_ORDER'
    db.prepare(`UPDATE orders SET settlement_received_on=? WHERE id IN (${selection})`).run(receivedOn, ...ids)
    for (const id of ids) record(id, 'settlement', 'pending', 'received', { staffId }, receivedOn)
    return true
  }).immediate()
}

// The last event identifies the exact stock and refund balance staff saw.
// Check under the same write lock that records the next event.
export function matchesRevision(id: number, tag: string | undefined) {
  const revision = getDb().prepare('SELECT coalesce(max(id),0) FROM order_history WHERE order_id=?').pluck().get(id)
  return tag === `"${revision}"`
}

// Invoices and settlements do not concern the courier.
export function matchesCourierRevision(order: Record<string, unknown>, tag: string | undefined) {
  const event = getDb().prepare("SELECT coalesce(max(id),0) FROM order_history WHERE order_id=? AND field NOT IN ('invoice','settlement')").pluck().get(order.id) as number
  return tag === courierTag(order, event)
}

export function historyFor(ids: number[]) {
  const groups = new Map<number, unknown[]>()
  if (!ids.length) return groups
  const events = getDb().prepare(`SELECT h.*, u.name_ar, u.name_en, r.amount, r.method,
    (r.state='pending' AND r.provider_reference IS NULL) AS needs_reference,
    (SELECT json_group_array(json_object('item_id',item_id,'quantity',quantity,'stock_held',stock_held))
      FROM return_items WHERE history_id=h.id) AS items
    FROM order_history h LEFT JOIN users u ON h.staff_id=u.id
    LEFT JOIN refund_audit r ON r.history_id=h.id
    WHERE h.order_id IN (${ids.map(() => '?').join(',')}) ORDER BY h.id DESC`).all(...ids) as { order_id: number; items: string }[]
  for (const event of events) {
    if (!groups.has(event.order_id)) groups.set(event.order_id, [])
    groups.get(event.order_id)!.push({ ...event, items: JSON.parse(event.items) })
  }
  return groups
}

// A cancelled booking releases the order for packing again. This is not a
// staff-selectable fulfilment move or a failed delivery to the customer.
export function releaseBooking(id: number, actor: 'armada' | 'pack_n_move' = 'armada') {
  const db = getDb()
  const previous = db.prepare("SELECT status FROM orders WHERE id=? AND delivery_status='canceled'").pluck().get(id)
  if (previous !== 'packed' && previous !== 'confirmed' && previous !== 'dispatched') return
  db.prepare("UPDATE orders SET status='confirmed' WHERE id=?").run(id)
  record(id, 'fulfilment', previous, 'confirmed', actor, 'courier_cancelled')
}
