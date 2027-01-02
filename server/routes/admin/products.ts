import { isDeepStrictEqual } from 'node:util'
import { Router, type Request } from 'express'
import { z } from 'zod'
import { requirePermission } from '../../middleware/auth.js'
import { getDb } from '../../db/index.js'
import { productSearchFilter, RANKED_ORDER } from '../../lib/search.js'
import { indexProduct } from '../../lib/elasticsearch.js'
import { matchMenuPage } from '../../lib/menu.js'
import { packSize } from '../../lib/packSize.js'
import { auditDocuments, auditPrices, auditPricing, logAdminAction } from '../../lib/audit.js'
import { EFFECTIVE_STOCK_SQL, LOW_SIZES_SQL } from '../../lib/stock.js'
import { getSettings } from '../../lib/settings.js'

const router = Router()
const editProducts = requirePermission('edit_products_and_stock')
const readProducts = requirePermission('edit_products_and_stock', 'edit_wholesale_prices')
const editFields = requirePermission(req => Object.keys(req.body ?? {}).some(key => key !== 'wholesale_price' && key !== 'price_target')
  ? 'edit_products_and_stock' : 'edit_wholesale_prices')
const checkPrices = requirePermission(req => req.body?.wholesale_price !== undefined ? 'edit_wholesale_prices' : 'edit_products_and_stock')

const text = z.string().trim().max(4000)
const localized = z.object({ ar: text, en: text }).strict().partial()
const productDetails = z.object({
  top: localized, heart: localized, base: localized, ingredients: localized, usage: localized,
  faq: z.array(z.object({ question: localized, answer: localized }).strict()).max(20),
  alt: z.record(z.string(), localized),
}).strict().partial()

type ProductRow = { id: number; images: string | null; details: string; details_version: number; [key: string]: unknown }
const productKeys = ['sku', 'name_ar', 'name_en'] as const
const identityFields = [...productKeys, 'volume'] as const
type IdentityField = typeof identityFields[number]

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

/** Compare the count and bottle staff saw before applying any edits in this same save. */
function stockConflict(body: Record<string, unknown>, current: Record<string, unknown>) {
  if (body.stock === undefined) return
  if (body.stock_was !== undefined && body.stock_was !== current.stock) return 'STOCK_CHANGED'
  if (body.stock_target === undefined) return
  const target = body.stock_target as Record<string, unknown>
  if (targetChanged(target, current)) return 'STOCK_TARGET_CHANGED'
}

function targetChanged(target: Record<string, unknown>, current: Record<string, unknown>) {
  const fields = 'size_en' in current ? [...productKeys, 'size_en', 'size_ar'] : identityFields
  return fields.some(key => target?.[key] !== current[key])
}

