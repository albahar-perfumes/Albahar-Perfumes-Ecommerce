import { Router } from 'express'
import { getDb } from '../db/index.js'
import { validateOrderItems } from '../lib/createOrder.js'
import { quoteItems } from '../lib/pricing.js'
import { discountFor } from '../lib/discounts.js'

const router = Router()
router.post('/validate', (req, res) => {
  const input = validateOrderItems(req.body?.items)
  if ('error' in input) return void res.status(400).json({ ok: false, error: input.error })
  const db = getDb()
  try {
    const quote = quoteItems(db, input.items)
    const result = discountFor(db, req.body.code, quote, req.body.phone)
    if (result.error) return void res.status(result.error === 'MIN_ORDER_NOT_MET' ? 400 : 404).json({ ok: false, error: result.error })
    res.json({ ok: true, data: { valid: true, subtotal: quote.subtotal, discount: result.discount, skipped: result.skipped } })
  } catch {
    res.status(400).json({ ok: false, error: 'CART_UNAVAILABLE' })
  }
})
export default router
