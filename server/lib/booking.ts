import { getDb } from '../db/index.js'
import { createDelivery, type CreateDeliveryParams } from './armada.js'
import { changeOrder, releaseBooking } from './orderState.js'
import { sendWhatsAppNotification } from './whatsapp.js'

export const DELIVERY_STEPS = ['pending', 'dispatched', 'accepted', 'waiting_pack', 'en_route', 'completed']
export const TERMINAL = ['completed', 'failed', 'canceled']

export function currentStep(order: Record<string, unknown>) {
  const delivery = Math.max(Number(order.delivery_progress ?? -1), DELIVERY_STEPS.indexOf(String(order.delivery_status)))
  if (order.status === 'dispatched') return Math.max(delivery, DELIVERY_STEPS.indexOf('en_route'))
  return delivery
}

// Older orders can already have a courier while still confirmed. Account for
// missed events in order, without allowing arbitrary jumps in staff actions.
function advanceDelivery(id: number, current: unknown, status: string, cash: boolean) {
  if (!['confirmed', 'packed', 'dispatched'].includes(String(current))) return
  if (current === 'confirmed' && ['failed', 'en_route', 'completed'].includes(status)) {
    changeOrder(id, { status: 'packed' }, 'system', 'legacy_booking')
  }
  if (status === 'en_route' || status === 'completed') changeOrder(id, { status: 'dispatched' }, 'armada')
  if (status === 'completed') changeOrder(id, { status: 'delivered', payment_status: cash ? 'paid' : undefined }, 'armada')
  if (status === 'failed') changeOrder(id, { status: 'delivery_failed' }, 'armada')
  if (status === 'canceled') releaseBooking(id)
}

// Only apply a provider response to the attempt and state that initiated it.
export function reconcileDelivery(order: Record<string, unknown>, code: string, status: string, trackingLink?: string | null) {
  const db = getDb()
  const changed = db.transaction(() => {
    const updated = db.prepare(`UPDATE orders SET delivery_id = ?, delivery_status = ?,
      delivery_progress = max(delivery_progress, ?), delivery_tracking_url = COALESCE(?, delivery_tracking_url)
      WHERE id = ? AND delivery_id IS ? AND delivery_retry_attempt = ? AND delivery_status IS ? AND status = ?`)
      .run(code, status, Math.max(currentStep(order), DELIVERY_STEPS.indexOf(status)), trackingLink ?? null,
        order.id, order.delivery_id, order.delivery_retry_attempt, order.delivery_status, order.status)
    if (!updated.changes) return false
    const id = Number(order.id)
    const packing = order.delivery_id === 'reserving' && typeof order.booking_staff_id === 'number'
    if (packing) changeOrder(id, { status: 'packed' }, { staffId: Number(order.booking_staff_id) })
    advanceDelivery(id, packing ? 'packed' : order.status, status, order.payment_method === 'cash_on_delivery')
    return true
  })()
  if (changed && currentStep(order) < DELIVERY_STEPS.indexOf('dispatched') && ['dispatched', 'accepted', 'waiting_pack'].includes(status)) {
    void sendWhatsAppNotification(`تم تعيين السائق لاستلام الطلب #${order.id} من الفرع. كود التوصيل: ${code}`)
  }
  return changed
}

// Legacy orders have no snapshot. Never mix a snapshot with later address edits.
export function deliveryAddress(order: Record<string, unknown>): (CreateDeliveryParams['address'] & { phone?: string }) | null {
  try {
    const address = (order.shipping_address ? JSON.parse(String(order.shipping_address)) : order) as CreateDeliveryParams['address'] & { phone?: string }
    return address?.street && address.area ? address : null
  } catch {
    return null
  }
}

export async function bookDelivery(params: Omit<CreateDeliveryParams, 'reference' | 'paymentType'>, staffId: number) {
  const db = getDb()
  const { orderId, branchKey } = params
  const claim = db.prepare(`UPDATE orders SET delivery_id='reserving', delivery_status=NULL, booking_phone=?,
    delivery_progress=-1, delivery_tracking_url=NULL, delivery_fee=NULL, delivery_branch=?, booking_staff_id=?,
    delivery_retry_attempt=delivery_retry_attempt+1, booking_reference='ALB-' || id || '-' || (delivery_retry_attempt+1)
    WHERE id=? AND status='confirmed' AND upi_status IS NOT 'refund_pending'
      AND (payment_status='paid' OR (payment_method='cash_on_delivery' AND payment_status='pending'))
      AND (delivery_id IS NULL OR delivery_status IN ('failed','canceled'))
    RETURNING booking_reference, payment_status`).get(params.customerPhone, branchKey, staffId, orderId) as { booking_reference: string; payment_status: 'paid' | 'pending' } | undefined
  if (!claim) return 'busy' as const
  const reference = claim.booking_reference
  const delivery = await createDelivery({ ...params, reference, paymentType: claim.payment_status === 'pending' ? 'cash' : 'paid' })
  if (delivery === 'unknown') {
    const pending = db.prepare("UPDATE orders SET delivery_status='booking_unknown' WHERE id=? AND booking_reference=? AND delivery_id='reserving'").run(orderId, reference)
    if (pending.changes) return 'unknown' as const
    const verified = db.prepare(`SELECT delivery_id AS id, delivery_id AS code, delivery_tracking_url AS trackingLink, delivery_fee AS deliveryFee
      FROM orders WHERE id=? AND booking_reference=? AND delivery_id IS NOT NULL AND delivery_id!='reserving'`)
      .get(orderId, reference) as { id: string; code: string; trackingLink: string | null; deliveryFee: number | null } | undefined
    return verified ?? 'busy' as const
  }
  if ('error' in delivery) {
    db.prepare("UPDATE orders SET delivery_id=NULL WHERE id=? AND booking_reference=? AND delivery_id='reserving'").run(orderId, reference)
    return delivery
  }
  // A verified webhook can win the race with the create response.
  const order = db.prepare('SELECT * FROM orders WHERE id=? AND booking_reference=?').get(orderId, reference) as Record<string, unknown> | undefined
  if (order?.delivery_id === 'reserving') reconcileDelivery(order, delivery.code, delivery.status, delivery.trackingLink)
  db.prepare(`UPDATE orders SET delivery_fee=?, delivery_tracking_url=COALESCE(delivery_tracking_url,?)
    WHERE id=? AND booking_reference=? AND delivery_id=?`).run(delivery.deliveryFee, delivery.trackingLink, orderId, reference, delivery.code)
  return delivery
}
