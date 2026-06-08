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

  it('updates a product', async () => {
    const res = await app.fetch('/api/admin/products/1', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ price: 3000, stock: 15 })
    })
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.strictEqual(json.data.price, 3000)
    assert.strictEqual(json.data.stock, 15)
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
