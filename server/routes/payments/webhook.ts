import express, { Router } from 'express'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { getDb } from '../../db/index.js'
import { restoreStock } from '../../lib/inventory.js'
import { verifyWithRetry, updateUpiFields } from './core.js'
import { buildOrderNotification, sendWhatsAppNotification } from '../../lib/whatsapp.js'
import { autoDispatchToArmada } from '../../lib/autoDispatch.js'

const router = Router()

const rawBodyCapture = express.raw({ type: '*/*', limit: '1mb' })

router.post('/payment/webhook', rawBodyCapture, (req, res) => {
  const rawBuf = (req as any).body as Buffer | undefined
  const upaySecret = process.env.UPAYMENTS_SECRET

  if (upaySecret && rawBuf && rawBuf.length > 0) {
    const sigHeader = (req.headers['x-upayments-signature'] || req.headers['X-UPAYMENTS-SIGNATURE']) as string | undefined
    if (!sigHeader) {
      console.error('uPayments webhook rejected: missing signature header')
      res.status(401).json({ success: false, error: 'Missing webhook signature' })
      return
    }
    const computed = createHmac('sha256', upaySecret).update(rawBuf).digest('hex')
    try {
      if (!timingSafeEqual(Buffer.from(sigHeader), Buffer.from(computed))) {
        console.error('uPayments webhook rejected: invalid HMAC signature')
        res.status(401).json({ success: false, error: 'Invalid webhook signature' })
        return
      }
    } catch {
      console.error('uPayments webhook rejected: HMAC comparison threw')
      res.status(401).json({ success: false, error: 'Invalid webhook signature' })
      return
    }
  } else if (!upaySecret && process.env.NODE_ENV === 'production') {
    console.warn('uPayments webhook: UPAYMENTS_SECRET not set — HMAC verification skipped. Set UPAYMENTS_SECRET in .env.')
  }

  let body: Record<string, unknown> = {}
  if (rawBuf && rawBuf.length > 0) {
    const rawStr = rawBuf.toString('utf8')
    // Try JSON first
    try { body = JSON.parse(rawStr) as Record<string, unknown> } catch {
      // Try form-urlencoded
      try {
        const params = new URLSearchParams(rawStr)
        for (const [k, v] of params) body[k] = v
      } catch { /* ignore */ }
    }
  }
  const requestedOrderId = String(body.requested_order_id || body.merchant_requested_order_id || '')
  const trackId = String(body.track_id || '')
  const result = String(body.result || '')
  const paymentType = String(body.payment_type || '')
  const paymentId = String(body.payment_id || '')
  const refundOrderId = String(body.refund_order_id || '')
  const orderId = Number(requestedOrderId)

  console.warn('uPayments webhook received:', { requestedOrderId, trackId, result, paymentType, paymentId })

  if (!orderId || !trackId) {
    res.json({ success: true, message: 'Success' })
    return
  }

  const db = getDb()
  const order = db.prepare("SELECT * FROM orders WHERE id = ? AND upi_status IN ('pending', 'verifying')").get(orderId) as Record<string, unknown> | undefined

  if (!order) {
    res.json({ success: true, message: 'Success' })
    return
  }

  updateUpiFields(db, orderId, {
    upi_track_id: trackId,
    upi_result: result,
    upi_payment_id: paymentId,
    upi_refund_order_id: refundOrderId,
  })

  db.prepare("UPDATE orders SET upi_status = 'verifying' WHERE id = ? AND upi_status = 'pending'").run(orderId)

  if (result === 'CAPTURED') {
    verifyWithRetry(trackId, orderId).then(({ verified, statusData }) => {
      if (verified && statusData && statusData.result === 'CAPTURED') {
        const updated = db.prepare(`UPDATE orders SET upi_status = 'paid', status = 'confirmed',
          upi_payment_id = COALESCE(upi_payment_id, ?),
          upi_refund_order_id = COALESCE(upi_refund_order_id, ?)
          WHERE id = ? AND upi_status = 'verifying'`).run(statusData.payment_id, statusData.refund_order_id, orderId)
        if (updated.changes > 0) {
          console.warn(`Order ${orderId} confirmed via verified webhook`)
          const orderUser = db.prepare('SELECT name_en, email FROM users WHERE id = ?').get((order as Record<string, unknown>).user_id as number) as { name_en: string; email: string } | undefined
          const orderItems = db.prepare(
            'SELECT oi.quantity, oi.unit_price, p.name_en FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ?'
          ).all(orderId) as { name_en: string; quantity: number; unit_price: number }[]
          let shippingAddress: string | undefined
          try { const a = JSON.parse(order.shipping_address as string); shippingAddress = [a.label, a.street, a.area, a.city].filter(Boolean).join(', ') } catch {  }
          void sendWhatsAppNotification(buildOrderNotification(order as { id: number; total: number }, orderUser, orderItems, shippingAddress))
          void autoDispatchToArmada(orderId)
        }
      } else {
        console.error(`Webhook CAPTURED unverifiable for order ${orderId}: track_id ${trackId}, verification returned ${JSON.stringify(statusData)} after retries. Order left in 'verifying' for manual admin review.`)
      }
    }).catch((err) => console.error(`Webhook verification threw for order ${orderId}:`, err))
  } else if (result === 'FAILED' || result === 'NOT_CAPTURED') {
    verifyWithRetry(trackId, orderId, 1).then(({ verified, statusData }) => {
      const trulyFailed = verified && statusData && (statusData.result === 'NOT_CAPTURED' || statusData.result === 'FAILED' || statusData.result === 'CANCELLED')
      if (trulyFailed || !verified) {
        const txn = db.transaction(() => {
          const updated = db.prepare("UPDATE orders SET upi_status = 'failed', status = 'cancelled' WHERE id = ? AND upi_status = 'verifying'").run(orderId)
          if (updated.changes === 0) return
          restoreStock(orderId)
        })
        txn()
      } else {
        console.error(`Webhook says FAILED/NOT_CAPTURED but uPayments status API returns ${statusData?.result} for order ${orderId}. NOT cancelling — left for admin review.`)
      }
    }).catch((err) => console.error(`Webhook FAILED verification threw for order ${orderId}:`, err))
  }

  res.json({ success: true, message: 'Success' })
})

export default router
