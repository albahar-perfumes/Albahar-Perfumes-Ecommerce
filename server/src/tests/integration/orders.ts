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
