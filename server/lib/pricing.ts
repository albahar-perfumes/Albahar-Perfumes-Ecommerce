import type Database from 'better-sqlite3'

// One row per purchasable size, or one row for a product sold without sizes.
// Keep this a view so filtering, sorting and checkout all see the same live prices.
export const priceView = `CREATE VIEW prices AS
  WITH lines AS (
    SELECT p.id AS product_id, v.id AS variant_id,
      round(coalesce(v.price,p.price)*1000) AS retail,
      round(coalesce(v.wholesale_price,p.wholesale_price)*1000)/1000.0 AS wholesale
    FROM products p LEFT JOIN product_variants v ON v.product_id=p.id
  ), offers AS (
    SELECT *, coalesce((SELECT max(round(CASE s.type WHEN 'percentage' THEN l.retail*s.value/100
      ELSE coalesce(t.migrated_value,s.value)*1000 END)) FROM sale_targets t JOIN sales s ON s.id=t.sale_id
      WHERE t.product_id=l.product_id AND (s.type='percentage' OR t.variant_id IS l.variant_id)
        AND s.active=1 AND s.starts_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        AND (s.ends_at IS NULL OR s.ends_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))),0) AS saving
    FROM lines l
  ) SELECT product_id, variant_id, wholesale, max(0,retail-saving)/1000.0 AS price,
    CASE WHEN saving>0 THEN retail/1000.0 END AS list_price FROM offers`

// Match the first available size on the product page, ordered by retail price before sales.
export const catalog = `(SELECT p.*, q.price AS current_price, q.list_price FROM products p
  JOIN prices q ON q.product_id=p.id AND q.variant_id IS (
    SELECT v.id FROM product_variants v JOIN products base ON base.id=v.product_id
    WHERE v.product_id=p.id ORDER BY v.stock>0 DESC, coalesce(v.price,base.price), v.id LIMIT 1
  )) AS products`

export interface Line { product_id: number; variant_id?: number; quantity: number }
type Price = { price: number; list_price: number | null }

const wholesaleFields = 'coalesce(wholesale,price) AS wholesale_price, CASE WHEN wholesale IS NULL THEN list_price END AS wholesale_list_price'
export const manualPrices = `price, list_price, ${wholesaleFields}`

export function subtotalFils(lines: (Price & { quantity: number })[]) {
  return lines.reduce((sum, line) => sum + Math.round(line.price * 1000) * line.quantity, 0)
}

export class UnavailableLine extends Error {
  readonly index: number

  constructor(index: number, item: Line) {
    super(item.variant_id ? `Variant ${item.variant_id} does not belong to product ${item.product_id}`
      : `Product ${item.product_id} must be purchased through one of its sizes`)
    this.index = index
  }
}

export function quoteItems(db: Database.Database, items: Line[], wholesale = false) {
  const fields = wholesale ? 'q.wholesale_price AS price, q.wholesale_list_price AS list_price' : 'q.price, q.list_price'
  const lookup = db.prepare<[number, number | null], Price & {
    product_name_en: string; product_name_ar: string; product_sku: string; size_en: string; size_ar: string
    available_quantity: number
  }>(`SELECT ${fields},
    p.name_en AS product_name_en, p.name_ar AS product_name_ar, p.sku AS product_sku,
    coalesce(v.stock,p.stock) AS available_quantity,
    coalesce(v.name_en,p.volume,'') AS size_en, coalesce(v.name_ar,p.volume,'') AS size_ar
    FROM (SELECT product_id,variant_id,${manualPrices} FROM prices) q
    JOIN products p ON p.id=q.product_id LEFT JOIN product_variants v ON v.id=q.variant_id
    WHERE q.product_id=? AND q.variant_id IS ?`)
  const lines = items.map((item, index) => {
    const price = lookup.get(item.product_id, item.variant_id ?? null)
    if (!price) throw new UnavailableLine(index, item)
    return { ...price, quantity: item.quantity }
  })
  return { lines, subtotal: subtotalFils(lines) / 1000 }
}
