import { getDb } from '../db/index.js'
import { notesSql, searchProducts } from './elasticsearch.js'
import { catalog } from './pricing.js'
import { EFFECTIVE_STOCK_SQL } from './stock.js'

export function sanitizeSearchQuery(q: string): string {
  return normalize(q).replace(/[^\w\s\u0600-\u06FF\u00C0-\u024F]/g, ' ').trim().replace(/\s+/g, ' ')
}

function normalize(q: string) {
  return q.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15)).replace(/\u0640|[\u064b-\u065f]|\u0670/g, '')
}

/** The product or size with this code. The exact spelling wins over other capitals, then a product wins over a size. */
function findSku(sku: string) {
  return getDb().prepare<unknown[], { sku: string; size: number; product_id: number }>(`SELECT * FROM (
      SELECT sku, 0 AS size, id AS product_id FROM products WHERE sku = ? COLLATE NOCASE
      UNION ALL SELECT sku, 1, product_id FROM product_variants WHERE sku = ? COLLATE NOCASE)
    ORDER BY sku = ? DESC, size LIMIT 1`).get(sku, sku, sku)
}

/** Products with one size each: the best one that `pick` finds among `s`. */
function sizeSource(pick: string, where: string) {
  return `(SELECT p.*, v.id AS variant_id, v.name_ar AS variant_name_ar, v.name_en AS variant_name_en,
      coalesce(v.stock, p.stock) AS matched_stock, q.price AS current_price, q.list_price
    FROM products p LEFT JOIN product_variants v ON v.id=(
      SELECT s.id FROM product_variants s JOIN products base ON base.id=s.product_id
      WHERE s.product_id=p.id AND (${pick})
      ORDER BY s.stock>0 DESC, coalesce(s.price,base.price), s.id LIMIT 1)
    JOIN prices q ON q.product_id=p.id AND q.variant_id IS v.id
    WHERE ${where}) AS products`
}

const sizePattern = /(?<![\p{L}\d.٫])(?:(\d+)\s*[×x]\s*)?(\d+(?:[.٫]\d+)?)\s*(ml|مل|gm?|غرام|غ|جم)(?![\p{L}\d])/iu

function sizeKey([, count = '1', amount, unit]: RegExpExecArray) {
  return `${Number(count)}x${Number(amount.replace('٫', '.'))}${/^(ml|مل)$/i.test(unit) ? 'ml' : 'g'}`
}

// A query can include other words, but the entire catalogue label must be a size.
function labelSize(label: string | null) {
  const text = normalize(label ?? '').trim()
  const size = sizePattern.exec(text)
  return size && size[0] === text ? sizeKey(size) : null
}

// The search index identifies products. Sizes, stock and active offers always
// come from the catalogue, including when a size is the entire query.
export function searchCatalog(query: string) {
  const input = normalize(query)
  // A code such as EX-12G only looks like a size, and staff can use either local digit set in it.
  for (const sku of new Set([query.trim(), input.trim()])) {
    const found = findSku(sku)
    if (found && !found.size) return { source: catalog, stock: EFFECTIVE_STOCK_SQL, term: sku, params: [] }
    if (found) return { source: sizeSource('s.sku = ?', 'v.id IS NOT NULL'), stock: 'products.matched_stock', term: '', params: [found.sku] }
  }
  const size = sizePattern.exec(input)
  if (!size) return { source: catalog, stock: EFFECTIVE_STOCK_SQL, term: input, params: [] }
  const term = input.replace(sizePattern, ' ').trim()
  const key = sizeKey(size)
  getDb().function('label_size', { deterministic: true }, labelSize)
  const source = sizeSource('? IN (label_size(s.name_en), label_size(s.name_ar))', 'v.id IS NOT NULL OR label_size(p.volume) = ?')
  return { source, stock: 'products.matched_stock', term, params: [key, key] }
}

export const RANKED_ORDER = " ORDER BY instr(?, ',' || products.id || ',')"

/** `ranked` lists the matching products with the best first. SQL answers have no such order. */
export async function productSearchFilter(query: string): Promise<{ sql: string; params: unknown[]; ranked?: string }> {
  const term = sanitizeSearchQuery(query)
  if (!term) return { sql: '0', params: [] }
  const sku = findSku(query.trim()), exact = sku ? [sku.product_id] : [], found = await searchProducts(term, query)
  if (found !== null) {
    const ids = [...new Set([...exact, ...found])]
    return { sql: ids.length ? `products.id IN (${ids.map(() => '?').join(',')})` : '0', params: ids, ranked: `,${ids.join()},` }
  }
  // Match terms in either language, even if a note and a name are in different fields.
  // Keep the SKU comparison literal, including hyphens and underscores.
  const words = term.split(' ')
  if (words.length > 32) return { sql: '0', params: [] }
  getDb().function('normalize_search', { deterministic: true }, normalize)
  const contains = `instr(lower(normalize_search(concat_ws(' ', products.name_ar, products.name_en, products.tags,
      products.description_ar, products.description_en, ${notesSql('ar')}, ${notesSql('en')}))), lower(?)) > 0`
  return {
    sql: `(${words.map(() => contains).join(' AND ')}) OR instr(lower(products.sku), lower(?)) > 0
      OR products.id IN (${exact.map(() => '?').join(',')})`,
    params: [...words, query.trim(), ...exact],
  }
}
