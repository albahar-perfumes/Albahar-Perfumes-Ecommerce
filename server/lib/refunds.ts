import { z } from 'zod'
import { getDb } from '../db/index.js'
import { changeOrder, matchesRevision, record } from './orderState.js'

export const refundRequest = z.object({
  amount: z.number().positive().multipleOf(0.001).refine(n => Number.isSafeInteger(Math.round(n * 1000))),
  method: z.enum(['cash', 'bank_transfer', 'original_card', 'other']),
  note: z.string().trim().min(1).max(500),
}).strict()

// Discounted Kuwait orders store the line total in paid_fils. Older orders
// without an allocation retain the gross ceiling. Export lines use insertion order.
// Use the highest possible value of the units received across all receipts,
// counting each extra fils in an uneven split at most once (see shipments.ts).
const returnedFils = `(SELECT sum(CASE WHEN paid IS NULL THEN unit * received
    ELSE min(unit * received, paid / units * received + min(paid % units, received)) END)
  FROM (SELECT round(i.unit_price*1000) AS unit, i.quantity AS units, sum(r.quantity) AS received,
      CASE WHEN o.export_data IS NOT NULL THEN json_extract(o.export_data, '$.lines[' ||
        (SELECT count(*) FROM order_items WHERE order_id=o.id AND id<i.id) || '].paidFils') ELSE i.paid_fils END AS paid
    FROM order_history h JOIN return_items r ON r.history_id=h.id JOIN order_items i ON i.id=r.item_id
    WHERE h.order_id=o.id AND h.new_value='partial_return' AND i.order_id=o.id
    GROUP BY i.id))`

// Round each entry separately so split payments add up exactly in fils.
export const refundableBalance = `CASE WHEN o.payment_status='paid' AND o.upi_status IS NOT 'refund_pending'
  THEN max(0, CASE WHEN o.status IN ('returned','cancelled') THEN round(o.total*1000)
    WHEN o.status='delivered' THEN min(round(o.total*1000), ${returnedFils}) END
    - coalesce((SELECT sum(round(amount*1000)) FROM refund_audit
      WHERE order_id=o.id AND state <> 'rejected'),0)) END`

function refundableFils(id: number) {
  return getDb().prepare(`SELECT ${refundableBalance} FROM orders o WHERE o.id=?`).pluck().get(id) as number | null | undefined
}

function markFullyRefunded(id: number, actor: { staffId: number } | 'gateway') {
  const balance = getDb().prepare(`SELECT round(total*1000) - (SELECT sum(round(amount*1000)) FROM refund_audit
    WHERE order_id=orders.id AND state='completed') FROM orders WHERE id=?`).pluck().get(id)
  if (balance === 0) changeOrder(id, { payment_status: 'refunded' }, actor)
}

export function recordRefund(id: number, staffId: number, refund: z.infer<typeof refundRequest>, revision: string | undefined) {
  const db = getDb()
  return db.transaction(() => {
    if (!matchesRevision(id, revision)) return 'STALE_ORDER'
    const balance = refundableFils(id)
    const fils = Math.round(refund.amount * 1000)
    if (balance == null || balance < fils) return 'REFUND_UNAVAILABLE'
    const actor = { staffId }
    const event = record(id, 'payment', null, 'refund', actor, refund.note)
    db.prepare(`INSERT INTO refund_audit(order_id,admin_id,amount,method,history_id,state)
      VALUES (?,?,?,?,?,'completed')`).run(id, staffId, refund.amount, refund.method, event)
    markFullyRefunded(id, actor)
  }).immediate()
}

export function reserveGatewayRefund(id: number, amount: number, staffId: number, note: string, revision?: string) {
  const db = getDb()
  return db.transaction(() => {
    if (revision !== undefined && !matchesRevision(id, revision)) return false
    if ((refundableFils(id) ?? 0) < Math.round(amount * 1000)) return false
    if (!db.prepare("UPDATE orders SET upi_status='refund_pending' WHERE id=? AND upi_status='paid'").run(id).changes) return false
    const event = record(id, 'payment', null, 'refund_pending', { staffId }, note)
    return Number(db.prepare(`INSERT INTO refund_audit(order_id,admin_id,amount,history_id)
      VALUES (?,?,?,?)`).run(id, staffId, amount, event).lastInsertRowid)
  }).immediate()
}

export function rejectGatewayRequest(id: number, requestId: number) {
  const db = getDb()
  db.transaction(() => {
    const row = db.prepare(`UPDATE refund_audit SET state='rejected' WHERE id=? AND order_id=? AND state='pending'
      RETURNING history_id`).get(requestId, id) as { history_id: number } | undefined
    if (!row) return
    db.prepare("UPDATE orders SET upi_status='paid' WHERE id=?").run(id)
    db.prepare("UPDATE order_history SET new_value='refund_rejected' WHERE id=?").run(row.history_id)
  })()
}

export function pendingRequest(id: number) {
  return getDb().prepare(`SELECT r.id, r.provider_reference AS reference, o.upi_refund_order_id AS lookup
    FROM refund_audit r JOIN orders o ON o.id=r.order_id
    WHERE r.order_id=? AND r.state='pending' AND o.upi_status='refund_pending'
    ORDER BY r.id DESC LIMIT 1`).get(id) as { id: number; reference: string | null; lookup: string | null } | undefined
}

export function settleGatewayRefund(id: number, requestId: number, reference: string, staffId: number) {
  const db = getDb()
  return db.transaction(() => {
    const pending = pendingRequest(id)
    if (pending?.id !== requestId || (pending.reference && pending.reference !== reference)) return false
    if (!db.prepare(`UPDATE OR IGNORE refund_audit SET state='completed', provider_reference=? WHERE id=?`).run(reference, requestId).changes) return false
    db.prepare("UPDATE orders SET upi_status='paid' WHERE id=?").run(id)
    record(id, 'payment', null, 'refund_confirmed', { staffId })
    markFullyRefunded(id, 'gateway')
    return true
  }).immediate()
}
