import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { createFullTestApp, createTestDb, seedBasicTestData, seedTestUsers, type TestApp } from '../helpers.js'
import { initializeDb } from '../../../db/index.js'
import { productPage } from '../../../lib/productMetadata.js'
import { createOrder } from '../../../lib/createOrder.js'

it('keeps receipt reviews off a replacement but accepts a new purchase of it', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  const { signOrderId } = await import('../../../routes/payments/core.js')
  const purchase = () => {
    const { orderId } = createOrder({ userId: 1, items: [{ product_id: 2, quantity: 1 }] })
    app.db.prepare("UPDATE orders SET status='delivered', payment_status='paid' WHERE id=?").run(orderId)
    return { order_id: orderId, sig: signOrderId(orderId) }
  }
  const guest = (order: ReturnType<typeof purchase>, expected_product?: object) => app.fetch('/api/reviews/guest', {
    method: 'POST', body: JSON.stringify({ ...order, product_id: 2, rating: 5, expected_product }),
  })
  const old = purchase()
  app.db.exec("UPDATE products SET sku='ROSE', name_en='Red Rose', name_ar='ورد أحمر' WHERE id=2")
  const rejected = await guest(old)
  assert.strictEqual(rejected.status, 409)
  assert.deepStrictEqual(await rejected.json(), { ok: false, error: 'REVIEW_PRODUCT_CHANGED' })
  const legacy = purchase()
  app.db.prepare('UPDATE order_items SET product_sku=NULL, product_name_en=NULL, product_name_ar=NULL WHERE order_id=?').run(legacy.order_id)
  app.db.exec("UPDATE products SET sku='LILY', name_en='White Lily', name_ar='زنبق أبيض' WHERE id=2")
  assert.strictEqual((await guest(legacy, { sku: 'ROSE', name_en: 'Red Rose', name_ar: 'ورد أحمر' })).status, 409)
  assert.strictEqual((await guest(purchase())).status, 201)
  assert.deepStrictEqual(await (await guest(legacy)).json(), { ok: false, error: 'You already reviewed this product' })
})

it('checks the product shown in an open review form without blocking catalogue corrections', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  const { token } = await app.loginAs('customer')
  const expected_product = { sku: 'TEST-002', name_en: 'Test Musk', name_ar: 'مسك اختبار' }
  const submit = () => app.fetch('/api/reviews', {
    method: 'POST', headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ product_id: 2, rating: 5, expected_product }),
  })
  app.db.exec("UPDATE products SET sku='ROSE', name_en='Red Rose', name_ar='ورد أحمر' WHERE id=2")
  const rejected = await submit()
  assert.strictEqual(rejected.status, 409)
  assert.deepStrictEqual(await rejected.json(), { ok: false, error: 'REVIEW_PRODUCT_CHANGED' })
  app.db.exec("UPDATE products SET sku='TEST-002' WHERE id=2")
  assert.strictEqual((await submit()).status, 201)
  assert.deepStrictEqual(await (await submit()).json(), { ok: false, error: 'You already reviewed this product' })
})

