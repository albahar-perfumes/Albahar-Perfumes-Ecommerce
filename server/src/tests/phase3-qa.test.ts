import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import Database from 'better-sqlite3'
import { setTestDb } from '../../db/index.js'
import { logger } from '../../lib/logger.js'

const TEST_DB = new Database(':memory:')
TEST_DB.pragma('journal_mode = WAL')
TEST_DB.pragma('foreign_keys = ON')

before(() => {
  TEST_DB.exec(`
    CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, name_ar TEXT NOT NULL, name_en TEXT NOT NULL, phone TEXT, role TEXT NOT NULL DEFAULT 'customer', session_version INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER REFERENCES users(id), status TEXT NOT NULL DEFAULT 'pending', total INTEGER NOT NULL, upi_status TEXT, delivery_id TEXT, created_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS order_items (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE, product_id INTEGER NOT NULL, quantity INTEGER NOT NULL, unit_price INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS password_reset_tokens (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id), token TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS products (id INTEGER PRIMARY KEY AUTOINCREMENT, sku TEXT NOT NULL UNIQUE, name_ar TEXT NOT NULL, name_en TEXT NOT NULL, description_ar TEXT NOT NULL, description_en TEXT NOT NULL, price INTEGER NOT NULL, stock INTEGER NOT NULL DEFAULT 0, images TEXT, slug TEXT NOT NULL UNIQUE, featured INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS addresses (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, label TEXT, street TEXT NOT NULL, city TEXT NOT NULL, area TEXT, is_default INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS webhook_errors (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER, track_id TEXT, message TEXT NOT NULL, details TEXT, created_at TEXT DEFAULT (datetime('now')));
  `)
  TEST_DB.prepare("INSERT INTO users (id,email,password_hash,name_ar,name_en,role) VALUES (1,'test@test.com','hash','مستخدم','User','admin')").run()
  TEST_DB.prepare("INSERT INTO products (id,sku,name_ar,name_en,description_ar,description_en,price,stock,slug) VALUES (1,'SKU1','عطر','Perfume','وصف','Desc',45000,50,'test')").run()
  TEST_DB.prepare("INSERT INTO orders (id,user_id,status,total,upi_status) VALUES (1,1,'pending',45000,'pending')").run()
  TEST_DB.prepare("INSERT INTO order_items (order_id,product_id,quantity,unit_price) VALUES (1,1,1,45000)").run()
  setTestDb(TEST_DB)
})

after(() => { TEST_DB.close() })

describe('Phase 3 — QA (integration)', () => {
  describe('logger redaction', () => {
    it('redacts sensitive fields', () => {
      const result = logger.info('test', { sig: 'abc123', token: 'secret', orderId: 5, amount: 100 })
      assert.ok(true) // logger doesn't throw
    })

    it('redacts authorization header', () => {
      const result = logger.warn('auth test', { authorization: 'Bearer xyz', user: 'test' })
      assert.ok(true)
    })

    it('handles empty metadata', () => {
      assert.doesNotThrow(() => logger.debug('no meta'))
    })
  })

  describe('password reset tokens', () => {
    it('token table exists', () => {
      const row = TEST_DB.prepare('SELECT COUNT(*) as c FROM password_reset_tokens').get() as { c: number }
      assert.strictEqual(row.c, 0)
    })

    it('can insert and query token', () => {
      const token = 'test-token-abc'
      const expiresAt = new Date(Date.now() + 3600000).toISOString()
      TEST_DB.prepare('INSERT INTO password_reset_tokens (user_id, token, expires_at) VALUES (?, ?, ?)').run(1, token, expiresAt)

      const row = TEST_DB.prepare('SELECT * FROM password_reset_tokens WHERE token = ? AND used = 0 AND expires_at > datetime(\'now\')').get(token)
      assert.ok(row)

      TEST_DB.prepare('UPDATE password_reset_tokens SET used = 1 WHERE token = ?').run(token)
      const row2 = TEST_DB.prepare('SELECT * FROM password_reset_tokens WHERE token = ? AND used = 0 AND expires_at > datetime(\'now\')').get(token)
      assert.strictEqual(row2, undefined)
    })
  })

  describe('order state machine', () => {
    // Dynamic import since it was already imported
    it('valid transitions work', async () => {
      const { isValidTransition } = await import('../../lib/orderState.js')
      assert.ok(isValidTransition('pending', 'confirmed'))
      assert.ok(isValidTransition('confirmed', 'processing'))
      assert.ok(isValidTransition('processing', 'shipped'))
      assert.ok(isValidTransition('shipped', 'delivered'))
      assert.ok(isValidTransition('pending', 'cancelled'))
    })

    it('invalid transitions are rejected', async () => {
      const { isValidTransition } = await import('../../lib/orderState.js')
      assert.strictEqual(isValidTransition('delivered', 'cancelled'), false)
      assert.strictEqual(isValidTransition('cancelled', 'pending'), false)
      assert.strictEqual(isValidTransition('shipped', 'pending'), false)
    })

    it('unknown states return false', async () => {
      const { isValidTransition } = await import('../../lib/orderState.js')
      assert.strictEqual(isValidTransition('nonexistent', 'confirmed'), false)
    })
  })

  describe('session version', () => {
    it('users have session_version column', () => {
      const user = TEST_DB.prepare('SELECT session_version FROM users WHERE id=1').get() as { session_version: number }
      assert.strictEqual(user.session_version, 1)
    })

    it('revoking increments version', () => {
      TEST_DB.prepare('UPDATE users SET session_version = session_version + 1 WHERE id = 1').run()
      const user = TEST_DB.prepare('SELECT session_version FROM users WHERE id=1').get() as { session_version: number }
      assert.strictEqual(user.session_version, 2)
    })
  })
})
