import { Router, type Request } from 'express'
import { z } from 'zod'
import { requirePermission } from '../../middleware/auth.js'
import { getDb } from '../../db/index.js'
import { productSearchFilter, RANKED_ORDER } from '../../lib/search.js'
import { indexProduct, unindexProduct } from '../../lib/elasticsearch.js'
import { auditDocuments, auditPrices, auditPricing, logAdminAction } from '../../lib/audit.js'
import { EFFECTIVE_STOCK_SQL, LOW_SIZES_SQL } from '../../lib/stock.js'

const router = Router()
const editProducts = requirePermission('edit_products_and_stock')
const readProducts = requirePermission('edit_products_and_stock', 'edit_wholesale_prices')
const editFields = requirePermission(req => Object.keys(req.body ?? {}).some(key => key !== 'wholesale_price')
  ? 'edit_products_and_stock' : 'edit_wholesale_prices')
const checkPrices = requirePermission(req => req.body?.wholesale_price !== undefined ? 'edit_wholesale_prices' : 'edit_products_and_stock')

const text = z.string().trim().max(4000)
const localized = z.object({ ar: text, en: text }).strict().partial()
const productDetails = z.object({
  top: localized, heart: localized, base: localized, ingredients: localized, usage: localized,
  faq: z.array(z.object({ question: localized, answer: localized }).strict()).max(20),
  alt: z.record(z.string(), localized),
}).strict().partial()

type ProductRow = { images: string | null; details: string; details_version: number; [key: string]: unknown }

/** Staff who cannot edit wholesale prices do not see them either. */
function visible<T extends object>(req: Request, row: T) {
  if (req.user!.permissions.includes('edit_wholesale_prices')) return row
  const { wholesale_price: _wholesale, ...rest } = row as T & { wholesale_price?: unknown }
  return rest
}

function adminProduct(req: Request, row: ProductRow) {
  return visible(req, { ...row, details: JSON.parse(row.details) })
}

function serializeDetails(value: unknown, images: unknown) {
  const parsed = productDetails.safeParse(value)
  if (!parsed.success) return null
  const details = parsed.data
  if (details.alt) {
    // The create form sends an array, while edits can send the stored JSON string.
    let files = images
    if (typeof files === 'string') {
      try { files = JSON.parse(files) } catch { return null }
    }
    const names = new Set(Array.isArray(files) ? files : [])
    details.alt = Object.fromEntries(Object.entries(details.alt).filter(([name]) => names.has(name)))
  }
  return JSON.stringify(details)
}

function validateAmounts({ price, wholesale_price, stock }: Record<string, unknown>): string | null {
  for (const value of [price, wholesale_price === null ? undefined : wholesale_price]) {
    if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value) || value < 0)) {
      return 'Prices must be non-negative numbers'
    }
  }
  if (stock !== undefined && (typeof stock !== 'number' || !Number.isSafeInteger(stock) || stock < 0)) {
    return 'Stock must be a non-negative whole number'
  }
  return null
}

/** Orders can change the stock while staff edit it, so an editor also sends the quantity it showed them. */
function stockChanged(body: { stock?: number; stock_was?: number }, current: unknown) {
  return body.stock !== undefined && body.stock_was !== undefined && body.stock_was !== current
}

router.get('/products', readProducts, async (req, res) => {
  const db = getDb()
  const { q } = req.query
  // Unaliased `products` table: EFFECTIVE_STOCK_SQL references products.id.
  let sql = `SELECT products.*, c.name_ar as category_name_ar, c.name_en as category_name_en,
    ${EFFECTIVE_STOCK_SQL} AS effective_stock,
    EXISTS(SELECT 1 FROM product_variants pv WHERE pv.product_id = products.id) AS has_variants
    FROM products LEFT JOIN categories c ON c.id = products.category_id`
  const filter = q ? await productSearchFilter(String(q)) : { sql: '1', params: [], ranked: undefined }
  const params: unknown[] = [...filter.params]
  let where = `(${filter.sql})`
  if (req.query.low === '1') where += ` AND ${LOW_SIZES_SQL}`
  if (req.query.id) {
    where += ' AND products.id = ?'
    params.push(Number(req.query.id))
  }
  sql += ` WHERE ${where}`
  sql += `${filter.ranked ? RANKED_ORDER : ' ORDER BY products.id DESC'} LIMIT ? OFFSET ?`
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50))
  const products = db.prepare<unknown[], ProductRow>(sql).all(...params, ...(filter.ranked ? [filter.ranked] : []), limit, (page - 1) * limit)
  const sizes = db.prepare<unknown[], { id: number }>('SELECT * FROM product_variants WHERE product_id = ? ORDER BY price ASC')
  const countRow = db.prepare(`SELECT COUNT(*) as total FROM products WHERE ${where}`).get(...params) as { total: number }
  res.json({ ok: true, data: products.map(row => ({ ...adminProduct(req, row), sizes: sizes.all(row.id).map(size => visible(req, size)) })), total: countRow.total, page, limit })
})

