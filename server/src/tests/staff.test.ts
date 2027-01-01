import { after, before, it } from 'node:test'
import assert from 'node:assert/strict'
import bcrypt from 'bcrypt'
import { initializeDb } from '../../db/index.js'
import { seedDatabase } from '../../db/seed.js'
import { createFullTestApp, type TestApp } from './helpers.js'

let app: TestApp
let owner: Awaited<ReturnType<TestApp['loginAs']>>
before(async () => {
  app = await createFullTestApp()
  owner = await app.loginAs('owner')
})
after(() => { app.server.close(); app.db.close() })

const member = { name: 'Sam', phone: '+96555551234', email: 'sam@test.com', password: 'test-password', permissions: ['view_orders'] }
const request = (token: string, path: string, method = 'GET', body?: object) =>
  app.fetch(`/api/${path}`, { method, headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) })
const login = (email: string) => request('', 'auth/login', 'POST', { email, password: member.password })

it('lets a manager create a staff login with selected permissions and review the staff list', async () => {
  const manager = await app.loginAs('staff', ['manage_staff', 'view_orders'])
  const response = await request(manager.token, 'admin/staff', 'POST', member)
  assert.equal(response.status, 201)
  const { data: { user, token } } = await (await login(member.email)).json() as { data: { user: { id: number; role: string; permissions: string[] }; token: string } }
  assert.equal(user.role, 'staff')
  assert.deepEqual(user.permissions, ['view_orders'])
  assert.equal((await request(token, 'admin/staff')).status, 403)
  const { data } = await (await request(owner.token, 'admin/staff')).json() as { data: { id: number; role: string }[] }
  assert.deepEqual(data.map(row => row.role), ['staff', 'staff'])
  assert.deepEqual(data.find(row => row.id === user.id), {
    id: user.id, name: member.name, phone: member.phone, email: member.email, permissions: ['view_orders'], disabled: false, role: 'staff',
  })
  assert.equal((await request(owner.token, 'admin/staff', 'POST', member)).status, 409)
})

it('restricts grants on creation and edit, including changes to a more privileged account', async () => {
  const manager = await app.loginAs('staff', ['manage_staff'])
  const editor = await app.loginAs('staff', ['manage_reviews'])
  const email = 'new@test.com'
  assert.equal((await request(manager.token, 'admin/staff', 'POST', { ...member, email })).status, 403)
  assert.equal((await login(email)).status, 401)
  const edit = (id: number, body: object) => request(manager.token, `admin/staff/${id}`, 'PATCH', body)
  assert.equal((await edit(manager.userId, { permissions: ['manage_staff', 'view_orders'] })).status, 403)
  assert.equal((await edit(editor.userId, { email })).status, 403)
  assert.equal((await edit(editor.userId, { name: 'Dana' })).status, 200)
  assert.equal((await edit(editor.userId, { permissions: [] })).status, 403)
  assert.equal((await request(editor.token, 'auth/me', 'PUT', { phone: '55551000' })).status, 200)
  assert.equal((await request(editor.token, 'admin/reviews')).status, 200)
  for (const change of [{ disabled: true }, { permissions: [] }, { role: 'staff' }, { password: member.password }]) {
    assert.equal((await edit(owner.userId, change)).status, 403)
  }
  assert.equal((await request(owner.token, `admin/staff/${owner.userId}`, 'PATCH', { disabled: true })).status, 403)
  assert.equal((await request(owner.token, 'admin/staff', 'POST', { ...member, email, role: 'owner' })).status, 422)
  assert.equal((await edit(manager.userId, { permissions: ['unknown'] })).status, 422)
})

it('ends every session on permission change and disable, and requires fresh login after reactivation', async () => {
  const email = 'orders@test.com'
  const created = await request(owner.token, 'admin/staff', 'POST', { ...member, email })
  const { data: { id } } = await created.json() as { data: { id: number } }
  const edit = (body: object) => request(owner.token, `admin/staff/${id}`, 'PATCH', body)
  const session = async () => {
    const response = await login(email)
    assert.equal(response.status, 200)
    const { data: { token } } = await response.json() as { data: { token: string } }
    return (path = 'auth/me') => request(token, path)
  }
  const first = await session()
  const second = await session()
  assert.equal((await edit({ name: 'Aisha', permissions: ['view_orders'] })).status, 200)
  assert.equal((await first('admin/orders')).status, 200)
  assert.equal((await edit({ permissions: ['manage_reviews'] })).status, 200)
  assert.equal((await first()).status, 401)
  assert.equal((await second()).status, 401)
  const fresh = await session()
  assert.equal((await fresh('admin/orders')).status, 403)
  assert.equal((await fresh('admin/reviews')).status, 200)
  assert.equal((await edit({ disabled: true })).status, 200)
  assert.equal((await fresh()).status, 401)
  assert.equal((await login(email)).status, 401)
  assert.equal((await edit({ disabled: false })).status, 200)
  assert.equal((await fresh()).status, 401)
  const reactivated = await session()
  const profile = await (await reactivated()).json() as { data: { name_en: string } }
  assert.equal(profile.data.name_en, 'Aisha')
})