function priceConflict(body: Record<string, unknown>, current: Record<string, unknown>) {
  if (body.price_target === undefined || (body.price === undefined && body.wholesale_price === undefined)) return
  const target = body.price_target as Record<string, unknown>
  if (targetChanged(target, current)) return 'PRICE_TARGET_CHANGED'
  // Null means staff saw no override. Never check the price they aren't editing.
  if (['price', 'wholesale_price'].some(field => body[field] !== undefined && target[field] !== current[field])) return 'PRICE_CHANGED'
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

function freeProductSlug(name: string) {
  const base = name.toLowerCase()
    .replace(/[-–—|/\\]/g, ' ')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, '-')
    .replace(/^-|-$/g, '') || 'product'
  // Keep the complete menu URL within its 512-character limit.
  const limit = 512 - '/products/'.length
  const taken = getDb().prepare('SELECT 1 FROM products WHERE slug = ?')
  let slug = base.slice(0, limit).replace(/-$/, '')
  for (let n = 2; !matchMenuPage(`/products/${slug}`) || taken.get(slug); n++) {
    const suffix = `-v${n}`
    slug = base.slice(0, limit - suffix.length).replace(/-$/, '') + suffix
  }
  return slug
}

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
  try {
    const product = db.transaction(() => {
      const slug = bodySlug || freeProductSlug(name_en)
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
    }).immediate()
    indexProduct(product.id)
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
    const editsIdentity = identityFields.some(key => body[key] !== undefined)
    let replacing = false
    let measurementChanged = false
    if (body.stock !== undefined || editsIdentity || body.price_target !== undefined) {
      const current = db.prepare<[number], { stock: number; sized: number; price: number; wholesale_price: number | null } & Record<IdentityField, string | null>>(
        `SELECT stock, sku, name_ar, name_en, volume, price, wholesale_price,
        EXISTS(SELECT 1 FROM product_variants WHERE product_id = products.id) AS sized FROM products WHERE id = ?`).get(existing.id)
      if (!current) return null
      if (current.sized && body.stock !== undefined) return 'Product has size variants — stock is managed per size'
      const conflict = stockConflict(body, current)
      if (conflict) return conflict
      if (editsIdentity && body.identity_was !== undefined) {
        // Separate translations can proceed, but a replacement invalidates even a same-volume draft.
        const changed = (key: IdentityField) => body.identity_was?.[key] !== current[key]
        if (identityFields.some(key => body[key] !== undefined && changed(key)) || productKeys.every(changed)) {
          return 'PRODUCT_IDENTITY_CHANGED'
        }
      }
      // A cancellation or return would put the original bottles on sale under the new volume.
      if (!current.sized && body.volume !== undefined && (body.volume ?? '') !== (current.volume ?? '') && canRestoreProductStock(existing.id)) {
        return 'PRODUCT_STOCK_IN_USE'
      }
      const priceError = priceConflict(body, current)
      if (priceError) return priceError
      replacing = productKeys.every(key => body[key] !== undefined && body[key] !== current[key])
      if (replacing && canRestoreProductStock(existing.id, 'all')) return 'PRODUCT_REPLACEMENT_IN_USE'
      if (replacing && db.prepare('SELECT 1 FROM reviews WHERE product_id = ?').get(existing.id)) return 'PRODUCT_HAS_REVIEWS'
      if (replacing && db.prepare('SELECT 1 FROM product_document_links WHERE product_id = ?').get(existing.id)) return 'PRODUCT_REPLACEMENT_HAS_DOCUMENTS'
      // A fixed sale on the unsized product applies again if staff remove the last size.
      if (replacing && db.prepare(`SELECT 1 FROM sale_targets t JOIN sales s ON s.id=t.sale_id
        WHERE t.product_id=? AND s.active=1 AND (s.ends_at IS NULL OR s.ends_at>?)`)
        .get(existing.id, new Date().toISOString())) return 'PRODUCT_REPLACEMENT_ON_SALE'
      measurementChanged = body.volume !== undefined && packSize(current.volume) !== packSize(String(body.volume ?? ''))
    }
    const result = db.prepare(`UPDATE products SET ${setClause}${version}, updated_at = datetime('now') WHERE id = ?${guard}`).run(...values)
    if (!result.changes) return null
    if (replacing || measurementChanged) invalidateShipping(existing.id, { replacing, parcel: measurementChanged ? 0 : undefined })
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(req.params.id)) as ProductRow
    auditPrices(req.user!.id, 'product', Number(req.params.id), existing, product)
    return product
  }).immediate()
  if (typeof product === 'string') return void res.status(409).json({ ok: false, error: product })
  if (!product) return void res.status(409).json({ ok: false, error: 'Product details changed' })
  indexProduct(product.id)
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
  try {
    const deleted = db.transaction(() => {
      const product = db.prepare('SELECT id, sku, name_ar, name_en, volume, concentration, stock FROM products WHERE id=?').get(id)
      if (!product) return false
      // Older editors sent no body. A confirmation covers every size that the delete cascades to.
      if (Number(req.get('Content-Length')) > 0 || req.get('Transfer-Encoding')) {
        const sizes = db.prepare('SELECT id, sku, name_ar, name_en, stock FROM product_variants WHERE product_id=? ORDER BY id').all(id)
        if (!isDeepStrictEqual(req.body, { ...product, sizes })) return 'PRODUCT_CHANGED'
      }
      deleteWithTargets(req.user!.id, id, false)
      return true
    }).immediate()
    if (!deleted) return void res.status(404).json({ ok: false, error: 'Product not found' })
    if (deleted === 'PRODUCT_CHANGED') return void res.status(409).json({ ok: false, error: deleted })
    indexProduct(id)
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

// Null checks unsized stock, a size ID checks that size, and replacement affects every line.
function canRestoreProductStock(productId: number, scope: number | null | 'all' = null) {
  // Match receiveReturn: parcels from abroad can arrive after the request window closes.
  return !!getDb().prepare(`SELECT 1 FROM order_items i JOIN orders o ON o.id=i.order_id
    WHERE i.product_id=@productId AND (@scope='all' OR i.variant_id IS @scope) AND o.status NOT IN ('cancelled','returned')
      AND (o.status<>'delivered' OR (
        i.quantity > coalesce((SELECT sum(quantity) FROM return_items WHERE item_id=i.id),0)
        AND EXISTS (SELECT 1 FROM order_history h WHERE h.order_id=o.id AND h.field='fulfilment'
          AND h.new_value='delivered' AND h.note IS NOT 'migration'
          AND (o.country<>'KW' OR unixepoch(h.created_at) >= @cutoff))))
    LIMIT 1`).get({ productId, scope, cutoff: Date.now() / 1000 - getSettings().returnDays * 86400 })
}

function validateVariantInput(body: Record<string, unknown>, existing?: { size_en: string; size_ar: string }): string | null {
  const { name_en = existing?.size_en, name_ar = existing?.size_ar } = body
  if (!existing || name_en !== existing.size_en || name_ar !== existing.size_ar) {
    if (typeof name_en !== 'string' || !name_en.trim()) return 'name_en required'
    if (typeof name_ar !== 'string' || !name_ar.trim()) return 'name_ar required'
    const en = packSize(name_en), ar = packSize(name_ar)
    if (en && ar && en !== ar) return 'SIZE_LABEL_MISMATCH'
  }
  return validateAmounts({ price: body.price ?? undefined, wholesale_price: body.wholesale_price, stock: body.stock })
}

router.post('/products/:id/variants', editProducts, checkPrices, (req, res) => {
  const db = getDb()
  const productId = Number(req.params.id)
  const { name_en, name_ar, sku, price, stock, stock_was, expected_sized } = req.body as Record<string, unknown>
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
      const product = db.prepare<[number], Record<string, unknown>>(`SELECT stock, sku, name_en, name_ar, volume,
        EXISTS(SELECT 1 FROM product_variants WHERE product_id = products.id) AS sized FROM products WHERE id = ?`).get(productId)
      if (!product) return undefined
      if (expected_sized === true && !product.sized) return 'STOCK_CHANGED'
      // Only an editor adding the first size sends the whole product's stock.
      if (stock_was !== undefined && (product.sized || stock_was !== product.stock)) return 'STOCK_CHANGED'
      if (!product.sized && canRestoreProductStock(productId)) return 'PRODUCT_STOCK_IN_USE'
      // Older editors sent only the count or sizing state.
      const target = req.body.stock_target as Record<string, unknown> | undefined
      if (target !== undefined && targetChanged(target, product)) return 'STOCK_TARGET_CHANGED'
      const result = db.prepare('INSERT INTO product_variants (product_id, name_ar, name_en, price, stock, sku, wholesale_price) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(productId, name_ar, name_en, price ?? null, stock ?? 0, sku.trim(), req.body.wholesale_price ?? null)
      // Keep the sitemap's lastmod honest when variant stock/price changes.
      db.prepare("UPDATE products SET updated_at = datetime('now') WHERE id = ?").run(productId)
      const variant = db.prepare('SELECT * FROM product_variants WHERE id = ?').get(result.lastInsertRowid) as { id: number }
      auditPrices(req.user!.id, 'product_variant', variant.id, null, variant)
      return variant
    }).immediate()
    if (variant === undefined) return void res.status(404).json({ ok: false, error: 'Product not found' })
    if (typeof variant === 'string') return void res.status(409).json({ ok: false, error: variant })
    logAdminAction((req.user!).id, 'variant_create', 'product_variant', variant.id)
    indexProduct(productId)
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
  const id = Number(req.params.id)
  const body = req.body as Record<string, unknown>
  const read = db.prepare<[number], { id: number; product_id: number; name_ar: string; name_en: string; stock: number }>(
    'SELECT * FROM product_variants WHERE id = ?')
  const variant = db.transaction(() => {
    const existing = db.prepare<[number], { product_id: number; size_en: string; size_ar: string; stock: number; price: number | null; wholesale_price: number | null }>(
      `SELECT v.product_id, v.stock, v.price, v.wholesale_price, v.name_en AS size_en, v.name_ar AS size_ar, p.sku, p.name_en, p.name_ar
       FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = ?`).get(id)
    if (!existing) return { status: 404, error: 'Variant not found' }
    const invalid = validateVariantInput(body, existing)
    if (invalid) return { status: 400, error: invalid }
    const conflict = stockConflict(body, existing)
    if (conflict) return { status: 409, error: conflict }
    const renamed = (body.name_ar !== undefined && body.name_ar !== existing.size_ar)
      || (body.name_en !== undefined && body.name_en !== existing.size_en)
    if (renamed && canRestoreProductStock(existing.product_id, id)) return { status: 409, error: 'PRODUCT_STOCK_IN_USE' }
    const priceError = priceConflict(body, existing)
    if (priceError) return { status: 409, error: priceError }

    const fields = ['name_ar', 'name_en', 'price', 'stock', 'wholesale_price'].filter(f => body[f] !== undefined)
    if (!fields.length) return { status: 400, error: 'No fields to update' }
    const setClause = fields.map(f => `${f} = ?`).join(', ')
    db.prepare(`UPDATE product_variants SET ${setClause} WHERE id = ?`).run(...fields.map(f => body[f]), id)
    db.prepare("UPDATE products SET updated_at = datetime('now') WHERE id = ?").run(existing.product_id)
    const variant = read.get(id)!
    if (renamed && (packSize(existing.size_ar) !== packSize(variant.name_ar) || packSize(existing.size_en) !== packSize(variant.name_en))) {
      invalidateShipping(existing.product_id, { parcel: id })
    }
    auditPrices(req.user!.id, 'product_variant', variant.id, existing, variant)
    return variant
  }).immediate()
  if ('error' in variant) return void res.status(variant.status).json({ ok: false, error: variant.error })
  logAdminAction(req.user!.id, 'variant_update', 'product_variant', variant.id)
  indexProduct(variant.product_id)
  res.json({ ok: true, data: visible(req, variant) })
})

