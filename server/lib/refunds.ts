import { z } from 'zod'
import { getDb } from '../db/index.js'
import { changeOrder, record } from './orderState.js'

export const refundRequest = z.object({
  amount: z.number().positive().multipleOf(0.001).refine(n => Number.isSafeInteger(Math.round(n * 1000))),
  method: z.enum(['cash', 'bank_transfer', 'original_card', 'other']),
  note: z.string().trim().min(1).max(500),
}).strict()

// Round each entry separately so split payments add up exactly in fils.
export function refundableFils(id: number) {
  return getDb().prepare(`SELECT round(total*1000) - coalesce((SELECT sum(round(amount*1000))
    FROM refund_audit WHERE order_id=orders.id),0) FROM orders
    WHERE id=? AND payment_status='paid' AND upi_status IS NOT 'refund_pending'`).pluck().get(id) as number | undefined
}

export function recordRefund(id: number, staffId: number, refund: z.infer<typeof refundRequest>) {
  const db = getDb()
  return db.transaction(() => {
    const balance = refundableFils(id)
    const fils = Math.round(refund.amount * 1000)
    if (balance === undefined || balance < fils) return false
    const actor = { staffId }
    const event = record(id, 'payment', null, 'refund', actor, refund.note)
    db.prepare(`INSERT INTO refund_audit(order_id,admin_id,amount,method,history_id,pending)
      VALUES (?,?,?,?,?,0)`).run(id, staffId, refund.amount, refund.method, event)
    if (balance === fils) changeOrder(id, { payment_status: 'refunded' }, actor)
    return true
  }).immediate()
}

export function reserveGatewayRefund(id: number, amount: number) {
  const db = getDb()
  return db.transaction(() => {
    if ((refundableFils(id) ?? 0) < Math.round(amount * 1000)) return false
    return db.prepare("UPDATE orders SET upi_status='refund_pending' WHERE id=? AND upi_status='paid'").run(id).changes === 1
  }).immediate()
}

export function recordGatewayRequest(id: number, staffId: number, amount: number, note: string, response: unknown) {
  const db = getDb()
  db.transaction(() => {
    const event = record(id, 'payment', null, 'refund_pending', { staffId }, note)
    db.prepare(`INSERT INTO refund_audit(order_id,admin_id,amount,history_id,gateway_response)
      VALUES (?,?,?,?,?)`).run(id, staffId, amount, event, JSON.stringify(response))
  })()
}

export function pendingRequest(id: number) {
  return getDb().prepare(`SELECT r.id, coalesce(json_extract(gateway_response,'$.orderId'),
    json_extract(gateway_response,'$.refundOrderId')) AS reference FROM refund_audit r JOIN orders o ON o.id=r.order_id
    WHERE r.order_id=? AND r.pending=1 AND o.upi_status='refund_pending' AND json_valid(gateway_response)
    ORDER BY r.id DESC LIMIT 1`).get(id) as { id: number; reference: string } | undefined
}

export function settleGatewayRefund(id: number, requestId: number, staffId: number) {
  const db = getDb()
  return db.transaction(() => {
    if (pendingRequest(id)?.id !== requestId) return false
    db.prepare('UPDATE refund_audit SET pending=0 WHERE id=?').run(requestId)
    db.prepare("UPDATE orders SET upi_status='paid' WHERE id=?").run(id)
    record(id, 'payment', null, 'refund_confirmed', { staffId })
    if (refundableFils(id) === 0) changeOrder(id, { payment_status: 'refunded' }, 'gateway')
    return true
  }).immediate()
}