it('grandfathers existing reviews once and leaves later submissions pending on restart', async t => {
  const db = createTestDb()
  t.after(() => db.close())
  seedBasicTestData(db)
  await seedTestUsers(db)
  db.exec(`DELETE FROM _migrations WHERE name='2026-12-22-review-approval';
    DROP VIEW review_totals;
    ALTER TABLE reviews DROP COLUMN approved;
    INSERT INTO reviews(product_id, user_id, rating) VALUES (1, 1, 4)`)
  initializeDb()
  db.exec('INSERT INTO reviews(product_id, user_id, rating) VALUES (2, 1, 5)')
  initializeDb()
  assert.deepStrictEqual(db.prepare('SELECT approved FROM reviews ORDER BY id').pluck().all(), [1, 0])
})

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

  it('limits purchases of a product without sizes to its own available quantity', async () => {
    assert.strictEqual((await getJson('/api/products/test-musk')).available_quantity, 5)
    assert.strictEqual((await getJson('/api/products/test-oud')).available_quantity, undefined)
  })

  it('counts all approved reviews on product, search, saved and featured reads beyond the latest 20', async () => {
    const user = app.db.prepare(`INSERT INTO users(email, password_hash, name_ar, name_en) VALUES (?, 'test', 'عميل', 'Shopper')`)
    const review = app.db.prepare('INSERT INTO reviews(product_id, user_id, rating, approved) VALUES (1, ?, ?, ?)')
    for (let i = 0; i < 22; i++) review.run(user.run(`review${i}@example.test`).lastInsertRowid, i === 0 ? 1 : 5, i === 21 ? 0 : 1)
    const comments = await getJson('/api/reviews?product_id=1')
    assert.strictEqual(comments.length, 20)
    assert.ok(comments.every((review: { rating: number }) => review.rating === 5))
    for (const path of ['1', 'featured', '?q=oud', '?ids=1', '?category=1']) {
      const data = await getJson(`/api/products${path.startsWith('?') ? '' : '/'}${path}`)
      const p = Array.isArray(data) ? data.find(row => row.id === 1) : data
      assert.strictEqual(p.review_count, 21, path)
      assert.strictEqual(p.rating_average, 4.8, path)
    }
  })

  it('sends four featured products, the photographed ones first and then the oldest', async () => {
    const featured = async () => (await getJson('/api/products/featured')).map((p: { id: number }) => p.id)
    assert.deepStrictEqual(await featured(), [1])
    app.db.exec("UPDATE products SET featured = 1; UPDATE products SET sku = 'MUSK-PEACH' WHERE id = 4; UPDATE products SET sku = 'PERF-SIGNATURE' WHERE id = 5")
    assert.deepStrictEqual(await featured(), [5, 4, 1, 2])
    app.db.exec('UPDATE products SET featured = 0')
    assert.deepStrictEqual(await featured(), [])
  })

  it('derives availability from variant stock, not the product stock column', async () => {
    assert.strictEqual((await getJson('/api/products/4')).in_stock, false, 'sold-out variants should gate availability')
    assert.strictEqual((await getJson('/api/products/5')).in_stock, true, 'variant stock should satisfy availability')

    const inStock = await getJson('/api/products?in_stock=1')
    assert.ok(!inStock.some((p: any) => p.id === 4))
    assert.ok(inStock.some((p: any) => p.id === 5))
  })

  it('counts every matching product once, beyond the page and with a price filter', async () => {
    const total = async (query: string) => (await (await app.fetch(`/api/products?limit=1${query}`)).json() as { total: number }).total
    assert.strictEqual(await total(''), 5)
    assert.strictEqual(await total('&category=1&in_stock=1'), 2)
    assert.strictEqual(await total('&category=1&min_price=1000'), 2)
    assert.strictEqual(await total('&max_price=900'), 2)
  })

  it('excludes sold-out products from the sitemap', async () => {
    const xml = await (await app.fetch('/sitemap.xml')).text()
    assert.ok(xml.includes('/products/test-variant-product-two</loc>'))
    assert.ok(xml.includes('/products/test-oud</loc>'))
    assert.ok(!xml.includes('/products/test-variant-product</loc>'), 'sold-out variant product must be excluded from SEO')
    assert.ok(!xml.includes('/products/test-out-of-stock</loc>'), 'zero-stock product must be excluded from SEO')
  })

  it('encodes sitemap slugs and lists the date for both SQLite and ISO timestamps', async () => {
    app.db.exec(`
      UPDATE categories SET slug = 'gifts&sets' WHERE id = 1;
      UPDATE products SET slug = 'oud/rose #1', updated_at = '2026-05-12 17:30:00' WHERE id = 1;
      INSERT INTO blog_posts (title_ar, title_en, slug, body_ar, body_en, published, updated_at)
      VALUES ('عود', 'Oud', 'oud+rose?', 'نص', 'Text', 1, '2026-06-01T03:00:00.000Z');
    `)
    const xml = await (await app.fetch('/sitemap.xml')).text()
    assert.ok(xml.includes('<loc>https://albaharperfumes.com/products?category_slug=gifts%26sets</loc>'))
    const entries = xml.split('<url>')
    const date = (path: string) => entries.find(entry => entry.includes(`${path}</loc>`))?.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1]
    assert.strictEqual(date('/products/oud%2Frose%20%231'), '2026-05-12')
    assert.strictEqual(date('/blog/oud%2Brose%3F'), '2026-06-01')
  })
})

