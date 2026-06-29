import { Router } from 'express'
import { getDb } from '../db/index.js'

const router = Router()

router.get('/', (_req, res) => {
  const db = getDb()
  const categories = db.prepare('SELECT * FROM categories ORDER BY name_ar').all()
  res.set('Cache-Control', 'public, max-age=300')
  res.json({ ok: true, data: categories })
})

export default router
