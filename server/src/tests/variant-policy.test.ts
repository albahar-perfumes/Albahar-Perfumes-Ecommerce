import { describe, it, after } from 'node:test'
import assert from 'node:assert'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ensurePerfumeOilsCatalogue, restoreMuskOilsFromPerfumeOils, simplifyIncenseCatalogue } from '../../db/variant-policy.js'

const __dirname = dirname(fileURLToPath(import.meta.url))

function buildDb(): Database.Database {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  db.exec(readFileSync(resolve(__dirname, '..', '..', 'db', 'schema.sql'), 'utf-8'))
  return db
}

function insertProduct(db: Database.Database, id: number, sku: string, price: number, categoryId: number, volume: string, stock = 80) {
  db.prepare("INSERT INTO products (id, sku, name_ar, name_en, description_ar, description_en, price, category_id, stock, images, featured, slug, volume) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 0, ?, ?)")
    .run(id, sku, 'منتج', `Product ${id}`, 'وصف', 'Description', price, categoryId, stock, `product-${id}`, volume)
}

// Replica of the production wrong state after the 2026-09-04 convergence ran:
// perfume-oils holding the musk line with its ladder; the legacy
// "Fragrance Oils " category (trailing-space slug) untouched, no variants.
function buildWrongProductionState(): Database.Database {
  const db = buildDb()
  db.prepare("INSERT INTO categories (id, name_ar, name_en, slug) VALUES (1, 'دهن العود', 'Oud Oils', 'oud-oils')").run()
  db.prepare("INSERT INTO categories (id, name_ar, name_en, slug) VALUES (8, 'زيوت عطرية', 'Fragrance Oils', 'Fragrance Oils ')").run()
  db.prepare("INSERT INTO categories (id, name_ar, name_en, slug) VALUES (9, 'زيوت العطور', 'Perfume Oils', 'perfume-oils')").run()
  insertProduct(db, 1, 'MUSK-TEST', 10, 9, '15ml', 100)
  insertProduct(db, 2, 'AB-EO-CLO-015', 34, 8, '15ml')
  // The musk ladder the wrong convergence attached.
  db.prepare("INSERT INTO product_variants (id, product_id, name_ar, name_en, price, stock, sku) VALUES (1, 1, '15 مل', '15 ml', 10, 100, 'MUSK-TEST-15')").run()
  db.prepare("INSERT INTO product_variants (id, product_id, name_ar, name_en, price, stock, sku) VALUES (2, 1, '30 مل', '30 ml', 19, 50, 'MUSK-TEST-30')").run()
  return db
}