describe('reviews and coupons', () => {
  let app: TestApp

  before(async () => { app = await createFullTestApp() })
  after(() => { app.server.close() })

  it('keeps reviews private until approved by staff and prevents duplicate submissions', async () => {
    const { token } = await app.loginAs('customer')
    const review = (body: Record<string, unknown>) => app.fetch('/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify(body),
    })
    assert.strictEqual((await review({ product_id: 2, rating: 0 })).status, 400)
    assert.strictEqual((await review({ product_id: 2, rating: 6 })).status, 400)
    const response = await review({ product_id: 1, rating: 5, comment: 'Excellent!', approved: 1 })
    assert.strictEqual(response.status, 201)
    const { data } = await response.json() as { data: { id: number } }
    const { id } = data
    assert.deepStrictEqual(data, { id })
    assert.strictEqual((await review({ product_id: 1, rating: 3, comment: 'Duplicate' })).status, 409)
    const headers = (bearer: string) => ({ Authorization: `Bearer ${bearer}` })
    const mine = '/api/reviews/mine?product_id=1'
    const status = async (bearer: string, path = mine) => (await (await app.fetch(path, { headers: headers(bearer) })).json() as { data: unknown }).data
    assert.strictEqual((await app.fetch(mine)).status, 401)
    assert.strictEqual(await status(token), 'pending')
    const other = await app.loginAs('staff')
    assert.strictEqual(await status(other.token, `${mine}&user_id=1`), null)
    for (const path of ['/api/reviews', '/api/reviews?product_id=1']) {
      assert.deepStrictEqual(await status(token, path), [])
      assert.deepStrictEqual(await status(other.token, path), [])
    }
    const summary = async () => {
      const { data } = await (await app.fetch('/api/products/1')).json() as { data: { review_count: number; rating_average: number | null } }
      return [data.review_count, data.rating_average]
    }
    const metadata = () => productPage('<title></title>', { slug: 'test-oud', lang: 'en', site: 'https://shop.test', path: '/products/test-oud' })!
    assert.doesNotMatch(metadata(), /aggregateRating/)
    assert.deepStrictEqual(await summary(), [0, null])
    const approve = (bearer: string) => app.fetch(`/api/admin/reviews/${id}/approve`, { method: 'POST', headers: headers(bearer) })
    assert.strictEqual((await approve(other.token)).status, 403)
    assert.strictEqual((await approve(token)).status, 403)
    assert.strictEqual((await app.fetch('/api/admin/reviews', { headers: headers(other.token) })).status, 403)
    const moderator = await app.loginAs('staff', ['manage_reviews'])
    assert.strictEqual((await approve(moderator.token)).status, 200)
    assert.strictEqual(await status(token), 'approved')
    assert.match(metadata(), /"ratingValue":5,"reviewCount":1/)
    assert.match(metadata(), /"price":"2000.000"/)
    app.db.prepare("UPDATE reviews SET created_at='2026-01-01 10:00:00' WHERE id=?").run(id)
    for (const path of ['/api/reviews', '/api/reviews?product_id=1']) {
      assert.deepStrictEqual(await status(token, path), [{ id, product_id: 1, rating: 5, comment: 'Excellent!', created_at: '2026-01-01 10:00:00', name: { ar: 'Test C.', en: 'Test C.' } }])
    }
    const [staffRow] = await status(moderator.token, '/api/admin/reviews') as { user_name_ar: string; user_name_en: string }[]
    assert.deepStrictEqual([staffRow.user_name_ar, staffRow.user_name_en], ['عميل', 'Test Customer'])
    assert.deepStrictEqual(await summary(), [1, 5])
    assert.strictEqual((await review({ product_id: 1, rating: 3 })).status, 409)
    assert.strictEqual((await app.fetch(`/api/admin/reviews/${id}`, { method: 'DELETE', headers: headers(moderator.token) })).status, 200)
    assert.deepStrictEqual(await summary(), [0, null])
    assert.doesNotMatch(metadata(), /aggregateRating/)
    assert.strictEqual((await approve(moderator.token)).status, 404)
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
