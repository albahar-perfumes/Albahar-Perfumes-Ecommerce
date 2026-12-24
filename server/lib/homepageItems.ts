import { getDb } from '../db/index.js'
import { publicProducts, sanitizeProduct } from '../routes/products.js'
import { firstName } from './firstName.js'
import type { HomeReview, RowItems, RowSource } from './homepage.js'

// Show the size that is on sale, preferring one a shopper can buy. A sale may
// cover only one size, which the usual catalogue price would not show.
const onSale = `(SELECT p.*, v.id AS variant_id, v.name_ar AS variant_name_ar, v.name_en AS variant_name_en,
    coalesce(v.stock, p.stock) AS matched_stock, q.price AS current_price, q.list_price
  FROM products p JOIN prices q ON q.product_id=p.id LEFT JOIN product_variants v ON v.id=q.variant_id
  WHERE q.list_price>q.price AND q.variant_id IS (
    SELECT s.variant_id FROM prices s LEFT JOIN product_variants x ON x.id=s.variant_id
    WHERE s.product_id=p.id AND s.list_price>s.price ORDER BY x.stock>0 DESC, s.price, x.id LIMIT 1
  )) AS products`

type PublicProduct = ReturnType<typeof sanitizeProduct>

export function rowItems({ source, ids, category, count }: RowSource): RowItems<PublicProduct> {
  const db = getDb()
  const read = (sql: string, ...params: unknown[]) => db.prepare(sql).all(...params) as Record<string, unknown>[]
  if (source === 'chosen') {
    const found = read(`${publicProducts()} WHERE products.id IN (SELECT value FROM json_each(?))`, JSON.stringify(ids))
    const products = ids.flatMap(id => found.filter(product => product.id === id)).map(sanitizeProduct)
    return { products, total: products.length }
  }
  if (source === 'category') {
    const slug = db.prepare('SELECT slug FROM categories WHERE id=?').pluck().get(category) as string | undefined
    if (!slug) return { products: [], total: 0 }
    return {
      products: read(`${publicProducts()} WHERE category_id=? ORDER BY products.id DESC LIMIT ?`, category, count).map(sanitizeProduct),
      total: db.prepare('SELECT count(*) FROM products WHERE category_id=?').pluck().get(category) as number,
      path: `/products?category_slug=${encodeURIComponent(slug)}`,
    }
  }
  return {
    products: read(`${publicProducts(onSale, 'products.matched_stock')} ORDER BY products.id DESC LIMIT ?`, count).map(sanitizeProduct),
    total: db.prepare('SELECT count(DISTINCT product_id) FROM prices WHERE list_price>price').pluck().get() as number,
  }
}

// A rating without visible words has nothing to quote.
const invisible = Array.from({ length: 0x10000 }, (_, code) => String.fromCharCode(code)).filter(c => /[\s\p{Cf}\p{DI}]/u.test(c)).join('')
const quotable = "r.approved=1 AND trim(r.comment, ?)<>''"

export function reviewCount() {
  return getDb().prepare(`SELECT count(*) FROM reviews r WHERE ${quotable}`).pluck().get(invisible) as number
}

/** The newest approved reviews. Full account names stay on the server. */
export function reviewItems(): HomeReview[] {
  const rows = getDb().prepare(`SELECT r.id, r.rating, r.comment, strftime('%Y-%m-%dT%H:%M:%SZ', r.created_at) AS at,
      u.name_ar AS account_ar, u.name_en AS account_en, p.name_ar, p.name_en, p.slug, p.images
    FROM reviews r JOIN users u ON u.id=r.user_id JOIN products p ON p.id=r.product_id
    WHERE ${quotable} ORDER BY r.created_at DESC, r.id DESC LIMIT 6`).all(invisible) as
    (Pick<HomeReview, 'id' | 'rating' | 'comment' | 'at'> & HomeReview['product'] & { account_ar: string; account_en: string })[]
  return rows.map(({ id, rating, comment, at, account_ar, account_en, ...product }) => {
    const ar = firstName(account_ar), en = firstName(account_en)
    return { id, rating, comment, at, name: { ar: ar ?? en, en: en ?? ar }, product }
  })
}
