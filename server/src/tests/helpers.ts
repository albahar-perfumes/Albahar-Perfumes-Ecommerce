import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer, type Server } from 'node:http'
import Database from 'better-sqlite3'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { setTestDb } from '../../db/index.js'
import { sessionMiddleware } from '../../middleware/session.js'
import { requireAdmin } from '../../middleware/auth.js'

import { resetSecretForTesting } from '../../lib/token.js'

const __dirname = dirname(fileURLToPath(import.meta.url))

export { after, before, beforeEach, describe, it } from 'node:test'
export { default as assert } from 'node:assert'

export type TestApp = {
  db: Database.Database
  app: express.Express
  server: Server
  port: number
  fetch: (path: string, init?: RequestInit) => Promise<Response>
  loginAs: (role: 'customer' | 'admin') => Promise<{ token: string; userId: number }>
}

type MockMode = 'success' | 'fail'
let _mockMode: MockMode = 'success'
export function setMockMode(mode: MockMode) { _mockMode = mode }
export function getMockMode(): MockMode { return _mockMode }

let _lastUpayChargeBody: Record<string, unknown> | null = null
export function getLastUpayChargeBody(): Record<string, unknown> | null { return _lastUpayChargeBody }

function setupGlobalMock() {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input: any, init?: RequestInit): Promise<Response> => {
    const urlStr = typeof input === 'string' ? input : 'url' in input ? (input as Request).url : String(input)
    if (urlStr && urlStr.includes('upayments.com')) {
      if (_mockMode === 'fail') {
        return new Response(null, { status: 502, statusText: 'Bad Gateway' })
      }
      try { _lastUpayChargeBody = JSON.parse(String(init?.body)) as Record<string, unknown> } catch { _lastUpayChargeBody = null }
      const body = JSON.stringify({ status: true, data: { link: 'https://sandbox.upayments.com/pay/fake-session-123', session_id: 'sess_fake_123' } })
      return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
    return originalFetch(input, init)
  }
  return () => { globalThis.fetch = originalFetch }
}

export function createTestDb(): Database.Database {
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
  db.prepare('INSERT OR IGNORE INTO _migrations (name) VALUES (?)').run('2025-01-04-add-origin')
  db.prepare('INSERT OR IGNORE INTO _migrations (name) VALUES (?)').run('2025-01-06-add-user-locale')
  db.prepare('INSERT OR IGNORE INTO _migrations (name) VALUES (?)').run('2025-01-08-add-delivery')
  db.prepare('INSERT OR IGNORE INTO _migrations (name) VALUES (?)').run('2025-01-09-fix-address-fk')
  for (const sql of [
    'ALTER TABLE users ADD COLUMN is_wholesale INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE users ADD COLUMN locale TEXT NOT NULL DEFAULT \'ar\'',
    'ALTER TABLE products ADD COLUMN wholesale_price INTEGER',
    'ALTER TABLE products ADD COLUMN origin TEXT',
    'ALTER TABLE orders ADD COLUMN upi_payment_id TEXT',
    'ALTER TABLE orders ADD COLUMN upi_session_id TEXT',
    'ALTER TABLE orders ADD COLUMN upi_status TEXT',
    'ALTER TABLE orders ADD COLUMN upi_track_id TEXT',
    'ALTER TABLE orders ADD COLUMN upi_result TEXT',
    'ALTER TABLE orders ADD COLUMN upi_refund_order_id TEXT',
    "ALTER TABLE orders ADD COLUMN payment_terms TEXT CHECK (payment_terms IS NULL OR payment_terms IN ('net30', 'net60'))",
    "ALTER TABLE orders ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid', 'overdue'))",
    'ALTER TABLE orders ADD COLUMN delivery_id TEXT',
    'ALTER TABLE orders ADD COLUMN delivery_status TEXT',
    'ALTER TABLE orders ADD COLUMN delivery_tracking_url TEXT',
    'ALTER TABLE orders ADD COLUMN delivery_branch TEXT',
    'ALTER TABLE orders ADD COLUMN delivery_fee REAL',
    'ALTER TABLE addresses ADD COLUMN block TEXT',
    'ALTER TABLE addresses ADD COLUMN building TEXT',
    'ALTER TABLE addresses ADD COLUMN latitude REAL',
    'ALTER TABLE addresses ADD COLUMN longitude REAL',
    'ALTER TABLE addresses ADD COLUMN floor TEXT',
    'ALTER TABLE addresses ADD COLUMN apartment TEXT',
  ]) {
    try { db.exec(sql) } catch { /* column may already exist */ }
  }
  setTestDb(db)
  return db
}

