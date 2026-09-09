import { getDb } from '../db/index.js'
import { verifyWithRetry } from '../routes/payments/core.js'
import { buildOrderNotification, sendWhatsAppNotification } from './whatsapp.js'
import { autoDispatchToArmada } from './autoDispatch.js'
import { orderItemsFor } from './orders.js'
import { logger } from './logger.js'

export async function handlePaymentSuccess(orderId: number, trackId: string, source: string): Promise<boolean> {
  const db = getDb()
  const order = db.prepare("SELECT * FROM orders WHERE id = ? AND upi_status IN ('pending', 'verifying')").get(orderId) as Record<string, unknown> | undefined
  if (!order) {
    logger.warn('Payment success: order not in confirmable state', { orderId, source })
    return false
  }
  if (!(order.total as number) || (order.total as number) <= 0) {
    logger.error('Payment success: order has invalid total', { orderId, total: order.total, source })
    return false
  }

  const { verified, statusData } = await verifyWithRetry(trackId, orderId)
  if (!verified || !statusData || statusData.result !== 'CAPTURED') {
    logger.warn('Payment success: unverifiable after retries', { orderId, trackId, source, statusData })
    return false
  }

  const updated = db.prepare(`UPDATE orders SET upi_status = 'paid', status = 'confirmed',
    upi_payment_id = COALESCE(upi_payment_id, ?),
    upi_refund_order_id = COALESCE(upi_refund_order_id, ?)
    WHERE id = ? AND upi_status IN ('pending', 'verifying')`).run(statusData.payment_id, statusData.refund_order_id, orderId)

  if (updated.changes === 0) {
    logger.warn('Payment success: UPDATE returned 0 changes — possible race', { orderId, source })
    return false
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
  try { const a = JSON.parse(order.shipping_address as string); shippingAddress = [a.label, a.street, a.area, a.city].filter(Boolean).join(', ') } catch { /* ignore */ }

  // One message carries everything the merchant needs: order details plus the
  // tracking block. If Armada dispatch fails, the order notification still
  // goes out alone — CallMeBot silently drops messages occasionally, so the
  // arriving message must never depend on a second send.
  const trackingBlock = await autoDispatchToArmada(orderId)
  const notification = buildOrderNotification(order as { id: number; total: number }, orderUser, notificationItems, shippingAddress)
  void sendWhatsAppNotification(trackingBlock ? `${notification}\n\n${trackingBlock}` : notification)
  return true
}
