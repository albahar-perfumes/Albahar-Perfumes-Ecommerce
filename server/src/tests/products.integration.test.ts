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
    // Size-availability sync: public variants expose stock (price ASC order).
    assert.strictEqual(json.data[0].stock, 5)
    assert.strictEqual(json.data[1].stock, 3)
  })

  it('returns 404 for variants of missing product', async () => {
    const res = await app.fetch('/api/products/99999/variants')
    assert.strictEqual(res.status, 404)
  })
})

describe('products — in_stock with variants', () => {
  let app: TestApp

  before(async () => {
    app = await createFullTestApp()
    // Product 4: product stock > 0 but every variant sold out -> out of stock.
    app.db.prepare("INSERT INTO products (id, sku, name_ar, name_en, description_ar, description_en, price, category_id, stock, images, featured, slug) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
      4, 'TEST-004', 'منتج متغير', 'Variant Product', 'وصف', 'Description', 1000, 1, 10, '[]', 0, 'test-variant-product',
    )
    app.db.prepare('INSERT INTO product_variants (id, product_id, name_ar, name_en, price, stock, sku) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      3, 4, 'حجم', 'Size', 900, 0, 'TEST-004-A',
    )
    // Product 5: product stock 0 but a variant has stock -> in stock.
    app.db.prepare("INSERT INTO products (id, sku, name_ar, name_en, description_ar, description_en, price, category_id, stock, images, featured, slug) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
      5, 'TEST-005', 'منتج متغير ثاني', 'Variant Product Two', 'وصف', 'Description', 1000, 1, 0, '[]', 0, 'test-variant-product-two',
    )
    app.db.prepare('INSERT INTO product_variants (id, product_id, name_ar, name_en, price, stock, sku) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      4, 5, 'حجم', 'Size', 900, 2, 'TEST-005-A',
    )
  })
  after(() => { app.server.close() })

  it('reports out of stock when product stock is positive but all variants are sold out', async () => {
    const res = await app.fetch('/api/products/4')
    const json = await res.json() as any
    assert.strictEqual(json.data.in_stock, false, 'sold-out variants should gate availability')
  })

  it('reports in stock when product stock is zero but a variant has stock', async () => {
    const res = await app.fetch('/api/products/5')
    const json = await res.json() as any
    assert.strictEqual(json.data.in_stock, true, 'variant stock should satisfy availability')
  })

  it('excludes sold-out variant products from the in_stock filter', async () => {
    const res = await app.fetch('/api/products?in_stock=1')
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.ok(!json.data.some((p: any) => p.id === 4), 'product 4 should be filtered out')
    assert.ok(json.data.some((p: any) => p.id === 5), 'product 5 should be included')
  })

  it('excludes sold-out variant products from the sitemap', async () => {
    const res = await app.fetch('/sitemap.xml')
    assert.strictEqual(res.status, 200)
    const xml = await res.text() as string
    assert.ok(xml.includes('/products/test-variant-product-two</loc>'), 'in-stock variant product should be listed')
    assert.ok(xml.includes('/products/test-oud</loc>'), 'in-stock plain product should be listed')
    assert.ok(!xml.includes('/products/test-variant-product</loc>'), 'sold-out variant product must be excluded from SEO')
    assert.ok(!xml.includes('/products/test-out-of-stock</loc>'), 'zero-stock product must be excluded from SEO')
  })
})
