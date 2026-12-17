import express, { Router } from 'express'
import * as Sentry from '@sentry/node'
import { getDb } from '../../db/index.js'
import { reconcilePayment } from '../../lib/paymentOrchestrator.js'

const router = Router()

// JSON is already parsed by the app. Older notifications use form encoding.
router.post('/payment/webhook', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
  let body: Record<string, unknown> = req.body
  if (Buffer.isBuffer(req.body)) {
    const text = req.body.toString('utf8')
    try { body = JSON.parse(text) } catch { body = Object.fromEntries(new URLSearchParams(text)) }
  }
  res.json({ success: true, message: 'Success' })
  const orderId = Number(body?.requested_order_id || body?.merchant_requested_order_id)
  const trackId = String(body?.track_id || '')
  if (!orderId || !trackId) return

  // The signed status response decides the outcome, including late and repeated callbacks.
  void reconcilePayment(orderId, trackId, 'webhook').catch(err => {
    Sentry.captureException(err)
    const message = err instanceof Error ? err.message : 'Payment confirmation failed'
    console.error('Payment confirmation failed', { orderId, message })
    try {
      getDb().prepare('INSERT INTO webhook_errors (order_id, track_id, message) VALUES (?, ?, ?)').run(orderId, trackId, message)
    } catch { /* The error is already logged. */ }
  })
})

export default router
