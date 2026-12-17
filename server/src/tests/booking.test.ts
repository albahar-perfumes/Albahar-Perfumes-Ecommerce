import { it } from 'node:test'
import assert from 'node:assert/strict'
import { createFullTestApp } from './helpers.js'

process.env.ARMADA_API_KEY = 'test-key'
process.env.ARMADA_API_SECRET = 'test-secret'
process.env.ARMADA_BRANCH_QURAIN = 'q'.repeat(24)

it('cancels a legacy booking only after verifying its public code', async () => {
  const original = globalThis.fetch
  const app = await createFullTestApp()
  const admin = await app.loginAs('owner')
  const cancel = () => app.fetch('/api/admin/orders/1/status', {
    method: 'PATCH', headers: { Authorization: `Bearer ${admin.token}` }, body: JSON.stringify({ status: 'cancelled' }),
  })
  const legacy = '0123456789abcdef01234567'
  app.db.prepare(`INSERT INTO orders (id, user_id, total, status, upi_status, delivery_id, delivery_status)
    VALUES (1, 1, 15, 'packed', 'paid', ?, 'accepted')`).run(legacy)
  const localFetch = globalThis.fetch
  const cancellations: string[] = []
  let id = 'unrelated'
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input))
    if (url.hostname !== 'api.armadadelivery.com') return localFetch(input, init)
    if (url.pathname.endsWith('/cancel')) {
      cancellations.push(url.pathname)
      return Response.json({ code: 'PUBLIC', status: 'canceled' })
    }
    return Response.json({ id, code: 'PUBLIC', status: 'accepted' })
  }
  try {
    assert.equal((await cancel()).status, 409)
    id = legacy
    assert.equal((await cancel()).status, 200)
    assert.deepEqual(cancellations, ['/v2/deliveries/PUBLIC/cancel'])
    assert.deepEqual(app.db.prepare('SELECT delivery_id, delivery_status FROM orders WHERE id=1').get(), {
      delivery_id: 'PUBLIC', delivery_status: 'canceled',
    })
  } finally {
    globalThis.fetch = original
    app.server.close()
  }
})

it('does not restock a failed delivery that already left the branch', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close() })
  const staff = await app.loginAs('staff', ['cancel_orders'])
  app.db.exec(`INSERT INTO orders (id,user_id,total,status,delivery_id,delivery_status) VALUES (1,1,15,'packed','D1','accepted');
    INSERT INTO order_items (order_id,product_id,quantity,unit_price) VALUES (1,3,1,15)`)
  for (const status of ['en_route', 'failed']) {
    app.armada.deliveries.set('D1', { code: 'D1', status })
    await app.fetch('/api/delivery/webhook', { method: 'POST', headers: { 'x-armada-webhook-topic': 'order.updated', 'x-armada-webhook-id': `failed-${status}` }, body: JSON.stringify({ code: 'D1', status }) })
    await new Promise<void>(resolve => setImmediate(resolve))
  }
  const result = await app.fetch('/api/admin/orders/1/status', { method: 'PATCH', headers: { Authorization: `Bearer ${staff.token}` }, body: '{"status":"cancelled"}' })
  assert.equal(result.status, 200)
  const product = await (await app.fetch('/api/products/3')).json() as { data: { in_stock: boolean } }
  assert.equal(product.data.in_stock, false)
})

