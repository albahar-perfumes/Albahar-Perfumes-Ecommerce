import { getDb } from '../db/index.js'
import { cancelDelivery, getDelivery, isDeliveryCode } from './armada.js'
import { restoreStock } from './inventory.js'
import { changeOrder } from './orderState.js'
import { requestCancellation } from './shipments.js'

const conflict = { status: 409, error: 'Delivery changed during cancellation' }

export async function cancelOrder(order: Record<string, unknown>, staffId: number) {
  const db = getDb()
  const id = Number(order.id)
  const active = order.delivery_id && !['canceled', 'failed'].includes(String(order.delivery_status))
  let code = order.delivery_id
  if (active && order.country !== 'KW') {
    const waiting = await requestCancellation(order, staffId)
    if (waiting) return waiting
  } else if (active) {
    if (!isDeliveryCode(code) || ['completed', 'en_route'].includes(String(order.delivery_status))) return conflict
    // Legacy bookings store an internal id. Verify the matching public code first.
    if (/^[a-f0-9]{24}$/i.test(code)) {
      const live = await getDelivery(code)
      if (!live || !isDeliveryCode(live.code) || (live.id !== code && live.code !== code) ||
          typeof live.status !== 'string' || ['completed', 'failed', 'en_route'].includes(live.status)) return conflict
      code = live.code
    }
    const result = await cancelDelivery(String(code), 'Cancelled by admin')
    if (!result.ok) return { status: 502, error: result.error || 'Armada did not confirm cancellation' }
  }

  return db.transaction(() => {
    // A cancellation webhook can arrive first. Never cancel a replacement
    // booking or overwrite a concurrent dispatch, completion or cancellation.
    if (active) {
      const updated = db.prepare(`UPDATE orders SET delivery_id=?, delivery_status='canceled'
        WHERE id=? AND delivery_retry_attempt=? AND delivery_id IN (?,?)
          AND status IN ('confirmed','packed') AND COALESCE(delivery_status,'') NOT IN ('completed','failed','en_route')`)
        .run(code, id, order.delivery_retry_attempt, order.delivery_id, code)
      if (!updated.changes) return conflict
    }
    changeOrder(id, { status: 'cancelled' }, { staffId })
    db.prepare(`UPDATE orders SET upi_status='cancelled' WHERE id=? AND upi_status IN ('pending','verifying')`).run(id)
    // After a refusal on any attempt, a missing pickup update doesn't mean the items are at the branch.
    const needsStockCheck = db.prepare(`SELECT 1 FROM order_history WHERE order_id=? AND field='fulfilment'
      AND (new_value IN ('dispatched','refused') OR old_value='dispatched') LIMIT 1`).get(id)
    if (!needsStockCheck) restoreStock(id)
  })()
}
