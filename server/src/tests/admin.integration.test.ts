import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { createFullTestApp, type TestApp } from './helpers.js'

describe('admin — auth gate', () => {
  let app: TestApp
  let customerToken: string
  let adminToken: string

  before(async () => {
    app = await createFullTestApp()
    customerToken = (await app.loginAs('customer')).token
    adminToken = (await app.loginAs('admin')).token
  })
  after(() => { app.server.close() })

  it('returns 401 without auth', async () => {
    const res = await app.fetch('/api/admin/stats')
    assert.strictEqual(res.status, 401)
  })

  it('returns 403 for customer role', async () => {
    const res = await app.fetch('/api/admin/stats', {
      headers: { 'Authorization': `Bearer ${customerToken}` }
    })
    assert.strictEqual(res.status, 403)
  })

  it('returns 200 for admin role', async () => {
    const res = await app.fetch('/api/admin/stats', {
      headers: { 'Authorization': `Bearer ${adminToken}` }
    })
    assert.strictEqual(res.status, 200)
  })
})

describe('admin — stats', () => {
  let app: TestApp
  let token: string

  before(async () => {
    app = await createFullTestApp()
    token = (await app.loginAs('admin')).token
  })
  after(() => { app.server.close() })

  it('returns dashboard stats', async () => {
    const res = await app.fetch('/api/admin/stats', {
      headers: { 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.ok('productCount' in json.data)
    assert.ok('orderCount' in json.data)
    assert.ok('userCount' in json.data)
    assert.ok('revenue' in json.data)
    assert.ok('pendingOrders' in json.data)
    assert.ok('lowStock' in json.data)
    assert.ok('outOfStock' in json.data)
    assert.ok(json.data.productCount >= 1)
    assert.ok(json.data.userCount >= 1)
  })

  it('computes low/out-of-stock from the derived (variant-aware) bucket', async () => {
    // Fresh fixtures: p1 has variants (5+3) over raw stock 10; p2 stock 5; p3 stock 0.
    const readStats = async () => {
      const res = await app.fetch('/api/admin/stats', {
        headers: { 'Authorization': `Bearer ${token}` }
      })
      const json = await res.json() as any
      return { lowStock: json.data.lowStock as number, outOfStock: json.data.outOfStock as number }
    }
    let stats = await readStats()
    assert.strictEqual(stats.outOfStock, 1, 'only the zero-stock product is out')
    assert.ok(!stats.lowStock, 'no product is below 5 yet')

    // Drain every size of product 1: derived stock hits 0 even though raw stock stays 10.
    app.db.prepare('UPDATE product_variants SET stock = 0 WHERE product_id = 1').run()
    stats = await readStats()
    assert.strictEqual(stats.outOfStock, 2, 'sold-out variant products count as out of stock')

    // One size restocked to 2: derived stock 2 → low, not out.
    app.db.prepare('UPDATE product_variants SET stock = 2 WHERE id = 1').run()
    stats = await readStats()
    assert.strictEqual(stats.lowStock, 1, 'a variant product at 2 units is low stock')
    assert.strictEqual(stats.outOfStock, 1)
  })
})

describe('admin — products CRUD', () => {
  let app: TestApp
  let token: string

  before(async () => {
    app = await createFullTestApp()
    token = (await app.loginAs('admin')).token
  })
  after(() => { app.server.close() })

  it('lists all products', async () => {
    const res = await app.fetch('/api/admin/products', {
      headers: { 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.ok(json.data.length >= 3)
    // Product 1 has variants with stock 5+3; its raw products.stock is 10.
    const p1 = json.data.find((p: any) => p.id === 1)
    assert.strictEqual(p1.has_variants, 1)
    assert.strictEqual(p1.effective_stock, 8, 'admin list should show derived stock')
    const p2 = json.data.find((p: any) => p.id === 2)
    assert.strictEqual(p2.has_variants, 0)
    assert.strictEqual(p2.effective_stock, 5, 'products without variants fall back to products.stock')
  })

  it('creates a new product', async () => {
    const res = await app.fetch('/api/admin/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ sku: 'ADMIN-TEST', name_ar: 'منتج إداري', name_en: 'Admin Product', price: 5000, stock: 20, category_id: 1 })
    })
    assert.strictEqual(res.status, 201)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.strictEqual(json.data.sku, 'ADMIN-TEST')
  })

  it('rejects product without required fields', async () => {
    const res = await app.fetch('/api/admin/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ price: 5000 })
    })
    assert.strictEqual(res.status, 400)
  })

  it('rejects stock writes on variant-bearing products (sealed whole-product ledger)', async () => {
    // Product 1 has variants; its raw products.stock is unreachable dead weight.
    const res = await app.fetch('/api/admin/products/1', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ stock: 999 })
    })
    assert.strictEqual(res.status, 409)
    const json = await res.json() as any
    assert.match(json.error, /managed per size/)
    const product = app.db.prepare('SELECT stock FROM products WHERE id = 1').get() as { stock: number }
    assert.strictEqual(product.stock, 10, 'the dead bucket must not have been written')

    // Products without variants still accept stock writes.
    const ok = await app.fetch('/api/admin/products/2', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ stock: 7 })
    })
    assert.strictEqual(ok.status, 200)
    const after = app.db.prepare('SELECT stock FROM products WHERE id = 2').get() as { stock: number }
    assert.strictEqual(after.stock, 7)
  })

  it('updates a product', async () => {
    // Product 1 has variants: price updates freely, but stock belongs to the sizes.
    const res = await app.fetch('/api/admin/products/1', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ price: 3000 })
    })
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.strictEqual(json.data.price, 3000)
    assert.strictEqual(json.data.stock, 10, 'product-level stock untouched for variant products')

    const stockRes = await app.fetch('/api/admin/products/2', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ stock: 15 })
    })
    assert.strictEqual(stockRes.status, 200)
    const stockJson = await stockRes.json() as any
    assert.strictEqual(stockJson.data.stock, 15)
  })

  it('returns 404 updating non-existent product', async () => {
    const res = await app.fetch('/api/admin/products/99999', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ price: 3000 })
    })
    assert.strictEqual(res.status, 404)
  })

  it('deletes a product', async () => {
    const createRes = await app.fetch('/api/admin/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ sku: 'DELETE-TEST', name_ar: 'احذفني', name_en: 'Delete Me', price: 1000, stock: 1 })
    })
    const created = await createRes.json() as any
    const delRes = await app.fetch(`/api/admin/products/${created.data.id}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(delRes.status, 200)
  })

  it('returns 404 deleting non-existent product', async () => {
    const res = await app.fetch('/api/admin/products/99999', {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 404)
  })
})

describe('admin — orders', () => {
  let app: TestApp
  let adminToken: string
  let customerToken: string

  before(async () => {
    app = await createFullTestApp()
    adminToken = (await app.loginAs('admin')).token
    customerToken = (await app.loginAs('customer')).token
    await app.fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${customerToken}` },
      body: JSON.stringify({ items: [{ product_id: 1, variant_id: 1, quantity: 1, unit_price: 2000 }], address_id: 1 })
    })
  })
  after(() => { app.server.close() })

  it('lists all orders', async () => {
    const res = await app.fetch('/api/admin/orders', {
      headers: { 'Authorization': `Bearer ${adminToken}` }
    })
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.ok(json.data.length >= 1)
  })

  it('gets single order by ID', async () => {
    const res = await app.fetch('/api/admin/orders/1', {
      headers: { 'Authorization': `Bearer ${adminToken}` }
    })
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.strictEqual(json.data.id, 1)
  })

  it('returns 404 for non-existent order', async () => {
    const res = await app.fetch('/api/admin/orders/99999', {
      headers: { 'Authorization': `Bearer ${adminToken}` }
    })
    assert.strictEqual(res.status, 404)
  })

  it('updates order status', async () => {
    const res = await app.fetch('/api/admin/orders/1/status', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'confirmed' })
    })
    assert.strictEqual(res.status, 200)
  })

  it('rejects invalid order status', async () => {
    const res = await app.fetch('/api/admin/orders/1/status', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'invalid_status' })
    })
    assert.strictEqual(res.status, 400)
  })

  it('creates draft orders through order intake: variant price, variant stock, variant name', async () => {
    const { userId: customerId } = await app.loginAs('customer')
    // Variant prices are fixed retail prices: even with a wholesale price on
    // the product, a variant line bills the variant price.
    app.db.prepare('UPDATE products SET wholesale_price = 1800 WHERE id = 1').run()
    const variantBefore = app.db.prepare('SELECT stock FROM product_variants WHERE id = 1').get() as { stock: number }
    const productBefore = app.db.prepare('SELECT stock FROM products WHERE id = 1').get() as { stock: number }

    const res = await app.fetch('/api/admin/orders/draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${adminToken}` },
      body: JSON.stringify({ user_id: customerId, items: [{ product_id: 1, variant_id: 1, quantity: 2 }] })
    })
    assert.strictEqual(res.status, 201)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.strictEqual(json.data.total, 4000, 'variant lines bill the variant retail price, not wholesale')
    assert.strictEqual(json.data.items[0].variant_name_en, 'Small', 'draft should surface the variant name')

    const variantAfter = app.db.prepare('SELECT stock FROM product_variants WHERE id = 1').get() as { stock: number }
    const productAfter = app.db.prepare('SELECT stock FROM products WHERE id = 1').get() as { stock: number }
    assert.strictEqual(variantAfter.stock, variantBefore.stock - 2, 'variant stock should decrease')
    assert.strictEqual(productAfter.stock, productBefore.stock, 'product stock should not change for variant items')
  })

  it('bills draft orders at the wholesale price when one is set', async () => {
    const { userId: customerId } = await app.loginAs('customer')
    app.db.prepare('UPDATE products SET wholesale_price = 1200 WHERE id = 2').run()

    const res = await app.fetch('/api/admin/orders/draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${adminToken}` },
      body: JSON.stringify({ user_id: customerId, items: [{ product_id: 2, quantity: 1 }], payment_terms: 'net30' })
    })
    assert.strictEqual(res.status, 201)
    const json = await res.json() as any
    assert.strictEqual(json.data.total, 1200, 'draft should bill the wholesale price')
    assert.strictEqual(json.data.payment_terms, 'net30')
  })

  it('manages variants through the admin CRUD seam', async () => {
    // create
    const created = await app.fetch('/api/admin/products/2/variants', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${adminToken}` },
      body: JSON.stringify({ name_en: 'Travel size', name_ar: 'حجم سفر', sku: 'TEST-002-T', price: 800, stock: 4 })
    })
    assert.strictEqual(created.status, 201)
    const createdJson = await created.json() as any
    const variantId = createdJson.data.id
    assert.strictEqual(createdJson.data.stock, 4)

    // update price and stock
    const patched = await app.fetch(`/api/admin/variants/${variantId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${adminToken}` },
      body: JSON.stringify({ price: 750, stock: 6 })
    })
    assert.strictEqual(patched.status, 200)
    const patchedJson = await patched.json() as any
    assert.strictEqual(patchedJson.data.price, 750)
    assert.strictEqual(patchedJson.data.stock, 6)

    // rejects invalid input
    const bad = await app.fetch(`/api/admin/variants/${variantId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${adminToken}` },
      body: JSON.stringify({ stock: -1 })
    })
    assert.strictEqual(bad.status, 400)

    // delete
    const removed = await app.fetch(`/api/admin/variants/${variantId}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${adminToken}` }
    })
    assert.strictEqual(removed.status, 200)
    const remaining = app.db.prepare('SELECT COUNT(*) n FROM product_variants WHERE id = ?').get(variantId) as { n: number }
    assert.strictEqual(remaining.n, 0)
  })
})

describe('admin — users', () => {
  let app: TestApp
  let token: string

  before(async () => {
    app = await createFullTestApp()
    token = (await app.loginAs('admin')).token
  })
  after(() => { app.server.close() })

  it('lists users with order counts', async () => {
    const res = await app.fetch('/api/admin/users', {
      headers: { 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.ok(Array.isArray(json.data))
    assert.ok(json.data.length >= 2)
    assert.ok('order_count' in json.data[0])
  })

  it('toggles wholesale flag', async () => {
    const res = await app.fetch('/api/admin/users/1/wholesale', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ is_wholesale: true })
    })
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
  })

  it('returns 404 toggling wholesale for non-existent user', async () => {
    const res = await app.fetch('/api/admin/users/99999/wholesale', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ is_wholesale: true })
    })
    assert.strictEqual(res.status, 404)
  })
})

describe('admin — categories', () => {
  let app: TestApp
  let token: string

  before(async () => {
    app = await createFullTestApp()
    token = (await app.loginAs('admin')).token
  })
  after(() => { app.server.close() })

  it('lists categories', async () => {
    const res = await app.fetch('/api/admin/categories', {
      headers: { 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.ok(json.data.length >= 2)
  })

  it('creates a category', async () => {
    const res = await app.fetch('/api/admin/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ name_ar: 'فئة جديدة', name_en: 'New Category', slug: 'new-cat' })
    })
    assert.strictEqual(res.status, 201)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.strictEqual(json.data.slug, 'new-cat')
  })

  it('rejects category without required fields', async () => {
    const res = await app.fetch('/api/admin/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ name_ar: 'ناقص' })
    })
    assert.strictEqual(res.status, 400)
  })

  it('deletes a category', async () => {
    const res = await app.fetch('/api/admin/categories/1', {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 200)
  })

  it('returns 404 deleting non-existent category', async () => {
    const res = await app.fetch('/api/admin/categories/99999', {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 404)
  })
})

describe('admin — reviews', () => {
  let app: TestApp
  let token: string
  let reviewId: number

  before(async () => {
    app = await createFullTestApp()
    token = (await app.loginAs('admin')).token
    const customerToken = (await app.loginAs('customer')).token
    const reviewRes = await app.fetch('/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${customerToken}` },
      body: JSON.stringify({ product_id: 1, rating: 4, comment: 'Admin test review' })
    })
    const json = await reviewRes.json() as any
    reviewId = json.data.id
  })
  after(() => { app.server.close() })

  it('lists all reviews with product and user info', async () => {
    const res = await app.fetch('/api/admin/reviews', {
      headers: { 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.ok(json.data.length >= 1)
    assert.ok(json.data[0].product_name_en, 'should include product name')
    assert.ok(json.data[0].user_name_en, 'should include user name')
  })

  it('deletes a review', async () => {
    const res = await app.fetch(`/api/admin/reviews/${reviewId}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 200)
  })

  it('returns 404 deleting non-existent review', async () => {
    const res = await app.fetch('/api/admin/reviews/99999', {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 404)
  })
})
