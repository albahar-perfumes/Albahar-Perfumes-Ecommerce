import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { createFullTestApp, type TestApp } from '../helpers.js'
import { PERMISSIONS } from '../../../lib/permissions.js'

describe('auth', () => {
  let app: TestApp

  before(async () => { app = await createFullTestApp() })
  after(() => { app.server.close() })

  const post = (path: string, body: Record<string, unknown>) =>
    app.fetch(path, { method: 'POST', body: JSON.stringify(body) })

  it('reports current permissions for each account, including changes since sign-in', async () => {
    const me = async (token: string) => {
      const res = await app.fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } })
      assert.equal(res.status, 200)
      return (await res.json() as { data: { permissions: string[] } }).data.permissions
    }
    assert.deepStrictEqual(await me((await app.loginAs('owner')).token), PERMISSIONS)
    assert.deepStrictEqual(await me((await app.loginAs('customer')).token), [])
    const staff = await app.loginAs('staff', ['manage_reviews'])
    assert.deepStrictEqual(await me(staff.token), ['manage_reviews'])
    app.db.prepare('DELETE FROM staff_permissions WHERE user_id = ?').run(staff.userId)
    assert.deepStrictEqual(await me(staff.token), [])
  })

  it('signs up a customer without exposing the password hash', async () => {
    const res = await post('/api/auth/signup', { email: 'new@test.com', password: 'password123', name_ar: 'مستخدم جديد', name_en: 'New User', phone: '+96512345678' })
    assert.strictEqual(res.status, 201)
    const json = await res.json() as any
    assert.ok(json.data.token)
    assert.strictEqual(json.data.user.role, 'customer')
    assert.ok(!json.data.user.password_hash, 'password_hash should not be exposed')
  })

  it('answers a wrong password with the generic credentials error', async () => {
    const res = await post('/api/auth/login', { email: 'customer@test.com', password: 'wrongpassword' })
    assert.strictEqual(res.status, 401)
    assert.strictEqual((await res.json() as any).error, 'Invalid email or password')
  })

  it('locks the account after 5 failed attempts, even for the right password', async () => {
    await post('/api/auth/signup', { email: 'lockout@test.com', password: 'password123', name_ar: 'Test', name_en: 'Test' })
    for (let i = 0; i < 5; i++) {
      await post('/api/auth/login', { email: 'lockout@test.com', password: 'wrong' })
    }
    const res = await post('/api/auth/login', { email: 'lockout@test.com', password: 'password123' })
    assert.strictEqual(res.status, 429)
    assert.strictEqual((await res.json() as any).error, 'Account locked. Try again later.')
  })
})
