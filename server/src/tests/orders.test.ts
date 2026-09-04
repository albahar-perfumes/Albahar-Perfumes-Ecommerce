import { describe, it, before, beforeEach } from 'node:test'
import assert from 'node:assert'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

let createOrder: any
let getDb: any
let setTestDb: any

before(async () => {
  process.env.DELIVERY_FEE = '3'
  const [createOrderMod, dbMod] = await Promise.all([
    import('../../lib/createOrder.js'),
    import('../../db/index.js'),
  ])
  createOrder = createOrderMod.createOrder
  getDb = dbMod.getDb
  setTestDb = dbMod.setTestDb
})

function seedDb() {
  const db = new Database(':memory:')
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  const schema = readFileSync(resolve(__dirname, '..', '..', 'db', 'schema.sql'), 'utf-8')
  db.exec(schema)
  db.exec(`CREATE TABLE IF NOT EXISTS _migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`)
  db.prepare('INSERT OR IGNORE INTO _migrations (name) VALUES (?)').run('2025-01-01-add-failed-attempts')
  db.prepare('INSERT OR IGNORE INTO _migrations (name) VALUES (?)').run('2025-01-02-add-upi-columns')
  db.prepare('INSERT OR IGNORE INTO _migrations (name) VALUES (?)').run('2025-01-03-add-upi-tracking')
  db.exec('ALTER TABLE users ADD COLUMN is_wholesale INTEGER NOT NULL DEFAULT 0')
  db.exec('ALTER TABLE products ADD COLUMN wholesale_price INTEGER')
  db.exec('ALTER TABLE orders ADD COLUMN upi_payment_id TEXT')
  db.exec('ALTER TABLE orders ADD COLUMN upi_session_id TEXT')
  db.exec('ALTER TABLE orders ADD COLUMN upi_status TEXT')
  db.exec('ALTER TABLE orders ADD COLUMN upi_track_id TEXT')
  db.exec('ALTER TABLE orders ADD COLUMN upi_result TEXT')
  db.exec('ALTER TABLE orders ADD COLUMN upi_refund_order_id TEXT')
  db.exec("ALTER TABLE orders ADD COLUMN payment_terms TEXT CHECK (payment_terms IS NULL OR payment_terms IN ('net30', 'net60'))")
  db.exec("ALTER TABLE orders ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid', 'overdue'))")

  db.prepare('INSERT INTO categories (id, name_ar, name_en, slug) VALUES (?, ?, ?, ?)').run(1, 'عود', 'Oud', 'oud')
  db.prepare('INSERT INTO products (id, sku, name_ar, name_en, description_ar, description_en, price, category_id, stock, images, featured, slug) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    1, 'SKU-001', 'عود كمبودي', 'Cambodian Oud', 'وصف', 'Description', 2500, 1, 10, '[]', 1, 'cambodian-oud',
  )
  db.prepare('INSERT INTO products (id, sku, name_ar, name_en, description_ar, description_en, price, category_id, stock, images, featured, slug) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    2, 'SKU-002', 'مسك ابيض', 'White Musk', 'وصف', 'Description', 1500, 1, 3, '[]', 0, 'white-musk',
  )
  db.prepare('INSERT INTO product_variants (id, product_id, name_ar, name_en, price, stock, sku) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    1, 1, 'حجم صغير', 'Small', 2000, 5, 'SKU-001-S',
  )
  db.prepare('INSERT INTO users (id, email, password_hash, name_ar, name_en, role) VALUES (?, ?, ?, ?, ?, ?)').run(
    1, 'test@test.com', '$2a$10$xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx', 'مستخدم', 'Test User', 'customer',
  )
  db.prepare('INSERT INTO coupons (id, code, type, value, min_order, usage_limit, used_count, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    1, 'WELCOME10', 'percentage', 10, 1000, 5, 0, 1,
  )
  db.prepare('INSERT INTO coupons (id, code, type, value, min_order, usage_limit, used_count, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    2, 'FLAT5', 'fixed', 500, 0, 1, 0, 1,
  )

  setTestDb(db)
}

