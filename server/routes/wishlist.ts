import { Router } from 'express'
import { getDb } from '../db/index.js'
import { requireAuth } from '../middleware/auth.js'

const router = Router()

router.use(requireAuth, (_req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store')
  next()
})

function saved(userId: number) {
  const data = getDb().prepare('SELECT product_id FROM wishlist WHERE user_id=? ORDER BY rowid DESC').pluck().all(userId)
  return { ok: true, data }
}

router.get('/', (req, res) => {
  res.json(saved(req.user!.id))
})

router.post('/merge', (req, res) => {
  const ids: unknown = req.body?.product_ids
  if (!Array.isArray(ids) || ids.length > 100 || !ids.every(id => Number.isSafeInteger(id) && id > 0)) {
    return void res.status(400).json({ ok: false, error: 'Invalid product IDs' })
  }
  // A product may have been deleted since the guest saved it. Keep the rest.
  const db = getDb()
  const insert = db.prepare('INSERT OR IGNORE INTO wishlist (user_id, product_id) SELECT ?, id FROM products WHERE id=?')
  const userId = req.user!.id
  db.transaction(() => {
    for (const id of new Set(ids.reverse())) insert.run(userId, id)
  })()
  res.json(saved(userId))
})

router.put('/:id', (req, res) => {
  const id = Number(req.params.id)
  const db = getDb()
  if (!Number.isSafeInteger(id) || id < 1 || !db.prepare('SELECT 1 FROM products WHERE id=?').get(id)) {
    return void res.status(404).json({ ok: false, error: 'Product not found' })
  }
  db.prepare('INSERT OR IGNORE INTO wishlist (user_id, product_id) VALUES (?, ?)').run(req.user!.id, id)
  res.json(saved(req.user!.id))
})

router.delete('/:id', (req, res) => {
  getDb().prepare('DELETE FROM wishlist WHERE user_id=? AND product_id=?').run(req.user!.id, req.params.id)
  res.json(saved(req.user!.id))
})

export default router
