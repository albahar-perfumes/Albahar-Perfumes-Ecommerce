import type Database from 'better-sqlite3'

// Everything the system must know about perfume-oil (fragrance oil) size
// variants lives here: the sizes, the price ladder, the SKU convention, the
// stock defaults, and how databases converge to this shape. The data
// migration is a thin caller, as is any future seeding.

export const OIL_SIZES = [15, 30, 60, 120, 200]
const BASE_ML = 15
const DEFAULT_VARIANT_STOCK = 50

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
    // The 15ml option IS the product, so it keeps the price verbatim (no
    // rounding); only the scaled sizes round.
    price: ml === BASE_ML ? basePrice : Math.round(basePrice * (ml / BASE_ML) * DISCOUNT[ml]!),
  }))
}

export interface OilVariantRow {
  name_ar: string
  name_en: string
  sku: string
  price: number
  stock: number
}

// Insert-ready variant rows for a product. The 15ml option IS the product, so
// it inherits the product's own stock; larger sizes start at the default and
// the admin adjusts per size.
export function oilVariantRows(product: { sku: string; price: number; stock?: number | null }): OilVariantRow[] {
  return oilVariantsFor(product.price).map((v) => ({
    name_ar: v.name_ar,
    name_en: v.name_en,
    sku: `${product.sku}-${v.ml}`,
    price: v.price,
    stock: v.ml === BASE_ML ? (product.stock ?? DEFAULT_VARIANT_STOCK) : DEFAULT_VARIANT_STOCK,
  }))
}

// Ensure the Perfume Oils catalogue: a legacy "Fragrance Oils " category
// (trailing-space slug, as created in the admin) is renamed to
// `perfume-oils`; a missing category is re-created (the storefront nav links
// to it, so it must exist even before the client adds Fragrance Oils
// products); and every product in the category gets the ml ladder.
// Idempotent (INSERT OR IGNORE).
export function ensurePerfumeOilsCatalogue(db: Database.Database): void {
  const legacy = db.prepare("SELECT id FROM categories WHERE TRIM(slug) = 'Fragrance Oils' COLLATE NOCASE").get() as { id: number } | undefined
  const existing = db.prepare("SELECT id FROM categories WHERE slug = 'perfume-oils'").get() as { id: number } | undefined
  if (legacy && !existing) {
    db.prepare("UPDATE categories SET slug = 'perfume-oils', name_en = 'Perfume Oils', name_ar = 'زيوت العطور' WHERE id = ?").run(legacy.id)
  }

  const cat = db.prepare("SELECT id FROM categories WHERE slug = 'perfume-oils'").get() as { id: number } | undefined
  if (!cat) {
    // Only converge existing databases. On a fresh/empty one, seedDatabase()
    // owns the catalogue — don't invent state ahead of it.
    const hasProducts = db.prepare('SELECT 1 FROM products LIMIT 1').get()
    if (!hasProducts) return
    db.prepare("INSERT OR IGNORE INTO categories (name_ar, name_en, slug) VALUES ('زيوت العطور', 'Perfume Oils', 'perfume-oils')").run()
    return
  }

  const products = db.prepare('SELECT id, sku, price, stock FROM products WHERE category_id = ?').all(cat.id) as { id: number; sku: string; price: number; stock: number | null }[]
  const insertVariant = db.prepare('INSERT OR IGNORE INTO product_variants (product_id, name_ar, name_en, price, stock, sku) VALUES (?, ?, ?, ?, ?, ?)')
  for (const p of products) {
    for (const v of oilVariantRows(p)) {
      insertVariant.run(p.id, v.name_ar, v.name_en, v.price, v.stock, v.sku)
    }
  }
}

// Undo the mis-applied convergence that briefly put the ml ladder on the musk
// line: restore `musk-oils` (single 12ml bottle, no sizes) and free the
// `perfume-oils` slug for the real Fragrance Oils category. Deleting the
// emptied category is safe here: it only fires while the wrong musk state
// exists, and `ensurePerfumeOilsCatalogue` re-creates the category when the
// real one is absent. No-ops unless a MUSK-% product currently sits in
// perfume-oils (i.e. the wrong state exists).
export function restoreMuskOilsFromPerfumeOils(db: Database.Database): void {
  const wrong = db.prepare(`
    SELECT 1 FROM products p JOIN categories c ON c.id = p.category_id
    WHERE c.slug = 'perfume-oils' AND p.sku LIKE 'MUSK-%' LIMIT 1
  `).get()
  if (!wrong) return

  const musk = db.prepare("SELECT id FROM categories WHERE slug = 'musk-oils'").get() as { id: number } | undefined
  const muskId = musk?.id ?? Number(db.prepare("INSERT INTO categories (name_ar, name_en, slug) VALUES ('دهن المسك', 'Musk Oils', 'musk-oils')").run().lastInsertRowid)

  const perfumeOils = db.prepare("SELECT id FROM categories WHERE slug = 'perfume-oils'").get() as { id: number }
  db.prepare("UPDATE products SET category_id = ?, volume = '12ml' WHERE category_id = ? AND sku LIKE 'MUSK-%'").run(muskId, perfumeOils.id)

  // Drop the musk size ladder — but never a variant an order references.
  db.prepare(`
    DELETE FROM product_variants
    WHERE product_id IN (SELECT id FROM products WHERE category_id = ?)
      AND NOT EXISTS (SELECT 1 FROM order_items WHERE order_items.variant_id = product_variants.id)
  `).run(muskId)

  const remaining = db.prepare('SELECT COUNT(*) AS n FROM products WHERE category_id = ?').get(perfumeOils.id) as { n: number }
  if (remaining.n === 0) {
    db.prepare('DELETE FROM categories WHERE id = ?').run(perfumeOils.id)
  }
}

// Incense is sold as single 12gm items — no piece-count ladder, no size
// picker on the product page. Every product in the `incense` category gets
// volume '12gm' and all of its variants are deleted. Historical orders that
// reference an incense variant keep their items (product, price, quantity) —
// the variant_id is repointed to NULL so only the '1 piece' label is dropped.
// Price-preserving: a product that carried a ladder keeps the price its
// customers actually paid (the '1 piece' variant price), since the product
// price may have drifted from it.
export function simplifyIncenseCatalogue(db: Database.Database): void {
  const cat = db.prepare("SELECT id FROM categories WHERE slug = 'incense'").get() as { id: number } | undefined
  if (!cat) return

  db.prepare(
    `UPDATE products SET price = COALESCE((
       SELECT v.price FROM product_variants v
       WHERE v.product_id = products.id AND v.name_en = '1 piece' LIMIT 1
     ), price)
     WHERE category_id = ?`
  ).run(cat.id)

  db.prepare("UPDATE products SET volume = '12gm' WHERE category_id = ?").run(cat.id)

  db.prepare(`
    UPDATE order_items SET variant_id = NULL
    WHERE variant_id IN (SELECT v.id FROM product_variants v
                         JOIN products p ON p.id = v.product_id
                         WHERE p.category_id = ?)
  `).run(cat.id)

  db.prepare('DELETE FROM product_variants WHERE product_id IN (SELECT id FROM products WHERE category_id = ?)').run(cat.id)
}
