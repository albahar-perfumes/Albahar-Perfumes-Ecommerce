import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { createHmac } from 'node:crypto'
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

  const as = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } })
  const saveProfile = async (init: { headers: Record<string, string> }) =>
    (await app.fetch('/api/auth/me', { ...init, method: 'PUT', body: JSON.stringify({ name_en: 'Saved' }) })).status

  it('ends only the login that logged out, for profile saves and orders', async () => {
    // Both logins can fall in the same second.
    const phone = (await app.loginAs('customer')).token, laptop = (await app.loginAs('customer')).token
    const order = async (token: string) => {
      const res = await app.fetch('/api/checkout', { ...as(token), method: 'POST',
        body: JSON.stringify({ items: [{ product_id: 2, quantity: 1 }], address_id: 1, phone: '+96555512345' }) })
      return res.status
    }
    const orders = () => app.db.prepare('SELECT COUNT(*) FROM orders').pluck().get()
    assert.equal(await saveProfile(as(phone)), 200)
    // The request names its login, so a newer login's cookie does not matter.
    const res = await app.fetch('/api/auth/logout', { method: 'POST', headers: { ...as(phone).headers, Cookie: `token=${laptop}` } })
    assert.equal(res.status, 200)
    assert.match(res.headers.get('set-cookie') ?? '', /^token=;/)
    assert.equal(await saveProfile(as(phone)), 401)
    assert.equal(await saveProfile({ headers: { Cookie: `token=${phone}` } }), 401)
    assert.equal(await order(phone), 401)
    const guest = (headers: Record<string, string> = {}) => app.fetch('/api/checkout', { method: 'POST', headers, body: JSON.stringify({
      items: [{ product_id: 2, quantity: 1 }], guest_email: 'guest@test.com', phone: '+96555512345', address: { street: '1', area: 'Salmiya' } }) })
    assert.equal((await guest({ Cookie: `token=${phone}` })).status, 401)
    assert.equal(orders(), 0)
    assert.equal(await saveProfile(as(laptop)), 200)
    assert.equal(await order(laptop), 200)
    assert.equal((await guest()).status, 200)
    assert.equal(orders(), 2)
  })

  it('keeps a login from before logins had their own identity until it logs out', async () => {
    const now = Math.floor(Date.now() / 1000)
    const payload = Buffer.from(JSON.stringify({ id: 1, email: 'customer@test.com', role: 'customer', v: 1, iat: now - 60, exp: now + 3600 })).toString('base64url')
    const old = `${payload}.${createHmac('sha256', process.env.TOKEN_SECRET!).update(payload).digest('base64url')}`
    assert.equal(await saveProfile(as(old)), 200)
    // A tab opened before the update sends only the cookie.
    await app.fetch('/api/auth/logout', { method: 'POST', headers: { Cookie: `token=${old}` } })
    assert.equal(await saveProfile(as(old)), 401)
  })

  it('normalizes the customer phone at signup and keeps it through a name edit', async () => {
    const res = await post('/api/auth/signup', { email: 'new@test.com', password: 'password123', name_ar: 'مستخدم جديد', name_en: 'New User', phone: '+965 1234-5678' })
    assert.strictEqual(res.status, 201)
    const json = await res.json() as any
    assert.ok(json.data.token)
    assert.strictEqual(json.data.user.role, 'customer')
    assert.ok(!json.data.user.password_hash, 'password_hash should not be exposed')

    // The profile form sends all fields using the user returned at signup.
    const { user, token } = json.data
    const saved = await app.fetch('/api/auth/me', {
      ...as(token), method: 'PUT',
      body: JSON.stringify({ name_ar: user.name_ar, name_en: 'Updated User', phone: user.phone || '' }),
    })
    assert.strictEqual(saved.status, 200)
    const profile = (await saved.json() as { data: { name_en: string; phone: string | null } }).data
    assert.strictEqual(profile.name_en, 'Updated User')
    assert.strictEqual(profile.phone, '+96512345678')
    assert.strictEqual(user.phone, '+96512345678')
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
