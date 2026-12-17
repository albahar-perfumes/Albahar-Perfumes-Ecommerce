import { z } from 'zod'
import { getDb } from '../db/index.js'
import { changeOrder, matchesRevision, record } from './orderState.js'

export const refundRequest = z.object({
  amount: z.number().positive().multipleOf(0.001).refine(n => Number.isSafeInteger(Math.round(n * 1000))),
  method: z.enum(['cash', 'bank_transfer', 'original_card', 'other']),
  note: z.string().trim().min(1).max(500),
}).strict()

// Round each entry separately so split payments add up exactly in fils.
export const refundableBalance = `CASE WHEN o.payment_status='paid' AND o.upi_status IS NOT 'refund_pending'
  AND (o.status IN ('returned','cancelled') OR (o.status='delivered' AND EXISTS (
    SELECT 1 FROM order_history WHERE order_id=o.id AND new_value='partial_return')))
  THEN round(o.total*1000) - coalesce((SELECT sum(round(amount*1000)) FROM refund_audit
    WHERE order_id=o.id AND state <> 'rejected'),0) END`

function refundableFils(id: number) {
  return getDb().prepare(`SELECT ${refundableBalance} FROM orders o WHERE o.id=?`).pluck().get(id) as number | null | undefined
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
    if (balance === fils) changeOrder(id, { payment_status: 'refunded' }, actor)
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
    const balance = db.prepare(`SELECT round(total*1000) - (SELECT sum(round(amount*1000)) FROM refund_audit
      WHERE order_id=orders.id AND state='completed') FROM orders WHERE id=?`).pluck().get(id)
    if (balance === 0) changeOrder(id, { payment_status: 'refunded' }, 'gateway')
    return true
  }).immediate()
}
