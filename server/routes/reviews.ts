import { Router } from 'express'
import { getDb } from '../db/index.js'
import { requireAuth } from '../middleware/auth.js'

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

  sql += ' ORDER BY r.created_at DESC LIMIT 20'

  const reviews = db.prepare(sql).all(...params)
  res.set('Cache-Control', 'public, max-age=120')
  res.json({ ok: true, data: reviews })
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

export default router
