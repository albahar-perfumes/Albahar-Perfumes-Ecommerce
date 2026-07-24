import { Router } from 'express'
import { getDb } from '../../db/index.js'
import { sanitizeSearchQuery } from '../../lib/search.js'
import { searchProducts, indexProduct, unindexProduct } from '../../lib/elasticsearch.js'

const router = Router()

router.get('/products', async (req, res) => {
  const db = getDb()
  const { q } = req.query
  let sql = `SELECT p.*, c.name_ar as category_name_ar, c.name_en as category_name_en
    FROM products p LEFT JOIN categories c ON c.id = p.category_id`
  const params: unknown[] = []
  if (q) {
    const sanitized = sanitizeSearchQuery(q as string)
    if (sanitized) {
      const ids = await searchProducts(sanitized)
      if (ids !== null) {
        if (ids.length > 0) {
          const placeholders = ids.map(() => '?').join(',')
          sql += ` WHERE p.id IN (${placeholders})`
          params.push(...ids)
        } else {
          sql += ' WHERE 1=0'
        }
      }
    }
  }
  sql += ' ORDER BY p.id DESC LIMIT ? OFFSET ?'
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50))
  params.push(limit, (page - 1) * limit)
  const products = db.prepare(sql).all(...params)
  const countRow = db.prepare('SELECT COUNT(*) as total FROM products').get() as { total: number }
  res.json({ ok: true, data: products, total: countRow.total, page, limit })
})

router.post('/products', (req, res) => {
  const db = getDb()
  const { sku, name_ar, name_en, description_ar, description_en, price, wholesale_price, category_id, tags, concentration, volume, stock, images, slug: bodySlug, featured, origin, meta_title_ar, meta_title_en, meta_description_ar, meta_description_en } = req.body
  if (!sku || !name_ar || !name_en) {
    res.status(400).json({ ok: false, error: 'sku, name_ar, name_en required' })
    return
  }
  if (typeof price === 'number' && price < 0) {
    res.status(400).json({ ok: false, error: 'Price cannot be negative' })
    return
  }
  if (typeof stock === 'number' && stock < 0) {
    res.status(400).json({ ok: false, error: 'Stock cannot be negative' })
    return
  }
  const slug = bodySlug || name_en.toLowerCase()
    .replace(/[-–—|/\\]/g, ' ')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  try {
    const result = db.prepare(`INSERT INTO products (sku, name_ar, name_en, description_ar, description_en, price, wholesale_price, category_id, tags, concentration, volume, stock, images, slug, featured, origin, meta_title_ar, meta_title_en, meta_description_ar, meta_description_en)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      sku, name_ar, name_en, description_ar || '', description_en || '', typeof price === 'number' ? price : 0,
      wholesale_price ?? null, category_id || null, tags || null, concentration || null, volume || null,
      typeof stock === 'number' ? stock : 0, images ? JSON.stringify(images) : null, slug, featured ? 1 : 0, origin || null,
      meta_title_ar || null, meta_title_en || null, meta_description_ar || null, meta_description_en || null,
    )
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(result.lastInsertRowid)
    indexProduct(product as Record<string, unknown>)
    res.status(201).json({ ok: true, data: product })
  } catch (err: unknown) {
    console.error('Failed to create product:', err)
    res.status(400).json({ ok: false, error: 'Failed to create product. Check for duplicate SKU or invalid data.' })
  }
})

router.put('/products/:id', (req, res) => {
  const db = getDb()
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(req.params.id))
  if (!existing) {
    res.status(404).json({ ok: false, error: 'Product not found' })
    return
  }
  const body = req.body
  
  const fields = ['sku', 'name_ar', 'name_en', 'description_ar', 'description_en', 'price', 'wholesale_price', 'category_id', 'tags', 'concentration', 'volume', 'stock', 'images', 'slug', 'featured', 'origin', 'meta_title_ar', 'meta_title_en', 'meta_description_ar', 'meta_description_en']
  const updates = fields.filter((f) => body[f] !== undefined)
  if (updates.length === 0) {
    res.status(400).json({ ok: false, error: 'No fields to update' })
    return
  }
  const setClause = updates.map((f) => `${f} = ?`).join(', ')
  const values = updates.map((f) => {
    if (f === 'featured') return body[f] ? 1 : 0
    if (f === 'images') return Array.isArray(body[f]) ? JSON.stringify(body[f]) : body[f]
    if (f === 'price' || f === 'wholesale_price' || f === 'stock' || f === 'category_id') {
      const n = Number(body[f])
      if (body[f] != null && isNaN(n)) return null
      return body[f] == null ? null : n
    }
    return body[f]
  })
  values.push(Number(req.params.id))
  db.prepare(`UPDATE products SET ${setClause}, updated_at = datetime('now') WHERE id = ?`).run(...values)
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(req.params.id))
  indexProduct(product as Record<string, unknown>)
  res.json({ ok: true, data: product })
})

router.delete('/products/:id', (req, res) => {
  const db = getDb()
  const id = Number(req.params.id)
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id)
  if (!existing) {
    res.status(404).json({ ok: false, error: 'Product not found' })
    return
  }
  try {
    db.prepare('DELETE FROM products WHERE id = ?').run(id)
    unindexProduct(id)
    res.json({ ok: true, data: null })
  } catch (e: unknown) {
    if (e && typeof e === 'object' && 'code' in e && (e as Record<string, unknown>).code === 'SQLITE_CONSTRAINT') {
      res.status(409).json({ ok: false, error: 'Cannot delete product — it has order history' })
    } else {
      throw e
    }
  }
})

export default router
