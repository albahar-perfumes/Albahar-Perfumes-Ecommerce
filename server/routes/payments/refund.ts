import { Router } from 'express'
import { requirePermission } from '../../middleware/auth.js'
import { refundCompleted, refundOrder } from './core.js'
import { pendingRequest, refundRequest, settleGatewayRefund } from '../../lib/refunds.js'

const router = Router()

router.post('/payment/refund', requirePermission('record_payments_and_refunds'), async (req, res) => {
  const { order_id, amount, note = 'uPayments' } = req.body ?? {}
  const parsed = refundRequest.safeParse({ amount, method: 'original_card', note })
  if (!Number.isSafeInteger(order_id) || !parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid refund' })
    return
  }

  const result = await refundOrder(order_id, parsed.data.amount, req.user!.id, parsed.data.note, req.get('If-Match'))
  if (!result.ok) {
    res.status(400).json({ ok: false, error: result.error })
    return
  }

  res.json({ ok: true, data: { order_id, refund_order_id: result.data?.refundOrderId ?? undefined, refund_arn: result.data?.refundArn ?? undefined } })
})

router.post('/admin/orders/:id/check-refund', requirePermission('record_payments_and_refunds'), async (req, res) => {
  const id = Number(req.params.id)
  const pending = pendingRequest(id)
  const reference = pending?.reference ?? req.body?.reference
  if (!pending?.lookup || typeof reference !== 'string' || !reference || reference.length > 255 ||
    !await refundCompleted(pending.lookup, reference) || !settleGatewayRefund(id, pending.id, reference, req.user!.id)) {
    return void res.status(409).json({ ok: false, error: 'REFUND_UNCONFIRMED' })
  }
  res.json({ ok: true, data: null })
})

export default router
