import { createServer, type Server } from 'node:http'
import { createHmac } from 'node:crypto'
import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import express from 'express'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { initializeDb, setTestDb } from '../../db/index.js'
import { sessionMiddleware } from '../../middleware/session.js'
import { resetSecretForTesting } from '../../lib/token.js'
import type { AccountRole, Permission } from '../../lib/permissions.js'

export type TestApp = {
  db: Database.Database
  app: express.Express
  server: Server
  port: number
  armada: ReturnType<typeof setupGlobalMock>
  carrier: typeof carrier
  fetch: (path: string, init?: RequestInit) => Promise<Response>
  loginAs: (role: AccountRole, permissions?: readonly Permission[]) => Promise<{ token: string; userId: number }>
}

let _lastUpayChargeBody: Record<string, unknown> | null = null
export const paymentFake = { captured: false, reads: 0 }
export function getLastUpayChargeBody(): Record<string, unknown> | null { return _lastUpayChargeBody }

export async function pdfText(response: Response) {
  assert.equal(response.status, 200)
  const task = getDocument({ data: new Uint8Array(await response.arrayBuffer()) })
  try {
    const pdf = await task.promise
    const text: string[] = []
    for (let i = 1; i <= pdf.numPages; i++) {
      const content = await (await pdf.getPage(i)).getTextContent()
      for (const item of content.items) if ('str' in item) text.push(item.str)
    }
    return text.join(' ').replace(/\s+/g, ' ')
  } finally { await task.destroy() }
}

/** Pack N Move, answering the way its demo account does. */
const carrier = {
  requests: [] as { path: string; body: Record<string, unknown> }[],
  shipment: undefined as (() => Response | Promise<Response>) | undefined,
  cancellation: (): Response | Promise<Response> => Response.json({ data: { status: 'Pending' } }),
  events: new Map<string, string>(),
  /** Replaces the tracking answer. */
  history: undefined as object[] | undefined,
  /** Runs after the carrier has read an event and before its answer arrives. */
  tracked: undefined as (() => Promise<void>) | undefined,
}
async function packNMove(url: string, init?: RequestInit) {
  if (new Headers(init?.headers).get('Authorization') !== 'test-pnm-key') return Response.json({ message: 'Unauthenticated' }, { status: 401 })
  const { pathname, searchParams } = new URL(url)
  if (pathname === '/api/shipments/track') {
    const title = carrier.events.get(searchParams.get('pnm_number') ?? '')
    await carrier.tracked?.()
    if (carrier.history) return Response.json({ trackingResult: carrier.history })
    if (!title) return Response.json({ message: 'wrong pnm_number' }, { status: 404 })
    return Response.json({ trackingResult: [{ title, notes: 'Note', location: 'Kuwait', updated_at: '2026-12-30 10:00:00', is_current: true }] })
  }
  const body = JSON.parse(String(init?.body)) as Record<string, unknown>
  carrier.requests.push({ path: pathname, body })
  if (pathname === '/api/address_books') return Response.json({ data: { id: 77 } }, { status: 201 })
  if (pathname === '/api/shipments/cancel') return carrier.cancellation()
  if (carrier.shipment) return carrier.shipment()
  return Response.json({ data: { pnm_number: '99514490680', status: 'waiting_pickup', reference_1: body.reference_1,
    tracking_url: 'https://pnm.test/tracking?num=99514490680', label_url: 'https://pnm.test/label/99514490680' } }, { status: 201 })
}