it('keeps owner details and credentials out of account editing and recovery', async () => {
  assert.equal((await request(owner.token, 'auth/me', 'PUT', { name_en: 'Replacement' })).status, 403)
  app.db.prepare(`INSERT INTO password_reset_tokens (user_id, token, expires_at) VALUES (?, 'old-link', datetime('now', '+1 hour'))`).run(owner.userId)
  const result = await request('', 'auth/reset-password', 'POST', { token: 'old-link', password: member.password })
  assert.equal(result.status, 400)
  assert.equal((await request(owner.token, 'auth/me')).status, 200)
})

it('lets only the owner change their password, keeps the current session and ends the others', async t => {
  const first = 'password123'
  const password = 'a-new-owner-password'
  const change = (token: string, current_password: string, next = password) => request(token, 'auth/password', 'PUT', { current_password, password: next })
  const signIn = (password: string) => request('', 'auth/login', 'POST', { email: 'owner@test.com', password })
  const manager = await app.loginAs('staff', ['manage_staff'])
  const customer = await app.loginAs('customer')
  const phone = await app.loginAs('owner')
  assert.equal((await change('', first)).status, 401)
  assert.equal((await change(manager.token, first)).status, 403)
  assert.equal((await change(customer.token, first)).status, 403)
  assert.equal((await change(owner.token, first, 'short')).status, 422)
  assert.equal((await change(owner.token, first, first)).status, 422)
  assert.equal((await change(owner.token, first, 'م'.repeat(37))).status, 422)
  assert.equal((await change(owner.token, 'wrong-password')).status, 400)
  assert.equal((await request(phone.token, 'auth/me')).status, 200)

  const response = await change(owner.token, first)
  assert.equal(response.status, 200)
  const { data: { token } } = await response.json() as { data: { token: string } }
  assert.ok(response.headers.get('set-cookie')?.startsWith(`token=${token};`))
  assert.equal((await request(phone.token, 'auth/me')).status, 401)
  assert.equal((await change(owner.token, password, 'another-password')).status, 401)
  owner = { ...owner, token }
  assert.equal((await request(token, 'admin/staff')).status, 200)

  const original = process.env
  process.env = { ...original, ADMIN_EMAIL: 'owner@test.com', ADMIN_PASSWORD: first }
  t.after(() => { process.env = original })
  initializeDb()
  seedDatabase()
  assert.equal((await signIn(first)).status, 401)
  assert.equal((await signIn(password)).status, 200)
  assert.deepEqual(app.db.prepare("SELECT admin_id, target_id, details FROM admin_audit WHERE action='owner_change_password'").all(),
    [{ admin_id: owner.userId, target_id: owner.userId, details: null }])

  for (let i = 0; i < 3; i++) assert.equal((await change(token, 'wrong-password', 'another-password')).status, 400)
  for (let i = 0; i < 2; i++) assert.equal((await signIn('wrong-password')).status, 401)
  assert.equal((await change(token, password, 'another-password')).status, 429)
  app.db.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?').run(owner.userId)
})

it('replaces a staff password, ends existing sessions and audits the change without the password', async () => {
  const email = 'replacement@test.com'
  const password = 'replacement-password'
  const manager = await app.loginAs('staff', ['manage_staff'])
  await request(owner.token, 'admin/staff', 'POST', { ...member, email })
  const { data: { user, token } } = await (await login(email)).json() as { data: { user: { id: number }; token: string } }
  const change = (actor: string) => request(actor, `admin/staff/${user.id}`, 'PATCH', { password })
  assert.equal((await change(manager.token)).status, 403)
  assert.equal((await change(owner.token)).status, 200)
  assert.equal((await request(token, 'auth/me')).status, 401)
  assert.equal((await login(email)).status, 401)
  assert.equal((await request('', 'auth/login', 'POST', { email, password })).status, 200)
  const audit = app.db.prepare("SELECT details FROM admin_audit WHERE target_id=? AND action='staff_update'").pluck().get(user.id)
  assert.deepEqual(JSON.parse(String(audit)), { passwordChanged: true })
})

