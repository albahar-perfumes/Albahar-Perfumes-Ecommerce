import { getDb } from '../db/index.js'
import { verifiedPayment } from '../routes/payments/core.js'
import { restoreStock } from './inventory.js'
import { changeOrder } from './orderState.js'
import { buildOrderNotification, sendWhatsAppNotification } from './whatsapp.js'
import { orderItemsFor } from './orders.js'
import { orderGuestName } from './createOrder.js'
import { logger } from './logger.js'
import { countries, isCountry } from './destinations.js'

// Browser and cleanup polls share 12 of the 30 status reads/minute. Keep the
// window and unpaid orders' cleanup attempts across server restarts.
export function preparePaymentInquiries() {
  const db = getDb()
  db.exec(`CREATE TABLE IF NOT EXISTS payment_inquiries (
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    checked_at INTEGER NOT NULL, source TEXT NOT NULL, track_id TEXT NOT NULL,
    UNIQUE(order_id, source, track_id, checked_at))`)
  db.prepare(`DELETE FROM payment_inquiries WHERE checked_at <= ? AND
    (source='poll' OR NOT EXISTS (SELECT 1 FROM orders WHERE id=order_id AND payment_status='pending'))`)
    .run(Date.now() - 60_000)
}

function reserveInquiry(orderId: number, source: 'poll' | 'cleanup', trackId: string) {
  const db = getDb()
  const now = Date.now()
  return db.prepare(`INSERT INTO payment_inquiries (order_id, checked_at, source, track_id)
    SELECT ?, ?, ?, ? WHERE (SELECT count(*) FROM payment_inquiries WHERE checked_at > ?) < 12
    AND NOT EXISTS (SELECT 1 FROM payment_inquiries WHERE order_id=? AND checked_at > ?)`).run(
    orderId, now, source, trackId, now - 60_000, orderId, now - 15_000).changes
}

export async function reconcilePayment(orderId: number, trackId: string, source: 'webhook' | 'redirect' | 'poll' | 'cleanup', lastCleanupAttempt = false) {
  const db = getDb()
  const order = db.prepare(`SELECT * FROM orders WHERE id = ? AND upi_status IN
    ('pending', 'verifying', 'failed', 'expired', 'cancelled', 'gateway_error')`).get(orderId) as Record<string, unknown> | undefined
  if (!order) return
  if (!(order.total as number) || (order.total as number) <= 0) {
    logger.error('Payment success: order has invalid total', { orderId, total: order.total, source })
    return
  }

  const session = String(order.upi_session_id || '')
  // The session can still show a previous decline. Persist callback tracks
  // before the provider read so concurrent checks and restarts see them.
  if (source !== 'cleanup') preparePaymentInquiries()
  if ((source === 'webhook' || source === 'redirect') && trackId) db.prepare(`INSERT OR IGNORE INTO payment_inquiries
    (order_id, checked_at, source, track_id) SELECT ?,0,?,?
    WHERE (SELECT count(*) FROM payment_inquiries WHERE order_id=? AND source=?) < 2`).run(orderId, source, trackId, orderId, source)
  const polling = source === 'poll' || source === 'cleanup'
  if (polling) {
    if (!reserveInquiry(orderId, source, trackId)) return
    // The checkout session includes later attempts after a declined card.
    if (!trackId && (!session || (source === 'cleanup' && !lastCleanupAttempt))) trackId = String(order.upi_track_id || '')
  }
  if (!trackId && !session) return
  // Legacy orders always use a session lookup, even with a callback track.
  const directTrack = order.upi_reference ? trackId : ''
  const callbacks = directTrack ? [directTrack] : db.prepare(`SELECT track_id FROM payment_inquiries
    WHERE order_id=? AND source IN ('webhook','redirect')`).pluck().all(orderId)
  const statusData = await verifiedPayment(orderId, order, trackId, polling ? 1 : 3)
  if (!statusData) {
    logger.warn('Payment status could not be confirmed', { orderId, source })
    return
  }

  const result = String(statusData.result || '').toUpperCase().replaceAll(' ', '_')
  const verifiedTrack = statusData.track_id || null
  const attempt = verifiedTrack || directTrack || null
  // An unused payment link already reports NOT CAPTURED in the sandbox.
  const failed = statusData.isTerminalStatus !== false && (
    (['NOT_CAPTURED', 'ERROR'].includes(result) && statusData.isTerminalStatus === true) ||
    ['FAILED', 'CANCELLED', 'CANCELED'].includes(result)
  )
  if (failed) {
    db.transaction(() => {
      db.prepare(`DELETE FROM payment_inquiries WHERE order_id=? AND track_id=?
        AND (source='redirect' OR (source='webhook' AND ?))`).run(orderId, attempt, trackId || lastCleanupAttempt ? 1 : 0)
      // A declined card must not block release when the remaining card also fails.
      db.prepare(`UPDATE orders SET upi_track_id=NULL WHERE id=? AND upi_track_id=?
        AND upi_status IN ('pending','verifying')`).run(orderId, attempt)
      const updated = db.prepare(`UPDATE orders SET upi_status = 'failed', upi_result = ?, upi_track_id = ?
        WHERE id = ? AND status IN ('placed', 'confirmed') AND upi_status IN ('pending', 'verifying') AND upi_track_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM payment_inquiries WHERE order_id=orders.id AND source IN ('webhook','redirect'))`).run(result, verifiedTrack, orderId)
      if (updated.changes) {
        changeOrder(orderId, { status: 'cancelled' }, 'gateway')
        restoreStock(orderId)
      }
    })()
    return
  }
  if (result !== 'CAPTURED') {
    if (result === 'NOT_CAPTURED' && statusData.isTerminalStatus == null && !verifiedTrack) {
      if (source === 'cleanup' && !trackId && !order.upi_result) return 'unused'
    } else if (!order.upi_track_id) {
      // A session can discover a new card, but cannot reopen a callback
      // that another check settled while this request was in flight.
      db.prepare(`UPDATE orders SET upi_track_id=coalesce(?,upi_track_id), upi_result=?
        WHERE id=? AND upi_status IN ('pending','verifying') AND upi_track_id IS NULL
        AND (?=0 OR EXISTS (SELECT 1 FROM payment_inquiries WHERE order_id=orders.id
          AND source IN ('webhook','redirect') AND track_id=?))`)
        .run(attempt, result || 'PROCESSING', orderId, Number(callbacks.includes(attempt)), attempt)
    }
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
  const order = db.prepare(`SELECT id, user_id, total, shipping_address, payment_method, country, ${orderGuestName} AS guest_name
    FROM orders o WHERE id=?`).get(orderId) as {
    id: number; user_id: number; total: number; shipping_address: string; payment_method: string; country: string; guest_name: string | null
  }
  const orderUser = db.prepare('SELECT coalesce(?, name_en) AS name_en, email FROM users WHERE id=?')
    .get(order.guest_name, order.user_id) as { name_en: string; email: string } | undefined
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
