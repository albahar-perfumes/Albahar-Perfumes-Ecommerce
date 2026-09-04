import { Router } from 'express'
import { getDb } from '../../db/index.js'
import { sanitizeSearchQuery } from '../../lib/search.js'
import { searchProducts, indexProduct, unindexProduct } from '../../lib/elasticsearch.js'
import { logAdminAction } from '../../lib/audit.js'
import { EFFECTIVE_STOCK_SQL } from '../../lib/stock.js'

const router = Router()

router.get('/products', async (req, res) => {
  const db = getDb()
  const { q } = req.query
  // Unaliased `products` table: EFFECTIVE_STOCK_SQL references products.id.
  let sql = `SELECT products.*, c.name_ar as category_name_ar, c.name_en as category_name_en,
    ${EFFECTIVE_STOCK_SQL} AS effective_stock,
    EXISTS(SELECT 1 FROM product_variants pv WHERE pv.product_id = products.id) AS has_variants
    FROM products LEFT JOIN categories c ON c.id = products.category_id`
  const params: unknown[] = []
  if (q) {
    const sanitized = sanitizeSearchQuery(q as string)
    if (sanitized) {
      const ids = await searchProducts(sanitized)
      if (ids !== null) {
        if (ids.length > 0) {
          const placeholders = ids.map(() => '?').join(',')
          sql += ` WHERE products.id IN (${placeholders})`
          params.push(...ids)
        } else {
          sql += ' WHERE 1=0'
        }
      }
    }
  }
  sql += ' ORDER BY products.id DESC LIMIT ? OFFSET ?'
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

  // The whole-product ledger is sealed: a product with a size ladder cannot
  // consume or be written to through products.stock — sizes own it.
  if (body.stock !== undefined) {
    const hasVariants = db.prepare('SELECT EXISTS(SELECT 1 FROM product_variants WHERE product_id = ?) AS has_variants')
      .get(Number(req.params.id)) as { has_variants: number }
    if (hasVariants.has_variants) {
      res.status(409).json({ ok: false, error: 'Product has size variants — stock is managed per size' })
      return
    }
  }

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

// ---- Variant CRUD: the runtime seam for humans to override policy output ----

router.get('/products/:id/variants', (req, res) => {
  const db = getDb()
  const product = db.prepare('SELECT id FROM products WHERE id = ?').get(Number(req.params.id)) as { id: number } | undefined
  if (!product) {
    res.status(404).json({ ok: false, error: 'Product not found' })
    return
  }
  const variants = db.prepare('SELECT * FROM product_variants WHERE product_id = ? ORDER BY price ASC').all(product.id)
  res.json({ ok: true, data: variants })
})

function validateVariantInput(body: Record<string, unknown>, { partial = false } = {}): string | null {
  if (!partial || body.name_en !== undefined) {
    if (typeof body.name_en !== 'string' || !body.name_en.trim()) return 'name_en required'
  }
  if (!partial || body.name_ar !== undefined) {
    if (typeof body.name_ar !== 'string' || !body.name_ar.trim()) return 'name_ar required'
  }
  if (body.price !== undefined && body.price !== null && (typeof body.price !== 'number' || body.price < 0)) return 'price must be a non-negative number'
  if (body.stock !== undefined && (typeof body.stock !== 'number' || body.stock < 0 || !Number.isInteger(body.stock))) return 'stock must be a non-negative integer'
  return null
}

router.post('/products/:id/variants', (req, res) => {
  const db = getDb()
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(req.params.id)) as Record<string, unknown> | undefined
  if (!product) {
    res.status(404).json({ ok: false, error: 'Product not found' })
    return
  }
  const { name_en, name_ar, sku, price, stock } = req.body as Record<string, unknown>
  const invalid = validateVariantInput(req.body)
  if (invalid) {
    res.status(400).json({ ok: false, error: invalid })
    return
  }
  if (typeof sku !== 'string' || !sku.trim()) {
    res.status(400).json({ ok: false, error: 'sku required' })
    return
  }
  try {
    const result = db.prepare('INSERT INTO product_variants (product_id, name_ar, name_en, price, stock, sku) VALUES (?, ?, ?, ?, ?, ?)')
      .run(product.id, name_ar, name_en, price ?? null, stock ?? 0, sku.trim())
    // Keep the sitemap's lastmod honest when variant stock/price changes.
    db.prepare("UPDATE products SET updated_at = datetime('now') WHERE id = ?").run(product.id)
    logAdminAction((req.user!).id, 'variant_create', 'product_variant', Number(result.lastInsertRowid))
    indexProduct(product)
    res.status(201).json({ ok: true, data: db.prepare('SELECT * FROM product_variants WHERE id = ?').get(result.lastInsertRowid) })
  } catch (e: unknown) {
    if (e && typeof e === 'object' && 'code' in e && (e as Record<string, unknown>).code === 'SQLITE_CONSTRAINT') {
      res.status(409).json({ ok: false, error: 'Duplicate variant SKU' })
    } else {
      throw e
    }
  }
})

router.put('/variants/:id', (req, res) => {
  const db = getDb()
  const existing = db.prepare('SELECT * FROM product_variants WHERE id = ?').get(Number(req.params.id)) as Record<string, unknown> | undefined
  if (!existing) {
    res.status(404).json({ ok: false, error: 'Variant not found' })
    return
  }
  const invalid = validateVariantInput(req.body, { partial: true })
  if (invalid) {
    res.status(400).json({ ok: false, error: invalid })
    return
  }
  const fields = ['name_ar', 'name_en', 'price', 'stock'].filter((f) => (req.body as Record<string, unknown>)[f] !== undefined)
  if (fields.length === 0) {
    res.status(400).json({ ok: false, error: 'No fields to update' })
    return
  }
  const setClause = fields.map((f) => `${f} = ?`).join(', ')
  const values = fields.map((f) => {
    if (f === 'price' || f === 'stock') return (req.body as Record<string, unknown>)[f] as number
    return (req.body as Record<string, unknown>)[f]
  })
  values.push(existing.id)
  db.prepare(`UPDATE product_variants SET ${setClause} WHERE id = ?`).run(...values)
  db.prepare("UPDATE products SET updated_at = datetime('now') WHERE id = ?").run(existing.product_id)
  logAdminAction((req.user!).id, 'variant_update', 'product_variant', existing.id as number)
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(existing.product_id)
  indexProduct(product as Record<string, unknown>)
  res.json({ ok: true, data: db.prepare('SELECT * FROM product_variants WHERE id = ?').get(existing.id) })
})

router.delete('/variants/:id', (req, res) => {
  const db = getDb()
  const existing = db.prepare('SELECT * FROM product_variants WHERE id = ?').get(Number(req.params.id)) as Record<string, unknown> | undefined
  if (!existing) {
    res.status(404).json({ ok: false, error: 'Variant not found' })
    return
  }
  try {
    db.prepare('DELETE FROM product_variants WHERE id = ?').run(existing.id)
  } catch (e: unknown) {
    if (e && typeof e === 'object' && 'code' in e && (e as Record<string, unknown>).code === 'SQLITE_CONSTRAINT') {
      res.status(409).json({ ok: false, error: 'Cannot delete variant — it has order history' })
      return
    }
    throw e
  }
  logAdminAction((req.user!).id, 'variant_delete', 'product_variant', existing.id as number)
  db.prepare("UPDATE products SET updated_at = datetime('now') WHERE id = ?").run(existing.product_id)
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(existing.product_id)
  indexProduct(product as Record<string, unknown>)
  res.json({ ok: true, data: null })
})

export default router
