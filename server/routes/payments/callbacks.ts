import { Router } from 'express'
import { getDb } from '../../db/index.js'
import { ALLOWED_ORIGIN, validateOrderSig, updateUpiFields, signOrderId } from './core.js'
import { restoreStock } from '../../lib/inventory.js'
import { handlePaymentSuccess } from '../../lib/paymentOrchestrator.js'
import { orderItemsFor } from '../../lib/orders.js'

const router = Router()

router.get('/payment/return', async (req, res) => {
  const rawOrderId = Array.isArray(req.query.order_id) ? req.query.order_id[0] : req.query.order_id
  const orderId = Number(rawOrderId)
  let sig = String(req.query.sig || '')
  if (sig.includes('?')) sig = sig.split('?')[0]
  console.log(`[upi return] order_id=${orderId} sig=${sig.substring(0,20)}... fullQuery=${JSON.stringify(req.query)}`)

  if (!orderId || !validateOrderSig(orderId, sig)) {
    console.log(`[upi return] VALIDATION FAILED — order_id=${orderId} sigLen=${sig.length}`)
    res.redirect(`${ALLOWED_ORIGIN}/payment/return?status=error&message=Invalid+request`)
    return
  }

  const paymentResult = String(req.query.result || '')
  const trackId = String(req.query.track_id || '')
  const paymentId = String(req.query.payment_id || '')
  const refundOrderId = String(req.query.refund_order_id || '')

  if (!orderId) {
    res.redirect(`${ALLOWED_ORIGIN}/payment/return?status=error&message=Invalid+request`)
    return
  }

  const db = getDb()
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as Record<string, unknown> | undefined
  if (!order) {
    res.redirect(`${ALLOWED_ORIGIN}/payment/return?status=error&message=Order+not+found`)
    return
  }

  updateUpiFields(db, orderId, {
    upi_track_id: trackId,
    upi_payment_id: paymentId,
    upi_refund_order_id: refundOrderId,
    upi_result: paymentResult,
  })

  const currentUpiStatus = String(order.upi_status)
  let statusLabel = 'pending'

  if (paymentResult === 'CAPTURED') {
    if (currentUpiStatus === 'pending' || currentUpiStatus === 'verifying') {
      if (trackId) {
        const success = await handlePaymentSuccess(orderId, trackId, 'callbacks/return')
        statusLabel = success ? 'success' : 'pending'
      } else {
        statusLabel = 'pending'
      }
    } else if (currentUpiStatus === 'paid') {
      statusLabel = 'success'
    }
  } else if (paymentResult && paymentResult !== 'CAPTURED' && currentUpiStatus === 'pending') {
    const txn = db.transaction(() => {
      db.prepare("UPDATE orders SET upi_status = 'failed', status = 'cancelled' WHERE id = ?").run(orderId)
      restoreStock(orderId)
    })
    txn()
    statusLabel = 'cancelled'
  }

  res.redirect(`${ALLOWED_ORIGIN}/payment/return?status=${statusLabel}&order_id=${orderId}&sig=${signOrderId(orderId)}`)
})

router.get('/payment/status', (req, res) => {
  const rawOrderId = Array.isArray(req.query.order_id) ? req.query.order_id[0] : req.query.order_id
  const orderId = Number(rawOrderId)
  const sig = String(req.query.sig || '')
  if (!orderId || !validateOrderSig(orderId, sig)) {
    res.status(400).json({ ok: false, error: 'Invalid request' })
    return
  }
  const db = getDb()
  const order = db.prepare('SELECT upi_status, status FROM orders WHERE id = ?').get(orderId) as
    { upi_status: string; status: string } | undefined
  if (!order) {
    res.status(404).json({ ok: false, error: 'Order not found' })
    return
  }
  let status: 'success' | 'pending' | 'cancelled' = 'pending'
  if (order.upi_status === 'paid') status = 'success'
  else if (order.upi_status === 'failed' || order.upi_status === 'cancelled') status = 'cancelled'
  res.json({ ok: true, data: { status } })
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
  const order = db.prepare('SELECT id, status FROM orders WHERE id = ?').get(orderId) as
    { id: number; status: string } | undefined
  if (!order || order.status !== 'confirmed') {
    res.status(404).json({ ok: false, error: 'Order not found' })
    return
  }
  // Deliberate projection: only the columns the payment return page renders.
  // unit_price and order total are included so the client can report the
  // confirmed purchase value to analytics (GA4/Meta) after payment success.
  const items = orderItemsFor<{
    product_id: number; quantity: number; unit_price: number; product_name_en: string; product_name_ar: string; variant_name_en: string | null; variant_name_ar: string | null
  }>(db, [orderId]).map(({ product_id, quantity, unit_price, product_name_en, product_name_ar, variant_name_en, variant_name_ar }) => ({
    product_id, quantity, unit_price, name_en: product_name_en, name_ar: product_name_ar, variant_name_en, variant_name_ar,
  }))
  const orderRow = db.prepare('SELECT total FROM orders WHERE id = ?').get(orderId) as { total: number } | undefined
  res.json({ ok: true, data: { order_id: orderId, total: orderRow?.total ?? null, items } })
})

router.get('/payment/cancel', (req, res) => {
  const rawOrderId = Array.isArray(req.query.order_id) ? req.query.order_id[0] : req.query.order_id
  const orderId = Number(rawOrderId)
  let sig = String(req.query.sig || '')
  if (sig.includes('?')) sig = sig.split('?')[0]
  console.log(`[upi cancel] order_id=${orderId} sig=${sig.substring(0,20)}...`)

  if (!orderId || !validateOrderSig(orderId, sig)) {
    console.log(`[upi cancel] VALIDATION FAILED`)
    res.redirect(`${ALLOWED_ORIGIN}/payment/return?status=error&message=Invalid+request`)
    return
  }

  const paymentResult = String(req.query.result || '')
  const trackId = String(req.query.track_id || '')

  if (!orderId) {
    res.redirect(`${ALLOWED_ORIGIN}/payment/return?status=error&message=Invalid+request`)
    return
  }

  const db = getDb()
  const order = db.prepare("SELECT * FROM orders WHERE id = ? AND upi_status = 'pending'").get(orderId) as Record<string, unknown> | undefined

  updateUpiFields(db, orderId, {
    upi_track_id: trackId,
    upi_result: paymentResult,
  })

  if (order) {
    const txn = db.transaction(() => {
      db.prepare("UPDATE orders SET upi_status = 'cancelled', status = 'cancelled' WHERE id = ?").run(orderId)
      restoreStock(orderId)
    })
    txn()
  }

  res.redirect(`${ALLOWED_ORIGIN}/payment/return?status=cancelled&order_id=${orderId}`)
})

export default router
