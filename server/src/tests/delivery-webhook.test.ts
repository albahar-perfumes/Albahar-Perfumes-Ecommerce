import { after, before, beforeEach, it } from 'node:test'
import assert from 'node:assert/strict'
import { createFullTestApp, type TestApp } from './helpers.js'

let app: TestApp
let sequence = 0
before(async () => {
  process.env.KAPSO_API_KEY = 'test-only'
  process.env.KAPSO_PHONE_NUMBER_ID = 'fixture'
  process.env.WHATSAPP_NOTIFY_NUMBER = '96500000000'
  app = await createFullTestApp()
})
after(() => app.server.close())
beforeEach(() => {
  delete process.env.ARMADA_WEBHOOK_SECRET
  app.armada.deliveries.clear()
  app.armada.reads.length = app.armada.alerts.length = 0
  app.armada.unavailable = false
  app.armada.hold = undefined
  app.db.exec(`DELETE FROM orders;
    INSERT INTO orders (id,user_id,total,status,upi_status,delivery_id,delivery_status) VALUES
    (18,1,12,'packed','paid','D18','pending'),(19,1,12,'confirmed','paid',NULL,NULL)`)
})

async function post(body: Record<string, unknown>, topic = 'order.updated', id = `wh_${++sequence}`, secret = '') {
  const res = await app.fetch('/api/delivery/webhook', {
    method: 'POST', headers: { 'x-armada-webhook-topic': topic, 'x-armada-webhook-id': id, 'x-armada-webhook-secret': secret },
    body: JSON.stringify(body),
  })
  await new Promise<void>(resolve => setImmediate(resolve))
  return res.status
}

function order(id = 18) {
  return app.db.prepare('SELECT status, delivery_id, delivery_status, delivery_tracking_url FROM orders WHERE id = ?').get(id)
}

async function detail() {
  const { token } = await app.loginAs('owner')
  const res = await app.fetch('/api/admin/orders/18', { headers: { Authorization: `Bearer ${token}` } })
  return (await res.json() as { data: { status: string; delivery_status: string; history: { new_value: string; actor: string; note: string }[] } }).data
}

async function update(status: string) {
  app.armada.deliveries.set('D18', { code: 'D18', status })
  await post({ code: 'D18', status })
}

it('keeps courier progress separate, preserves unknown labels and records failure once', async () => {
  for (const s of ['dispatched', 'accepted', 'waiting_pack', 'backup_driver']) {
    await update(s)
    const data = await detail()
    assert.equal(data.delivery_status, s)
    assert.equal(data.status, 'packed')
    assert.deepEqual(data.history, [])
  }
  await update('accepted')
  assert.equal((await detail()).delivery_status, 'backup_driver')
  await update('en_route')
  await update('waiting_pack')
  const dispatchedAlerts = app.armada.alerts.length
  await update('backup_driver')
  await update('en_route')
  assert.equal(app.armada.alerts.length, dispatchedAlerts)
  assert.equal((await detail()).delivery_status, 'backup_driver')
  assert.equal((await detail()).status, 'dispatched')
  await update('failed')
  const failed = await detail()
  assert.equal(failed.status, 'delivery_failed')
  assert.deepEqual(failed.history.map(h => h.new_value), ['delivery_failed', 'dispatched'])
  const count = app.armada.alerts.length
  await update('failed')
  await update('completed')
  assert.deepEqual(await detail(), failed)
  assert.equal(app.armada.alerts.length, count)
})

it('does not replay an older cancellation after a concurrent dispatch', async () => {
  let release!: () => void
  app.armada.hold = new Promise<void>(resolve => { release = resolve })
  await update('canceled')
  app.armada.hold = undefined
  await update('en_route')
  release()
  await new Promise<void>(resolve => setImmediate(resolve))
  assert.equal((await detail()).status, 'dispatched')
})

it('records one explanation when Armada cancels and returns the order to confirmed', async () => {
  await update('canceled')
  await update('canceled')
  const data = await detail()
  assert.equal(data.status, 'confirmed')
  assert.equal(data.history[0].actor, 'armada')
  assert.equal(data.history[0].note, 'courier_cancelled')
  assert.equal(data.history.filter(event => event.note === 'courier_cancelled').length, 1)
})

it('acknowledges before the signed read finishes, then applies only verified tracking and status', { timeout: 6000 }, async () => {
  let release!: () => void
  app.armada.hold = new Promise<void>(resolve => { release = resolve })
  app.armada.deliveries.set('D18', { code: 'D18', status: 'accepted', logistics: { tracking_url: 'https://track.example/D18' } })
  const original = order()
  try {
    assert.equal(await post({ code: 'D18', status: 'accepted', trackingLink: 'https://wrong.example' }), 200)
    assert.deepEqual(order(), original)
  } finally { release() }
  await new Promise<void>(resolve => setImmediate(resolve))
  assert.deepEqual(app.armada.reads, ['/v2/deliveries/D18'])
  assert.deepEqual(order(), { status: 'packed', delivery_id: 'D18', delivery_status: 'accepted', delivery_tracking_url: 'https://track.example/D18' })
})

