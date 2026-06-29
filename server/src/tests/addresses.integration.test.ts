import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { createFullTestApp, type TestApp } from './helpers.js'

describe('addresses — CRUD', () => {
  let app: TestApp
  let token: string

  before(async () => {
    app = await createFullTestApp()
    token = (await app.loginAs('customer')).token
  })
  after(() => { app.server.close() })

  it('returns 401 without auth', async () => {
    const res = await app.fetch('/api/addresses')
    assert.strictEqual(res.status, 401)
  })

  it('lists addresses for authenticated user', async () => {
    const res = await app.fetch('/api/addresses', {
      headers: { 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.ok(Array.isArray(json.data))
    assert.ok(json.data.length >= 1, 'should have at least the seeded address')
  })

  it('creates a new address', async () => {
    const res = await app.fetch('/api/addresses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ label: 'Work', street: 'Work Street', city: 'Kuwait City', area: 'Salmiya', block: '1' })
    })
    assert.strictEqual(res.status, 201)
    const json = await res.json() as any
    assert.strictEqual(json.data.street, 'Work Street')
    assert.strictEqual(json.data.city, 'Kuwait City')
    assert.strictEqual(json.data.block, '1')
  })

  it('rejects address without street', async () => {
    const res = await app.fetch('/api/addresses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ city: 'Kuwait City' })
    })
    assert.strictEqual(res.status, 400)
  })

  it('rejects address without city', async () => {
    const res = await app.fetch('/api/addresses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ street: 'Test Street' })
    })
    assert.strictEqual(res.status, 400)
  })

  it('updates an address', async () => {
    const createRes = await app.fetch('/api/addresses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ label: 'Temp', street: 'Temp Street', city: 'Kuwait City', area: 'Salmiya', block: '1' })
    })
    const created = await createRes.json() as any
    const res = await app.fetch(`/api/addresses/${created.data.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ street: 'Updated Street' })
    })
    assert.strictEqual(res.status, 200)
    const json = await res.json() as any
    assert.ok(json.ok)
    assert.strictEqual(json.data.street, 'Updated Street')
  })

  it('returns 404 updating non-existent address', async () => {
    const res = await app.fetch('/api/addresses/99999', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ street: 'Nope' })
    })
    assert.strictEqual(res.status, 404)
  })

  it('deletes an address', async () => {
    const createRes = await app.fetch('/api/addresses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ label: 'DeleteMe', street: 'Delete St', city: 'Kuwait City', area: 'Salmiya', block: '1' })
    })
    const created = await createRes.json() as any
    const delRes = await app.fetch(`/api/addresses/${created.data.id}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(delRes.status, 200)
  })

  it('returns 404 deleting non-existent address', async () => {
    const res = await app.fetch('/api/addresses/99999', {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token}` }
    })
    assert.strictEqual(res.status, 404)
  })

  it('prevents updating another user\'s address', async () => {
    const otherToken = (await app.loginAs('admin')).token
    const res = await app.fetch('/api/addresses/1', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${otherToken}` },
      body: JSON.stringify({ street: 'Hacked' })
    })
    assert.strictEqual(res.status, 404)
  })

  it('prevents deleting another user\'s address', async () => {
    const otherToken = (await app.loginAs('admin')).token
    const res = await app.fetch('/api/addresses/1', {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${otherToken}` }
    })
    assert.strictEqual(res.status, 404)
  })

  it('sets address as default', async () => {
    const res = await app.fetch('/api/addresses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ label: 'Default', street: 'Default St', city: 'Kuwait City', area: 'Salmiya', block: '1', is_default: true })
    })
    assert.strictEqual(res.status, 201)
    const json = await res.json() as any
    assert.strictEqual(json.data.is_default, 1)
  })
})
