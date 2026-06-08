import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { createFullTestApp, type TestApp } from './helpers.js'

describe('coupons — validate', () => {
  let app: TestApp

  before(async () => { app = await createFullTestApp() })
  after(() => { app.server.close() })

  it('validates percentage coupon', async () => {
    const res = await app.fetch('/api/coupons/validate?code=PERCENT10&cart_total=2000')
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.strictEqual(json.data.coupon.code, 'PERCENT10')
    assert.strictEqual(json.data.valid, true)
  })

  it('validates fixed amount coupon', async () => {
    const res = await app.fetch('/api/coupons/validate?code=FLAT500&cart_total=2000')
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.strictEqual(json.data.coupon.code, 'FLAT500')
    assert.strictEqual(json.data.valid, true)
  })

  it('returns COUPON_EXPIRED for expired coupon', async () => {
    const res = await app.fetch('/api/coupons/validate?code=EXPIRED&cart_total=2000')
    assert.strictEqual(res.status, 404)
    const json = await res.json() as any
    assert.strictEqual(json.ok, false)
    assert.strictEqual(json.error, 'COUPON_EXPIRED')
  })

  it('returns COUPON_USAGE_EXHAUSTED for fully used coupon', async () => {
    const res = await app.fetch('/api/coupons/validate?code=EXHAUSTED&cart_total=2000')
    assert.strictEqual(res.status, 404)
    const json = await res.json() as any
    assert.strictEqual(json.ok, false)
    assert.strictEqual(json.error, 'COUPON_USAGE_EXHAUSTED')
  })

  it('returns MIN_ORDER_NOT_MET when total below minimum', async () => {
    const res = await app.fetch('/api/coupons/validate?code=MIN500&cart_total=1000')
    assert.strictEqual(res.status, 400)
    const json = await res.json() as any
    assert.strictEqual(json.ok, false)
    assert.strictEqual(json.error, 'MIN_ORDER_NOT_MET')
  })

  it('returns COUPON_NOT_FOUND for unknown code', async () => {
    const res = await app.fetch('/api/coupons/validate?code=NONEXISTENT&cart_total=2000')
    assert.strictEqual(res.status, 404)
    const json = await res.json() as any
    assert.strictEqual(json.ok, false)
    assert.strictEqual(json.error, 'COUPON_NOT_FOUND')
  })

  it('returns COUPON_INACTIVE for inactive coupon', async () => {
    const res = await app.fetch('/api/coupons/validate?code=INACTIVE&cart_total=2000')
    assert.strictEqual(res.status, 404)
    const json = await res.json() as any
    assert.strictEqual(json.ok, false)
    assert.strictEqual(json.error, 'COUPON_INACTIVE')
  })
})