export function seedBasicTestData(db: Database.Database) {
  db.prepare('INSERT INTO categories (id, name_ar, name_en, slug) VALUES (?, ?, ?, ?)').run(1, 'العود', 'Oud', 'oud')
  db.prepare('INSERT INTO categories (id, name_ar, name_en, slug) VALUES (?, ?, ?, ?)').run(2, 'المسك', 'Musk', 'musk')

  db.prepare('INSERT INTO products (id, sku, name_ar, name_en, description_ar, description_en, price, category_id, stock, images, featured, slug) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    1, 'TEST-001', 'عود اختبار', 'Test Oud', 'وصف تجريبي', 'Test description', 2500, 1, 10, '[]', 1, 'test-oud',
  )
  db.prepare('INSERT INTO products (id, sku, name_ar, name_en, description_ar, description_en, price, category_id, stock, images, featured, slug) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    2, 'TEST-002', 'مسك اختبار', 'Test Musk', 'وصف تجريبي', 'Test description', 1500, 2, 5, '[]', 0, 'test-musk',
  )
  db.prepare('INSERT INTO products (id, sku, name_ar, name_en, description_ar, description_en, price, category_id, stock, images, featured, slug) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    3, 'TEST-003', 'منتج نفذ', 'Out of Stock', 'نفذت الكمية', 'Out of stock', 1000, 1, 0, '[]', 0, 'test-out-of-stock',
  )

  db.prepare('INSERT INTO product_variants (id, product_id, name_ar, name_en, price, stock, sku) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    1, 1, 'حجم صغير', 'Small', 2000, 5, 'TEST-001-S',
  )
  db.prepare('INSERT INTO product_variants (id, product_id, name_ar, name_en, price, stock, sku) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    2, 1, 'حجم كبير', 'Large', 3000, 3, 'TEST-001-L',
  )
}

export async function seedTestUsers(db: Database.Database) {
  const bcrypt = await import('bcryptjs')
  const hash = await bcrypt.hash('password123', 4)

  db.prepare('INSERT INTO users (id, email, password_hash, name_ar, name_en, role) VALUES (?, ?, ?, ?, ?, ?)').run(
    1, 'customer@test.com', hash, 'عميل', 'Test Customer', 'customer',
  )
  db.prepare('INSERT INTO users (id, email, password_hash, name_ar, name_en, role) VALUES (?, ?, ?, ?, ?, ?)').run(
    2, 'admin@test.com', hash, 'مدير', 'Test Admin', 'admin',
  )

  db.prepare('INSERT INTO addresses (id, user_id, label, street, city, area, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    1, 1, 'Home', 'Test Street 123', 'Kuwait City', 'Sharq', 1,
  )
}

export function seedTestCoupons(db: Database.Database) {
  db.prepare('INSERT INTO coupons (id, code, type, value, min_order, usage_limit, used_count, active, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    1, 'PERCENT10', 'percentage', 10, 1000, 10, 0, 1, null,
  )
  db.prepare('INSERT INTO coupons (id, code, type, value, min_order, usage_limit, used_count, active, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    2, 'FLAT500', 'fixed', 500, 0, 5, 0, 1, null,
  )
  db.prepare('INSERT INTO coupons (id, code, type, value, min_order, usage_limit, used_count, active, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    3, 'EXPIRED', 'percentage', 10, 0, 100, 0, 1, '2020-01-01',
  )
  db.prepare('INSERT INTO coupons (id, code, type, value, min_order, usage_limit, used_count, active, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    4, 'INACTIVE', 'fixed', 100, 0, 100, 0, 0, null,
  )
  db.prepare('INSERT INTO coupons (id, code, type, value, min_order, usage_limit, used_count, active, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    5, 'EXHAUSTED', 'percentage', 10, 0, 5, 5, 1, null,
  )
  db.prepare('INSERT INTO coupons (id, code, type, value, min_order, usage_limit, used_count, active, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    6, 'MIN500', 'fixed', 200, 5000, 100, 0, 1, null,
  )
}

