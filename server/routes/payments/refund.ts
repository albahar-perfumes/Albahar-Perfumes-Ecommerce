import { Router } from 'express'
import { requirePermission } from '../../middleware/auth.js'
import { refundOrder } from './core.js'
import { logRefund } from '../../lib/audit.js'
import { getDb } from '../../db/index.js'
import { changeOrder } from '../../lib/orderState.js'

const router = Router()

router.post('/payment/refund', requirePermission('record_payments_and_refunds'), async (req, res) => {
  const { order_id, amount } = req.body as { order_id?: number; amount?: number }

  if (!order_id || typeof order_id !== 'number') {
    res.status(400).json({ ok: false, error: 'order_id required' })
    return
  }

  const refundAmount = amount ?? 0
  if (refundAmount <= 0) {
    res.status(400).json({ ok: false, error: 'amount must be positive' })
    return
  }

  const result = await refundOrder(order_id, refundAmount)
  if (!result.ok) {
    res.status(400).json({ ok: false, error: result.error })
    return
  }

  const db = getDb()
  db.transaction(() => {
    logRefund(order_id, req.user!.id, refundAmount, result.data)
    if (db.prepare("SELECT 1 FROM orders WHERE id=? AND total=? AND payment_status='paid'").get(order_id, refundAmount)) {
      changeOrder(order_id, { payment_status: 'refunded' }, { staffId: req.user!.id })
    }
  })()

  res.json({ ok: true, data: { order_id, refund_order_id: result.data?.refundOrderId ?? undefined, refund_arn: result.data?.refundArn ?? undefined } })
})

export default router