// The sandbox returns a payment link containing the session id.
function setupGlobalMock() {
  const armada = {
    bookings: [] as Array<{ reference: string; origin: { branch_id: string }; payment: { amount: number; type: string }; destination: { contact_phone: string; street: string } }>,
    book: (): Response | Promise<Response> => Response.json({ error: 'offline' }, { status: 503 }),
    deliveries: new Map<string, Record<string, unknown>>(),
    wallet: { balance: 10, warning_balance_level: 5, currency: 'KWD' },
    reads: [] as string[],
    estimates: [] as string[],
    alerts: [] as string[],
    hold: undefined as Promise<void> | undefined,
    unavailable: false,
  }
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (urlStr.startsWith('https://pnm.test/api/')) return packNMove(urlStr, init)
    if (urlStr.startsWith('https://api.kapso.ai/')) {
      armada.alerts.push(JSON.parse(String(init?.body)).text?.body)
      return Response.json({ messages: [{ id: 'fixture' }] })
    }
    if (urlStr.startsWith('https://api.armadadelivery.com/')) {
      const path = new URL(urlStr).pathname
      if (path === '/v2/deliveries' && init?.method === 'POST') {
        armada.bookings.push(JSON.parse(String(init.body)))
        return armada.book()
      }
      if (init?.method !== 'GET') {
        if (path.includes('estimate')) armada.estimates.push(String(init?.body))
        return Response.json({ error: 'offline' }, { status: 503 })
      }
      const headers = new Headers(init.headers)
      const timestamp = headers.get('x-armada-timestamp')
      const expected = createHmac('sha256', 'test-armada-secret').update(`${timestamp}.GET.${path}.`).digest('hex')
      if (!timestamp || headers.get('Authorization') !== 'Key test-armada-key' || headers.get('x-armada-signature') !== expected) return new Response(null, { status: 401 })
      armada.reads.push(path)
      const delivery = armada.deliveries.get(path.slice('/v2/deliveries/'.length))
      await armada.hold
      if (armada.unavailable) return new Response(null, { status: 503 })
      if (path === '/v2/wallet') return Response.json(armada.wallet)
      return delivery ? Response.json(delivery) : new Response(null, { status: 404 })
    }
    if (urlStr.includes('upayments.com')) {
      if (urlStr.includes('/get-payment-status')) {
        paymentFake.reads++
        const result = urlStr.endsWith('/terminal') ? 'ERROR' : paymentFake.captured ? 'CAPTURED' : urlStr.includes('?session_id=') ? 'NOT CAPTURED' : urlStr.endsWith('/failed') ? 'FAILED' : urlStr.endsWith('/processing') ? null : 'CAPTURED'
        const order = _lastUpayChargeBody?.order as { id: string; amount: number }
        const reference = _lastUpayChargeBody?.reference as { id: string }
        return Response.json({ status: true, data: { transaction: {
          result, isTerminalStatus: result === 'ERROR' ? true : undefined, merchant_requested_order_id: order.id, reference: reference.id,
          session_id: result === 'NOT CAPTURED' ? 'sess_fake_123' : 'card-attempt-session',
          total_price: order.amount.toFixed(3), currency_type: 'KWD',
          refund_order_id: 'refund_fake_123', payment_id: 'pay_fake_123', payment_type: 'knet',
        } } })
      }
      paymentFake.captured = false
      try { _lastUpayChargeBody = JSON.parse(String(init?.body)) as Record<string, unknown> } catch { _lastUpayChargeBody = null }
      return Response.json({ status: true, data: { link: 'https://sandbox.upayments.com/pay?session_id=sess_fake_123' } }, { status: 201 })
    }
    return originalFetch(input, init)
  }
  return armada
}

// Builds the test database through the production schema and migrations, so
// every integration run also proves the migrations apply to a fresh database.
export function createTestDb(): Database.Database {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  setTestDb(db)
  initializeDb()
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
    2, 'owner@test.com', hash, 'مدير', 'Test Owner', 'owner',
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

  process.env.ARMADA_API_KEY = 'test-armada-key'
  process.env.ARMADA_API_SECRET = 'test-armada-secret'
  const armada = setupGlobalMock()

  const db = createTestDb()
  seedBasicTestData(db)
  await seedTestUsers(db)
  seedTestCoupons(db)

  const app = express()

  app.use(express.json({ limit: '1mb' }))
  app.use(sessionMiddleware)

  const productRoutes = await import('../../routes/products.js')
  const searchRoutes = await import('../../routes/search.js')
  const categoryRoutes = await import('../../routes/categories.js')
  const authRoutes = await import('../../routes/auth.js')
  const orderRoutes = await import('../../routes/orders.js')
  const addressRoutes = await import('../../routes/addresses.js')
  const reviewRoutes = await import('../../routes/reviews.js')
  const couponRoutes = await import('../../routes/coupons.js')
  const { mountAdminRoutes } = await import('../../routes/admin/index.js')
  const paymentCheckoutRoutes = await import('../../routes/payments/checkout.js')
  const paymentCallbackRoutes = await import('../../routes/payments/callbacks.js')
  const paymentWebhookRoutes = await import('../../routes/payments/webhook.js')
  const deliveryRoutes = await import('../../routes/delivery.js')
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
  mountAdminRoutes(app)
  app.use('/api', (await import('../../routes/settings.js')).settings)
  app.use('/api', (await import('../../routes/menu.js')).menu)
  app.use('/api', (await import('../../routes/homepage.js')).homepage)
  app.use('/api', (await import('../../routes/policies.js')).policies)
  app.use('/api', (await import('../../routes/shipping.js')).shipping)
  app.use('/api', def(paymentCheckoutRoutes))
  app.use('/api', def(paymentCallbackRoutes))
  app.use('/api', def(paymentWebhookRoutes))
  app.use('/api', deliveryRoutes.default)
  app.use('/', def(sitemapRoutes))
  app.use('/', (await import('../../routes/documents.js')).documents)
  app.use('/', (await import('../../routes/library.js')).library)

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

  let staffCount = 0
  const loginAs: TestApp['loginAs'] = async (role, permissions = []) => {
    const email = role === 'staff' ? `staff${++staffCount}@test.com` : `${role}@test.com`
    if (role === 'staff') {
      const result = db.prepare(`INSERT INTO users (email, password_hash, name_ar, name_en, role)
        SELECT ?, password_hash, 'موظف', 'Staff', 'staff' FROM users WHERE id=1`).run(email)
      const grant = db.prepare('INSERT INTO staff_permissions (user_id, permission) VALUES (?, ?)')
      for (const permission of permissions) grant.run(result.lastInsertRowid, permission)
    }
    const resp = await customFetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'password123' }),
    })
    const json = await resp.json() as { ok: false; error: string } | { ok: true; data: { token: string; user: { id: number } } }
    if (!json.ok) throw new Error(`loginAs(${role}) failed: ${json.error}`)
    return { token: json.data.token, userId: json.data.user.id }
  }

  return { db, app, server, port, armada, carrier, fetch: customFetch, loginAs }
}