export async function createFullTestApp(): Promise<TestApp> {
  resetSecretForTesting()
  process.env.TOKEN_SECRET = 'test-secret-for-integration-tests-32chars'
  process.env.DELIVERY_FEE = '3'
  process.env.UPAYMENTS_API_KEY = 'test-api-key'
  process.env.UPAYMENTS_SECRET = 'test-secret'
  process.env.ALLOWED_ORIGIN = 'http://localhost:9999'

  setupGlobalMock()

  const db = createTestDb()
  seedBasicTestData(db)
  await seedTestUsers(db)
  seedTestCoupons(db)

  const app = express()

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }))
  app.use(cors({ origin: true, credentials: true }))
  app.use(express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as any).rawBody = buf
    },
  }))
  app.use(sessionMiddleware)

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true })
  })

  const productRoutes = await import('../../routes/products.js')
  const searchRoutes = await import('../../routes/search.js')
  const categoryRoutes = await import('../../routes/categories.js')
  const authRoutes = await import('../../routes/auth.js')
  const orderRoutes = await import('../../routes/orders.js')
  const addressRoutes = await import('../../routes/addresses.js')
  const reviewRoutes = await import('../../routes/reviews.js')
  const couponRoutes = await import('../../routes/coupons.js')
  const adminUploadRoutes = await import('../../routes/admin/upload.js')
  const adminStatsRoutes = await import('../../routes/admin/stats.js')
  const adminProductRoutes = await import('../../routes/admin/products.js')
  const adminOrderRoutes = await import('../../routes/admin/orders.js')
  const adminCouponRoutes = await import('../../routes/admin/coupons.js')
  const adminCategoryRoutes = await import('../../routes/admin/categories.js')
  const adminUserRoutes = await import('../../routes/admin/users.js')
  const adminReviewRoutes = await import('../../routes/admin/reviews.js')
  const paymentCheckoutRoutes = await import('../../routes/payments/checkout.js')
  const paymentCallbackRoutes = await import('../../routes/payments/callbacks.js')
  const paymentWebhookRoutes = await import('../../routes/payments/webhook.js')
  const paymentRefundRoutes = await import('../../routes/payments/refund.js')
  const sitemapRoutes = await import('../../routes/sitemap.js')

  const def = (m: any) => m.default || m

  app.use('/api/products', def(productRoutes))
  app.use('/api', def(searchRoutes))
  app.use('/api/categories', def(categoryRoutes))
  app.use('/api/auth', def(authRoutes))
  app.use('/api/orders', def(orderRoutes))
  app.use('/api/addresses', def(addressRoutes))
  app.use('/api/reviews', def(reviewRoutes))
  app.use('/api/coupons', def(couponRoutes))
  app.use('/api/admin', requireAdmin, def(adminUploadRoutes))
  app.use('/api/admin', requireAdmin, def(adminStatsRoutes))
  app.use('/api/admin', requireAdmin, def(adminProductRoutes))
  app.use('/api/admin', requireAdmin, def(adminOrderRoutes))
  app.use('/api/admin', requireAdmin, def(adminCouponRoutes))
  app.use('/api/admin', requireAdmin, def(adminCategoryRoutes))
  app.use('/api/admin', requireAdmin, def(adminUserRoutes))
  app.use('/api/admin', requireAdmin, def(adminReviewRoutes))
  app.use('/api', def(paymentCheckoutRoutes))
  app.use('/api', def(paymentCallbackRoutes))
  app.use('/api', def(paymentWebhookRoutes))
  app.use('/api', def(paymentRefundRoutes))
  app.use('/', def(sitemapRoutes))

  app.use((req, res, next) => {
    if (req.path.startsWith('/api') && !res.headersSent) {
      res.status(404).json({ ok: false, error: 'API route not found' })
    } else {
      next()
    }
  })

  app.use((_err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).json({ ok: false, error: 'Internal server error' })
  })

  const server = createServer(app)
  await new Promise<void>((resolve) => server.listen(0, resolve))
  const port = (server.address() as { port: number }).port

  const customFetch = async (path: string, init?: RequestInit): Promise<Response> => {
    const url = `http://localhost:${port}${path}`
    const headers: Record<string, string> = {
      ...(init?.headers as Record<string, string> || {}),
    }
    if (init?.body && typeof init.body === 'string' && !headers['Content-Type'] && !headers['content-type']) {
      headers['Content-Type'] = 'application/json'
    }
    return fetch(url, { ...init, headers })
  }

  const loginAs = async (role: 'customer' | 'admin'): Promise<{ token: string; userId: number }> => {
    const email = role === 'admin' ? 'admin@test.com' : 'customer@test.com'
    const resp = await customFetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'password123' }),
    })
    const json = await resp.json() as any
    if (!json.ok) throw new Error(`loginAs(${role}) failed: ${json.error}`)
    return { token: json.data.token, userId: json.data.user.id }
  }

  return { db, app, server, port, fetch: customFetch, loginAs }
}
