import { getDb } from '../db/index.js'
import { fetchPaymentStatus } from '../routes/payments/core.js'
import { restoreStock } from './inventory.js'
import { buildOrderNotification, sendWhatsAppNotification } from './whatsapp.js'
import { autoDispatchToArmada } from './autoDispatch.js'
import { orderItemsFor } from './orders.js'
import { logger } from './logger.js'

// Reserve part of the 30 status reads/minute for callbacks and refunds. Polls
// use one attempt and share a cooldown across browser tabs for each order.
const inquiries = new Map<number, number>()
const pollTimes: number[] = []

export async function reconcilePayment(orderId: number, trackId: string, source: 'webhook' | 'redirect' | 'poll'): Promise<void> {
  const db = getDb()
  const order = db.prepare(`SELECT * FROM orders WHERE id = ? AND upi_status IN
    ('pending', 'verifying', 'failed', 'expired', 'cancelled', 'gateway_error')`).get(orderId) as Record<string, unknown> | undefined
  if (!order) return
  if (!(order.total as number) || (order.total as number) <= 0) {
    logger.error('Payment success: order has invalid total', { orderId, total: order.total, source })
    return
  }

  const session = String(order.upi_session_id || '')
  if (source === 'poll') {
    const now = Date.now()
    while (pollTimes.length && pollTimes[0] <= now - 60_000) pollTimes.shift()
    for (const [id, until] of inquiries) if (until <= now) inquiries.delete(id)
    if (pollTimes.length >= 12 || inquiries.has(orderId)) return
    inquiries.set(orderId, now + 15_000)
    pollTimes.push(now)
    trackId = String(order.upi_track_id || '')
  }
  if (!trackId && !session) return
  const statusData = await fetchPaymentStatus(trackId, session, source === 'poll' ? 1 : 3)
  if (!statusData || String(statusData.merchant_requested_order_id) !== String(orderId) ||
      (session && String(statusData.session_id) !== session) ||
      statusData.currency_type !== 'KWD' || Math.round(Number(statusData.total_price) * 1000) !== Math.round(Number(order.total) * 1000)) {
    logger.warn('Payment status could not be confirmed', { orderId, source })
    return
  }

  const result = String(statusData.result || '').toUpperCase().replaceAll(' ', '_')
  const verifiedTrack = statusData.track_id || trackId || null
  // An unused payment link already reports NOT CAPTURED in the sandbox.
  const failed = statusData.isTerminalStatus !== false && (
    (['NOT_CAPTURED', 'ERROR'].includes(result) && statusData.isTerminalStatus === true) ||
    ['FAILED', 'CANCELLED', 'CANCELED'].includes(result)
  )
  if (failed) {
    db.transaction(() => {
      const updated = db.prepare(`UPDATE orders SET status = 'cancelled', upi_status = 'failed', upi_result = ?, upi_track_id = ?
        WHERE id = ? AND status IN ('pending', 'confirmed') AND upi_status IN ('pending', 'verifying')`).run(result, verifiedTrack, orderId)
      if (updated.changes) restoreStock(orderId)
    })()
    return
  }
  if (result !== 'CAPTURED') {
    if (verifiedTrack) db.prepare("UPDATE orders SET upi_track_id = ? WHERE id = ? AND upi_status IN ('pending', 'verifying')").run(verifiedTrack, orderId)
    return
  }

  // Cancellation can win while the provider read is in flight. Record the
  // capture once, without re-reserving inventory or booking a courier.
  const outcome = db.transaction(() => {
    const row = db.prepare(`UPDATE orders SET upi_status = 'paid',
      status = CASE WHEN status = 'pending' AND upi_status IN ('pending', 'verifying') THEN 'confirmed' ELSE status END,
      upi_result = ?, upi_track_id = ?, upi_payment_id = ?, upi_refund_order_id = ?
      WHERE id = ? AND upi_status IN ('pending', 'verifying', 'failed', 'expired', 'cancelled', 'gateway_error')
      RETURNING status`).get(result, verifiedTrack, statusData.payment_id, statusData.refund_order_id, orderId) as { status: string } | undefined
    if (!row) return
    if (['cancelled', 'expired', 'pending'].includes(row.status)) {
      db.prepare('INSERT INTO webhook_errors (order_id, track_id, message) VALUES (?, ?, ?)')
        .run(orderId, verifiedTrack, 'Payment captured after closure. Review refund before fulfilment.')
      return 'review'
    }
    return 'paid'
  })()
  if (!outcome) return
  if (outcome === 'review') {
    logger.error('Late payment requires refund review', { orderId, source })
    return
  }

  logger.info('Order confirmed via payment', { orderId, trackId, source })
  const orderUser = db.prepare('SELECT name_en, email FROM users WHERE id = ?').get(order.user_id as number) as { name_en: string; email: string } | undefined
  const orderItems = orderItemsFor<{ product_name_en: string; variant_name_en: string | null; quantity: number; unit_price: number }>(db, [orderId])
  const notificationItems = orderItems.map((i) => ({
    name_en: i.variant_name_en ? `${i.product_name_en} (${i.variant_name_en})` : i.product_name_en,
    quantity: i.quantity,
    unit_price: i.unit_price,
  }))
  let shippingAddress: string | undefined
  try {
    const a = JSON.parse(order.shipping_address as string)
    shippingAddress = [a.label, a.area, a.block && `قطعة ${a.block}`, a.street, a.building && `مبنى ${a.building}`,
      a.floor && `الطابق ${a.floor}`, a.apartment && `الشقة ${a.apartment}`, a.city].filter(Boolean).join(', ')
  } catch { /* Legacy orders may lack an address snapshot. */ }

  // One message carries everything the merchant needs: order details plus the
  // tracking block (or a dispatch-failed warning). Any single send can fail,
  // so the arriving message must never depend on a second send.
  const trackingBlock = await autoDispatchToArmada(orderId)
  void sendWhatsAppNotification(
    buildOrderNotification(order as { id: number; total: number }, orderUser, notificationItems, shippingAddress, trackingBlock),
  )
}