router.post('/products', editProducts, checkPrices, (req, res) => {
  const db = getDb()
  const { sku, name_ar, name_en, description_ar, description_en, price, wholesale_price, category_id, tags, concentration, volume, stock, images, slug: bodySlug, featured, origin, meta_title_ar, meta_title_en, meta_description_ar, meta_description_en } = req.body
  if (!sku || !name_ar || !name_en) {
    res.status(400).json({ ok: false, error: 'sku, name_ar, name_en required' })
    return
  }
  const invalid = validateAmounts(req.body)
  if (invalid) {
    res.status(400).json({ ok: false, error: invalid })
    return
  }
  const details = serializeDetails(req.body.details ?? {}, images)
  if (!details) return void res.status(400).json({ ok: false, error: 'Invalid product details' })
  const slug = bodySlug || name_en.toLowerCase()
    .replace(/[-–—|/\\]/g, ' ')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  try {
    const product = db.transaction(() => {
      const result = db.prepare(`INSERT INTO products (sku, name_ar, name_en, description_ar, description_en, price, wholesale_price, category_id, tags, concentration, volume, stock, images, slug, featured, origin, meta_title_ar, meta_title_en, meta_description_ar, meta_description_en, details)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        sku, name_ar, name_en, description_ar || '', description_en || '', typeof price === 'number' ? price : 0,
        wholesale_price ?? null, category_id || null, tags || null, concentration || null, volume || null,
        typeof stock === 'number' ? stock : 0, images ? JSON.stringify(images) : null, slug, featured ? 1 : 0, origin || null,
        meta_title_ar || null, meta_title_en || null, meta_description_ar || null, meta_description_en || null, details,
      )
      const product = db.prepare('SELECT * FROM products WHERE id = ?').get(result.lastInsertRowid) as ProductRow
      auditPrices(req.user!.id, 'product', Number(result.lastInsertRowid), null, product)
      return product
    })()
    indexProduct(product)
    res.status(201).json({ ok: true, data: adminProduct(req, product) })
  } catch (err: unknown) {
    console.error('Failed to create product:', err)
    res.status(400).json({ ok: false, error: 'Failed to create product. Check for duplicate SKU or invalid data.' })
  }
})

router.put('/products/:id', editFields, checkPrices, (req, res) => {
  const db = getDb()
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(req.params.id)) as ProductRow | undefined
  if (!existing) {
    res.status(404).json({ ok: false, error: 'Product not found' })
    return
  }
  const body = { ...req.body }
  const editsDetails = body.details !== undefined || body.images !== undefined
  if (editsDetails) {
    // Older editors send only images. They must still invalidate any open details drafts.
    if ((body.details !== undefined || body.details_version !== undefined) && !Number.isSafeInteger(body.details_version)) {
      return void res.status(400).json({ ok: false, error: 'Missing product details version' })
    }
    body.details = serializeDetails(body.details === undefined ? JSON.parse(existing.details) : body.details,
      body.images === undefined ? existing.images : body.images)
    if (!body.details) return void res.status(400).json({ ok: false, error: 'Invalid product details' })
  }
  const invalid = validateAmounts(body)
  if (invalid) {
    res.status(400).json({ ok: false, error: invalid })
    return
  }

  // The whole-product ledger is sealed: a product with a size ladder cannot
  // consume or be written to through products.stock — sizes own it.
  if (body.stock !== undefined) {
    const hasVariants = db.prepare('SELECT EXISTS(SELECT 1 FROM product_variants WHERE product_id = ?) AS has_variants')
      .get(Number(req.params.id)) as { has_variants: number }
    if (hasVariants.has_variants) {
      res.status(409).json({ ok: false, error: 'Product has size variants — stock is managed per size' })
      return
    }
    if (stockChanged(body, existing.stock)) return void res.status(409).json({ ok: false, error: 'STOCK_CHANGED' })
  }

  const fields = ['sku', 'name_ar', 'name_en', 'description_ar', 'description_en', 'price', 'wholesale_price', 'category_id', 'tags', 'concentration', 'volume', 'stock', 'images', 'slug', 'featured', 'origin', 'meta_title_ar', 'meta_title_en', 'meta_description_ar', 'meta_description_en', 'details']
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
  const version = editsDetails ? ', details_version = details_version + 1' : ''
  const guard = editsDetails ? ' AND details_version = ?' : ''
  if (editsDetails) values.push(body.details_version ?? existing.details_version)
  const product = db.transaction(() => {
    const result = db.prepare(`UPDATE products SET ${setClause}${version}, updated_at = datetime('now') WHERE id = ?${guard}`).run(...values)
    if (!result.changes) return null
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(req.params.id)) as ProductRow
    auditPrices(req.user!.id, 'product', Number(req.params.id), existing, product)
    return product
  })()
  if (!product) return void res.status(409).json({ ok: false, error: 'Product details changed' })
  indexProduct(product)
  res.json({ ok: true, data: adminProduct(req, product) })
})

function deleteWithTargets(actor: number, id: number, variant: boolean) {
  const db = getDb()
  db.transaction(() => {
    const key = variant ? 'variant_id' : 'product_id'
    const sales = db.prepare(`SELECT DISTINCT sale_id FROM sale_targets WHERE ${key}=?`).pluck().all(id)
    const documents = variant ? [] : db.prepare('SELECT document_id FROM product_document_links WHERE product_id=?').pluck().all(id)
    db.prepare(variant ? 'DELETE FROM product_variants WHERE id=?' : 'DELETE FROM products WHERE id=?').run(id)
    for (const sale of sales) auditPricing(actor, 'sale', Number(sale), 'remove_target', { [key]: id })
    if (documents.length) auditDocuments(actor, 'product', id, 'change', { from: documents, to: [] })
  })()
}

router.delete('/products/:id', editProducts, (req, res) => {
  const db = getDb()
  const id = Number(req.params.id)
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id)
  if (!existing) {
    res.status(404).json({ ok: false, error: 'Product not found' })
    return
  }
  try {
    deleteWithTargets(req.user!.id, id, false)
    unindexProduct(id)
    res.json({ ok: true, data: null })
  } catch (e: unknown) {
    if (e && typeof e === 'object' && 'code' in e && e.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
      res.status(409).json({ ok: false, error: 'Cannot delete product — it has order history' })
    } else {
      throw e
    }
  }
})

// ---- Variant CRUD: the runtime seam for humans to override policy output ----

router.get('/products/:id/variants', readProducts, (req, res) => {
  const db = getDb()
  const product = db.prepare('SELECT id FROM products WHERE id = ?').get(Number(req.params.id)) as { id: number } | undefined
  if (!product) {
    res.status(404).json({ ok: false, error: 'Product not found' })
    return
  }
  const variants = db.prepare<unknown[], { id: number }>('SELECT * FROM product_variants WHERE product_id = ? ORDER BY price ASC').all(product.id)
  res.json({ ok: true, data: variants.map(size => visible(req, size)) })
})

function validateVariantInput(body: Record<string, unknown>, { partial = false } = {}): string | null {
  if (!partial || body.name_en !== undefined) {
    if (typeof body.name_en !== 'string' || !body.name_en.trim()) return 'name_en required'
  }
  if (!partial || body.name_ar !== undefined) {
    if (typeof body.name_ar !== 'string' || !body.name_ar.trim()) return 'name_ar required'
  }
  return validateAmounts({ price: body.price ?? undefined, wholesale_price: body.wholesale_price, stock: body.stock })
}

router.post('/products/:id/variants', editProducts, checkPrices, (req, res) => {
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
    const variant = db.transaction(() => {
      const result = db.prepare('INSERT INTO product_variants (product_id, name_ar, name_en, price, stock, sku, wholesale_price) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(product.id, name_ar, name_en, price ?? null, stock ?? 0, sku.trim(), req.body.wholesale_price ?? null)
      // Keep the sitemap's lastmod honest when variant stock/price changes.
      db.prepare("UPDATE products SET updated_at = datetime('now') WHERE id = ?").run(product.id)
      const variant = db.prepare('SELECT * FROM product_variants WHERE id = ?').get(result.lastInsertRowid) as { id: number }
      auditPrices(req.user!.id, 'product_variant', variant.id, null, variant)
      return variant
    })()
    logAdminAction((req.user!).id, 'variant_create', 'product_variant', variant.id)
    indexProduct(product)
    res.status(201).json({ ok: true, data: visible(req, variant) })
  } catch (e: unknown) {
    if (e && typeof e === 'object' && 'code' in e && e.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      res.status(409).json({ ok: false, error: 'Duplicate variant SKU' })
    } else {
      throw e
    }
  }
})

router.put('/variants/:id', editFields, checkPrices, (req, res) => {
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
  if (stockChanged(req.body, existing.stock)) return void res.status(409).json({ ok: false, error: 'STOCK_CHANGED' })
  const fields = ['name_ar', 'name_en', 'price', 'stock', 'wholesale_price'].filter((f) => (req.body as Record<string, unknown>)[f] !== undefined)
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
  const variant = db.transaction(() => {
    db.prepare(`UPDATE product_variants SET ${setClause} WHERE id = ?`).run(...values)
    db.prepare("UPDATE products SET updated_at = datetime('now') WHERE id = ?").run(existing.product_id)
    const variant = db.prepare('SELECT * FROM product_variants WHERE id = ?').get(existing.id) as { id: number }
    auditPrices(req.user!.id, 'product_variant', variant.id, existing, variant)
    return variant
  })()
  logAdminAction((req.user!).id, 'variant_update', 'product_variant', existing.id as number)
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(existing.product_id)
  indexProduct(product as Record<string, unknown>)
  res.json({ ok: true, data: visible(req, variant) })
})

router.delete('/variants/:id', editProducts, (req, res) => {
  const db = getDb()
  const existing = db.prepare('SELECT * FROM product_variants WHERE id = ?').get(Number(req.params.id)) as Record<string, unknown> | undefined
  if (!existing) {
    res.status(404).json({ ok: false, error: 'Variant not found' })
    return
  }
  try {
    deleteWithTargets(req.user!.id, Number(existing.id), true)
  } catch (e: unknown) {
    if (e && typeof e === 'object' && 'code' in e && e.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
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
