import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { createFullTestApp, setMockMode, getLastUpayChargeBody, type TestApp } from './helpers.js'
import { createHmac } from 'node:crypto'

function signOrderId(orderId: number): string {
  return createHmac('sha256', 'test-secret-for-integration-tests-32chars')
    .update(String(orderId))
    .digest('hex')
}

function signWebhook(body: string): string {
  return createHmac('sha256', 'test-secret')
    .update(Buffer.from(body))
    .digest('hex')
}

describe('payment — checkout', () => {
  let app: TestApp
  let token: string

  before(async () => {
    app = await createFullTestApp()
    token = (await app.loginAs('customer')).token
    setMockMode('success')
  })
  after(() => { app.server.close() })

  it('returns 400 for guest without email', async () => {
    const res = await app.fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ product_id: 1, variant_id: 1, quantity: 1 }] })
    })
    assert.strictEqual(res.status, 400)
  })

  it('creates order and returns redirect URL', async () => {
    const res = await app.fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ items: [{ product_id: 1, variant_id: 1, quantity: 1 }], address_id: 1 })
    })
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.ok(json.data.url, 'should return payment URL')
    assert.ok(json.data.url.includes('upayments.com'), 'URL should point to upayments')
    assert.ok(json.data.order_id > 0)

    // Regression guard: the gateway line items must carry real product names.
    // A projection-shape mismatch used to send `name: undefined`, which
    // JSON-drops the key and makes uPayments reject the whole charge (422).
    const charge = getLastUpayChargeBody() as { products: Array<{ name: string; quantity: number; price: number }> } | null
    assert.ok(charge?.products?.length, 'charge body should contain products')
    const first = charge.products[0]
    assert.ok(typeof first.name === 'string' && first.name.length > 0 && first.name !== 'undefined',
      `products[0].name should be a real product name, got ${JSON.stringify(first)}`)
    assert.strictEqual(first.quantity, 1)
    assert.ok(first.price > 0)
  })

  it('returns order items with real product names for the review popup', async () => {
    const res = await app.fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ items: [{ product_id: 1, variant_id: 1, quantity: 1 }], address_id: 1 })
    })
    const json = await res.json() as any
    assert.ok(json.ok)
    // Mirror the post-payment state: handlePaymentSuccess sets status='confirmed',
    // and the order-items endpoint only serves confirmed orders.
    app.db.prepare("UPDATE orders SET status = 'confirmed' WHERE id = ?").run(json.data.order_id)
    const sig = signOrderId(json.data.order_id)
    const itemsRes = await app.fetch(`/api/payment/order-items?order_id=${json.data.order_id}&sig=${sig}`)
    assert.strictEqual(itemsRes.status, 200)
    const data = await itemsRes.json() as any
    const item = data.data.items[0]
    assert.ok(typeof item.name_en === 'string' && item.name_en.length > 0 && item.name_en !== 'undefined',
      `items[0].name_en should be a real product name, got ${JSON.stringify(item)}`)
    assert.ok(typeof item.name_ar === 'string' && item.name_ar.length > 0)
    assert.ok(typeof item.unit_price === 'number' && item.unit_price > 0,
      `items[0].unit_price should be a positive price, got ${JSON.stringify(item)}`)
    assert.ok(typeof data.data.total === 'number' && data.data.total > 0,
      `data.total should be the order total, got ${JSON.stringify(data)}`)
  })

  it('returns 400 for empty items', async () => {
    const res = await app.fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ items: [] })
    })
    assert.strictEqual(res.status, 400)
  })

  it('creates order for guest with email and inline address', async () => {
    const res = await app.fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [{ product_id: 1, variant_id: 1, quantity: 1 }],
        guest_email: 'guest@test.com',
        address: { street: 'Salem Al-Mubarak St', city: 'Kuwait', area: 'Salmiya', block: '10', building: 'Bldg 5' },
      })
    })
    const json = await res.json() as any
    assert.strictEqual(res.status, 200, `Expected 200, got ${res.status}: ${JSON.stringify(json)}`)
    assert.ok(json.ok, `Expected ok=true, got ${JSON.stringify(json)}`)
    assert.ok(json.data.order_id > 0, `Expected order_id > 0, got ${JSON.stringify(json)}`)
    assert.ok(json.data.url.includes('upayments.com'), `Expected url to include upayments, got ${JSON.stringify(json)}`)
  })
})

describe('payment — checkout gateway failure', () => {
  let app: TestApp
  let token: string

  before(async () => {
    app = await createFullTestApp()
    token = (await app.loginAs('customer')).token
    setMockMode('fail')
  })
  after(() => { app.server.close() })

  it('returns 502 when gateway is unreachable', async () => {
    const res = await app.fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ items: [{ product_id: 1, variant_id: 1, quantity: 1 }], address_id: 1 })
    })
    assert.strictEqual(res.status, 502)
  })
})

