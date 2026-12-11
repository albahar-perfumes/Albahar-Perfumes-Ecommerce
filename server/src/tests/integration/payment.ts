import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { createHmac } from 'node:crypto'
import { createFullTestApp, getLastUpayChargeBody, type TestApp } from '../helpers.js'

// Mirrors signOrderId in routes/payments/core.ts. Importing that module here
// would load it before createFullTestApp sets the uPayments env vars it reads.
const signOrderId = (orderId: number) =>
  createHmac('sha256', 'test-secret-for-integration-tests-32chars').update(String(orderId)).digest('hex')

describe('payment', () => {
  let app: TestApp
  let token: string

  before(async () => {
    app = await createFullTestApp()
    token = (await app.loginAs('customer')).token
  })
  after(() => { app.server.close() })

  const checkout = async (body: Record<string, unknown>, bearer: string | null = token) => {
    const res = await app.fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(bearer ? { 'Authorization': `Bearer ${bearer}` } : {}) },
      body: JSON.stringify(body),
    })
    return { res, json: await res.json() as any }
  }
  const customerCheckout = () => checkout({ items: [{ product_id: 1, variant_id: 1, quantity: 1 }], address_id: 1 })
  const orderRow = (id: number) => app.db.prepare('SELECT status, upi_status FROM orders WHERE id = ?').get(id) as { status: string; upi_status: string }
  const variantStock = () => (app.db.prepare('SELECT stock FROM product_variants WHERE id = 1').get() as { stock: number }).stock
  const paymentReturn = (query: string) => app.fetch(`/api/payment/return?${query}`, { redirect: 'manual' })

  it('confirms a captured payment and serves the order items to the return page', async () => {
    const { res, json } = await customerCheckout()
    assert.strictEqual(res.status, 200)
    assert.ok(json.data.url.includes('upayments.com'))
    const orderId = json.data.order_id as number

    // Regression guard: a projection-shape mismatch used to send `name: undefined`,
    // which JSON-drops the key and makes uPayments reject the whole charge (422).
    const charge = getLastUpayChargeBody() as { products: Array<{ name: string; quantity: number; price: number }> }
    assert.strictEqual(charge.products[0].name, 'عود اختبار (حجم صغير)')

    const sig = signOrderId(orderId)
    const ret = await paymentReturn(`order_id=${orderId}&sig=${sig}&result=CAPTURED&track_id=track_123`)
    assert.strictEqual(ret.status, 302)
    assert.match(ret.headers.get('location') ?? '', /status=success/)
    assert.deepStrictEqual(orderRow(orderId), { status: 'confirmed', upi_status: 'paid' })

    const items = await (await app.fetch(`/api/payment/order-items?order_id=${orderId}&sig=${sig}`)).json() as any
    assert.strictEqual(items.data.items[0].name_en, 'Test Oud')
    assert.strictEqual(items.data.items[0].unit_price, 2000)
    const { total } = app.db.prepare('SELECT total FROM orders WHERE id = ?').get(orderId) as { total: number }
    assert.strictEqual(items.data.total, total)
  })

  it('cancels the order and restores stock when the payment is not captured', async () => {
    const before = variantStock()
    const { json } = await customerCheckout()
    assert.strictEqual(variantStock(), before - 1)

    const ret = await paymentReturn(`order_id=${json.data.order_id}&sig=${signOrderId(json.data.order_id)}&result=FAILED`)
    assert.match(ret.headers.get('location') ?? '', /status=cancelled/)
    assert.deepStrictEqual(orderRow(json.data.order_id), { status: 'cancelled', upi_status: 'failed' })
    assert.strictEqual(variantStock(), before)
  })

  it('rejects a return callback with a forged signature', async () => {
    const { json } = await customerCheckout()
    const ret = await paymentReturn(`order_id=${json.data.order_id}&sig=${'0'.repeat(64)}&result=CAPTURED&track_id=t`)
    assert.match(ret.headers.get('location') ?? '', /status=error/)
    assert.strictEqual(orderRow(json.data.order_id).upi_status, 'pending')
  })

  it('confirms a webhook-reported capture only after the status API agrees', async () => {
    const { json } = await customerCheckout()
    // uPayments posts webhooks form-urlencoded, not JSON.
    const res = await app.fetch('/api/payment/webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ requested_order_id: String(json.data.order_id), track_id: 'track_webhook', result: 'CAPTURED' }).toString(),
    })
    assert.strictEqual(res.status, 200)
    // The webhook answers immediately and confirms in the background.
    for (let i = 0; i < 50 && orderRow(json.data.order_id).upi_status !== 'paid'; i++) {
      await new Promise((r) => setTimeout(r, 10))
    }
    assert.strictEqual(orderRow(json.data.order_id).upi_status, 'paid')
  })

  it('accepts guest checkout with an email and inline address', async () => {
    const { res, json } = await checkout({
      items: [{ product_id: 1, variant_id: 1, quantity: 1 }],
      guest_email: 'guest@test.com',
      address: { street: 'Salem Al-Mubarak St', city: 'Kuwait', area: 'Salmiya', block: '10', building: 'Bldg 5' },
    }, null)
    assert.strictEqual(res.status, 200, JSON.stringify(json))
    assert.ok(json.data.order_id > 0)
  })

  it('refuses refunds from customers', async () => {
    const res = await app.fetch('/api/payment/refund', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ order_id: 1, amount: 100 }),
    })
    assert.strictEqual(res.status, 403)
  })
})
