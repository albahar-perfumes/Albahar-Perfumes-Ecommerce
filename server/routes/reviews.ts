import { Router, type Response } from 'express'
import { getDb } from '../db/index.js'
import { requireAuth } from '../middleware/auth.js'
import { readReviews } from '../lib/reviews.js'
import { validateOrderSig } from './payments/core.js'

const router = Router()

router.get('/', (req, res) => {
  const { product_id } = req.query
  res.json({ ok: true, data: readReviews(product_id ? Number(product_id) : undefined) })
})

router.get('/mine', requireAuth, (req, res) => {
  const product = Number(req.query.product_id)
  if (!Number.isSafeInteger(product) || product <= 0) return void res.status(400).json({ ok: false, error: 'Invalid product' })
  const status = getDb().prepare(`SELECT CASE approved WHEN 1 THEN 'approved' ELSE 'pending' END
    FROM reviews WHERE product_id = ? AND user_id = ?`).pluck().get(product, req.user!.id)
  res.set('Cache-Control', 'private, no-store').json({ ok: true, data: status ?? null })
})

type ProductIdentity = { sku: string | null; name_en: string | null; name_ar: string | null }
type ReviewInput = { product_id: number; rating: number; comment?: string; expected_product?: ProductIdentity }

function submit(res: Response, userId: number, input: ReviewInput, purchased?: ProductIdentity) {
  const { product_id: product, rating, comment, expected_product } = input
  if (!Number.isSafeInteger(product) || product <= 0 || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    res.status(400).json({ ok: false, error: 'Missing product_id or invalid rating (1-5)' })
    return
  }
  if (comment != null && (typeof comment !== 'string' || comment.length > 1000)) {
    res.status(400).json({ ok: false, error: 'Comment too long (max 1000 characters)' })
    return
  }

  const db = getDb()
  const result = db.transaction(() => {
    const current = db.prepare<[number], ProductIdentity>('SELECT sku, name_en, name_ar FROM products WHERE id = ?').get(product)
    if (!current) return 'missing'
    // Match the catalogue's replacement rule. Legacy lines can lack a snapshot.
    const replaced = [purchased, expected_product].some(previous => previous &&
      previous.sku != null && previous.name_en != null && previous.name_ar != null &&
      previous.sku !== current.sku && previous.name_en !== current.name_en && previous.name_ar !== current.name_ar)
    if (replaced) return 'changed'
    return db.prepare(`INSERT INTO reviews (product_id, user_id, rating, comment) VALUES (?, ?, ?, ?)
      ON CONFLICT(product_id, user_id) DO NOTHING`).run(product, userId, rating, comment || null)
  }).immediate()
  if (result === 'missing') {
    res.status(404).json({ ok: false, error: 'Product not found' })
    return
  }
  if (result === 'changed') {
    res.status(409).json({ ok: false, error: 'REVIEW_PRODUCT_CHANGED' })
    return
  }
  if (!result.changes) {
    res.status(409).json({ ok: false, error: 'You already reviewed this product' })
    return
  }

  res.set('Cache-Control', 'private, no-store').status(201).json({ ok: true, data: { id: result.lastInsertRowid } })
}

router.post('/', requireAuth, (req, res) => {
  submit(res, req.user!.id, req.body)
})

router.post('/guest', (req, res) => {
  const { order_id, sig, product_id } = req.body
  if (!order_id || !sig) {
    res.status(400).json({ ok: false, error: 'Order ID and signature are required' })
    return
  }
  if (!validateOrderSig(Number(order_id), String(sig))) {
    res.status(401).json({ ok: false, error: 'Invalid order signature' })
    return
  }
  if (!Number.isSafeInteger(product_id)) return void res.status(400).json({ ok: false, error: 'Invalid product' })

  const db = getDb()
  const order = db.prepare('SELECT user_id, status, payment_status FROM orders WHERE id = ?').get(Number(order_id)) as
    { user_id: number; status: string; payment_status: string } | undefined
  if (!order) {
    res.status(404).json({ ok: false, error: 'Order not found' })
    return
  }
  if (order.payment_status !== 'paid' || !['confirmed', 'packed', 'dispatched', 'delivered'].includes(order.status)) {
    res.status(400).json({ ok: false, error: 'Order must be paid and confirmed to leave a review' })
    return
  }
  const purchased = db.prepare<[number, number], ProductIdentity>(`SELECT product_sku AS sku, product_name_en AS name_en, product_name_ar AS name_ar
    FROM order_items WHERE order_id = ? AND product_id = ?`).get(Number(order_id), product_id)
  if (!purchased) {
    res.status(400).json({ ok: false, error: 'Product not in order' })
    return
  }

  submit(res, order.user_id, req.body, purchased)
})

export default router
