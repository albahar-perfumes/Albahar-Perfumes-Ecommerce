import { Router } from 'express'
import { getDb } from '../db/index.js'
import { productSearchFilter, RANKED_ORDER, searchCatalog } from '../lib/search.js'
import { EFFECTIVE_STOCK_SQL } from '../lib/stock.js'
import { catalog, quoteItems, UnavailableLine } from '../lib/pricing.js'
import { validateOrderItems } from '../lib/createOrder.js'
import { readReviews } from '../lib/reviews.js'
import type { ProductChoice } from '../lib/homepage.js'

const router = Router()
export function publicProducts(source = catalog, stock = EFFECTIVE_STOCK_SQL) {
  // For a single size the catalogue price belongs to that size, not the parent volume.
  // Review totals are read per product, because the review_totals view groups every review on each read.
  return `SELECT products.*, ${stock} > 0 AS has_stock,
    (SELECT ROUND(AVG(r.rating), 1) FROM reviews r WHERE r.product_id = products.id AND r.approved = 1) AS rating_average,
    (SELECT COUNT(*) FROM reviews r WHERE r.product_id = products.id AND r.approved = 1) AS review_count,
    EXISTS(SELECT 1 FROM product_variants v WHERE v.product_id = products.id) AS has_variants,
    (SELECT json_object('id', v.id, 'name_en', v.name_en, 'name_ar', v.name_ar)
      FROM product_variants v WHERE v.product_id = products.id
      GROUP BY v.product_id HAVING count(*) = 1) AS single_variant FROM ${source}`
}

/** A product as anyone may read it. */
export type PublicProduct = Record<'slug' | 'name_ar' | 'name_en' | 'sku', string> & Record<
  'description_ar' | 'description_en' | 'images' | 'volume' | 'meta_title_ar' | 'meta_title_en' | 'meta_description_ar' | 'meta_description_en', string | null> & {
  id: number; category_id: number | null; price: number | null; list_price: number | null; in_stock: boolean; has_variants: boolean
  available_quantity?: number
  rating_average: number | null; review_count: number
  single_variant?: { id: number; name_ar: string; name_en: string }
  /** The size on offer, in a list of Sales. */
  variant_id?: number | null; variant_name_ar?: string | null; variant_name_en?: string | null
}

export function sanitizeProduct(p: Record<string, unknown>) {
  const { wholesale_price: _wholesale, stock, matched_stock: _matched, details: _details, details_version: _version,
    has_stock, has_variants, single_variant, current_price, ...rest } = p
  return { ...rest, price: current_price, in_stock: has_stock === 1, has_variants: has_variants === 1,
    available_quantity: has_variants === 0 ? stock : undefined,
    single_variant: typeof single_variant === 'string' ? JSON.parse(single_variant) : undefined } as unknown as PublicProduct
}

export function productOrder(sort: unknown) {
  switch (sort) {
    case 'price_asc': return ' ORDER BY current_price ASC, id DESC'
    case 'price_desc': return ' ORDER BY current_price DESC, id DESC'
    case 'newest': return ' ORDER BY created_at DESC, id DESC'
    default: return ' ORDER BY id DESC'
  }
}