describe('payment — return callback', () => {
  let app: TestApp
  let orderId: number

  before(async () => {
    app = await createFullTestApp()
    setMockMode('success')
    const token = (await app.loginAs('customer')).token
    const checkoutRes = await app.fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ items: [{ product_id: 1, variant_id: 1, quantity: 1 }], address_id: 1 })
    })
    const json = await checkoutRes.json() as any
    if (!json.ok) throw new Error(`checkout failed: ${json.error} (status ${checkoutRes.status})`)
    orderId = json.data.order_id
  })
  after(() => { app.server.close() })

  it('redirects with status on valid return callback', async () => {
    const sig = signOrderId(orderId)
    const res = await app.fetch(`/api/payment/return?order_id=${orderId}&sig=${sig}&result=CAPTURED&track_id=track_123`, { redirect: 'manual' } as any)
    assert.strictEqual(res.status, 302)
    const location = res.headers.get('location') || ''
    assert.ok(location.includes('/payment/return?status='))
  })

  it('redirects with error on invalid sig', async () => {
    const res = await app.fetch(`/api/payment/return?order_id=${orderId}&sig=badbadbad`, { redirect: 'manual' } as any)
    assert.strictEqual(res.status, 302)
    const location = res.headers.get('location') || ''
    assert.ok(location.includes('error'))
  })

  it('redirects with cancelled for non-CAPTURED result', async () => {
    const sig = signOrderId(orderId)
    const res = await app.fetch(`/api/payment/return?order_id=${orderId}&sig=${sig}&result=FAILED`, { redirect: 'manual' } as any)
    assert.strictEqual(res.status, 302)
    const location = res.headers.get('location') || ''
    assert.ok(location.includes('cancelled') || location.includes('pending'))
  })
})

describe('payment — cancel callback', () => {
  let app: TestApp
  let orderId: number

  before(async () => {
    app = await createFullTestApp()
    setMockMode('success')
    const token = (await app.loginAs('customer')).token
    const checkoutRes = await app.fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ items: [{ product_id: 1, variant_id: 1, quantity: 1 }], address_id: 1 })
    })
    const json = await checkoutRes.json() as any
    orderId = json.data.order_id
  })
  after(() => { app.server.close() })

  it('redirects with cancelled on cancel callback', async () => {
    const sig = signOrderId(orderId)
    const res = await app.fetch(`/api/payment/cancel?order_id=${orderId}&sig=${sig}`, { redirect: 'manual' } as any)
    assert.strictEqual(res.status, 302)
    const location = res.headers.get('location') || ''
    assert.ok(location.includes('cancelled'))
  })

  it('redirects with error on invalid sig for cancel', async () => {
    const res = await app.fetch(`/api/payment/cancel?order_id=${orderId}&sig=badbadbad`, { redirect: 'manual' } as any)
    assert.strictEqual(res.status, 302)
    const location = res.headers.get('location') || ''
    assert.ok(location.includes('error'))
  })
})

describe('payment — webhook', () => {
  let app: TestApp
  let orderId: number

  before(async () => {
    app = await createFullTestApp()
    setMockMode('success')
    const token = (await app.loginAs('customer')).token
    const checkoutRes = await app.fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ items: [{ product_id: 1, variant_id: 1, quantity: 1 }], address_id: 1 })
    })
    const json = await checkoutRes.json() as any
    orderId = json.data.order_id
  })
  after(() => { app.server.close() })

  it('accepts webhook notification', async () => {
    const body = JSON.stringify({
      requested_order_id: String(orderId),
      track_id: 'track_webhook_123',
      result: 'CAPTURED',
      payment_id: 'pay_webhook_123',
      refund_order_id: 'refund_webhook_123',
    })
    const sig = signWebhook(body)
    const res = await app.fetch('/api/payment/webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-upayments-signature': sig },
      body
    })
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.strictEqual(json.success, true)
  })
})

describe('payment — refund', () => {
  let app: TestApp
  let adminToken: string

  before(async () => {
    app = await createFullTestApp()
    adminToken = (await app.loginAs('admin')).token
    setMockMode('success')
  })
  after(() => { app.server.close() })

  it('returns 401 for non-admin refund', async () => {
    const customerToken = (await app.loginAs('customer')).token
    const res = await app.fetch('/api/payment/refund', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${customerToken}` },
      body: JSON.stringify({ order_id: 1, amount: 100 })
    })
    assert.strictEqual(res.status, 403)
  })

  it('returns 400 for missing order_id', async () => {
    const res = await app.fetch('/api/payment/refund', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${adminToken}` },
      body: JSON.stringify({ amount: 100 })
    })
    assert.strictEqual(res.status, 400)
  })
})
