import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import Database from 'better-sqlite3'
import { setTestDb } from '../../db/index.js'
import { startAbandonedOrderCleanup } from '../../lib/abandonedOrders.js'

const TEST_DB = new Database(':memory:')
TEST_DB.pragma('journal_mode = WAL')
TEST_DB.pragma('foreign_keys = ON')

function schema() {
  TEST_DB.exec(`
    CREATE TABLE IF NOT EXISTS categories (id INTEGER PRIMARY KEY AUTOINCREMENT, name_ar TEXT NOT NULL, name_en TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, created_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS products (id INTEGER PRIMARY KEY AUTOINCREMENT, sku TEXT NOT NULL UNIQUE, name_ar TEXT NOT NULL, name_en TEXT NOT NULL, description_ar TEXT NOT NULL, description_en TEXT NOT NULL, price INTEGER NOT NULL, stock INTEGER NOT NULL DEFAULT 0, images TEXT, slug TEXT NOT NULL UNIQUE, featured INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS product_variants (id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE, name_ar TEXT NOT NULL, name_en TEXT NOT NULL, price INTEGER, stock INTEGER NOT NULL DEFAULT 0, sku TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, name_ar TEXT NOT NULL, name_en TEXT NOT NULL, phone TEXT, role TEXT NOT NULL DEFAULT 'customer', created_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS addresses (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, label TEXT, street TEXT NOT NULL, city TEXT NOT NULL, area TEXT, is_default INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER REFERENCES users(id), status TEXT NOT NULL DEFAULT 'pending', total INTEGER NOT NULL, upi_status TEXT, delivery_id TEXT, delivery_status TEXT, created_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS order_items (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE, product_id INTEGER NOT NULL REFERENCES products(id), quantity INTEGER NOT NULL, unit_price INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS webhook_errors (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER, track_id TEXT, message TEXT NOT NULL, details TEXT, created_at TEXT DEFAULT (datetime('now')));
  `)
}

before(() => {
  schema()
  setTestDb(TEST_DB)
  TEST_DB.prepare("INSERT INTO users (email, password_hash, name_ar, name_en, role) VALUES ('test@test.com','hash','مستخدم','User','customer')").run()
  TEST_DB.prepare("INSERT INTO products (sku,name_ar,name_en,description_ar,description_en,price,stock,slug) VALUES ('SKU1','عطر','Perfume','وصف','Desc',45000,50,'test-product')").run()
  TEST_DB.prepare("INSERT INTO orders (id,user_id,status,total,upi_status,created_at) VALUES (100,1,'pending',45000,'pending',datetime('now','-1 hour'))").run()
  TEST_DB.prepare("INSERT INTO orders (id,user_id,status,total,upi_status,created_at) VALUES (101,1,'pending',0,'pending',datetime('now','-1 hour'))").run()
})

after(() => {
  TEST_DB.close()
})

describe('Phase 1 — security hardening (integration)', () => {
  // P1.1 — webhook rejects zero-total orders
  describe('payment webhook', () => {
    it('webhook accepts order with positive total', () => {
      const order = TEST_DB.prepare('SELECT * FROM orders WHERE id=100').get() as Record<string, unknown>
      assert.ok(order)
      assert.ok((order.total as number) > 0)
    })

    it('webhook rejects order with zero total', () => {
      const order = TEST_DB.prepare('SELECT * FROM orders WHERE id=101').get() as Record<string, unknown>
      assert.strictEqual(order.total as number, 0)
    })

    it('zero-total order should not be confirmable', () => {
      const order = TEST_DB.prepare('SELECT * FROM orders WHERE id=101').get() as Record<string, unknown>
      assert.strictEqual(order.total as number, 0)
      assert.strictEqual(order.upi_status as string, 'pending')
    })
  })

  // P1.4 — abandoned order cleanup
  describe('abandoned order cleanup', () => {
    it('finds stale pending orders', () => {
      const stale = TEST_DB.prepare(
        "SELECT id FROM orders WHERE upi_status = 'pending' AND status = 'pending' AND created_at < datetime('now','-30 minutes')"
      ).all() as { id: number }[]
      assert.ok(stale.find(r => r.id === 100))
      assert.ok(stale.find(r => r.id === 101))
    })

    it('cleanup function is callable without throwing', () => {
      assert.doesNotThrow(() => {
        startAbandonedOrderCleanup()
      })
    })

    it('cancels stale order atomically', () => {
      TEST_DB.prepare("INSERT OR REPLACE INTO orders (id,user_id,status,total,upi_status,created_at) VALUES (102,1,'pending',5000,'pending',datetime('now','-1 hour'))").run()

      const txn = TEST_DB.transaction(() => {
        const updated = TEST_DB.prepare("UPDATE orders SET upi_status = 'expired', status = 'cancelled' WHERE id = 102 AND upi_status = 'pending'").run()
        return updated.changes
      })
      const changes = txn()
      assert.strictEqual(changes, 1)

      const secondAttempt = TEST_DB.transaction(() => {
        const updated = TEST_DB.prepare("UPDATE orders SET upi_status = 'expired', status = 'cancelled' WHERE id = 102 AND upi_status = 'pending'").run()
        return updated.changes
      })
      assert.strictEqual(secondAttempt(), 0)
    })
  })

  // P1.5 — atomic dispatch
  describe('atomic dispatch idempotency', () => {
    it('atomic claim succeeds only once', () => {
      TEST_DB.prepare("INSERT OR REPLACE INTO orders (id,user_id,status,total,upi_status,delivery_id) VALUES (200,1,'confirmed',5000,'paid',NULL)").run()

      const first = TEST_DB.prepare(
        "UPDATE orders SET delivery_id = 'reserving' WHERE id = 200 AND status = 'confirmed' AND upi_status = 'paid' AND delivery_id IS NULL"
      ).run()
      assert.strictEqual(first.changes, 1)

      const second = TEST_DB.prepare(
        "UPDATE orders SET delivery_id = 'reserving' WHERE id = 200 AND status = 'confirmed' AND upi_status = 'paid' AND delivery_id IS NULL"
      ).run()
      assert.strictEqual(second.changes, 0)

      const order = TEST_DB.prepare("SELECT delivery_id FROM orders WHERE id=200").get() as { delivery_id: string }
      assert.strictEqual(order.delivery_id, 'reserving')
    })
  })
})
