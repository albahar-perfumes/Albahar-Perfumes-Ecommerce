import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { createFullTestApp, setMockMode, type TestApp } from './helpers.js'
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

  it('returns 401 without auth', async () => {
    const res = await app.fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ product_id: 1, variant_id: 1, quantity: 1 }] })
    })
    assert.strictEqual(res.status, 401)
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
  })

  it('returns 400 for empty items', async () => {
    const res = await app.fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ items: [] })
    })
    assert.strictEqual(res.status, 400)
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
