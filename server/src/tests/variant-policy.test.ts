import { describe, it, after } from 'node:test'
import assert from 'node:assert'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ensurePerfumeOilsCatalogue } from '../../db/variant-policy.js'

const __dirname = dirname(fileURLToPath(import.meta.url))

function buildDb(): Database.Database {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  db.exec(readFileSync(resolve(__dirname, '..', '..', 'db', 'schema.sql'), 'utf-8'))
  return db
}

function seedLegacyMuskDb(): Database.Database {
  const db = buildDb()
  db.prepare("INSERT INTO categories (id, name_ar, name_en, slug) VALUES (1, 'دهن المسك', 'Musk Oils', 'musk-oils')").run()
  db.prepare("INSERT INTO products (id, sku, name_ar, name_en, description_ar, description_en, price, category_id, stock, images, featured, slug, volume) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    1, 'MUSK-TEST', 'مسك تجريبي', 'Test Musk', 'وصف', 'Description', 1000, 1, 100, '[]', 0, 'test-musk', '12ml',
  )
  return db
}

describe('variant-policy — ensurePerfumeOilsCatalogue', () => {
  it('converges a legacy musk-oils database: category, volume, priced ladder', () => {
    const db = seedLegacyMuskDb()
    ensurePerfumeOilsCatalogue(db)

    const cat = db.prepare("SELECT id FROM categories WHERE slug = 'perfume-oils'").get() as { id: number }
    assert.ok(cat, 'perfume-oils category created')
    assert.ok(!db.prepare("SELECT 1 FROM categories WHERE slug = 'musk-oils'").get(), 'legacy category removed')
    const product = db.prepare('SELECT category_id, volume FROM products WHERE id = 1').get() as { category_id: number; volume: string }
    assert.strictEqual(product.category_id, cat.id, 'product re-pointed')
    assert.strictEqual(product.volume, '15ml', 'base volume rewritten')

    const variants = db.prepare('SELECT sku, price, stock FROM product_variants WHERE product_id = 1 ORDER BY price').all() as Array<{ sku: string; price: number; stock: number }>
    assert.strictEqual(variants.length, 5, 'one row per size')
    assert.deepStrictEqual(variants.map((v) => v.sku), ['MUSK-TEST-15', 'MUSK-TEST-30', 'MUSK-TEST-60', 'MUSK-TEST-120', 'MUSK-TEST-200'], 'SKU convention from the policy')
    assert.deepStrictEqual(variants.map((v) => v.price), [1000, 1900, 3600, 6800, 10667], 'price ladder (1000 fils base, size discounts)')
    assert.ok(variants.every((v) => v.stock === 50), 'seed stock from the policy')
    db.close()
  })

  it('is idempotent — a second run changes nothing', () => {
    const db = seedLegacyMuskDb()
    ensurePerfumeOilsCatalogue(db)
    const before = {
      cats: db.prepare('SELECT id, slug FROM categories ORDER BY id').all(),
      products: db.prepare('SELECT id, category_id, volume FROM products ORDER BY id').all(),
      variants: db.prepare('SELECT sku, price, stock FROM product_variants ORDER BY sku').all(),
    }
    ensurePerfumeOilsCatalogue(db)
    const after = {
      cats: db.prepare('SELECT id, slug FROM categories ORDER BY id').all(),
      products: db.prepare('SELECT id, category_id, volume FROM products ORDER BY id').all(),
      variants: db.prepare('SELECT sku, price, stock FROM product_variants ORDER BY sku').all(),
    }
    assert.deepStrictEqual(after, before, 'second run must be a no-op')
    db.close()
  })

  it('no-ops on an empty database (fresh DBs are seeded, not migrated)', () => {
    const db = buildDb()
    ensurePerfumeOilsCatalogue(db)
    assert.strictEqual((db.prepare('SELECT COUNT(*) n FROM categories').get() as { n: number }).n, 0, 'no categories invented')
    assert.strictEqual((db.prepare('SELECT COUNT(*) n FROM products').get() as { n: number }).n, 0)
    db.close()
  })

  it('removes a ghost musk-oils category even when the database has no products', () => {
    const db = buildDb()
    db.prepare("INSERT INTO categories (id, name_ar, name_en, slug) VALUES (1, 'دهن المسك', 'Musk Oils', 'musk-oils')").run()
    ensurePerfumeOilsCatalogue(db)
    assert.ok(!db.prepare("SELECT 1 FROM categories WHERE slug = 'musk-oils'").get(), 'ghost category must not survive boot')
    assert.strictEqual((db.prepare('SELECT COUNT(*) n FROM categories').get() as { n: number }).n, 0, 'and nothing else is created in its place')
    db.close()
  })

  after(() => { /* nothing to release; in-memory DBs are closed per test */ })
})
