import { Router } from 'express'
import { getDb } from '../../db/index.js'
import { requireAdmin } from '../../middleware/auth.js'
import { refundOrder } from './core.js'
import { logRefund } from '../../lib/audit.js'

const router = Router()

router.post('/payment/refund', requireAdmin, async (req, res) => {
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
  db.prepare("UPDATE orders SET upi_status = 'refund_pending' WHERE id = ?").run(order_id)

  logRefund(order_id, (req.user!).id, refundAmount, result.data)

  res.json({ ok: true, data: { order_id, refund_order_id: result.data?.refundOrderId ?? undefined, refund_arn: result.data?.refundArn ?? undefined } })
})

export default router