router.get('/', async (req, res) => {
  const { q, sku, category, category_slug, min_price, max_price, sort, limit, offset } = req.query
  const db = getDb()
  const search = searchCatalog(String(q || ''))
  let sql = `${publicProducts(search.source, search.stock)} WHERE 1=1`
  const params: unknown[] = [...search.params]
  // The catalogue has one row per product, so only a size search or a price filter needs its live prices to count.
  const countSource = search.source === catalog && !min_price && !max_price ? 'products' : search.source
  let countSql = `SELECT COUNT(*) as total FROM ${countSource} WHERE 1=1`
  const countParams: unknown[] = [...search.params]
  let ranked: string | undefined

  if (sku !== undefined) {
    if (typeof sku !== 'string' || !sku.trim()) {
      res.status(400).json({ ok: false, error: 'Invalid SKU' })
      return
    }
    sql += ' AND sku = ?'
    countSql += ' AND sku = ?'
    params.push(sku)
    countParams.push(sku)
  }

  if (req.query.ids !== undefined) {
    const values = typeof req.query.ids === 'string' ? req.query.ids.split(',') : []
    if (!values.length || values.length > 100 || values.some(id => !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))) {
      res.status(400).json({ ok: false, error: 'Invalid product IDs' })
      return
    }
    const ids = [...new Set(values.map(Number))]
    const filter = ` AND id IN (${ids.map(() => '?').join(',')})`
    sql += filter
    countSql += filter
    params.push(...ids)
    countParams.push(...ids)
  }

  if (search.term) {
    const filter = await productSearchFilter(search.term)
    sql += ` AND (${filter.sql})`
    countSql += ` AND (${filter.sql})`
    params.push(...filter.params)
    countParams.push(...filter.params)
    if (!sort) ranked = filter.ranked
  }

  if (category_slug) {
    const cat = db.prepare('SELECT id FROM categories WHERE slug = ?').get(category_slug as string) as { id: number } | undefined
    if (cat) {
      sql += ' AND category_id = ?'
      countSql += ' AND category_id = ?'
      params.push(cat.id)
      countParams.push(cat.id)
    } else {
      sql += ' AND 1=0'
      countSql += ' AND 1=0'
    }
  } else if (category) {
    sql += ' AND category_id = ?'
    countSql += ' AND category_id = ?'
    params.push(Number(category))
    countParams.push(Number(category))
  }

  if (min_price) {
    if (min_price === '' || isNaN(Number(min_price))) {
      res.status(400).json({ ok: false, error: 'Invalid min_price' })
      return
    }
    const num = Number(min_price)
    sql += ' AND current_price >= ?'
    params.push(num)
    countSql += ' AND current_price >= ?'
    countParams.push(num)
  }

  if (max_price) {
    if (max_price === '' || isNaN(Number(max_price))) {
      res.status(400).json({ ok: false, error: 'Invalid max_price' })
      return
    }
    const num = Number(max_price)
    if (isNaN(num)) {
      res.status(400).json({ ok: false, error: 'Invalid max_price' })
      return
    }
    sql += ' AND current_price <= ?'
    params.push(num)
    countSql += ' AND current_price <= ?'
    countParams.push(num)
  }

  if (req.query.in_stock === '1') {
    const filter = ` AND (${search.stock}) > 0`
    sql += filter
    countSql += filter
  }

  sql += ranked ? RANKED_ORDER : productOrder(sort)
  if (ranked) params.push(ranked)

  const pageSize = limit ? Math.min(Math.max(Number(limit), 1), 100) : 20
  const pageOffset = offset ? Math.max(Number(offset), 0) : 0
  sql += ' LIMIT ? OFFSET ?'
  params.push(pageSize, pageOffset)

  let products: unknown[]
  let total: number
  try {
    products = db.prepare(sql).all(...params)
    total = (db.prepare(countSql).get(...countParams) as { total: number }).total
  } catch (e) {
    console.error('Product search query failed:', e)
    res.status(400).json({ ok: false, error: 'Search query failed' })
    return
  }

  res.json({ ok: true, data: (products as Record<string, unknown>[]).map(sanitizeProduct), total })
})

/** The four products of the homepage collection. Prefers the photographed selection when staff have featured these products. */
export function featuredProducts() {
  const products = getDb().prepare(`${publicProducts()} WHERE featured = 1
    ORDER BY CASE sku WHEN 'MUSK-POMEGRANATE' THEN 0 WHEN 'PERF-SIGNATURE' THEN 1 WHEN 'OUD-PRACHIN' THEN 2 WHEN 'MUSK-PEACH' THEN 3 ELSE 4 END, id
    LIMIT 4`).all()
  return (products as Record<string, unknown>[]).map(sanitizeProduct)
}

