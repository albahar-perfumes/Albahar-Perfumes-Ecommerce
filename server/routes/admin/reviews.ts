import { Router } from 'express'
import { getDb } from '../../db/index.js'

const router = Router()

router.get('/reviews', (_req, res) => {
  const db = getDb()
  const reviews = db.prepare(`SELECT r.*, p.name_ar as product_name_ar, p.name_en as product_name_en,
    u.name_ar as user_name_ar, u.name_en as user_name_en
    FROM reviews r JOIN products p ON p.id = r.product_id JOIN users u ON u.id = r.user_id
    ORDER BY r.created_at DESC`).all()
  res.json({ ok: true, data: reviews })
})

router.delete('/reviews/:id', (req, res) => {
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
