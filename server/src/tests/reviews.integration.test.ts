import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { createFullTestApp, type TestApp } from './helpers.js'

describe('reviews — create', () => {
  let app: TestApp
  let token: string

  before(async () => {
    app = await createFullTestApp()
    token = (await app.loginAs('customer')).token
  })
  after(() => { app.server.close() })

  it('returns 401 without auth', async () => {
    const res = await app.fetch('/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ product_id: 1, rating: 5, comment: 'Great!' })
    })
    assert.strictEqual(res.status, 401)
  })

  it('creates a review', async () => {
    const res = await app.fetch('/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ product_id: 1, rating: 5, comment: 'Excellent!' })
    })
    assert.strictEqual(res.status, 201)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.strictEqual(json.data.rating, 5)
    assert.strictEqual(json.data.comment, 'Excellent!')
  })

  it('rejects duplicate review for same product', async () => {
    const res = await app.fetch('/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ product_id: 1, rating: 3, comment: 'Duplicate' })
    })
    assert.strictEqual(res.status, 409)
    const json = await res.json() as any
    assert.strictEqual(json.ok, false)
    assert.ok(json.error.includes('already reviewed'))
  })

  it('rejects invalid rating (< 1)', async () => {
    const res = await app.fetch('/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ product_id: 2, rating: 0, comment: 'Bad' })
    })
    assert.strictEqual(res.status, 400)
  })

  it('rejects invalid rating (> 5)', async () => {
    const res = await app.fetch('/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ product_id: 2, rating: 6, comment: 'Too high' })
    })
    assert.strictEqual(res.status, 400)
  })

  it('rejects missing product_id', async () => {
    const res = await app.fetch('/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ rating: 5, comment: 'No product' })
    })
    assert.strictEqual(res.status, 400)
  })
})

describe('reviews — list', () => {
  let app: TestApp
  let token: string

  before(async () => {
    app = await createFullTestApp()
    token = (await app.loginAs('customer')).token
    await app.fetch('/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ product_id: 1, rating: 4, comment: 'Very good' })
    })
    await app.fetch('/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ product_id: 2, rating: 3, comment: 'Decent' })
    })
  })
  after(() => { app.server.close() })

  it('lists all reviews (public)', async () => {
    const res = await app.fetch('/api/reviews')
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.ok(json.data.length >= 2)
  })

  it('filters reviews by product_id', async () => {
    const res = await app.fetch('/api/reviews?product_id=1')
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.ok(json.data.every((r: any) => r.product_id === 1))
  })

  it('returns empty for product with no reviews', async () => {
    const res = await app.fetch('/api/reviews?product_id=3')
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.strictEqual(json.data.length, 0)
  })

  it('includes user name in review response', async () => {
    const res = await app.fetch('/api/reviews?product_id=1')
    const json = await res.json() as any
    assert.ok(json.data[0].user_name_en, 'should include user name')
    assert.ok(json.data[0].user_name_ar, 'should include Arabic user name')
  })
})
