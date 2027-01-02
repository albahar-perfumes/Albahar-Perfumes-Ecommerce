import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { createFullTestApp, type TestApp } from '../helpers.js'

describe('orders and customer data ownership', () => {
  let app: TestApp
  let token: string
  let otherToken: string

  before(async () => {
    app = await createFullTestApp()
    token = (await app.loginAs('customer')).token
    const signup = await app.fetch('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email: 'other@test.com', password: 'password123', name_en: 'Other', name_ar: 'آخر', phone: '50000002' }),
    })
    otherToken = (await signup.json() as any).data.token
  })
  after(() => { app.server.close() })

  const as = (bearer: string, init: RequestInit = {}) => ({ ...init, headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${bearer}` } })

  it('keeps earlier pages and their count stable when new orders arrive', async () => {
    const add = app.db.prepare('INSERT INTO orders(user_id,total,created_at) VALUES (1,10,?)')
    const insert = (day: string) => Number(add.run(day).lastInsertRowid)
    const first = insert('2026-02-02')
    const newest = insert('2026-02-02')
    const last = insert('2026-02-01')
    const read = async (query: string, shopper = token) => {
      const res = await app.fetch(`/api/orders?limit=2&${query}`, as(shopper))
      const { data, total } = await res.json() as { data: { id: number }[]; total: number }
      return { ids: data.map(order => order.id), total }
    }
    const page = await read('page=1')
    assert.deepStrictEqual(page, { ids: [newest, first], total: 3 })
    insert('2026-02-02')
    insert('2026-02-03')
    const next = `page=2&through=${page.ids[0]}`
    assert.deepStrictEqual(await read(next), { ids: [last], total: 3 })
    assert.deepStrictEqual(await read(next, otherToken), { ids: [], total: 0 })
    assert.deepStrictEqual(await read('page=2'), { ids: [newest, first], total: 5 })
  })

  it('ranks non-cancelled orders by source and campaign across the full Kuwait day for order readers', async () => {
    const reader = await app.loginAs('staff', ['view_orders'])
    const report = '/api/admin/order-source-report?from=2026-01-02&to=2026-01-02'
    assert.strictEqual((await app.fetch(report, as(token))).status, 403)
    assert.strictEqual((await app.fetch(report.replace('from=2026-01-02', 'from=2026-01-03'), as(reader.token))).status, 400)
    app.db.exec(`INSERT INTO orders(user_id,total,status,created_at,utm_source,utm_campaign,utm_medium) VALUES
      (1,5,'confirmed','2026-01-01 20:59:59','tiktok','oud','social'),
      (1,5,'confirmed','2026-01-01 21:00:00','tiktok','oud','social'),
      (1,5,'placed','2026-01-02 20:59:59','tiktok','oud','paid'),
      (1,5,'confirmed','2026-01-02 21:00:00','tiktok','oud','paid'),
      (1,5,'cancelled','2026-01-02 09:00:00','tiktok','oud','social'),
      (1,5,'confirmed','2026-01-02 09:00:00','instagram','oud',NULL),
      (1,5,'confirmed','2026-01-02 09:00:00','tiktok','gifts',NULL),
      (1,5,'confirmed','2026-01-02 09:00:00',NULL,NULL,NULL)`)
    const response = await app.fetch(report, as(reader.token))
    assert.deepStrictEqual(await response.json(), { ok: true, data: [
      { utm_source: 'tiktok', utm_campaign: 'oud', orders: 2 },
      { utm_source: null, utm_campaign: null, orders: 1 },
      { utm_source: 'instagram', utm_campaign: 'oud', orders: 1 },
      { utm_source: 'tiktok', utm_campaign: 'gifts', orders: 1 },
    ] })
  })

  const placeOrder = async () => {
    const res = await app.fetch('/api/orders', as(token, {
      method: 'POST',
      body: JSON.stringify({ items: [{ product_id: 1, variant_id: 1, quantity: 1 }], address_id: 1 }),
    }))
    return { res, json: await res.json() as any }
  }

  it('bills the server-resolved variant price, ignoring the client', async () => {
    const { res, json } = await placeOrder()
    assert.strictEqual(res.status, 201)
    assert.strictEqual(json.data.total, 2000)
    assert.equal('booking_staff_id' in json.data, false)
    assert.equal('upi_reference' in json.data, false)
  })

  it('hides an order from other customers', async () => {
    const { json } = await placeOrder()
    const own = await app.fetch(`/api/orders/${json.data.id}`, as(token))
    assert.strictEqual(own.status, 200)
    const foreign = await app.fetch(`/api/orders/${json.data.id}`, as(otherToken))
    assert.strictEqual(foreign.status, 404)
  })

  it('lets only the customer who placed the order cancel it, restoring variant stock', async () => {
    const { json } = await placeOrder()
    const stockBefore = (app.db.prepare('SELECT stock FROM product_variants WHERE id = 1').get() as { stock: number }).stock

    const foreign = await app.fetch(`/api/orders/${json.data.id}/cancel`, as(otherToken, { method: 'PATCH' }))
    assert.strictEqual(foreign.status, 404)

    const own = await app.fetch(`/api/orders/${json.data.id}/cancel`, as(token, { method: 'PATCH' }))
    assert.strictEqual(own.status, 200)
    const order = app.db.prepare('SELECT status FROM orders WHERE id = ?').get(json.data.id) as { status: string }
    assert.strictEqual(order.status, 'cancelled')
    const stockAfter = (app.db.prepare('SELECT stock FROM product_variants WHERE id = 1').get() as { stock: number }).stock
    assert.strictEqual(stockAfter, stockBefore + 1)
  })

  it('keeps coordinates on label changes but clears them when the street changes', async () => {
    const update = async (fields: Record<string, unknown>) => {
      const res = await app.fetch('/api/addresses/1', as(token, { method: 'PUT', body: JSON.stringify(fields) }))
      const { data } = await res.json() as { data: { latitude: number | null; longitude: number | null } }
      return [data.latitude, data.longitude]
    }
    await update({ latitude: 29.33, longitude: 48.07 })
    assert.deepStrictEqual(await update({ label: 'New home' }), [29.33, 48.07])
    assert.deepStrictEqual(await update({ street: 'New Street' }), [null, null])
    await update({ street: 'Test Street 123' })
  })

  it('hides an address from other customers', async () => {
    const res = await app.fetch('/api/addresses/1', as(otherToken, { method: 'PUT', body: JSON.stringify({ street: 'Hacked' }) }))
    assert.strictEqual(res.status, 404)
    const address = app.db.prepare('SELECT street FROM addresses WHERE id = 1').get() as { street: string }
    assert.strictEqual(address.street, 'Test Street 123')
  })
})
