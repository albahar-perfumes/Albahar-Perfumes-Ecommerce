import { Router } from 'express'
import { requirePermission } from '../../middleware/auth.js'
import { getDb } from '../../db/index.js'

const router = Router()
const editProducts = requirePermission('edit_products_and_stock')

router.get('/categories', editProducts, (_req, res) => {
  const db = getDb()
  const categories = db.prepare('SELECT * FROM categories ORDER BY id ASC').all()
  res.json({ ok: true, data: categories })
})

router.post('/categories', editProducts, (req, res) => {
  const db = getDb()
  const { name_ar, name_en, slug, parent_id } = req.body
  if (!name_ar || !name_en || !slug) {
    res.status(400).json({ ok: false, error: 'name_ar, name_en, slug required' })
    return
  }
  try {
    const result = db.prepare('INSERT INTO categories (name_ar, name_en, slug, parent_id) VALUES (?, ?, ?, ?)')
      .run(name_ar, name_en, slug, parent_id || null)
    const cat = db.prepare('SELECT * FROM categories WHERE id = ?').get(result.lastInsertRowid)
    res.status(201).json({ ok: true, data: cat })
  } catch (err: unknown) {
    console.error('Failed to create category:', err)
    res.status(400).json({ ok: false, error: 'Failed to create category. Check for duplicate slug or invalid data.' })
  }
})

router.put('/categories/:id', editProducts, (req, res) => {
  const db = getDb()
  const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(req.params.id)) as Record<string, unknown> | undefined
  if (!existing) {
    res.status(404).json({ ok: false, error: 'Category not found' })
    return
  }
  const { name_ar, name_en, slug, parent_id } = req.body
  if (!name_ar || !name_en || !slug) {
    res.status(400).json({ ok: false, error: 'name_ar, name_en, slug required' })
    return
  }
  try {
    db.prepare('UPDATE categories SET name_ar = ?, name_en = ?, slug = ?, parent_id = ? WHERE id = ?')
      .run(name_ar, name_en, slug, parent_id != null ? parent_id : null, Number(req.params.id))
    const cat = db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(req.params.id))
    res.json({ ok: true, data: cat })
  } catch (err: unknown) {
    console.error('Failed to update category:', err)
    res.status(400).json({ ok: false, error: 'Failed to update category. Check for duplicate slug or invalid data.' })
  }
})

router.delete('/categories/:id', editProducts, (req, res) => {
  const db = getDb()
  const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(req.params.id))
  if (!existing) {
    res.status(404).json({ ok: false, error: 'Category not found' })
    return
  }
  if (db.prepare('SELECT 1 FROM categories WHERE parent_id = ? LIMIT 1').get(Number(req.params.id))) {
    res.status(409).json({ ok: false, error: 'Move child categories before deleting their parent' })
    return
  }
  db.transaction(() => {
    db.prepare('UPDATE products SET category_id = NULL WHERE category_id = ?').run(Number(req.params.id))
    db.prepare('DELETE FROM categories WHERE id = ?').run(Number(req.params.id))
  })()
  res.json({ ok: true, data: null })
})

export default router
