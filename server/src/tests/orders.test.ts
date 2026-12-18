import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert'
import type Database from 'better-sqlite3'
import { createOrder } from '../../lib/createOrder.js'
import { restoreStock } from '../../lib/inventory.js'
import { initializeDb } from '../../db/index.js'
import { startAbandonedOrderCleanup } from '../../lib/abandonedOrders.js'
import { createTestDb, seedBasicTestData, seedTestCoupons } from './helpers.js'

// Fixtures: product 1 (2500) has variant 1 "Small" (2000, stock 5); product 2 (1500, stock 5) has none.
// Coupons: PERCENT10 is 10% over a 1000 minimum, EXHAUSTED has no uses left.
describe('createOrder', () => {
  let db: Database.Database
  const stock = (sql: string) => (db.prepare(sql).get() as { stock: number }).stock

  beforeEach(() => {
    db = createTestDb()
    seedBasicTestData(db)
    db.prepare("INSERT INTO users (id, email, password_hash, name_ar, name_en, role) VALUES (1, 'test@test.com', 'x', 'مستخدم', 'Test User', 'customer')").run()
    seedTestCoupons(db)
  })

  it('upgrades every old status, keeping cancelled captures paid and preserving order lines', () => {
    db.exec(`DROP TABLE delivery_refusals;
      ALTER TABLE order_items DROP COLUMN list_price;
      ALTER TABLE order_items DROP COLUMN size_ar;
      ALTER TABLE order_items DROP COLUMN size_en;
      DELETE FROM _migrations WHERE name='2026-12-17-order-invoices';
      DROP TABLE return_items;
      DROP TABLE refund_audit;
      DROP TABLE IF EXISTS order_history;
      DROP TABLE orders;
      CREATE TABLE orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER REFERENCES users(id), status TEXT NOT NULL,
        total INTEGER NOT NULL, discount INTEGER DEFAULT 0, coupon_id INTEGER, shipping_fee INTEGER DEFAULT 0,
        address_id INTEGER, shipping_address TEXT, notes TEXT, created_at TEXT DEFAULT (datetime('now')),
        upi_payment_id TEXT, upi_session_id TEXT, upi_status TEXT, payment_terms TEXT, payment_status TEXT,
        upi_track_id TEXT, upi_result TEXT, upi_refund_order_id TEXT, delivery_id TEXT, delivery_status TEXT,
        delivery_tracking_url TEXT, delivery_branch TEXT, delivery_fee REAL, delivery_retry_attempt INTEGER DEFAULT 0, upi_reference TEXT);
      DELETE FROM _migrations WHERE name IN ('2026-12-17-order-history','2026-12-17-courier-progress','2026-12-17-staff-booking','2026-12-17-cash-orders',
        '2026-12-17-delivery-refusals','2026-12-17-returns','2026-12-17-refund-records','2026-12-17-cash-settlements');
      CREATE TABLE refund_audit (id INTEGER PRIMARY KEY, order_id INTEGER REFERENCES orders(id), admin_id INTEGER REFERENCES users(id),
        amount INTEGER, gateway_response TEXT, created_at TEXT);
      INSERT INTO orders (user_id,total,status,upi_status,payment_status) VALUES
      (1,1,'pending','pending','paid'),(1,2,'confirmed','paid','unpaid'),(1,3,'processing',NULL,'overdue'),
      (1,4,'shipped','paid','paid'),(1,5,'delivered','paid','paid'),(1,6,'cancelled','paid','unpaid'),(1,7,'expired','failed','unpaid');
      INSERT INTO order_items (order_id,product_id,quantity,unit_price) VALUES (6,2,2,3);
      UPDATE orders SET upi_status='refund_pending' WHERE id=6;
      INSERT INTO refund_audit VALUES (1,6,1,2.5,'{"orderId":"legacy"}','2026-08-01 12:34:56')`)
    initializeDb()
    assert.deepEqual(db.prepare('SELECT DISTINCT payment_method FROM orders').pluck().all(), ['online'])
    assert.deepEqual(db.prepare("SELECT status || ':' || payment_status FROM orders ORDER BY id").pluck().all(),
      ['placed:pending','confirmed:paid','packed:pending','dispatched:paid','delivered:paid','cancelled:paid','cancelled:pending'])
    assert.deepEqual(db.prepare('SELECT product_id, quantity FROM order_items WHERE order_id = 6').all(), [{ product_id: 2, quantity: 2 }])
    assert.deepEqual(db.prepare(`SELECT h.created_at, r.method, r.amount, r.provider_reference FROM order_history h
      JOIN refund_audit r ON r.history_id=h.id WHERE h.order_id=6`).get(),
    { created_at: '2026-08-01 12:34:56', method: 'original_card', amount: 2.5, provider_reference: 'legacy' })
    assert.equal(db.pragma('foreign_keys', { simple: true }), 1)
  })

  it('totals subtotal minus coupon discount plus shipping, and counts the coupon use', () => {
    const result = createOrder({ userId: 1, couponCode: 'PERCENT10', shippingFee: 3, items: [{ product_id: 1, variant_id: 1, quantity: 2 }] })
    assert.strictEqual(result.discount, 400)
    assert.strictEqual(result.grandTotal, 4000 - 400 + 3)
    const order = db.prepare('SELECT total, discount, shipping_fee FROM orders WHERE id = ?').get(result.orderId)
    assert.deepStrictEqual(order, { total: 3603, discount: 400, shipping_fee: 3 })
    assert.strictEqual((db.prepare("SELECT used_count FROM coupons WHERE code = 'PERCENT10'").get() as { used_count: number }).used_count, 1)
  })

  it('expires only orders older than 30 minutes and restores their stock once', () => {
    const place = () => createOrder({ userId: 1, items: [{ product_id: 2, quantity: 1 }] }).orderId
    const fresh = place()
    const stale = place()
    db.prepare("UPDATE orders SET upi_status='pending'").run()
    db.prepare("UPDATE orders SET created_at=datetime('now', '-31 minutes') WHERE id=?").run(stale)
    startAbandonedOrderCleanup()
    assert.deepStrictEqual(db.prepare('SELECT id, upi_status FROM orders ORDER BY id').all(), [
      { id: fresh, upi_status: 'pending' }, { id: stale, upi_status: 'expired' },
    ])
    assert.strictEqual(stock('SELECT stock FROM products WHERE id = 2'), 4)
  })

  it('rounds percentage discounts to fils and leaves the delivery fee out of fixed discounts', () => {
    db.prepare('UPDATE products SET price = 12.345 WHERE id = 2').run()
    db.prepare('UPDATE coupons SET min_order = 0 WHERE id = 1').run()
    const place = (couponCode: string) => createOrder({ userId: 1, items: [{ product_id: 2, quantity: 1 }], shippingFee: 3, couponCode })
    assert.strictEqual(place('PERCENT10').discount, 1.235)
    assert.strictEqual(place('FLAT500').grandTotal, 3)
  })

  it('rejects an exhausted discount code instead of charging full price', () => {
    assert.throws(() => createOrder({ userId: 1, couponCode: 'EXHAUSTED', items: [{ product_id: 1, variant_id: 1, quantity: 1 }] }), /COUPON_USAGE_EXHAUSTED/)
    assert.strictEqual((db.prepare("SELECT used_count FROM coupons WHERE code = 'EXHAUSTED'").get() as { used_count: number }).used_count, 5)
  })

  it('prices a null-price variant at the product price, never 0', () => {
    db.prepare("INSERT INTO product_variants (id, product_id, name_ar, name_en, price, stock, sku) VALUES (9, 1, 'بدون سعر', 'No Price', NULL, 5, 'TEST-001-NP')").run()
    const result = createOrder({ userId: 1, items: [{ product_id: 1, variant_id: 9, quantity: 1 }] })
    assert.strictEqual(result.grandTotal, 2500)
    assert.strictEqual((db.prepare('SELECT unit_price FROM order_items WHERE order_id = ?').get(result.orderId) as { unit_price: number }).unit_price, 2500)
  })

  it('rolls back everything when stock is insufficient', () => {
    assert.throws(() => createOrder({ userId: 1, items: [{ product_id: 2, quantity: 999 }] }), /Insufficient stock/)
    assert.strictEqual(stock('SELECT stock FROM products WHERE id = 2'), 5)
    assert.strictEqual((db.prepare('SELECT COUNT(*) AS c FROM orders').get() as { c: number }).c, 0)
  })

  it('consumes variant products only through their sizes', () => {
    assert.throws(() => createOrder({ userId: 1, items: [{ product_id: 1, quantity: 1 }] }), /must be purchased through one of its sizes/)
    assert.throws(() => createOrder({ userId: 1, items: [{ product_id: 2, variant_id: 1, quantity: 1 }] }), /does not belong to product/)
    assert.strictEqual(stock('SELECT stock FROM products WHERE id = 1'), 10, 'invisible product-level stock must not be consumed')
    assert.strictEqual(stock('SELECT stock FROM product_variants WHERE id = 1'), 5)
  })

  it('restores only the stock bucket the order consumed', () => {
    const plain = createOrder({ userId: 1, items: [{ product_id: 2, quantity: 2 }] })
    const sized = createOrder({ userId: 1, items: [{ product_id: 1, variant_id: 1, quantity: 2 }] })
    assert.strictEqual(stock('SELECT stock FROM products WHERE id = 2'), 3)
    assert.strictEqual(stock('SELECT stock FROM product_variants WHERE id = 1'), 3)

    restoreStock(plain.orderId)
    restoreStock(sized.orderId)
    assert.strictEqual(stock('SELECT stock FROM products WHERE id = 2'), 5)
    assert.strictEqual(stock('SELECT stock FROM product_variants WHERE id = 1'), 5)
    assert.strictEqual(stock('SELECT stock FROM products WHERE id = 1'), 10, 'product stock must not be inflated on cancel')
  })
})
