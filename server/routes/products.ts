import { Router } from 'express'
import { getDb } from '../db/index.js'
import { sanitizeSearchQuery } from '../lib/search.js'
import { searchProducts } from '../lib/elasticsearch.js'
import { EFFECTIVE_STOCK_SQL } from '../lib/stock.js'

const router = Router()

function sanitizeProduct(p: Record<string, unknown>) {
  const { wholesale_price: _wholesale, stock: _stock, has_stock, ...rest } = p
  return { ...rest, in_stock: has_stock === 1 }
}

router.get('/', async (req, res) => {
  const { q, category, category_slug, min_price, max_price, sort, limit, offset } = req.query
  const db = getDb()
  let sql = `SELECT *, ${EFFECTIVE_STOCK_SQL} > 0 AS has_stock FROM products WHERE 1=1`
  const params: unknown[] = []
  let countSql = 'SELECT COUNT(*) as total FROM products WHERE 1=1'
  const countParams: unknown[] = []

  if (q) {
    const sanitized = sanitizeSearchQuery(q as string)
    if (sanitized) {
      const ids = await searchProducts(sanitized)
      if (ids !== null) {
        if (ids.length > 0) {
          const placeholders = ids.map(() => '?').join(',')
          const ftsCondition = ` AND id IN (${placeholders})`
          sql += ftsCondition
          countSql += ftsCondition
          params.push(...ids)
          countParams.push(...ids)
        } else {
          sql += ' AND 1=0'
          countSql += ' AND 1=0'
        }
      }
    }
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
    sql += ' AND price >= ?'
    params.push(num)
    countSql += ' AND price >= ?'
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
    sql += ' AND price <= ?'
    params.push(num)
    countSql += ' AND price <= ?'
    countParams.push(num)
  }

  if (req.query.in_stock === '1') {
    const filter = ` AND (${EFFECTIVE_STOCK_SQL}) > 0`
    sql += filter
    countSql += filter
  }

  switch (sort) {
    case 'price_asc':
      sql += ' ORDER BY price ASC'
      break
    case 'price_desc':
      sql += ' ORDER BY price DESC'
      break
    case 'newest':
      sql += ' ORDER BY created_at DESC'
      break
    default:
      sql += ' ORDER BY id DESC'
  }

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

router.get('/featured', (_req, res) => {
  const db = getDb()
  const products = db.prepare(`SELECT *, ${EFFECTIVE_STOCK_SQL} > 0 AS has_stock FROM products WHERE featured = 1`).all()
  res.json({ ok: true, data: (products as Record<string, unknown>[]).map(sanitizeProduct) })
})

router.get('/:slug', (req, res) => {
  const db = getDb()
  const param = req.params.slug
  const id = Number(param)
  const product = db.prepare(`SELECT *, ${EFFECTIVE_STOCK_SQL} > 0 AS has_stock FROM products WHERE id = ? OR slug = ?`).get(isNaN(id) ? null : id, param)
  if (!product) {
    res.status(404).json({ ok: false, error: 'Product not found' })
    return
  }
  res.json({ ok: true, data: sanitizeProduct(product as Record<string, unknown>) })
})

// Public variants expose the size's stock so the storefront can grey out
// sold-out sizes and cap quantities. Checkout remains authoritative either way.
router.get('/:slug/variants', (req, res) => {
  const db = getDb()
  const param = req.params.slug
  const id = Number(param)
  const product = db.prepare('SELECT id FROM products WHERE id = ? OR slug = ?').get(isNaN(id) ? null : id, param) as { id: number } | undefined
  if (!product) {
    res.status(404).json({ ok: false, error: 'Product not found' })
    return
  }
  const variants = db
    .prepare('SELECT * FROM product_variants WHERE product_id = ? ORDER BY price ASC')
    .all(product.id)
  res.json({ ok: true, data: variants })
})

export default router
