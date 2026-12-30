import { getDb } from '../db/index.js'
import { verifiedPayment } from '../routes/payments/core.js'
import { restoreStock } from './inventory.js'
import { changeOrder } from './orderState.js'
import { buildOrderNotification, sendWhatsAppNotification } from './whatsapp.js'
import { orderItemsFor } from './orders.js'
import { logger } from './logger.js'
import { countries, isCountry } from './destinations.js'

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
    // The checkout session includes later attempts after a declined card.
    trackId = session ? '' : String(order.upi_track_id || '')
  }
  if (!trackId && !session) return
  const statusData = await verifiedPayment(orderId, order, trackId, source === 'poll' ? 1 : 3)
  if (!statusData) {
    logger.warn('Payment status could not be confirmed', { orderId, source })
    return
  }

  const result = String(statusData.result || '').toUpperCase().replaceAll(' ', '_')
  const verifiedTrack = statusData.track_id || null
  // An unused payment link already reports NOT CAPTURED in the sandbox.
  const failed = statusData.isTerminalStatus !== false && (
    (['NOT_CAPTURED', 'ERROR'].includes(result) && statusData.isTerminalStatus === true) ||
    ['FAILED', 'CANCELLED', 'CANCELED'].includes(result)
  )
  if (failed) {
    db.transaction(() => {
      const updated = db.prepare(`UPDATE orders SET upi_status = 'failed', upi_result = ?, upi_track_id = ?
        WHERE id = ? AND status IN ('placed', 'confirmed') AND upi_status IN ('pending', 'verifying')`).run(result, verifiedTrack, orderId)
      if (updated.changes) {
        changeOrder(orderId, { status: 'cancelled' }, 'gateway')
        restoreStock(orderId)
      }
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
      upi_result = ?, upi_track_id = ?, upi_payment_id = ?, upi_refund_order_id = ?
      WHERE id = ? AND upi_status IN ('pending', 'verifying', 'failed', 'expired', 'cancelled', 'gateway_error')
      RETURNING status`).get(result, verifiedTrack, statusData.payment_id, statusData.refund_order_id, orderId) as { status: string } | undefined
    if (!row) return
    changeOrder(orderId, { payment_status: 'paid', status: row.status === 'placed' ? 'confirmed' : undefined }, 'gateway')
    if (row.status === 'cancelled') {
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
  notifyConfirmedOrder(orderId)
}

export function notifyConfirmedOrder(orderId: number) {
  const db = getDb()
  const order = db.prepare('SELECT id, user_id, total, shipping_address, payment_method, country FROM orders WHERE id=?').get(orderId) as {
    id: number; user_id: number; total: number; shipping_address: string; payment_method: string; country: string
  }
  const orderUser = db.prepare('SELECT name_en, email FROM users WHERE id = ?').get(order.user_id as number) as { name_en: string; email: string } | undefined
  const orderItems = orderItemsFor<{ product_name_en: string; variant_name_en: string | null; quantity: number; unit_price: number }>(db, [orderId])
  const notificationItems = orderItems.map((i) => ({
    name_en: i.variant_name_en ? `${i.product_name_en} (${i.variant_name_en})` : i.product_name_en,
    quantity: i.quantity,
    unit_price: i.unit_price,
  }))
  const abroad = isCountry(order.country) && countries[order.country].ar
  let shippingAddress: string | undefined
  try {
    const a = JSON.parse(order.shipping_address)
    shippingAddress = [a.label, a.recipient, a.area, a.block && `قطعة ${a.block}`, a.street, a.building && `مبنى ${a.building}`,
      a.floor && `الطابق ${a.floor}`, a.apartment && `الشقة ${a.apartment}`, a.city, a.region, a.postal_code, abroad].filter(Boolean).join(', ')
  } catch { /* Legacy orders may lack an address snapshot. */ }

  void sendWhatsAppNotification(
    buildOrderNotification(order, orderUser, notificationItems, shippingAddress,
      order.payment_method === 'cash_on_delivery' ? 'الدفع عند الاستلام'
        : abroad ? `شحن دولي إلى ${abroad}` : undefined),
  )
}
