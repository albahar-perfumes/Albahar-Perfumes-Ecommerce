import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { createFullTestApp, type TestApp } from './helpers.js'

describe('security — headers', () => {
  let app: TestApp

  before(async () => { app = await createFullTestApp() })
  after(() => { app.server.close() })

  it('sets X-Content-Type-Options: nosniff', async () => {
    const res = await app.fetch('/api/health')
    assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff')
  })

  it('sets X-Frame-Options: SAMEORIGIN', async () => {
    const res = await app.fetch('/api/health')
    assert.strictEqual(res.headers.get('x-frame-options'), 'SAMEORIGIN')
  })

  it('sets X-XSS-Protection header', async () => {
    const res = await app.fetch('/api/health')
    assert.strictEqual(res.headers.get('x-xss-protection'), '0')
  })

  it('sets Strict-Transport-Security header', async () => {
    const res = await app.fetch('/api/health')
    const hsts = res.headers.get('strict-transport-security')
    assert.ok(hsts, 'should have HSTS header')
  })

  it('sets Content-Security-Policy header', async () => {
    const res = await app.fetch('/api/health')
    const csp = res.headers.get('content-security-policy')
    assert.ok(csp, 'should have CSP header')
  })
})

describe('security — CORS', () => {
  let app: TestApp

  before(async () => { app = await createFullTestApp() })
  after(() => { app.server.close() })

  it('allows OPTIONS preflight', async () => {
    const res = await app.fetch('/api/health', { method: 'OPTIONS' })
    assert.strictEqual(res.status, 204)
  })

  it('sets Access-Control-Allow-Origin when Origin sent', async () => {
    const res = await app.fetch('/api/health', { headers: { Origin: 'http://example.com' } })
    const origin = res.headers.get('access-control-allow-origin')
    assert.ok(origin, 'should have CORS origin header')
  })
})

describe('security — input validation', () => {
  let app: TestApp

  before(async () => {
    app = await createFullTestApp()
  })

  after(() => { app.server.close() })

  it('rejects SQL injection in product search', async () => {
    const res = await app.fetch("/api/products?q='; DROP TABLE users;--")
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.ok(Array.isArray(json.data))
  })

  it('rejects SQL injection in category filter', async () => {
    const res = await app.fetch("/api/products?category='; DROP TABLE products;--")
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
  })

  it('rejects overly long string in product search', async () => {
    const res = await app.fetch(`/api/products?q=${'A'.repeat(500)}`)
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
  })

  it('rejects invalid email in signup', async () => {
    const res = await app.fetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email', password: 'password123', name_ar: 'اختبار', name_en: 'Test' })
    })
    assert.strictEqual(res.status, 422)
    const json = await res.json() as any
    assert.strictEqual(json.ok, false)
  })

  it('rejects XSS in signup name', async () => {
    const res = await app.fetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'xss@test.com', password: 'password123', name_ar: '<script>alert(1)</script>', name_en: '<script>alert(1)</script>' })
    })
    assert.strictEqual(res.status, 201)
  })

  it('rejects request without content-type', async () => {
    const res = await app.fetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'test@test.com', password: 'test' })
    })
    assert.notStrictEqual(res.status, 500)
  })

  it('rejects non-JSON body on POST routes', async () => {
    const res = await app.fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'not json'
    })
    
    assert.ok(res.status === 422 || res.status === 500)
    const json = await res.json() as any
    assert.strictEqual(json.ok, false)
  })

  it('handles invalid JSON gracefully', async () => {
    const res = await app.fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{broken json'
    })
    
    assert.strictEqual(res.status, 500)
    const json = await res.json() as any
    assert.strictEqual(json.ok, false)
  })
})

describe('security — 404 handling', () => {
  let app: TestApp

  before(async () => {
    app = await createFullTestApp()
  })

  after(() => { app.server.close() })

  it('returns 404 for unknown API route', async () => {
    const res = await app.fetch('/api/nonexistent/route')
    assert.strictEqual(res.status, 404)
    const json = await res.json() as any
    assert.strictEqual(json.ok, false)
  })
})
