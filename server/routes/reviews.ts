import { Router, type Response } from 'express'
import { getDb } from '../db/index.js'
import { requireAuth } from '../middleware/auth.js'
import { reviewerName } from '../lib/reviewerName.js'
import { validateOrderSig } from './payments/core.js'

const router = Router()

type ReviewRow = { id: number; product_id: number; rating: number; comment: string | null; created_at: string; account_ar: string; account_en: string }

// Anyone can read this list. Name each column so account details never reach it.
router.get('/', (req, res) => {
  const { product_id } = req.query
  const db = getDb()
  let sql = `
    SELECT r.id, r.product_id, r.rating, r.comment, r.created_at, u.name_ar AS account_ar, u.name_en AS account_en
    FROM reviews r
    JOIN users u ON u.id = r.user_id
    WHERE r.approved = 1
  `
  const params: unknown[] = []

  if (product_id) {
    sql += ' AND r.product_id = ?'
    params.push(Number(product_id))
  }

  sql += ' ORDER BY r.created_at DESC, r.id DESC LIMIT 20'

  const rows = db.prepare(sql).all(...params) as ReviewRow[]
  res.json({ ok: true, data: rows.map(({ account_ar, account_en, ...review }) => {
    const ar = reviewerName(account_ar), en = reviewerName(account_en)
    return { ...review, name: { ar: ar ?? en, en: en ?? ar } }
  }) })
})

router.get('/mine', requireAuth, (req, res) => {
  const product = Number(req.query.product_id)
  if (!Number.isSafeInteger(product) || product <= 0) return void res.status(400).json({ ok: false, error: 'Invalid product' })
  const status = getDb().prepare(`SELECT CASE approved WHEN 1 THEN 'approved' ELSE 'pending' END
    FROM reviews WHERE product_id = ? AND user_id = ?`).pluck().get(product, req.user!.id)
  res.set('Cache-Control', 'private, no-store').json({ ok: true, data: status ?? null })
})

function submit(res: Response, userId: number, product: number, rating: number, comment?: string) {
  if (!Number.isSafeInteger(product) || product <= 0 || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    res.status(400).json({ ok: false, error: 'Missing product_id or invalid rating (1-5)' })
    return
  }
  if (comment != null && (typeof comment !== 'string' || comment.length > 1000)) {
    res.status(400).json({ ok: false, error: 'Comment too long (max 1000 characters)' })
    return
  }

  const db = getDb()
  if (!db.prepare('SELECT 1 FROM products WHERE id = ?').get(product)) {
    res.status(404).json({ ok: false, error: 'Product not found' })
    return
  }
  const result = db.prepare(`INSERT INTO reviews (product_id, user_id, rating, comment) VALUES (?, ?, ?, ?)
    ON CONFLICT(product_id, user_id) DO NOTHING`).run(product, userId, rating, comment || null)
  if (!result.changes) {
    res.status(409).json({ ok: false, error: 'You already reviewed this product' })
    return
  }

  res.set('Cache-Control', 'private, no-store').status(201).json({ ok: true, data: { id: result.lastInsertRowid } })
}

router.post('/', requireAuth, (req, res) => {
  const { product_id, rating, comment } = req.body
  submit(res, req.user!.id, product_id, rating, comment)
})

router.post('/guest', (req, res) => {
  const { order_id, sig, product_id, rating, comment } = req.body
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
  if (!db.prepare('SELECT 1 FROM order_items WHERE order_id = ? AND product_id = ?').get(Number(order_id), product_id)) {
    res.status(400).json({ ok: false, error: 'Product not in order' })
    return
  }

  submit(res, order.user_id, product_id, rating, comment)
})

export default router
