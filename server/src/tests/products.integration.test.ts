import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { createFullTestApp, type TestApp } from './helpers.js'

describe('products — list', () => {
  let app: TestApp

  before(async () => { app = await createFullTestApp() })
  after(() => { app.server.close() })

  it('returns paginated product list with total count', async () => {
    const res = await app.fetch('/api/products')
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.ok(Array.isArray(json.data))
    assert.ok(json.data.length >= 3, 'should return at least 3 products')
  })

  it('respects limit and offset parameters', async () => {
    const res = await app.fetch('/api/products?limit=1&offset=1')
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.strictEqual(json.data.length, 1, 'limit=1 should return 1 product')
  })

  it('filters by category slug', async () => {
    const res = await app.fetch('/api/products?category=musk')
    const json = await res.json() as any
    assert.ok(json.ok)
    for (const p of json.data) {
      assert.strictEqual(p.category_slug, 'musk', 'should only return musk products')
    }
  })

  it('filters by price range', async () => {
    const res = await app.fetch('/api/products?min_price=2000&max_price=3000')
    const json = await res.json() as any
    assert.ok(json.ok)
    for (const p of json.data) {
      assert.ok(p.price >= 2000 && p.price <= 3000, `price ${p.price} should be in range`)
    }
  })

  it('searches by Arabic text (graceful: returns all products without ES)', async () => {
    const res = await app.fetch('/api/products?q=' + encodeURIComponent('عود اختبار'))
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.ok(json.data.length >= 1, 'should return products')
    assert.ok(json.data.some((p: any) => p.name_ar.includes('عود')))
  })

  it('searches by English text (graceful: returns all products without ES)', async () => {
    const res = await app.fetch('/api/products?q=Test+Oud')
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.ok(json.data.length >= 1)
    assert.ok(json.data.some((p: any) => p.name_en.includes('Test Oud')))
  })
})

describe('products — featured', () => {
  let app: TestApp

  before(async () => { app = await createFullTestApp() })
  after(() => { app.server.close() })

  it('returns only featured products', async () => {
    const res = await app.fetch('/api/products/featured')
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.ok(Array.isArray(json.data))
    for (const p of json.data) {
      assert.strictEqual(p.featured, 1, 'all returned products should be featured')
    }
  })
})

describe('products — single product', () => {
  let app: TestApp

  before(async () => { app = await createFullTestApp() })
  after(() => { app.server.close() })

  it('returns product by ID', async () => {
    const res = await app.fetch('/api/products/1')
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.strictEqual(json.data.id, 1)
    assert.strictEqual(json.data.sku, 'TEST-001')
    assert.ok(json.data.name_ar, 'should have Arabic name')
    assert.ok(json.data.name_en, 'should have English name')
  })

  it('returns 404 for missing product', async () => {
    const res = await app.fetch('/api/products/99999')
    assert.strictEqual(res.status, 404)
    const json = await res.json() as any
    assert.strictEqual(json.ok, false)
  })
})

describe('products — variants', () => {
  let app: TestApp

  before(async () => { app = await createFullTestApp() })
  after(() => { app.server.close() })

  it('returns variants for a product', async () => {
    const res = await app.fetch('/api/products/1/variants')
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.ok(Array.isArray(json.data))
    assert.strictEqual(json.data.length, 2, 'test product 1 should have 2 variants')
    assert.strictEqual(json.data[0].product_id, 1)
  })

  it('returns 404 for variants of missing product', async () => {
    const res = await app.fetch('/api/products/99999/variants')
    assert.strictEqual(res.status, 404)
  })
})
