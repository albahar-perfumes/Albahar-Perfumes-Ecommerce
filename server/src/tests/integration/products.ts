import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { createFullTestApp, type TestApp } from '../helpers.js'

describe('products', () => {
  let app: TestApp

  before(async () => {
    app = await createFullTestApp()
    const insertProduct = app.db.prepare("INSERT INTO products (id, sku, name_ar, name_en, description_ar, description_en, price, category_id, stock, images, featured, slug) VALUES (?, ?, 'منتج', ?, 'وصف', 'Description', 1000, 1, ?, '[]', 0, ?)")
    const insertVariant = app.db.prepare("INSERT INTO product_variants (id, product_id, name_ar, name_en, price, stock, sku) VALUES (?, ?, 'حجم', 'Size', 900, ?, ?)")
    // Product 4: product stock > 0 but every variant sold out -> out of stock.
    insertProduct.run(4, 'TEST-004', 'Variant Product', 10, 'test-variant-product')
    insertVariant.run(3, 4, 0, 'TEST-004-A')
    // Product 5: product stock 0 but a variant has stock -> in stock.
    insertProduct.run(5, 'TEST-005', 'Variant Product Two', 0, 'test-variant-product-two')
    insertVariant.run(4, 5, 2, 'TEST-005-A')
  })
  after(() => { app.server.close() })

  const getJson = async (path: string) => (await (await app.fetch(path)).json() as any).data

  it('falls back to SQL search in both languages when Elasticsearch is off', async () => {
    const arabic = await getJson('/api/products?q=' + encodeURIComponent('عود اختبار'))
    assert.deepStrictEqual(arabic.map((p: { id: number }) => p.id), [1])
    const english = await getJson('/api/products?q=Test+Oud')
    assert.deepStrictEqual(english.map((p: { id: number }) => p.id), [1])
    assert.deepStrictEqual(await getJson('/api/products?q=unmatched'), [])
    assert.deepStrictEqual(await getJson('/api/products?q=Test+Oud&category=2'), [])
  })

  it('suggests matching products without Elasticsearch', async () => {
    const suggestions = await getJson('/api/search/suggest?q=mus')
    assert.deepStrictEqual(suggestions.map((p: { slug: string }) => p.slug), ['test-musk'])
  })

  it('exposes per-size stock on public variants', async () => {
    const variants = await getJson('/api/products/1/variants')
    assert.deepStrictEqual(variants.map((v: any) => v.stock), [5, 3])
  })

  it('derives availability from variant stock, not the product stock column', async () => {
    assert.strictEqual((await getJson('/api/products/4')).in_stock, false, 'sold-out variants should gate availability')
    assert.strictEqual((await getJson('/api/products/5')).in_stock, true, 'variant stock should satisfy availability')

    const inStock = await getJson('/api/products?in_stock=1')
    assert.ok(!inStock.some((p: any) => p.id === 4))
    assert.ok(inStock.some((p: any) => p.id === 5))
  })

  it('excludes sold-out products from the sitemap', async () => {
    const xml = await (await app.fetch('/sitemap.xml')).text()
    assert.ok(xml.includes('/products/test-variant-product-two</loc>'))
    assert.ok(xml.includes('/products/test-oud</loc>'))
    assert.ok(!xml.includes('/products/test-variant-product</loc>'), 'sold-out variant product must be excluded from SEO')
    assert.ok(!xml.includes('/products/test-out-of-stock</loc>'), 'zero-stock product must be excluded from SEO')
  })
})

describe('reviews and coupons', () => {
  let app: TestApp

  before(async () => { app = await createFullTestApp() })
  after(() => { app.server.close() })

  it('allows one review per customer per product, rated 1 to 5', async () => {
    const { token } = await app.loginAs('customer')
    const review = (body: Record<string, unknown>) => app.fetch('/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify(body),
    })
    assert.strictEqual((await review({ product_id: 2, rating: 0 })).status, 400)
    assert.strictEqual((await review({ product_id: 2, rating: 6 })).status, 400)
    assert.strictEqual((await review({ product_id: 1, rating: 5, comment: 'Excellent!' })).status, 201)
    assert.strictEqual((await review({ product_id: 1, rating: 3, comment: 'Duplicate' })).status, 409)
  })

  it('reports the coupon validation code the checkout shows to customers', async () => {
    const cases: Array<[code: string, cartTotal: number, status: number, error: string | null]> = [
      ['PERCENT10', 2000, 200, null],
      ['FLAT500', 2000, 200, null],
      ['EXPIRED', 2000, 404, 'COUPON_EXPIRED'],
      ['EXHAUSTED', 2000, 404, 'COUPON_USAGE_EXHAUSTED'],
      ['INACTIVE', 2000, 404, 'COUPON_INACTIVE'],
      ['NONEXISTENT', 2000, 404, 'COUPON_NOT_FOUND'],
      ['MIN500', 1000, 400, 'MIN_ORDER_NOT_MET'],
    ]
    for (const [code, cartTotal, status, error] of cases) {
      const res = await app.fetch('/api/coupons/validate', { method: 'POST', body: JSON.stringify({ code,
        items: [{ product_id: 1, variant_id: 1, quantity: 1 }], cart_total: cartTotal }) })
      const json = await res.json() as any
      assert.strictEqual(res.status, status, code)
      if (error) assert.strictEqual(json.error, error, code)
      else assert.strictEqual(json.data.valid, true, code)
    }
  })
})