router.get('/featured', (_req, res) => {
  res.json({ ok: true, data: featuredProducts() })
})

/** Every product, newest first, with only what the page editors show. The address has two parts, because a product's slug could be any single one. */
router.get('/all/choices', (_req, res) => {
  const products = getDb().prepare<[], Omit<ProductChoice, 'in_stock'> & { in_stock: number }>(`SELECT id, sku, slug, name_ar, name_en, images,
    current_price AS price, ${EFFECTIVE_STOCK_SQL} > 0 AS in_stock FROM ${catalog} ORDER BY id DESC`).all()
  const data: ProductChoice[] = products.map(product => ({ ...product, in_stock: product.in_stock === 1 }))
  res.json({ ok: true, data })
})

router.post('/cart', (req, res) => {
  const input = validateOrderItems(req.body?.items)
  if ('error' in input) return void res.status(400).json({ ok: false, error: input.error })
  try {
    res.json({ ok: true, data: quoteItems(getDb(), input.items) })
  } catch (error) {
    if (!(error instanceof UnavailableLine)) throw error
    res.status(400).json({ ok: false, error: 'CART_UNAVAILABLE', data: { line_index: error.index } })
  }
})

/** Finds a product by slug or ID, with only the fields that anyone may read. */
export function readProduct(param: string) {
  const db = getDb()
  const id = Number(param)
  const product = db.prepare(`${publicProducts()} WHERE id = ? OR slug = ?`).get(isNaN(id) ? null : id, param) as
    { id: number; category_id: number | null; details: string } | undefined
  if (!product) return null
  const documents = db.prepare(`SELECT d.public_id AS id, d.title_ar, d.title_en, d.size FROM product_documents d
    JOIN product_document_links l ON l.document_id = d.id WHERE l.product_id = ? AND d.published = 1
    ORDER BY l.position, d.id`).all(product.id)
  return { ...sanitizeProduct(product), id: product.id, category_id: product.category_id, details: JSON.parse(product.details), documents }
}

/** Adds the related products and reviews, so that the product page gets its full height in one step. */
export function readProductPage(param: string) {
  const product = readProduct(param)
  if (!product) return null
  const related = (getDb().prepare(`${publicProducts()} WHERE category_id = ? AND id != ? ORDER BY id DESC LIMIT 4`)
    .all(product.category_id, product.id) as Record<string, unknown>[]).map(sanitizeProduct)
  return { ...product, related, reviews: readReviews(product.id) }
}

router.get('/:slug', (req, res) => {
  const product = req.query.full === '1' ? readProductPage(req.params.slug) : readProduct(req.params.slug)
  if (!product) {
    res.status(404).json({ ok: false, error: 'Product not found' })
    return
  }
  res.json({ ok: true, data: product })
})

// Public variants expose the size's stock so the storefront can grey out
// sold-out sizes and cap quantities. Checkout remains authoritative either way.
export function readVariants(productId: number) {
  return getDb()
    .prepare(`SELECT v.id,v.product_id,v.name_ar,v.name_en,v.sku,v.stock,q.price,q.list_price
      FROM product_variants v JOIN products p ON p.id=v.product_id JOIN prices q ON q.variant_id=v.id
      WHERE v.product_id=? ORDER BY coalesce(v.price,p.price),v.id`)
    .all(productId)
}

router.get('/:slug/variants', (req, res) => {
  const db = getDb()
  const param = req.params.slug
  const id = Number(param)
  const product = db.prepare('SELECT id FROM products WHERE id = ? OR slug = ?').get(isNaN(id) ? null : id, param) as { id: number } | undefined
  if (!product) {
    res.status(404).json({ ok: false, error: 'Product not found' })
    return
  }
  res.json({ ok: true, data: readVariants(product.id) })
})

export default router