it('uses one length rule for every new password and still accepts older passwords at login', async () => {
  const user = await app.loginAs('staff')
  const staff = await app.loginAs('staff', ['view_orders'])
  let count = 0
  const reset = (password: string) => {
    const token = `length-${++count}`
    app.db.prepare("INSERT INTO password_reset_tokens (user_id, token, expires_at) VALUES (?, ?, datetime('now', '+1 hour'))").run(user.userId, token)
    return request('', 'auth/reset-password', 'POST', { token, password })
  }
  const forms = {
    signup: (password: string) => request('', 'auth/signup', 'POST', { email: `length-${++count}@test.com`, password, name_ar: 'سام', name_en: 'Sam' }),
    reset,
    'new staff': (password: string) => request(owner.token, 'admin/staff', 'POST', { ...member, email: `length-${++count}@test.com`, password }),
    'staff edit': (password: string) => request(owner.token, `admin/staff/${staff.userId}`, 'PATCH', { password }),
  }
  for (const [name, send] of Object.entries(forms)) {
    for (const password of ['abcdefg', 'abcdef😀', 'a'.repeat(73), 'م'.repeat(37)]) {
      const { status } = await send(password)
      assert.ok(status === 422 || (status === 400 && name === 'reset'), `${name} answered ${status} for ${password}`)
    }
    for (const password of ['abcdefg😀', 'a'.repeat(72), 'م'.repeat(36)]) assert.ok((await send(password)).ok, `${name} refused ${password}`)
  }
  // Password reset once accepted any length.
  const { email } = app.db.prepare('SELECT email FROM users WHERE id = ?').get(user.userId) as { email: string }
  for (const password of ['abcdef😀', 'م'.repeat(100), 'a'.repeat(200)]) {
    app.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(password, 4), user.userId)
    assert.equal((await request('', 'auth/login', 'POST', { email, password })).status, 200)
  }
})

it('answers only five wrong passwords when many arrive together', async () => {
  const { userId } = await app.loginAs('staff')
  const email = app.db.prepare('SELECT email FROM users WHERE id = ?').pluck().get(userId)
  const responses = await Promise.all(Array.from({ length: 12 }, (_, i) => request('', 'auth/login', 'POST', { email, password: `wrong-${i}` })))
  assert.deepEqual(responses.map(r => r.status).sort(), [...Array(5).fill(401), ...Array(7).fill(429)])
})

it('accepts passwords that were saved with bcryptjs', async () => {
  const user = await app.loginAs('staff')
  const { email } = app.db.prepare('SELECT email FROM users WHERE id = ?').get(user.userId) as { email: string }
  const signIn = async (password: string) => (await request('', 'auth/login', 'POST', { email, password })).status
  for (const hash of ['$2a$04$BgYRDJXqPPqjnRyOaIVONeh2EpmMzbhwxXQlgon/.21dqmY1QiArO', '$2b$04$xBPi/abWHUHVrTLqUEtr/O23s2fAr33H/iogxS4xBuaT1Oq/b0pqq']) {
    app.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.userId)
    assert.equal(await signIn('كلمة السر 😀'), 200)
    assert.equal(await signIn('كلمة السر 😁'), 401)
  }
})

it('lets a reset link change the password once when two requests arrive together', async () => {
  const { userId } = await app.loginAs('staff')
  app.db.prepare("INSERT INTO password_reset_tokens (user_id, token, expires_at) VALUES (?, 'one-use', datetime('now', '+1 hour'))").run(userId)
  const responses = await Promise.all(['first-password', 'second-password'].map(password => request('', 'auth/reset-password', 'POST', { token: 'one-use', password })))
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 400])
})

it('records who changed access and which grants changed without recording the password', async () => {
  const manager = await app.loginAs('staff', ['manage_staff', 'view_orders'])
  const created = await request(manager.token, 'admin/staff', 'POST', { ...member, email: 'audit@test.com' })
  const { data: { id } } = await created.json() as { data: { id: number } }
  assert.equal((await request(owner.token, `admin/staff/${id}`, 'PATCH', { permissions: [], disabled: true })).status, 200)
  const events = app.db.prepare(`SELECT admin_id, action, details FROM admin_audit WHERE target_type = 'staff' AND target_id = ? ORDER BY id`)
    .all(id) as { admin_id: number; action: string; details: string }[]
  assert.deepEqual(events.map(e => [e.admin_id, e.action]), [[manager.userId, 'staff_create'], [owner.userId, 'staff_update']])
  assert.deepEqual(JSON.parse(events[0].details).permissions, ['view_orders'])
  assert.deepEqual(JSON.parse(events[1].details), { previousPermissions: ['view_orders'], permissions: [], disabled: true })
  assert.ok(!JSON.stringify(events).includes(member.password))
})
