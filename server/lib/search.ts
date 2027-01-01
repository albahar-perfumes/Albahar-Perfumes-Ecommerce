import { getDb } from '../db/index.js'
import { searchProducts } from './elasticsearch.js'
import { catalog } from './pricing.js'
import { EFFECTIVE_STOCK_SQL } from './stock.js'

export function sanitizeSearchQuery(q: string): string {
  return normalize(q).replace(/[^\w\s\u0600-\u06FF\u00C0-\u024F]/g, ' ').trim().replace(/\s+/g, ' ')
}

function normalize(q: string) {
  return q.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15)).replace(/\u0640|[\u064b-\u065f]|\u0670/g, '')
}

/** The saved code that matches, the exact spelling first. Two codes can differ only in capitals. */
function savedSku(table: 'products' | 'product_variants', sku: string) {
  return getDb().prepare<unknown[], string>(`SELECT sku FROM ${table} WHERE sku = ? COLLATE NOCASE ORDER BY sku = ? DESC`).pluck().get(sku, sku)
}

/** Products with exactly this code, or else with a size that has it. */
function productsBySku(query: string) {
  const sku = query.trim()
  return getDb().prepare<unknown[], number>(`SELECT id FROM products WHERE sku = ? COLLATE NOCASE
    UNION SELECT product_id FROM product_variants WHERE sku = ? COLLATE NOCASE
      AND NOT EXISTS (SELECT 1 FROM products WHERE sku = ? COLLATE NOCASE)`).pluck().all(sku, sku, sku)
}

/** Products with one size each: the best one that `pick` finds among `s`. */
function sizeSource(pick: string, where: string) {
  return `(SELECT p.*, v.id AS variant_id, v.name_ar AS variant_name_ar, v.name_en AS variant_name_en,
      coalesce(v.stock, p.stock) AS matched_stock, q.price AS current_price, q.list_price
    FROM products p LEFT JOIN product_variants v ON v.id=(
      SELECT s.id FROM product_variants s WHERE s.product_id=p.id AND (${pick})
      ORDER BY s.stock>0 DESC, s.price, s.id LIMIT 1)
    JOIN prices q ON q.product_id=p.id AND q.variant_id IS v.id
    WHERE ${where}) AS products`
}

// The search index identifies products. Sizes, stock and active offers always
// come from the catalogue, including when a size is the entire query.
export function searchCatalog(query: string) {
  const input = normalize(query)
  // A code such as EX-12G only looks like a size, and staff can use either local digit set in it.
  for (const sku of new Set([query.trim(), input.trim()])) {
    if (savedSku('products', sku)) return { source: catalog, stock: EFFECTIVE_STOCK_SQL, term: sku, params: [] }
    const size = savedSku('product_variants', sku)
    if (size) return { source: sizeSource('s.sku = ?', 'v.id IS NOT NULL'), stock: 'products.matched_stock', term: '', params: [size] }
  }
  const size = /(?<![\p{L}\d.])(\d+(?:[.٫]\d+)?)\s*(ml|مل|gm?|غرام|غ|جم)(?![\p{L}\d])/iu.exec(input)
  if (!size) return { source: catalog, stock: EFFECTIVE_STOCK_SQL, term: input, params: [] }
  const term = input.replace(size[0], ' ').trim()
  const amount = size[1].replace('٫', '.')
  const units = /^(ml|مل)$/i.test(size[2]) ? ['ml', 'مل'] : ['g', 'gm', 'غ', 'غرام', 'جم']
  // Staff can enter either local digit set in a size label.
  const digits = [amount, ...['٠', '۰'].map(zero => amount.replace(/\d/g, d => String.fromCharCode(zero.charCodeAt(0) + Number(d))))]
  const labels = digits.flatMap(n => units.map(unit => n + unit))
  const matches = (field: string) => `lower(replace(replace(${field}, ' ', ''), '٫', '.')) IN (${labels.map(() => '?').join(',')})`
  const source = sizeSource(`${matches('s.name_en')} OR ${matches('s.name_ar')}`, `v.id IS NOT NULL OR ${matches('p.volume')}`)
  return { source, stock: 'products.matched_stock', term, params: [...labels, ...labels, ...labels] }
}

export const RANKED_ORDER = " ORDER BY instr(?, ',' || products.id || ',')"

/** `ranked` lists the matching products with the best first. SQL answers have no such order. */
export async function productSearchFilter(query: string): Promise<{ sql: string; params: unknown[]; ranked?: string }> {
  const term = sanitizeSearchQuery(query)
  if (!term) return { sql: '0', params: [] }
  const exact = productsBySku(query), found = await searchProducts(term, query)
  if (found !== null) {
    const ids = [...new Set([...exact, ...found])]
    return { sql: ids.length ? `products.id IN (${ids.map(() => '?').join(',')})` : '0', params: ids, ranked: `,${ids.join()},` }
  }
  // Match terms in either language, even if a note and a name are in different fields.
  // Keep the SKU comparison literal, including hyphens and underscores.
  const words = term.split(' ')
  if (words.length > 32) return { sql: '0', params: [] }
  const contains = `instr(lower(products.name_ar || ' ' || products.name_en || ' ' || coalesce(products.tags, '') || ' ' ||
      coalesce(products.description_ar, '') || ' ' || coalesce(products.description_en, '')), lower(?)) > 0`
  return {
    sql: `(${words.map(() => contains).join(' AND ')}) OR instr(lower(products.sku), lower(?)) > 0
      OR products.id IN (${exact.map(() => '?').join(',')})`,
    params: [...words, query.trim(), ...exact],
  }
}
