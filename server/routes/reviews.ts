import { Router } from 'express'
import { getDb } from '../db/index.js'
import { requireAuth } from '../middleware/auth.js'
import { validateOrderSig } from './payments/core.js'

const router = Router()

router.get('/', (req, res) => {
  const { product_id } = req.query
  const db = getDb()
  let sql = `
    SELECT r.*, u.name_ar as user_name_ar, u.name_en as user_name_en
    FROM reviews r
    JOIN users u ON u.id = r.user_id
  `
  const params: unknown[] = []

  if (product_id) {
    sql += ' WHERE r.product_id = ?'
    params.push(Number(product_id))
  }

  sql += ' ORDER BY r.created_at DESC, r.id DESC LIMIT 20'

  const reviews = db.prepare(sql).all(...params)
  // The customer's review can be older than the displayed page.
  const hasReviewed = !!(product_id && req.user && db.prepare(
    'SELECT 1 FROM reviews WHERE product_id = ? AND user_id = ?',
  ).get(Number(product_id), req.user.id))
  res.set('Cache-Control', 'private, no-store').json({ ok: true, data: reviews, hasReviewed })
})

router.post('/', requireAuth, (req, res) => {
  const { product_id, rating, comment } = req.body
  if (!product_id || !rating || rating < 1 || rating > 5) {
    res.status(400).json({ ok: false, error: 'Missing product_id or invalid rating (1-5)' })
    return
  }
  if (comment && comment.length > 1000) {
    res.status(400).json({ ok: false, error: 'Comment too long (max 1000 characters)' })
    return
  }

  const db = getDb()
  const existing = db.prepare(
    'SELECT id FROM reviews WHERE product_id = ? AND user_id = ?'
  ).get(product_id, req.user!.id)

  if (existing) {
    res.status(409).json({ ok: false, error: 'You already reviewed this product' })
    return
  }

  const txn = db.transaction(() => {
    const result = db.prepare(
      'INSERT INTO reviews (product_id, user_id, rating, comment) VALUES (?, ?, ?, ?)'
    ).run(product_id, req.user!.id, rating, comment || null)
    return result.lastInsertRowid
  })

  const rowId = txn()
  if (rowId === null) {
    res.status(409).json({ ok: false, error: 'You already reviewed this product' })
    return
  }

  const review = db.prepare(`
    SELECT r.*, u.name_ar as user_name_ar, u.name_en as user_name_en
    FROM reviews r
    JOIN users u ON u.id = r.user_id
    WHERE r.id = ?
  `).get(rowId)

  res.status(201).json({ ok: true, data: review })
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
  if (!product_id || !rating || rating < 1 || rating > 5) {
    res.status(400).json({ ok: false, error: 'Missing product_id or invalid rating (1-5)' })
    return
  }
  if (comment && comment.length > 1000) {
    res.status(400).json({ ok: false, error: 'Comment too long (max 1000 characters)' })
    return
  }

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

  const existing = db.prepare(
    'SELECT id FROM reviews WHERE product_id = ? AND user_id = ?'
  ).get(product_id, order.user_id)

  if (existing) {
    res.status(409).json({ ok: false, error: 'You already reviewed this product' })
    return
  }

  const txn = db.transaction(() => {
    const result = db.prepare(
      'INSERT INTO reviews (product_id, user_id, rating, comment) VALUES (?, ?, ?, ?)'
    ).run(product_id, order.user_id, rating, comment || null)
    return result.lastInsertRowid
  })

  const rowId = txn()
  if (rowId === null) {
    res.status(409).json({ ok: false, error: 'You already reviewed this product' })
    return
  }

  const review = db.prepare(`
    SELECT r.*, u.name_ar as user_name_ar, u.name_en as user_name_en
    FROM reviews r
    JOIN users u ON u.id = r.user_id
    WHERE r.id = ?
  `).get(rowId)

  res.status(201).json({ ok: true, data: review })
})

export default router