describe('variant-policy — corrective convergence', () => {
  it('restoreMuskOilsFromPerfumeOils: musk back to musk-oils at 12ml, ladder removed, perfume-oils freed', () => {
    const db = buildWrongProductionState()
    restoreMuskOilsFromPerfumeOils(db)

    const muskCat = db.prepare("SELECT id FROM categories WHERE slug = 'musk-oils'").get() as { id: number }
    assert.ok(muskCat, 'musk-oils category restored')
    const musk = db.prepare('SELECT category_id, volume FROM products WHERE sku = ?').get('MUSK-TEST') as { category_id: number; volume: string }
    assert.strictEqual(musk.category_id, muskCat.id)
    assert.strictEqual(musk.volume, '12ml', 'back to the single 12ml bottle')
    assert.strictEqual((db.prepare('SELECT COUNT(*) n FROM product_variants WHERE sku LIKE ?').get('MUSK-%') as { n: number }).n, 0, 'size ladder removed from musk')
    assert.ok(!db.prepare("SELECT 1 FROM categories WHERE slug = 'perfume-oils'").get(), 'perfume-oils slug freed (category deleted once emptied)')
    db.close()
  })

  it('ensurePerfumeOilsCatalogue: renames the legacy Fragrance Oils category and attaches the ladder', () => {
    const db = buildWrongProductionState()
    restoreMuskOilsFromPerfumeOils(db)
    ensurePerfumeOilsCatalogue(db)

    const cat = db.prepare("SELECT id, name_en, name_ar FROM categories WHERE slug = 'perfume-oils'").get() as { id: number; name_en: string; name_ar: string }
    assert.strictEqual(cat.id, 8, 'the real Fragrance Oils category keeps its id/products')
    assert.strictEqual(cat.name_en, 'Perfume Oils')
    assert.strictEqual(cat.name_ar, 'زيوت العطور')

    const variants = db.prepare("SELECT sku, price, stock FROM product_variants WHERE product_id = (SELECT id FROM products WHERE sku = 'AB-EO-CLO-015') ORDER BY price").all() as Array<{ sku: string; price: number; stock: number }>
    assert.deepStrictEqual(variants.map((v) => v.sku), ['AB-EO-CLO-015-15', 'AB-EO-CLO-015-30', 'AB-EO-CLO-015-60', 'AB-EO-CLO-015-120', 'AB-EO-CLO-015-200'], 'one ladder per fragrance product, SKU convention intact')
    assert.deepStrictEqual(variants.map((v) => v.price), [34, 65, 122, 231, 363], '15ml keeps the product price; larger sizes discounted')
    assert.strictEqual(variants[0].stock, 80, 'the 15ml option inherits the product stock')
    assert.strictEqual(variants[1].stock, 50, 'larger sizes start at the default')
    db.close()
  })

  it('fractional base price: the 15ml option keeps the product price verbatim, scaled sizes round', () => {
    const db = buildWrongProductionState()
    restoreMuskOilsFromPerfumeOils(db)
    // 6.25 KWD product in the Fragrance Oils category.
    insertProduct(db, 3, 'AB-EO-FRAC-015', 6.25, 8, '15ml', 40)
    ensurePerfumeOilsCatalogue(db)

    const variants = db.prepare("SELECT sku, price FROM product_variants WHERE product_id = (SELECT id FROM products WHERE sku = 'AB-EO-FRAC-015') ORDER BY price").all() as Array<{ sku: string; price: number }>
    assert.deepStrictEqual(variants.map((v) => v.price), [6.25, 12, 23, 43, 67], '15ml = 6.25 exactly (no rounding); scaled sizes round')
    db.close()
  })

  it('the pair is idempotent — rerunning changes nothing', () => {
    const db = buildWrongProductionState()
    restoreMuskOilsFromPerfumeOils(db)
    ensurePerfumeOilsCatalogue(db)
    const before = {
      cats: db.prepare('SELECT id, slug, name_en FROM categories ORDER BY id').all(),
      products: db.prepare('SELECT id, sku, category_id, volume FROM products ORDER BY id').all(),
      variants: db.prepare('SELECT sku, price, stock FROM product_variants ORDER BY sku').all(),
    }
    restoreMuskOilsFromPerfumeOils(db)
    ensurePerfumeOilsCatalogue(db)
    const after = {
      cats: db.prepare('SELECT id, slug, name_en FROM categories ORDER BY id').all(),
      products: db.prepare('SELECT id, sku, category_id, volume FROM products ORDER BY id').all(),
      variants: db.prepare('SELECT sku, price, stock FROM product_variants ORDER BY sku').all(),
    }
    assert.deepStrictEqual(after, before, 'second run must be a no-op')
    db.close()
  })

  it('never deletes a musk variant an order references', () => {
    const db = buildWrongProductionState()
    // A customer bought the 30ml musk size while the wrong state was live.
    db.prepare("INSERT INTO users (id, email, password_hash, name_ar, name_en, role) VALUES (1, 'c@t.com', 'x', 'عميل', 'Customer', 'customer')").run()
    db.prepare("INSERT INTO orders (id, user_id, total) VALUES (1, 1, 19)").run()
    db.prepare('INSERT INTO order_items (order_id, product_id, variant_id, quantity, unit_price) VALUES (1, 1, 2, 1, 19)').run()

    restoreMuskOilsFromPerfumeOils(db)
    ensurePerfumeOilsCatalogue(db)

    assert.ok(db.prepare('SELECT 1 FROM product_variants WHERE id = 2').get(), 'ordered variant kept for order history')
    assert.ok(!db.prepare('SELECT 1 FROM product_variants WHERE id = 1').get(), 'unreferenced variant removed')
    db.close()
  })

  it('no-ops on a fresh database (seed owns fresh state; nothing invented)', () => {
    const db = buildDb()
    restoreMuskOilsFromPerfumeOils(db)
    ensurePerfumeOilsCatalogue(db)
    assert.strictEqual((db.prepare('SELECT COUNT(*) n FROM categories').get() as { n: number }).n, 0)
    db.close()
  })

  it('re-creates a missing perfume-oils category on an existing database (nav links to it)', () => {
    const db = buildWrongProductionState()
    // Simulate the production state after the 2026-09-05 correction deleted
    // the emptied category: legacy Fragrance Oils still present, no
    // perfume-oils slug anywhere.
    restoreMuskOilsFromPerfumeOils(db)
    db.prepare('DELETE FROM categories WHERE slug = ?').run('perfume-oils')

    ensurePerfumeOilsCatalogue(db)

    const cat = db.prepare("SELECT name_en, name_ar FROM categories WHERE slug = 'perfume-oils'").get() as { name_en: string; name_ar: string }
    assert.ok(cat, 'category restored on an existing database')
    assert.strictEqual(cat.name_en, 'Perfume Oils')
    db.close()
  })

  after(() => { /* in-memory DBs are closed per test */ })
})

