import { Router } from 'express'
import * as Sentry from '@sentry/node'
import { getDb } from '../../db/index.js'
import { ALLOWED_ORIGIN, validateOrderSig, signOrderId } from './core.js'
import { reconcilePayment } from '../../lib/paymentOrchestrator.js'
import { orderItemsFor } from '../../lib/orders.js'

const router = Router()

function paymentOrder(orderId: number) {
  return getDb().prepare('SELECT upi_status, status, payment_method, payment_status, total FROM orders WHERE id = ?').get(orderId) as
    { upi_status: string; status: string; payment_method: string; payment_status: string; total: number } | undefined
}

function paymentStatus(order: ReturnType<typeof paymentOrder>) {
  if (!order) return null
  if (order.payment_status === 'refunded') return 'refunded'
  if (order.upi_status === 'refund_pending') return 'refund_pending'
  if (order.upi_status === 'paid') return ['cancelled', 'placed'].includes(order.status) ? 'review' : 'success'
  if (order.status === 'cancelled' || ['failed', 'cancelled', 'expired', 'gateway_error'].includes(order.upi_status)) return 'cancelled'
  if (order.payment_method === 'cash_on_delivery') return order.payment_status === 'paid' ? 'cash_paid' : 'cash_on_delivery'
  return 'pending'
}

router.get(['/payment/return', '/payment/cancel'], async (req, res) => {
  const rawOrderId = Array.isArray(req.query.order_id) ? req.query.order_id[0] : req.query.order_id
  const orderId = Number(rawOrderId)
  let sig = String(req.query.sig || '')
  if (sig.includes('?')) sig = sig.split('?')[0]

  if (!orderId || !validateOrderSig(orderId, sig)) {
    console.log(`[upi return] VALIDATION FAILED — order_id=${orderId} sigLen=${sig.length}`)
    res.redirect(`${ALLOWED_ORIGIN}/payment/return?status=error&message=Invalid+request`)
    return
  }

  const trackId = String(req.query.track_id || '')
  const check = reconcilePayment(orderId, trackId, 'redirect')
  check.catch(err => {
    Sentry.captureException(err)
    console.error('Payment confirmation failed', { orderId, message: err instanceof Error ? err.message : String(err) })
  })
  // When uPayments is silent, the shopper waits for one attempt. The others go on, and the next page asks for the result.
  await Promise.race([check, new Promise(resolve => setTimeout(resolve, 10_000).unref())])
  const statusLabel = paymentStatus(paymentOrder(orderId))
  if (!statusLabel) {
    res.redirect(`${ALLOWED_ORIGIN}/payment/return?status=error&message=Order+not+found`)
    return
  }

  res.redirect(`${ALLOWED_ORIGIN}/payment/return?status=${statusLabel}&order_id=${orderId}&sig=${signOrderId(orderId)}`)
})

router.get('/payment/status', async (req, res) => {
  const rawOrderId = Array.isArray(req.query.order_id) ? req.query.order_id[0] : req.query.order_id
  const orderId = Number(rawOrderId)
  const sig = String(req.query.sig || '')
  if (!orderId || !validateOrderSig(orderId, sig)) {
    res.status(400).json({ ok: false, error: 'Invalid request' })
    return
  }
  let status = paymentStatus(paymentOrder(orderId))
  if (status === 'pending') {
    await reconcilePayment(orderId, '', 'poll')
    status = paymentStatus(paymentOrder(orderId))
  }
  if (!status) {
    res.status(404).json({ ok: false, error: 'Order not found' })
    return
  }
  const buy_now = getDb().prepare(`SELECT i.product_id, i.variant_id, i.quantity
    FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.id=? AND o.buy_now=1`).get(orderId)
  // A retry must go to the same saved address, in any tab.
  const address_id = status !== 'cancelled' ? undefined : getDb().prepare('SELECT address_id FROM orders WHERE id=?').pluck().get(orderId)
  res.json({ ok: true, data: { status, buy_now, address_id } })
})

router.get('/payment/order-items', (req, res) => {
  const rawOrderId = Array.isArray(req.query.order_id) ? req.query.order_id[0] : req.query.order_id
  const orderId = Number(rawOrderId)
  const sig = String(req.query.sig || '')
  if (!orderId || !validateOrderSig(orderId, sig)) {
    res.status(400).json({ ok: false, error: 'Invalid request' })
    return
  }
  const db = getDb()
  const order = paymentOrder(orderId)
  if (!order || !['success', 'cash_on_delivery', 'cash_paid'].includes(paymentStatus(order) ?? '')) {
    res.status(404).json({ ok: false, error: 'Order not found' })
    return
  }
  // Deliberate projection: only the columns the payment return page renders.
  // unit_price and order total are included so the client can report the
  // confirmed purchase value to analytics after payment or a cash order.
  const items = orderItemsFor<{
    product_id: number; product_sku: string; quantity: number; unit_price: number; product_name_en: string; product_name_ar: string; variant_name_en: string | null; variant_name_ar: string | null
  }>(db, [orderId]).map(({ product_id, product_sku, quantity, unit_price, product_name_en, product_name_ar, variant_name_en, variant_name_ar }) => ({
    product_id, sku: product_sku, quantity, unit_price, name_en: product_name_en, name_ar: product_name_ar, variant_name_en, variant_name_ar,
  }))
  res.json({ ok: true, data: { order_id: orderId, total: order.total, items } })
})

export default router