it('keeps verified completion when acceptance arrives during the provider lookup', async () => {
  const original = globalThis.fetch
  const app = await createFullTestApp()
  app.db.exec(`INSERT INTO orders (id, user_id, total, status, upi_status, delivery_id, delivery_status, delivery_retry_attempt)
    VALUES (1, 1, 15, 'confirmed', 'paid', 'D1', 'retry_queued', 1)`)
  const localFetch = globalThis.fetch
  const event = (status: string) => app.fetch('/api/delivery/webhook', {
    method: 'POST', headers: { 'x-armada-webhook-id': `overlap-${status}`, 'x-armada-webhook-topic': 'order.updated' },
    body: JSON.stringify({ code: 'D1', status }),
  })
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  let reads = 0
  globalThis.fetch = async (input, init) => {
    if (new URL(String(input)).hostname !== 'api.armadadelivery.com') return localFetch(input, init)
    if (++reads === 1) {
      await held
      return Response.json({ code: 'D1', status: 'completed' })
    }
    return Response.json({ code: 'D1', status: 'accepted' })
  }
  try {
    await event('completed')
    await event('accepted')
    const state = () => app.db.prepare('SELECT status, delivery_status FROM orders WHERE id=1').get()
    assert.deepEqual(state(), { status: 'confirmed', delivery_status: 'accepted' })
    release()
    await new Promise<void>(resolve => setImmediate(resolve))
    assert.deepEqual(state(), { status: 'delivered', delivery_status: 'completed' })
  } finally {
    release()
    globalThis.fetch = original
    app.server.close()
  }
})

it('serializes staff dispatch and blocks cancellation until the courier is resolved', async () => {
  const original = globalThis.fetch
  const app = await createFullTestApp()
  const admin = await app.loginAs('owner')
  const headers = { Authorization: `Bearer ${admin.token}`, 'Content-Type': 'application/json' }
  const post = (path: string) => app.fetch(`/api/delivery/${path}`, { method: 'POST', headers, body: JSON.stringify({ order_id: 1, branch_key: 'qurain' }) })
  const cancel = () => app.fetch('/api/admin/orders/1/status', { method: 'PATCH', headers, body: JSON.stringify({ status: 'cancelled' }) })
  app.db.exec(`UPDATE users SET phone = '+96550000000' WHERE id = 1;
    INSERT INTO orders (id, user_id, address_id, total, status, upi_status, payment_status) VALUES (1, 1, 1, 15, 'confirmed', 'paid', 'paid');
    INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES (1, 3, 1, 15)`)
  const read = async () => (await (await app.fetch('/api/admin/orders/1', { headers })).json() as {
    data: { status: string; delivery_status: string; history: { new_value: string; staff_id: number }[] }
  }).data
  const inStock = async () => (await (await app.fetch('/api/products/3')).json() as { data: { in_stock: boolean } }).data.in_stock
  const localFetch = globalThis.fetch
  let notify!: () => void
  let release!: () => void
  const started = new Promise<void>(resolve => { notify = resolve })
  const held = new Promise<void>(resolve => { release = resolve })
  const calls: string[] = []
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input))
    if (url.hostname !== 'api.armadadelivery.com') return localFetch(input, init)
    calls.push(url.pathname)
    if (url.pathname.endsWith('/cancel')) {
      if (calls.length === 2) return Response.json('Driver already collecting', { status: 409 })
      if (calls.length === 3) return Response.json({ id: 'unrelated', status: 'canceled' })
      return Response.json({ code: 'MOCK-1', status: 'canceled' })
    }
    notify()
    if (calls.length === 1) await held
    return Response.json({ status: 'pending', code: 'MOCK-1' })
  }
  try {
    const first = post('dispatch')
    await Promise.race([started, first.then(res => assert.fail(`Booking returned early: ${res.status}`))])
    assert.equal((await post('dispatch')).status, 409)
    assert.equal((await cancel()).status, 409)
    release()
    assert.equal((await first).status, 200)
    const packed = await read()
    const refused = await cancel()
    assert.equal(refused.status, 502)
    assert.match(await refused.text(), /Driver already collecting/)
    assert.equal((await cancel()).status, 502)
    assert.deepEqual(await read(), packed)
    assert.equal(await inStock(), false)
    assert.equal((await cancel()).status, 200)
    const order = await read()
    assert.equal(order.status, 'cancelled')
    assert.equal(order.delivery_status, 'canceled')
    assert.deepEqual(order.history.map(event => [event.new_value, event.staff_id]), [['cancelled', admin.userId], ['packed', admin.userId]])
    assert.equal(await inStock(), true)
    assert.equal((await cancel()).ok, false)
    assert.deepEqual(calls, ['/v2/deliveries', ...Array(3).fill('/v2/deliveries/MOCK-1/cancel')])
  } finally {
    release()
    globalThis.fetch = original
    app.server.close()
  }
})
