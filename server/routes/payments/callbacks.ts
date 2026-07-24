import { Router } from 'express'
import { getDb } from '../../db/index.js'
import { ALLOWED_ORIGIN, validateOrderSig, verifyWithRetry, updateUpiFields, signOrderId } from './core.js'
import { restoreStock } from '../../lib/inventory.js'
import { buildOrderNotification, sendWhatsAppNotification } from '../../lib/whatsapp.js'
import { autoDispatchToArmada } from '../../lib/autoDispatch.js'

const router = Router()

router.get('/payment/return', async (req, res) => {
  const orderId = Number(req.query.order_id)
  let sig = String(req.query.sig || '')
  // uPayments sometimes appends extra params with '?' instead of '&', corrupting the sig
  if (sig.includes('?')) sig = sig.split('?')[0]

  if (!orderId || !validateOrderSig(orderId, sig)) {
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
        const { verified, statusData } = await verifyWithRetry(trackId, orderId)
        if (verified && statusData && statusData.result === 'CAPTURED') {
          db.prepare(`UPDATE orders SET upi_status = 'paid', status = 'confirmed',
            upi_payment_id = COALESCE(upi_payment_id, ?),
            upi_refund_order_id = COALESCE(upi_refund_order_id, ?)
            WHERE id = ? AND (upi_status = 'pending' OR upi_status = 'verifying')`).run(statusData.payment_id, statusData.refund_order_id, orderId)
          statusLabel = 'success'
          const orderUser = db.prepare('SELECT name_en, email FROM users WHERE id = ?').get(order.user_id) as { name_en: string; email: string } | undefined
          const orderItems = db.prepare(
            'SELECT oi.quantity, oi.unit_price, p.name_en FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ?'
          ).all(orderId) as { name_en: string; quantity: number; unit_price: number }[]
          let shippingAddress: string | undefined
          try { const a = JSON.parse(order.shipping_address as string); shippingAddress = [a.label, a.street, a.area, a.city].filter(Boolean).join(', ') } catch {  }
          void sendWhatsAppNotification(buildOrderNotification(order as { id: number; total: number }, orderUser, orderItems, shippingAddress))
          void autoDispatchToArmada(orderId)
        } else {
          statusLabel = 'pending'
        }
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

  // Include the order signature so the frontend can safely poll
  // /api/payment/status while showing a "confirming your payment" state
  // instead of a false hard error (see PaymentReturn.tsx). This matters
  // because `verifyWithRetry` above can fail even when UPayments has
  // genuinely captured the payment (e.g. a transient network hiccup) — the
  // asynchronous webhook (webhook.ts) usually completes the order moments
  // later, and polling lets the customer see that success without a scary
  // "something went wrong" message in between.
  res.redirect(`${ALLOWED_ORIGIN}/payment/return?status=${statusLabel}&order_id=${orderId}&sig=${signOrderId(orderId)}`)
})

// Lightweight polling endpoint used by the /payment/return "pending" screen.
// Lets the frontend detect when the async webhook (webhook.ts) finishes
// confirming a payment that looked unresolved at the moment of the browser
// redirect, without needing the customer to be logged in.
router.get('/payment/status', (req, res) => {
  const orderId = Number(req.query.order_id)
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
  const orderId = Number(req.query.order_id)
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
  const items = db.prepare(
    'SELECT oi.product_id, oi.quantity, p.name_en, p.name_ar FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ?'
  ).all(orderId) as { product_id: number; quantity: number; name_en: string; name_ar: string }[]
  res.json({ ok: true, data: { order_id: orderId, items } })
})

router.get('/payment/cancel', (req, res) => {
  const orderId = Number(req.query.order_id)
  let sig = String(req.query.sig || '')
  if (sig.includes('?')) sig = sig.split('?')[0]

  if (!orderId || !validateOrderSig(orderId, sig)) {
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
