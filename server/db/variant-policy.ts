import type Database from 'better-sqlite3'

// Everything the system must know about perfume-oil size variants lives here:
// the sizes, the price ladder, the SKU convention, the seed stock, and how an
// existing database converges to this shape. The seed (fresh databases) and
// the data migration (existing databases) are both thin callers.

export const OIL_SIZES = [15, 30, 60, 120, 200]
const BASE_ML = 15
const OIL_VARIANT_STOCK = 50
/** Display label for the base (smallest) size, e.g. the product's `volume` field. */
export const OIL_BASE_VOLUME_LABEL = '15ml'

const DISCOUNT: Record<number, number> = { 15: 1, 30: 0.95, 60: 0.9, 120: 0.85, 200: 0.8 }

interface OilVariantSpec {
  ml: number
  name_ar: string
  name_en: string
  price: number
}

function oilVariantsFor(basePrice: number): OilVariantSpec[] {
  return OIL_SIZES.map((ml) => ({
    ml,
    name_ar: `${ml} مل`,
    name_en: `${ml} ml`,
    price: Math.round(basePrice * (ml / BASE_ML) * DISCOUNT[ml]!),
  }))
}

export interface OilVariantRow {
  name_ar: string
  name_en: string
  sku: string
  price: number
  stock: number
}

// Insert-ready variant rows for a product: the SKU convention and seed stock
// live here, not in the callers.
export function oilVariantRows(product: { sku: string; price: number }): OilVariantRow[] {
  return oilVariantsFor(product.price).map((v) => ({
    name_ar: v.name_ar,
    name_en: v.name_en,
    sku: `${product.sku}-${v.ml}`,
    price: v.price,
    stock: OIL_VARIANT_STOCK,
  }))
}

// Converge an existing database to the perfume-oils catalogue: create the
// category, move products out of the old musk-oils category, set the base
// volume, and backfill variants. Idempotent; no-ops on an empty database
// (fresh databases are seeded directly with the same policy).
export function ensurePerfumeOilsCatalogue(db: Database.Database): void {
  // Retire the legacy category even on an empty database: a ghost musk-oils
  // row (e.g. a crashed original seed) would otherwise survive next to the
  // freshly seeded perfume-oils category and appear in the sitemap.
  db.prepare("DELETE FROM categories WHERE slug = 'musk-oils' AND NOT EXISTS (SELECT 1 FROM products WHERE category_id = categories.id)").run()

  const { n: productCount } = db.prepare('SELECT COUNT(*) AS n FROM products').get() as { n: number }
  if (productCount === 0) return

  let catId = (db.prepare("SELECT id FROM categories WHERE slug = 'perfume-oils'").get() as { id: number } | undefined)?.id
  if (!catId) {
    catId = Number(db.prepare("INSERT INTO categories (name_ar, name_en, slug) VALUES ('زيوت العطور', 'Perfume Oils', 'perfume-oils')").run().lastInsertRowid)
  }
  const musk = db.prepare("SELECT id FROM categories WHERE slug = 'musk-oils'").get() as { id: number } | undefined
  if (musk && musk.id !== catId) {
    db.prepare('UPDATE products SET category_id = ? WHERE category_id = ?').run(catId, musk.id)
    db.prepare('DELETE FROM categories WHERE id = ?').run(musk.id)
  }
  db.prepare('UPDATE products SET volume = ? WHERE category_id = ?').run(OIL_BASE_VOLUME_LABEL, catId)

  const oils = db.prepare('SELECT id, sku, price FROM products WHERE category_id = ?').all(catId) as { id: number; sku: string; price: number }[]
  const insertVariant = db.prepare('INSERT OR IGNORE INTO product_variants (product_id, name_ar, name_en, price, stock, sku) VALUES (?, ?, ?, ?, ?, ?)')
  for (const p of oils) {
    for (const v of oilVariantRows(p)) {
      insertVariant.run(p.id, v.name_ar, v.name_en, v.price, v.stock, v.sku)
    }
  }
}
