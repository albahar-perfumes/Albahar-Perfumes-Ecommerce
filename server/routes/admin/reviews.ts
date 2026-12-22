import { Router } from 'express'
import { requirePermission } from '../../middleware/auth.js'
import { getDb } from '../../db/index.js'

const router = Router()

router.get('/reviews', requirePermission('manage_reviews'), (req, res) => {
  const db = getDb()
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50))
  const reviews = db.prepare(`SELECT r.*, p.name_ar as product_name_ar, p.name_en as product_name_en,
    u.name_ar as user_name_ar, u.name_en as user_name_en
    FROM reviews r JOIN products p ON p.id = r.product_id JOIN users u ON u.id = r.user_id
    ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`).all(limit, (page - 1) * limit)
  const countRow = db.prepare('SELECT COUNT(*) as total FROM reviews').get() as { total: number }
  res.set('Cache-Control', 'private, no-store').json({ ok: true, data: reviews, total: countRow.total, page, limit })
})

router.post('/reviews/:id/approve', requirePermission('manage_reviews'), (req, res) => {
  const result = getDb().prepare('UPDATE reviews SET approved = 1 WHERE id = ?').run(Number(req.params.id))
  if (!result.changes) return void res.status(404).json({ ok: false, error: 'Review not found' })
  res.json({ ok: true, data: null })
})

router.delete('/reviews/:id', requirePermission('manage_reviews'), (req, res) => {
  const db = getDb()
  const existing = db.prepare('SELECT * FROM reviews WHERE id = ?').get(Number(req.params.id))
  if (!existing) {
    res.status(404).json({ ok: false, error: 'Review not found' })
    return
  }
  db.transaction(() => {
    db.prepare('DELETE FROM reviews WHERE id = ?').run(Number(req.params.id))
  })()
  res.json({ ok: true, data: null })
})

export default router
