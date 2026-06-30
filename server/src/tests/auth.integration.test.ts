import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { createFullTestApp, type TestApp } from './helpers.js'

describe('auth — signup', () => {
  let app: TestApp

  before(async () => { app = await createFullTestApp() })
  after(() => { app.server.close() })

  it('creates user and returns token on valid signup', async () => {
    const res = await app.fetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'new@test.com',
        password: 'password123',
        name_ar: 'مستخدم جديد',
        name_en: 'New User',
        phone: '+96512345678',
      }),
    })
    const json = await res.json() as any
    assert.strictEqual(res.status, 201, 'signup should return 201')
    assert.ok(json.ok, 'signup should return ok: true')
    assert.ok(json.data.token, 'signup should return token')
    assert.strictEqual(json.data.user.email, 'new@test.com')
    assert.strictEqual(json.data.user.role, 'customer')
    assert.ok(!json.data.user.password_hash, 'password_hash should not be exposed')
  })

  it('rejects duplicate email with 409', async () => {
    const res = await app.fetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'customer@test.com',
        password: 'password123',
        name_ar: 'مكرر',
        name_en: 'Duplicate',
      }),
    })
    const json = await res.json() as any
    assert.strictEqual(res.status, 409, 'duplicate email should return 409')
    assert.strictEqual(json.ok, false)
    assert.strictEqual(json.error, 'Email already registered')
  })

  it('rejects signup with missing fields (422)', async () => {
    const res = await app.fetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'only@email.com' }),
    })
    assert.strictEqual(res.status, 422)
    const json = await res.json() as any
    assert.strictEqual(json.ok, false)
  })

  it('rejects signup with invalid email format (422)', async () => {
    const res = await app.fetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email', password: 'password123', name_ar: 'Test', name_en: 'Test' }),
    })
    assert.strictEqual(res.status, 422)
  })

  it('rejects signup with short password (422)', async () => {
    const res = await app.fetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'short@pw.com', password: '123', name_ar: 'Test', name_en: 'Test' }),
    })
    assert.strictEqual(res.status, 422)
  })
})

describe('auth — login', () => {
  let app: TestApp

  before(async () => { app = await createFullTestApp() })
  after(() => { app.server.close() })

  it('returns token for correct credentials', async () => {
    const res = await app.fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'customer@test.com', password: 'password123' }),
    })
    const json = await res.json() as any
    assert.strictEqual(res.status, 200)
    assert.ok(json.ok)
    assert.ok(json.data.token)
    assert.strictEqual(json.data.user.email, 'customer@test.com')
    assert.strictEqual(json.data.user.role, 'customer')
  })

  it('returns 401 for wrong password', async () => {
    const res = await app.fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'customer@test.com', password: 'wrongpassword' }),
    })
    const json = await res.json() as any
    assert.strictEqual(res.status, 401)
    assert.strictEqual(json.ok, false)
    assert.strictEqual(json.error, 'Invalid email or password')
  })

  it('returns 401 for non-existent email', async () => {
    const res = await app.fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@test.com', password: 'password123' }),
    })
    assert.strictEqual(res.status, 401)
  })

  it('increments failed_attempts on wrong password', async () => {
    
    await app.fetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'failcount@test.com', password: 'password123', name_ar: 'Test', name_en: 'Test' }),
    })
    for (let i = 0; i < 3; i++) {
      await app.fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'failcount@test.com', password: 'wrong' }),
      })
    }
    const { db } = app
    const user = db.prepare('SELECT failed_attempts FROM users WHERE email = ?').get('failcount@test.com') as { failed_attempts: number }
    assert.strictEqual(user.failed_attempts, 3, 'should have 3 failed attempts')
  })

  it('locks account after 5 failed attempts', async () => {
    await app.fetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'lockout@test.com', password: 'password123', name_ar: 'Test', name_en: 'Test' }),
    })
    for (let i = 0; i < 5; i++) {
      await app.fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'lockout@test.com', password: 'wrong' }),
      })
    }
    const res = await app.fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'lockout@test.com', password: 'password123' }),
    })
    const json = await res.json() as any
    assert.strictEqual(res.status, 429, 'locked account should return 429')
    assert.strictEqual(json.error, 'Account locked. Try again later.')
    const { db } = app
    const user = db.prepare('SELECT locked_until FROM users WHERE email = ?').get('lockout@test.com') as { locked_until: string | null }
    assert.ok(user.locked_until, 'locked_until should be set')
  })
})

describe('auth — /me endpoint', () => {
  let app: TestApp

  before(async () => { app = await createFullTestApp() })
  after(() => { app.server.close() })

  it('returns 401 without auth header', async () => {
    const res = await app.fetch('/api/auth/me')
    assert.strictEqual(res.status, 401)
    const json = await res.json() as any
    assert.strictEqual(json.ok, false)
    assert.strictEqual(json.error, 'Unauthorized')
  })

  it('returns current user with valid token', async () => {
    const { token } = await app.loginAs('customer')
    const res = await app.fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    })
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.strictEqual(json.data.email, 'customer@test.com')
    assert.strictEqual(json.data.role, 'customer')
    assert.ok(!json.data.password_hash, 'password_hash should not be exposed')
  })

  it('returns 401 with expired/malformed token', async () => {
    const res = await app.fetch('/api/auth/me', {
      headers: { Authorization: 'Bearer invalid.token.here' },
    })
    assert.strictEqual(res.status, 401)
  })
})

describe('auth — logout', () => {
  let app: TestApp

  before(async () => { app = await createFullTestApp() })
  after(() => { app.server.close() })

  it('clears session on logout', async () => {
    const { token } = await app.loginAs('customer')
    const res = await app.fetch('/api/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    })
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
  })
})