// Expire even a first draft. A null entry in a JSON merge patch removes just that parcel.
function invalidateShipping(productId: number, { replacing, parcel }: { replacing?: boolean; parcel?: number }) {
  const patch = { countries: replacing ? [] : undefined, parcels: parcel === undefined ? undefined : { [parcel]: null } }
  getDb().prepare(`INSERT INTO product_shipping (product_id, data) VALUES (?, ?)
    ON CONFLICT(product_id) DO UPDATE SET revision=revision+1, data=json_patch(data, ?)`)
    .run(productId, JSON.stringify({ hsCode: '', origin: '', contents: null, agarwood: null, countries: [], parcels: {} }), JSON.stringify(patch))
}

router.delete('/variants/:id', editProducts, (req, res) => {
  const db = getDb()
  const id = Number(req.params.id)
  try {
    const deleted = db.transaction(() => {
      const size = db.prepare<[number], {
        product_id: number; stock: number; name_en: string; name_ar: string; volume: string | null; different_price: number
        wholesale_price: number | null
      }>(`SELECT v.product_id, v.stock, v.name_en, v.name_ar, p.volume, round(v.wholesale_price*1000)/1000.0 AS wholesale_price,
          round(coalesce(v.price,p.price)*1000) <> round(p.price*1000) AS different_price
        FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.id=?`).get(id)
      if (!size) return
      if (req.body?.stock_was !== undefined && req.body.stock_was !== size.stock) return 'STOCK_CHANGED'
      deleteWithTargets(req.user!.id, id, true)
      // The product's old stock has been hidden since the first size was added.
      const sized = db.prepare('SELECT 1 FROM product_variants WHERE product_id = ?').get(size.product_id)
      const stock = sized ? null : size.stock
      if (stock !== null && stock > 0) {
        const volume = packSize(size.volume)
        const mismatch = volume && [packSize(size.name_en), packSize(size.name_ar)].some(value => value && value !== volume)
        // After deletion the prices view includes the product's retail fallback, including any sale.
        const wholesaleMismatch = size.wholesale_price !== null && size.wholesale_price !== db.prepare(
          'SELECT coalesce(wholesale, price) FROM prices WHERE product_id = ? AND variant_id IS NULL',
        ).pluck().get(size.product_id)
        if (size.different_price || mismatch || wholesaleMismatch) throw new Error('SIZE_STOCK_MISMATCH')
      }
      db.prepare("UPDATE products SET stock = coalesce(?, stock), updated_at = datetime('now') WHERE id = ?").run(stock, size.product_id)
      return { productId: size.product_id, stock }
    }).immediate()
    if (!deleted) return void res.status(404).json({ ok: false, error: 'Variant not found' })
    if (typeof deleted === 'string') return void res.status(409).json({ ok: false, error: deleted })
    logAdminAction(req.user!.id, 'variant_delete', 'product_variant', id)
    indexProduct(deleted.productId)
    res.json({ ok: true, data: { product_stock: deleted.stock } })
  } catch (e: unknown) {
    if (e instanceof Error && e.message === 'SIZE_STOCK_MISMATCH') return void res.status(409).json({ ok: false, error: e.message })
    if (e && typeof e === 'object' && 'code' in e && e.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
      res.status(409).json({ ok: false, error: 'Cannot delete variant — it has order history' })
      return
    }
    throw e
  }
})

export default router