describe('createOrder transaction', () => {
  beforeEach(() => {
    seedDb()
  })

  it('decrements product stock correctly', () => {
    const db = getDb()
    const productBefore = db.prepare('SELECT stock FROM products WHERE id = 2').get() as { stock: number }
    const result = createOrder({
      userId: 1,
      items: [{ product_id: 2, quantity: 2, unit_price: 1500 }],
    })
    assert.ok(result.orderId > 0, 'should create an order')
    const productAfter = db.prepare('SELECT stock FROM products WHERE id = 2').get() as { stock: number }
    assert.strictEqual(productAfter.stock, productBefore.stock - 2, 'stock should decrease by 2')
  })

  it('rejects a variant-less purchase of a product that has a size ladder', () => {
    assert.throws(
      () => createOrder({
        userId: 1,
        items: [{ product_id: 1, quantity: 1 }],
      }),
      /must be purchased through one of its sizes/,
      'variant products must be consumed through the variant ledger',
    )
    const product = getDb().prepare('SELECT stock FROM products WHERE id = 1').get() as { stock: number }
    assert.strictEqual(product.stock, 10, 'invisible product-level stock must not be consumed')
  })

  it('rejects a variant that belongs to another product', () => {
    assert.throws(
      () => createOrder({
        userId: 1,
        items: [{ product_id: 2, variant_id: 1, quantity: 1 }],
      }),
      /does not belong to product/,
      'variant ownership must be enforced',
    )
    const stock = getDb().prepare('SELECT stock FROM product_variants WHERE id = 1').get() as { stock: number }
    assert.strictEqual(stock.stock, 5, 'no stock should be decremented for a foreign variant')
  })

  it('restores only the bucket that acquire decremented', async () => {
    const { restoreStock } = await import('../../lib/inventory.js')
    const db = getDb()
    const productBefore = db.prepare('SELECT stock FROM products WHERE id = 1').get() as { stock: number }
    const variantBefore = db.prepare('SELECT stock FROM product_variants WHERE id = 1').get() as { stock: number }
    const result = createOrder({
      userId: 1,
      items: [{ product_id: 1, variant_id: 1, quantity: 2 }],
    })
    restoreStock(result.orderId)
    const productAfter = db.prepare('SELECT stock FROM products WHERE id = 1').get() as { stock: number }
    const variantAfter = db.prepare('SELECT stock FROM product_variants WHERE id = 1').get() as { stock: number }
    assert.strictEqual(productAfter.stock, productBefore.stock, 'product stock must not be inflated on cancel')
    assert.strictEqual(variantAfter.stock, variantBefore.stock, 'variant stock must be fully restored')
  })

  it('decrements variant stock correctly', () => {
    const db = getDb()
    const variantBefore = db.prepare('SELECT stock FROM product_variants WHERE id = 1').get() as { stock: number }
    const result = createOrder({
      userId: 1,
      items: [{ product_id: 1, variant_id: 1, quantity: 2, unit_price: 2000 }],
    })
    assert.ok(result.orderId > 0, 'should create an order')
    const variantAfter = db.prepare('SELECT stock FROM product_variants WHERE id = 1').get() as { stock: number }
    assert.strictEqual(variantAfter.stock, variantBefore.stock - 2, 'variant stock should decrease by 2')
  })

  it('prices a null-price variant at the product price, never 0', () => {
    const db = getDb()
    db.prepare('INSERT INTO product_variants (id, product_id, name_ar, name_en, price, stock, sku) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      2, 1, 'حجم بدون سعر', 'No Price', null, 5, 'SKU-001-NP',
    )
    const result = createOrder({
      userId: 1,
      items: [{ product_id: 1, variant_id: 2, quantity: 1 }],
    })
    assert.ok(result.orderId > 0, 'should create an order')
    assert.strictEqual(result.grandTotal, 2500, 'unit price should fall back to the product price')
    const item = db.prepare('SELECT unit_price FROM order_items WHERE order_id = ?').get(result.orderId) as { unit_price: number }
    assert.strictEqual(item.unit_price, 2500, 'order item should record the product price')
  })

  it('throws and rolls back on insufficient product stock', () => {
    const db = getDb()
    const productBefore = db.prepare('SELECT stock FROM products WHERE id = 2').get() as { stock: number }
    assert.throws(
      () => createOrder({
        userId: 1,
        items: [{ product_id: 2, quantity: 999, unit_price: 1500 }],
      }),
      /Insufficient stock/,
      'should throw insufficient stock error',
    )
    const productAfter = db.prepare('SELECT stock FROM products WHERE id = 2').get() as { stock: number }
    assert.strictEqual(productAfter.stock, productBefore.stock, 'stock should not change after rollback')
    const orderCount = db.prepare('SELECT COUNT(*) as c FROM orders').get() as { c: number }
    assert.strictEqual(orderCount.c, 0, 'no order should be created')
  })

  it('increments coupon used_count atomically', () => {
    const db = getDb()
    const couponBefore = db.prepare('SELECT used_count FROM coupons WHERE id = 1').get() as { used_count: number }
    const result = createOrder({
      userId: 1,
      couponCode: 'WELCOME10',
      items: [{ product_id: 1, variant_id: 1, quantity: 1 }],
    })
    assert.ok(result.orderId > 0)
    const couponAfter = db.prepare('SELECT used_count FROM coupons WHERE id = 1').get() as { used_count: number }
    assert.strictEqual(couponAfter.used_count, couponBefore.used_count + 1, 'used_count should increment by 1')
  })

  it('does not increment coupon if usage limit exhausted', () => {
    const db = getDb()
    db.prepare('UPDATE coupons SET used_count = usage_limit WHERE id = 2').run()
    const couponBefore = db.prepare('SELECT used_count FROM coupons WHERE id = 2').get() as { used_count: number }
    const result = createOrder({
      userId: 1,
      couponCode: 'FLAT5',
      items: [{ product_id: 1, variant_id: 1, quantity: 1 }],
    })
    assert.ok(result.orderId > 0)
    assert.strictEqual(result.discount, 0, 'discount should be 0 when usage limit exhausted')
    const couponAfter = db.prepare('SELECT used_count FROM coupons WHERE id = 2').get() as { used_count: number }
    assert.strictEqual(couponAfter.used_count, couponBefore.used_count, 'used_count should not change')
  })

  it('calculates grand total correctly (subtotal - discount + shipping)', () => {
    const db = getDb()
    const result = createOrder({
      userId: 1,
      couponCode: 'WELCOME10',
      shippingFee: 3,
      items: [
        { product_id: 1, variant_id: 1, quantity: 2 },
      ],
    })
    const subtotal = 2000 * 2
    const expectedDiscount = Math.round(subtotal * 0.10)
    const expectedTotal = subtotal - expectedDiscount + 3
    assert.strictEqual(result.grandTotal, expectedTotal, 'grandTotal should = subtotal - discount + shipping')
    const order = db.prepare('SELECT total, discount, shipping_fee FROM orders WHERE id = ?').get(result.orderId) as any
    assert.strictEqual(order.total, expectedTotal)
    assert.strictEqual(order.discount, expectedDiscount)
    assert.strictEqual(order.shipping_fee, 3)
  })

  it('saves order items with correct unit_price', () => {
    const db = getDb()
    const result = createOrder({
      userId: 1,
      items: [{ product_id: 1, variant_id: 1, quantity: 3 }],
    })
    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(result.orderId) as any[]
    assert.strictEqual(items.length, 1)
    assert.strictEqual(items[0].product_id, 1)
    assert.strictEqual(items[0].quantity, 3)
    assert.strictEqual(items[0].unit_price, 2000)
  })
})
