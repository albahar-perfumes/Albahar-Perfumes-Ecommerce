import { it } from 'node:test'
import assert from 'node:assert/strict'
import { createFullTestApp } from './helpers.js'

process.env.ARMADA_API_KEY = 'test-key'
process.env.ARMADA_API_SECRET = 'test-secret'
process.env.ARMADA_BRANCH_QURAIN = 'q'.repeat(24)

for (const outcome of ['timeout', 'queued']) {
  it(`does not release stock on a stale failure after a ${outcome} retry`, async () => {
    const original = globalThis.fetch
    const app = await createFullTestApp()
    const admin = await app.loginAs('owner')
    const headers = { Authorization: `Bearer ${admin.token}`, 'Content-Type': 'application/json' }
    const cancel = () => app.fetch('/api/admin/orders/1/status', { method: 'PATCH', headers, body: JSON.stringify({ status: 'cancelled' }) })
    let sequence = 0
    const event = (status: string) => app.fetch('/api/delivery/webhook', {
      method: 'POST', headers: { 'x-armada-webhook-topic': 'order.updated', 'x-armada-webhook-id': `${outcome}-${++sequence}` },
      body: JSON.stringify({ code: 'RETRY-1', status }),
    })
    app.db.exec(`INSERT INTO orders (id, user_id, address_id, total, status, upi_status, delivery_id, delivery_status)
      VALUES (1, 1, 1, 15, 'confirmed', 'paid', 'RETRY-1', 'failed')`)
    const localFetch = globalThis.fetch
    let live = 'failed'
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input))
      if (url.hostname !== 'api.armadadelivery.com') return localFetch(input, init)
      if (url.pathname.endsWith('/retry')) {
        if (outcome === 'timeout') throw new Error('Response lost')
        return Response.json({ status: 'pending' })
      }
      return Response.json({ code: 'RETRY-1', status: live })
    }
    try {
      const retry = await app.fetch('/api/delivery/retry', { method: 'POST', headers, body: JSON.stringify({ order_id: 1 }) })
      assert.equal(retry.status, outcome === 'timeout' ? 502 : 200)
      await event('pending')
      await event('accepted')
      await event('failed')
      assert.equal((await cancel()).status, 409)
      live = 'accepted'
      await event('accepted')
      assert.deepEqual(app.db.prepare('SELECT status, delivery_status FROM orders WHERE id=1').get(), { status: 'confirmed', delivery_status: 'accepted' })
      live = 'failed'
      await event('failed')
      assert.equal((await cancel()).status, 200)
    } finally {
      globalThis.fetch = original
      app.server.close()
    }
  })
}

it('ignores a cancellation response from before the current retry', async () => {
  const original = globalThis.fetch
  const app = await createFullTestApp()
  const admin = await app.loginAs('owner')
  const headers = { Authorization: `Bearer ${admin.token}` }
  const post = (action: string) => app.fetch(`/api/delivery/${action}`, { method: 'POST', headers, body: JSON.stringify({ order_id: 1 }) })
  app.db.exec(`INSERT INTO orders (id, user_id, total, status, upi_status, delivery_id, delivery_status)
    VALUES (1, 1, 15, 'confirmed', 'paid', 'D1', 'pending')`)
  let notify!: () => void
  let release!: () => void
  const started = new Promise<void>(resolve => { notify = resolve })
  const held = new Promise<void>(resolve => { release = resolve })
  const localFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input))
    if (url.hostname !== 'api.armadadelivery.com') return localFetch(input, init)
    if (url.pathname.endsWith('/cancel')) {
      notify()
      await held
      return Response.json({ code: 'D1', status: 'canceled' })
    }
    return Response.json({ code: 'D1', status: url.pathname.endsWith('/retry') ? 'pending' : 'failed' })
  }
  try {
    const old = post('cancel')
    await Promise.race([started, old.then(res => assert.fail(`Cancellation returned early: ${res.status}`))])
    await app.fetch('/api/delivery/webhook', { method: 'POST', headers: { 'x-armada-webhook-id': 'failed-before-cancel', 'x-armada-webhook-topic': 'order.updated' }, body: JSON.stringify({ code: 'D1', status: 'failed' }) })
    const reopen = await app.fetch('/api/admin/orders/1/status', { method: 'PATCH', headers, body: '{"status":"confirmed"}' })
    assert.equal(reopen.status, 200)
    assert.equal((await post('retry')).status, 200)
    release()
    assert.equal((await old).status, 409)
    const cancel = await app.fetch('/api/admin/orders/1/status', { method: 'PATCH', headers, body: JSON.stringify({ status: 'cancelled' }) })
    assert.equal(cancel.status, 409)
  } finally {
    release()
    globalThis.fetch = original
    app.server.close()
  }
})

it('applies the live delivery status and public code together during retry preflight', async () => {
  const original = globalThis.fetch
  const app = await createFullTestApp()
  const admin = await app.loginAs('owner')
  const headers = { Authorization: `Bearer ${admin.token}` }
  app.db.exec(`INSERT INTO orders (id, user_id, total, status, upi_status, delivery_id, delivery_status)
    VALUES (1, 1, 15, 'confirmed', 'paid', 'abcdefabcdefabcdefabcdef', 'failed')`)
  const localFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    if (new URL(String(input)).hostname !== 'api.armadadelivery.com') return localFetch(input, init)
    return Response.json({ id: 'abcdefabcdefabcdefabcdef', code: 'PUBLIC', status: 'completed' })
  }
  try {
    const res = await app.fetch('/api/delivery/retry', { method: 'POST', headers, body: JSON.stringify({ order_id: 1 }) })
    assert.equal(res.status, 409)
    assert.deepEqual(app.db.prepare('SELECT status, delivery_id, delivery_status FROM orders WHERE id=1').get(), {
      status: 'delivered', delivery_id: 'PUBLIC', delivery_status: 'completed',
    })
  } finally {
    globalThis.fetch = original
    app.server.close()
  }
})

it('cancels a legacy booking only after verifying its public code', async () => {
  const original = globalThis.fetch
  const app = await createFullTestApp()
  const admin = await app.loginAs('owner')
  const cancel = () => app.fetch('/api/delivery/cancel', {
    method: 'POST', headers: { Authorization: `Bearer ${admin.token}` }, body: JSON.stringify({ order_id: 1 }),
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
  const post = (path: string) => app.fetch(`/api/delivery/${path}`, { method: 'POST', headers, body: JSON.stringify({ order_id: 1 }) })
  const cancel = () => app.fetch('/api/admin/orders/1/status', { method: 'PATCH', headers, body: JSON.stringify({ status: 'cancelled' }) })
  app.db.exec(`UPDATE users SET phone = '+96550000000' WHERE id = 1;
    INSERT INTO orders (id, user_id, address_id, total, status, upi_status) VALUES (1, 1, 1, 15, 'confirmed', 'paid');`)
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
    if (url.pathname.endsWith('/cancel')) return Response.json({ status: 'canceled' })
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
    assert.equal((await cancel()).status, 409)
    assert.equal((await post('cancel')).status, 200)
    assert.equal((await cancel()).status, 200)
    assert.deepEqual(calls, ['/v2/deliveries', '/v2/deliveries/MOCK-1/cancel'])
  } finally {
    release()
    globalThis.fetch = original
    app.server.close()
  }
})
