import express, { Router } from 'express'
import { createHmac, timingSafeEqual } from 'node:crypto'
import * as Sentry from '@sentry/node'
import { getDb } from '../../db/index.js'
import { restoreStock } from '../../lib/inventory.js'
import { verifyWithRetry, updateUpiFields } from './core.js'
import { handlePaymentSuccess } from '../../lib/paymentOrchestrator.js'

const router = Router()

const rawBodyCapture = express.raw({ type: '*/*', limit: '1mb' })

function logError(orderId: number, trackId: string, msg: string, details?: unknown) {
  const entry = `[WEBHOOK-ERROR] order=${orderId} track=${trackId} | ${msg}` + (details ? ` ${JSON.stringify(details)}` : '')
  console.error(entry)
  try {
    const db = getDb()
    db.prepare('INSERT INTO webhook_errors (order_id, track_id, message, details, created_at) VALUES (?, ?, ?, ?, datetime(\'now\'))').run(orderId, trackId, msg, details ? JSON.stringify(details) : null)
  } catch { /* table may not exist on first run */ }
}

router.post('/payment/webhook', rawBodyCapture, (req, res) => {
  const rawBuf = (req as any).body as Buffer | undefined
  const upaySecret = process.env.UPAYMENTS_SECRET

  if (upaySecret && rawBuf && rawBuf.length > 0) {
    const sigHeader = (req.headers['x-upayments-signature'] || req.headers['X-UPAYMENTS-SIGNATURE']) as string | undefined
    if (!sigHeader) {
      const msg = 'uPayments webhook rejected: missing signature header'
      console.error(msg)
      Sentry.captureMessage(msg, 'warning')
      res.status(401).json({ success: false, error: 'Missing webhook signature' })
      return
    }
    const computed = createHmac('sha256', upaySecret).update(rawBuf).digest('hex')
    try {
      if (!timingSafeEqual(Buffer.from(sigHeader), Buffer.from(computed))) {
        const msg = 'uPayments webhook rejected: invalid HMAC signature'
        console.error(msg)
        Sentry.captureMessage(msg, 'warning')
        res.status(401).json({ success: false, error: 'Invalid webhook signature' })
        return
      }
    } catch {
      const msg = 'uPayments webhook rejected: HMAC comparison threw'
      console.error(msg)
      Sentry.captureMessage(msg, 'error')
      res.status(401).json({ success: false, error: 'Invalid webhook signature' })
      return
    }
  } else if (!upaySecret && process.env.NODE_ENV === 'production') {
    console.warn('uPayments webhook: UPAYMENTS_SECRET not set — HMAC verification skipped. Set UPAYMENTS_SECRET in .env.')
  }

  let body: Record<string, unknown> = {}
  if (rawBuf && rawBuf.length > 0) {
    const rawStr = rawBuf.toString('utf8')
    try { body = JSON.parse(rawStr) as Record<string, unknown> } catch {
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

  if (!(order.total as number) || (order.total as number) <= 0) {
    logError(orderId, trackId, 'Order total is zero or negative — refusing to confirm', { total: order.total })
    Sentry.captureMessage(`Webhook rejected: order ${orderId} has invalid total ${order.total}`, 'error')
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
    handlePaymentSuccess(orderId, trackId, 'webhook').then((success) => {
      if (!success) {
        logError(orderId, trackId, 'CAPTURED handler: payment orchestrator returned false')
        Sentry.captureMessage(`Webhook CAPTURED: orchestrator failed for order ${orderId}`, 'error')
      }
    }).catch((err) => {
      logError(orderId, trackId, 'CAPTURED handler threw', { error: (err as Error).message })
      Sentry.captureException(err)
    })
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
        logError(orderId, trackId, 'FAILED/NOT_CAPTURED contradicted by status API', { statusData })
        Sentry.captureMessage(`Webhook FAILED/NOT_CAPTURED but API returned ${statusData?.result}: order ${orderId}`, 'error')
      }
    }).catch((err) => {
      logError(orderId, trackId, 'FAILED handler threw', { error: (err as Error).message })
      Sentry.captureException(err)
    })
  }

  res.json({ success: true, message: 'Success' })
})

export default router
