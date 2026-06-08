import { Router } from 'express'
import { getDb } from '../db/index.js'

const router = Router()

router.get('/validate', (req, res) => {
  const { code, cart_total } = req.query
  if (!code) {
    res.status(400).json({ ok: false, error: 'code required' })
    return
  }
  const db = getDb()
  const coupon = db.prepare('SELECT * FROM coupons WHERE code = ?').get((code as string).toUpperCase()) as Record<string, unknown> | undefined
  if (!coupon) {
    res.status(404).json({ ok: false, error: 'COUPON_NOT_FOUND' })
    return
  }
  if (!coupon.active) {
    res.status(404).json({ ok: false, error: 'COUPON_INACTIVE' })
    return
  }
  if (coupon.expires_at) {
    const now = new Date()
    const expiry = new Date(coupon.expires_at as string)
    if (now > expiry) {
      res.status(404).json({ ok: false, error: 'COUPON_EXPIRED' })
      return
    }
  }
  if (coupon.usage_limit && (coupon.used_count as number) >= (coupon.usage_limit as number)) {
    res.status(404).json({ ok: false, error: 'COUPON_USAGE_EXHAUSTED' })
    return
  }
  const minOrder = Number(coupon.min_order || 0)
  if (minOrder > 0) {
    if (cart_total === undefined || cart_total === null || cart_total === '') {
      res.status(400).json({ ok: false, error: 'COUPON_MISSING_CART_TOTAL' })
      return
    }
    const total = Number(cart_total)
    if (isNaN(total)) {
      res.status(400).json({ ok: false, error: 'COUPON_MISSING_CART_TOTAL' })
      return
    }
    if (total < minOrder) {
      res.status(400).json({ ok: false, error: 'MIN_ORDER_NOT_MET', data: { min_order: minOrder } })
      return
    }
  }
  res.json({ ok: true, data: { valid: true, coupon } })
})

export default router
