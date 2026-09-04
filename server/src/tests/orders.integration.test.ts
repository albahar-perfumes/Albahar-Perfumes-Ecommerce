import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { createFullTestApp, type TestApp } from './helpers.js'

describe('orders — create', () => {
  let app: TestApp
  let token: string

  before(async () => {
    app = await createFullTestApp()
    token = (await app.loginAs('customer')).token
  })
  after(() => { app.server.close() })

  it('returns 401 without auth', async () => {
    const res = await app.fetch('/api/orders', { method: 'POST', body: JSON.stringify({ items: [] }), headers: { 'Content-Type': 'application/json' } })
    assert.strictEqual(res.status, 401)
  })

  it('creates order with valid items', async () => {
    const res = await app.fetch('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        items: [{ product_id: 1, variant_id: 1, quantity: 1, unit_price: 2000 }],
        address_id: 1
      }),
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 201)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.strictEqual(json.data.status, 'pending')
    assert.ok(json.data.total > 0)
  })

  it('creates order with coupon discount', async () => {
    const res = await app.fetch('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        items: [{ product_id: 1, variant_id: 1, quantity: 1, unit_price: 2000 }],
        coupon_code: 'PERCENT10',
        address_id: 1
      }),
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 201)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.ok(json.data.discount > 0, 'should have discount applied')
  })

  it('creates order without variant (direct product)', async () => {
    const res = await app.fetch('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        items: [{ product_id: 2, quantity: 1, unit_price: 1500 }],
        address_id: 1
      }),
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 201)
    const json = await res.json() as any
    assert.ok(json.ok)
  })

  it('creates order without client-supplied unit_price (server-side pricing)', async () => {
    const res = await app.fetch('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        items: [{ product_id: 1, variant_id: 1, quantity: 1 }],
        address_id: 1
      }),
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 201)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.strictEqual(json.data.total, 2000, 'total should be billed at the server-resolved variant price')
  })

  it('returns error for insufficient stock', async () => {
    const res = await app.fetch('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        items: [{ product_id: 1, variant_id: 1, quantity: 99999, unit_price: 2000 }],
        address_id: 1
      }),
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 400)
    const json = await res.json() as any
    assert.strictEqual(json.ok, false)
  })

  it('returns error for out-of-stock product', async () => {
    const res = await app.fetch('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        items: [{ product_id: 3, quantity: 1, unit_price: 1000 }],
        address_id: 1
      }),
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 400)
    const json = await res.json() as any
    assert.strictEqual(json.ok, false)
  })

  it('returns error for missing items', async () => {
    const res = await app.fetch('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ address_id: 1 }),
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 400)
  })
})

describe('orders — list user orders', () => {
  let app: TestApp
  let token: string

  before(async () => {
    app = await createFullTestApp()
    token = (await app.loginAs('customer')).token
    await app.fetch('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ items: [{ product_id: 1, variant_id: 1, quantity: 1, unit_price: 2000 }], address_id: 1 }),
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }
    })
  })
  after(() => { app.server.close() })

  it('returns orders for authenticated user', async () => {
    const res = await app.fetch('/api/orders', {
      headers: { 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.ok(Array.isArray(json.data))
    assert.ok(json.data.length >= 1)
    assert.strictEqual(json.data[0].user_id, 1, 'should be customer user\'s orders')
  })

  it('returns 401 without auth for orders list', async () => {
    const res = await app.fetch('/api/orders')
    assert.strictEqual(res.status, 401)
  })
})

describe('orders — single order', () => {
  let app: TestApp
  let token: string
  let orderId: number
  let otherToken: string

  before(async () => {
    app = await createFullTestApp()
    token = (await app.loginAs('customer')).token
    const createRes = await app.fetch('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ items: [{ product_id: 1, variant_id: 1, quantity: 1, unit_price: 2000 }], address_id: 1 }),
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }
    })
    const json = await createRes.json() as any
    orderId = json.data.id

    const signupRes = await app.fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'other@test.com', password: 'password123', name_en: 'Other', name_ar: 'آخر', phone: '50000002' })
      })
    const signupJson = await signupRes.json() as any
    otherToken = signupJson.data.token
  })
  after(() => { app.server.close() })

  it('returns single order by ID', async () => {
    const res = await app.fetch(`/api/orders/${orderId}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.strictEqual(json.data.id, orderId)
  })

  it('returns 404 for non-existent order', async () => {
    const res = await app.fetch('/api/orders/99999', {
      headers: { 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 404)
  })

  it('prevents accessing another user\'s order', async () => {
    const res = await app.fetch(`/api/orders/${orderId}`, {
      headers: { 'Authorization': `Bearer ${otherToken}` }
    })
    assert.strictEqual(res.status, 404)
  })

  it('cancels a pending order', async () => {
    const createRes = await app.fetch('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ items: [{ product_id: 1, variant_id: 1, quantity: 1, unit_price: 2000 }], address_id: 1 }),
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }
    })
    const createJson = await createRes.json() as any
    const cancelRes = await app.fetch(`/api/orders/${createJson.data.id}/cancel`, {
      method: 'PATCH',
      headers: { 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(cancelRes.status, 200)
  })

  it('returns 404 cancelling another user\'s order', async () => {
    const createRes = await app.fetch('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ items: [{ product_id: 1, variant_id: 1, quantity: 1, unit_price: 2000 }], address_id: 1 }),
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }
    })
    const createJson = await createRes.json() as any
    const cancelRes = await app.fetch(`/api/orders/${createJson.data.id}/cancel`, {
      method: 'PATCH',
      headers: { 'Authorization': `Bearer ${otherToken}` }
    })
    assert.strictEqual(cancelRes.status, 404)
  })
})