describe('variant-policy — incense simplification', () => {
  // Incense with a piece ladder (1/3/5/10), a plain incense product, and an
  // unrelated category whose products must be left untouched.
  function buildIncenseState(): Database.Database {
    const db = buildDb()
    db.prepare("INSERT INTO categories (id, name_ar, name_en, slug) VALUES (3, 'بخور', 'Incense', 'incense')").run()
    db.prepare("INSERT INTO categories (id, name_ar, name_en, slug) VALUES (1, 'عود', 'Oud Oils', 'oud-oils')").run()
    insertProduct(db, 40, 'CHAAR-ROYAL', 25, 3, 'per piece')
    insertProduct(db, 71, 'BAK-JHURAH', 13, 3, 'per piece')
    insertProduct(db, 51, 'BAK-SUMBAWA', 18, 3, 'per piece')
    insertProduct(db, 2, 'AB-OUD-3', 45, 1, '3ml')
    // CHAAR-ROYAL: customers pay 22 for one piece, not the product's 25.
    db.prepare("INSERT INTO product_variants (id, product_id, name_ar, name_en, price, stock, sku) VALUES (1, 40, '1 قطعة', '1 piece', 22, 50, 'CHAAR-R-1')").run()
    db.prepare("INSERT INTO product_variants (id, product_id, name_ar, name_en, price, stock, sku) VALUES (2, 40, '3 قطع', '3 pieces', 71, 50, 'CHAAR-R-3')").run()
    // JHUR: entry price 8 on the variant, product says 13.
    db.prepare("INSERT INTO product_variants (id, product_id, name_ar, name_en, price, stock, sku) VALUES (3, 71, '1 قطعة', '1 piece', 8, 50, 'JHUR-1')").run()
    return db
  }

  it('incense: all volumes become 12gm, ladders removed, prices preserved at the paid entry price', () => {
    const db = buildIncenseState()
    simplifyIncenseCatalogue(db)

    const prods = db.prepare('SELECT id, price, volume FROM products WHERE category_id = 3 ORDER BY id').all() as Array<{ id: number; price: number; volume: string }>
    assert.deepStrictEqual(prods.map((p) => p.volume), ['12gm', '12gm', '12gm'], 'every incense product shows 12gm')
    const chaar = prods.find((p) => p.id === 40)!
    assert.strictEqual(chaar.price, 22, 'product price becomes the price customers actually paid (1 piece)')
    const jhur = prods.find((p) => p.id === 71)!
    assert.strictEqual(jhur.price, 8, 'entry price preserved even when it differs a lot from product price')
    assert.strictEqual((db.prepare('SELECT COUNT(*) n FROM product_variants WHERE product_id IN (40,71,51)').get() as { n: number }).n, 0, 'piece ladders gone')
    const oud = db.prepare('SELECT volume, price FROM products WHERE id = 2').get() as { volume: string; price: number }
    assert.strictEqual(oud.volume, '3ml', 'non-incense products untouched')
    db.close()
  })

  it('order references are repointed to NULL — history keeps the item, the picker disappears', () => {
    const db = buildIncenseState()
    db.prepare("INSERT INTO users (id, email, password_hash, name_ar, name_en, role) VALUES (1, 'c@t.com', 'x', 'عميل', 'Customer', 'customer')").run()
    db.prepare("INSERT INTO orders (id, user_id, total) VALUES (1, 1, 71)").run()
    db.prepare('INSERT INTO order_items (order_id, product_id, variant_id, quantity, unit_price) VALUES (1, 40, 2, 1, 71)').run()

    simplifyIncenseCatalogue(db)

    assert.strictEqual((db.prepare('SELECT COUNT(*) n FROM product_variants WHERE product_id IN (40,71,51)').get() as { n: number }).n, 0, 'every incense variant removed, including order-referenced ones')
    const item = db.prepare('SELECT product_id, variant_id, quantity, unit_price FROM order_items WHERE order_id = 1').get() as { product_id: number; variant_id: number | null; quantity: number; unit_price: number }
    assert.strictEqual(item.product_id, 40, 'order item keeps the product')
    assert.strictEqual(item.variant_id, null, 'variant label dropped')
    assert.strictEqual(item.quantity, 1)
    assert.strictEqual(item.unit_price, 71, 'billed price intact')
    db.close()
  })

  it('idempotent — rerunning changes nothing', () => {
    const db = buildIncenseState()
    simplifyIncenseCatalogue(db)
    const before = {
      products: db.prepare('SELECT id, price, volume FROM products ORDER BY id').all(),
      variants: db.prepare('SELECT id FROM product_variants ORDER BY id').all(),
    }
    simplifyIncenseCatalogue(db)
    const after = {
      products: db.prepare('SELECT id, price, volume FROM products ORDER BY id').all(),
      variants: db.prepare('SELECT id FROM product_variants ORDER BY id').all(),
    }
    assert.deepStrictEqual(after, before, 'second run must be a no-op')
    db.close()
  })
})