it('ignores a conflicting report and cannot attach another delivery by callback reference', async () => {
  const original = [order(), order(19)]
  app.armada.deliveries.set('D18', { code: 'D18', status: 'accepted' })
  await post({ code: 'D18', status: 'completed' })
  app.armada.deliveries.set('OTHER', { code: 'OTHER', status: 'completed' })
  await post({ code: 'OTHER', reference: 'ALB-19', status: 'completed' })
  app.armada.deliveries.set('D18', { code: 'OTHER', status: 'completed' })
  await post({ code: 'D18', status: 'completed' })
  assert.deepEqual([order(), order(19)], original)
  assert.equal(app.armada.alerts.length, 0)
})

it('requires a signed lookup of the stored legacy ID before adopting a public code', async () => {
  const legacy = '1234567890abcdef12345678'
  app.db.prepare('UPDATE orders SET delivery_id=? WHERE id=18').run(legacy)
  const event = () => post({ id: legacy, code: 'PUBLIC', status: 'accepted' }, 'order.updated', 'legacy-18')
  const initial = order()
  app.armada.deliveries.set('PUBLIC', { code: 'PUBLIC', status: 'accepted' })
  app.armada.deliveries.set(legacy, { code: 'OTHER', status: 'accepted' })
  await event()
  assert.deepEqual(order(), initial)
  app.armada.deliveries.set(legacy, { code: 'PUBLIC', status: 'accepted' })
  for (const conflict of [{ reference: 'ALB-19' }, { id: 'abcdefabcdefabcdefabcdef' }]) {
    app.armada.deliveries.set('PUBLIC', { code: 'PUBLIC', status: 'accepted', ...conflict })
    await event()
    assert.deepEqual(order(), initial)
  }
  app.armada.deliveries.set('PUBLIC', { code: 'PUBLIC', status: 'accepted' })
  await event()
  assert.deepEqual(order(), { status: 'packed', delivery_id: 'PUBLIC', delivery_status: 'accepted', delivery_tracking_url: null })
})

it('leaves the order alone on failure, allows redelivery, and never regresses completion', async () => {
  const original = order()
  app.armada.unavailable = true
  const event = () => post({ code: 'D18' }, 'delivery.completed', 'wh_recover')
  await event()
  assert.deepEqual(order(), original)
  app.armada.unavailable = false
  app.armada.deliveries.set('D18', { code: 'D18', status: 'completed' })
  await event()
  await event()
  app.armada.deliveries.set('D18', { code: 'D18', status: 'accepted' })
  await post({ code: 'D18', status: 'accepted' })
  assert.deepEqual(order(), { status: 'delivered', delivery_id: 'D18', delivery_status: 'completed', delivery_tracking_url: null })
  assert.equal(app.armada.alerts.length, 1)
})

it('requires the optional secret and sends low balance only from the signed wallet response', async () => {
  process.env.ARMADA_WEBHOOK_SECRET = 'fixture'
  const body = { balance: 0, warning_balance_level: 100 }
  assert.equal(await post(body, 'wallet.balance_low'), 401)
  assert.equal(app.armada.reads.length, 0)
  const send = () => post(body, 'wallet.balance_low', `wh_${++sequence}`, 'fixture')
  await send()
  assert.equal(app.armada.alerts.length, 0)
  app.armada.wallet.balance = 1.234
  app.armada.unavailable = true
  await send()
  assert.equal(app.armada.alerts.length, 0)
  app.armada.unavailable = false
  await send()
  assert.deepEqual(app.armada.reads, Array(3).fill('/v2/wallet'))
  assert.equal(app.armada.alerts.length, 1)
  assert.match(app.armada.alerts[0], /1\.234 KWD.*5\.000 KWD/)
})

it('verifies repeated location IDs separately and rejects an earlier retry failure', async () => {
  app.db.exec("UPDATE orders SET delivery_status='retry_unknown', delivery_retry_attempt=1 WHERE id=18")
  const send = (status: string) => post({ code: 'D18', status }, 'order.location.updated', 'wh_location')
  app.armada.deliveries.set('D18', { code: 'D18', status: 'failed' })
  const original = order()
  await send('pending')
  assert.deepEqual(order(), original)
  app.armada.deliveries.set('D18', { code: 'D18', status: 'en_route' })
  await send('en_route')
  assert.deepEqual(order(), { status: 'dispatched', delivery_id: 'D18', delivery_status: 'en_route', delivery_tracking_url: null })
})
