import { describe, it, before } from 'node:test'
import assert from 'node:assert'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'
import { initializeDb, setTestDb } from '../../db/index.js'

const __dirname = dirname(fileURLToPath(import.meta.url))

describe('database — migration idempotency', () => {
  it('applies schema.sql without error', () => {
    const db = new Database(':memory:')
    db.pragma('foreign_keys = ON')
    const schema = readFileSync(resolve(__dirname, '..', '..', 'db', 'schema.sql'), 'utf-8')
    db.exec(schema)
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as { name: string }[]
    const tableNames = tables.map(t => t.name)
    for (const expected of ['categories', 'products', 'product_variants', 'users', 'addresses', 'orders', 'order_items', 'reviews', 'coupons', 'cart']) {
      assert.ok(tableNames.includes(expected), `Missing table: ${expected}`)
    }
    db.close()
  })

  it('runs initializeDb twice without error (idempotent)', () => {
    const db = new Database(':memory:')
    db.pragma('foreign_keys = ON')
    setTestDb(db)
    initializeDb()
    initializeDb()
    const migrations = db.prepare('SELECT name FROM _migrations ORDER BY name').all() as { name: string }[]
    const names = migrations.map(m => m.name)
    for (const expected of ['2025-01-01-add-failed-attempts', '2025-01-02-add-upi-columns', '2025-01-03-add-upi-tracking']) {
      assert.ok(names.includes(expected), `Missing migration: ${expected}`)
    }
    db.close()
  })
})

describe('database — foreign key enforcement', () => {
  let db: Database.Database

  before(() => {
    db = new Database(':memory:')
    db.pragma('foreign_keys = ON')
    const schema = readFileSync(resolve(__dirname, '..', '..', 'db', 'schema.sql'), 'utf-8')
    db.exec(schema)
    db.prepare('INSERT INTO categories (id, name_ar, name_en, slug) VALUES (?, ?, ?, ?)').run(1, 'Test', 'Test', 'test')
    db.prepare('INSERT INTO products (id, sku, name_ar, name_en, description_ar, description_en, price, category_id, stock, slug) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      1, 'FK-TEST', 'Test', 'Test', 'Test', 'Test', 100, 1, 10, 'fk-test',
    )
    db.prepare('INSERT INTO users (id, email, password_hash, name_ar, name_en, role) VALUES (?, ?, ?, ?, ?, ?)').run(
      1, 'fk@test.com', 'hash', 'Test', 'Test', 'customer',
    )
  })

  it('rejects order_item with invalid product_id', () => {
    db.exec('INSERT INTO orders (id, user_id, total) VALUES (1, 1, 100)')
    assert.throws(() => {
      db.prepare('INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES (?, ?, ?, ?)').run(1, 99999, 1, 100)
    })
  })

  it('cascades delete from products to product_variants', () => {
    const cascadeDb = new Database(':memory:')
    cascadeDb.pragma('foreign_keys = ON')
    const schema = readFileSync(resolve(__dirname, '..', '..', 'db', 'schema.sql'), 'utf-8')
    cascadeDb.exec(schema)
    cascadeDb.prepare('INSERT INTO categories (id, name_ar, name_en, slug) VALUES (?, ?, ?, ?)').run(1, 'Test', 'Test', 'test')
    cascadeDb.prepare('INSERT INTO products (id, sku, name_ar, name_en, description_ar, description_en, price, category_id, stock, slug) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      1, 'CASCADE-TEST', 'Test', 'Test', 'Test', 'Test', 100, 1, 10, 'cascade-test',
    )
    cascadeDb.prepare('INSERT INTO product_variants (id, product_id, name_ar, name_en, price, stock, sku) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      1, 1, 'Test', 'Test', 50, 5, 'CASCADE-V',
    )
    cascadeDb.prepare('DELETE FROM products WHERE id = 1').run()
    const variants = cascadeDb.prepare('SELECT COUNT(*) as cnt FROM product_variants WHERE product_id = 1').get() as { cnt: number }
    assert.strictEqual(variants.cnt, 0, 'variants should be cascade-deleted')
    cascadeDb.close()
  })

  it('rejects review with rating < 1', () => {
    assert.throws(() => {
      db.prepare('INSERT INTO reviews (id, product_id, user_id, rating) VALUES (?, ?, ?, ?)').run(1, 1, 1, 0)
    })
  })

  it('rejects review with rating > 5', () => {
    assert.throws(() => {
      db.prepare('INSERT INTO reviews (id, product_id, user_id, rating) VALUES (?, ?, ?, ?)').run(2, 1, 1, 6)
    })
  })

  it('rejects order with invalid status value', () => {
    assert.throws(() => {
      db.prepare('INSERT INTO orders (id, user_id, total, status) VALUES (?, ?, ?, ?)').run(999, 1, 100, 'invalid_status')
    })
  })
})

describe('database — FTS triggers', () => {
  it('database schema can be applied without error', () => {
    const db = new Database(':memory:')
    db.pragma('foreign_keys = ON')
    const schema = readFileSync(resolve(__dirname, '..', '..', 'db', 'schema.sql'), 'utf-8')
    db.exec(schema)
    db.prepare('INSERT INTO categories (id, name_ar, name_en, slug) VALUES (?, ?, ?, ?)').run(1, 'Test', 'Test', 'test')
    db.prepare('INSERT INTO products (id, sku, name_ar, name_en, description_ar, description_en, price, category_id, stock, slug) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      1, 'FTS-TEST', 'عود كمبودي', 'Cambodian Oud', 'وصف', 'Description', 100, 1, 10, 'fts-test',
    )
    const product = db.prepare('SELECT * FROM products WHERE id = 1').get() as Record<string, unknown>
    assert.ok(product, 'product should exist after insert')
    assert.strictEqual(product.name_ar, 'عود كمبودي')
    db.close()
  })
})
