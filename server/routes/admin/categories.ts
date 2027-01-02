import { Router } from 'express'
import { z } from 'zod'
import { requirePermission } from '../../middleware/auth.js'
import { getDb } from '../../db/index.js'

const router = Router()
const editProducts = requirePermission('edit_products_and_stock')

function validParent(parentId: unknown, categoryId: number | null = null) {
  if (parentId == null) return true
  // UNION stops at repeated rows, so an existing cycle never reaches a root.
  return getDb().prepare(`
    WITH RECURSIVE ancestors AS (
      SELECT id, parent_id FROM categories WHERE id = ?
      UNION
      SELECT c.id, c.parent_id FROM categories c JOIN ancestors a ON c.id = a.parent_id
    )
    SELECT 1 FROM ancestors WHERE parent_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM ancestors WHERE id = ?)
  `).get(parentId, categoryId) !== undefined
}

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
    if (!validParent(parent_id)) {
      res.status(400).json({ ok: false, error: 'Choose a valid parent category' })
      return
    }
    const result = db.prepare('INSERT INTO categories (name_ar, name_en, slug, parent_id) VALUES (?, ?, ?, ?)')
      .run(name_ar, name_en, slug, parent_id || null)
    const cat = db.prepare('SELECT * FROM categories WHERE id = ?').get(result.lastInsertRowid)
    res.status(201).json({ ok: true, data: cat })
  } catch (err: unknown) {
    console.error('Failed to create category:', err)
    res.status(400).json({ ok: false, error: 'Failed to create category. Check for duplicate slug or invalid data.' })
  }
})

const categoryFields = z.object({
  name_ar: z.string().min(1), name_en: z.string().min(1), slug: z.string().min(1),
  parent_id: z.int().nullable(),
})
const keys = ['name_ar', 'name_en', 'slug', 'parent_id'] as const
const categoryEdit = categoryFields.extend({
  parent_id: categoryFields.shape.parent_id.optional(),
  original: categoryFields.optional(),
})

router.put('/categories/:id', editProducts, (req, res) => {
  const db = getDb()
  const id = Number(req.params.id)
  const parsed = categoryEdit.safeParse(req.body)
  if (!parsed.success) return void res.status(400).json({ ok: false, error: 'Invalid category edit' })
  try {
    const result = db.transaction(() => {
      const current = db.prepare<[number], z.infer<typeof categoryFields>>('SELECT * FROM categories WHERE id = ?').get(id)
      if (!current) return { status: 404, error: 'Category not found' }

      // Compare with the row the editor opened. Older clients supply only the values to write.
      const { original = current, parent_id = original.parent_id, ...fields } = parsed.data
      const draft = { ...fields, parent_id }
      if (keys.some(key => draft[key] !== original[key] && current[key] !== original[key] && current[key] !== draft[key])) {
        return { status: 409, error: 'Category changed' }
      }
      const merged = (key: typeof keys[number]) => draft[key] === original[key] ? current[key] : draft[key]
      const slug = merged('slug')
      if (current.slug === 'services' && slug !== 'services') {
        return { status: 400, error: 'The Services page requires the services slug' }
      }
      const parent = merged('parent_id')
      if (!validParent(parent, id)) return { status: 400, error: 'Choose a valid parent category' }
      const data = db.prepare('UPDATE categories SET name_ar = ?, name_en = ?, slug = ?, parent_id = ? WHERE id = ? RETURNING *')
        .get(merged('name_ar'), merged('name_en'), slug, parent, id)
      return { data }
    }).immediate()
    if (result.status) return void res.status(result.status).json({ ok: false, error: result.error })
    res.json({ ok: true, data: result.data })
  } catch (err: unknown) {
    console.error('Failed to update category:', err)
    res.status(400).json({ ok: false, error: 'Failed to update category. Check for duplicate slug or invalid data.' })
  }
})

const categoryDelete = z.strictObject({ original: categoryFields.optional() })

router.delete('/categories/:id', editProducts, (req, res) => {
  const db = getDb()
  const id = Number(req.params.id)
  const parsed = categoryDelete.safeParse(req.body ?? {})
  if (!parsed.success) return void res.status(400).json({ ok: false, error: 'Invalid category confirmation' })
  const { original } = parsed.data
  const failure = db.transaction(() => {
    const current = db.prepare<[number], z.infer<typeof categoryFields>>('SELECT * FROM categories WHERE id = ?').get(id)
    if (!current) return { status: 404, error: 'Category not found' }
    if (original && keys.some(key => current[key] !== original[key])) return { status: 409, error: 'CATEGORY_CHANGED' }
    if (db.prepare('SELECT 1 FROM categories WHERE parent_id = ? LIMIT 1').get(id)) {
      return { status: 409, error: 'Move child categories before deleting their parent' }
    }
    db.prepare('UPDATE products SET category_id = NULL WHERE category_id = ?').run(id)
    db.prepare('DELETE FROM categories WHERE id = ?').run(id)
  }).immediate()
  if (failure) return void res.status(failure.status).json({ ok: false, error: failure.error })
  res.json({ ok: true, data: null })
})

export default router
