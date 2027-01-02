import assert from 'node:assert/strict'
import { it } from 'node:test'
import Database from 'better-sqlite3'
import { setTestDb } from '../../db/index.js'
import { createFullTestApp, createTestDb, seedBasicTestData, seedTestCoupons, seedTestUsers } from './helpers.js'

function restart(db: Database.Database) {
  const reopened = new Database(db.serialize())
  db.close()
  setTestDb(reopened)
  return reopened
}

it('recovers a single capture webhook after a rate limit without a browser return', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close() })
  const { startAbandonedOrderCleanup } = await import('../../lib/abandonedOrders.js')
  const { reconcilePayment } = await import('../../lib/paymentOrchestrator.js')
  const { db } = app
  db.exec(`INSERT INTO orders (user_id,total,status,upi_status,upi_session_id,upi_reference)
    VALUES (1,12,'placed','pending','checkout','ref');
    INSERT INTO order_items (order_id,product_id,quantity,unit_price) VALUES (1,2,1,12);
    UPDATE products SET stock=4 WHERE id=2`)
  const original = globalThis.fetch
  const reads: string[] = []
  let release!: () => void
  const hold = new Promise<void>(resolve => { release = resolve })
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith(`http://localhost:${app.port}/`)) return original(url, init)
    reads.push(`${init?.method} ${url.split('/api/v1/')[1]}`)
    if (reads.length === 1) await hold
    else if (reads.length === 2) return new Response(null, { status: 429 })
    return Response.json({ status: true, data: { transaction: {
      result: url.endsWith('/attempt') ? 'CAPTURED' : 'FAILED', merchant_requested_order_id: '1', reference: 'ref', total_price: '12.000',
      currency_type: 'KWD', track_id: 'attempt', payment_id: 'payment', refund_order_id: 'refund',
    } } })
  })
  const previous = reconcilePayment(1, '', 'redirect')
  const response = await app.fetch('/api/payment/webhook', { method: 'POST',
    body: JSON.stringify({ requested_order_id: '1', track_id: 'attempt', result: 'CAPTURED' }) })
  assert.equal(response.status, 200)
  release()
  await previous
  assert.equal(db.prepare('SELECT status FROM orders').pluck().get(), 'placed')
  assert.equal(db.prepare('SELECT payment_status FROM orders').pluck().get(), 'pending')

  db.exec("UPDATE orders SET created_at=datetime('now','-31 minutes')")
  const reopened = restart(db)
  await startAbandonedOrderCleanup()
  await startAbandonedOrderCleanup()
  assert.deepEqual({ order: reopened.prepare('SELECT status, upi_status, payment_status FROM orders').get(),
    stock: reopened.prepare('SELECT stock FROM products WHERE id=2').pluck().get(), reads }, {
    order: { status: 'confirmed', upi_status: 'paid', payment_status: 'paid' }, stock: 4,
    reads: ['GET get-payment-status?session_id=checkout', 'GET get-payment-status/attempt', 'GET get-payment-status/attempt'],
  })
})

for (const outcome of ['CAPTURED', 'FAILED']) {
  it(`keeps a rate-limited return pending through an older decline until the second card is ${outcome}`, async t => {
    const app = await createFullTestApp()
    t.after(() => { app.server.close() })
    const { signOrderId } = await import('../../routes/payments/core.js')
    const { reconcilePayment } = await import('../../lib/paymentOrchestrator.js')
    const { startAbandonedOrderCleanup } = await import('../../lib/abandonedOrders.js')
    const { createOrder } = await import('../../lib/createOrder.js')
    const { orderId, grandTotal } = createOrder({ userId: 1, couponCode: 'FLAT500', items: [{ product_id: 2, quantity: 1 }] })
    app.db.exec("UPDATE orders SET upi_status='pending', upi_session_id='checkout', upi_reference='ref'")
    const query = `order_id=${orderId}&sig=${signOrderId(orderId)}`
    const original = globalThis.fetch
    let cleanup = false
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
      if (url.startsWith(`http://localhost:${app.port}/`)) return original(url, init)
      if (url.endsWith('/first')) await held
      if (url.endsWith('/second') && (!cleanup || outcome === 'FAILED')) return new Response(null, { status: 429 })
      const second = url.endsWith('/second') || (cleanup && outcome === 'FAILED' && url.includes('?session_id='))
      return Response.json({ status: true, data: { transaction: {
        merchant_requested_order_id: orderId, reference: 'ref', total_price: grandTotal, currency_type: 'KWD',
        track_id: second ? 'second' : 'first', result: second ? outcome : 'FAILED', isTerminalStatus: !url.endsWith('/first'),
      } } })
    })
    const first = outcome === 'FAILED' && reconcilePayment(orderId, 'first', 'redirect')
    const back = await app.fetch(`/api/payment/return?${query}&track_id=second`, { redirect: 'manual' })
    assert.match(back.headers.get('location') ?? '', /status=pending/)
    const receipt = async () => (await app.fetch(`/api/payment/status?${query}`)).json()
    assert.deepEqual(await receipt(), { ok: true, data: { status: 'pending' } })
    release()
    await first

    const db = restart(app.db)
    cleanup = true
    db.exec("UPDATE orders SET created_at=datetime('now','-31 minutes')")
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 60_000 })
    for (let i = 0; i < 3; i++) {
      await startAbandonedOrderCleanup()
      t.mock.timers.tick(16 * 60_000)
    }
    const order = db.prepare(`SELECT status, payment_status, upi_track_id, (SELECT stock FROM products WHERE id=2) AS stock,
      (SELECT used_count FROM coupons WHERE code='FLAT500') AS uses FROM orders`).get()
    assert.deepEqual(order, outcome === 'CAPTURED'
      ? { status: 'confirmed', payment_status: 'paid', upi_track_id: 'second', stock: 4, uses: 1 }
      : { status: 'cancelled', payment_status: 'pending', upi_track_id: 'second', stock: 5, uses: 0 })
    assert.partialDeepStrictEqual(await receipt(), { data: { status: outcome === 'CAPTURED' ? 'success' : 'cancelled' } })
  })
}

it('checks the session for a second card after a decline without another callback', async t => {
  const db = createTestDb()
  seedBasicTestData(db)
  const { reconcilePayment } = await import('../../lib/paymentOrchestrator.js')
  const { startAbandonedOrderCleanup } = await import('../../lib/abandonedOrders.js')
  db.exec(`INSERT INTO orders (id,total,upi_status,upi_session_id,upi_reference,created_at)
    VALUES (1,12,'pending','checkout','ref',datetime('now','-31 minutes'));
    INSERT INTO order_items (order_id,product_id,quantity,unit_price) VALUES (1,2,1,12);
    UPDATE products SET stock=4 WHERE id=2`)
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const reads: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    reads.push(url.split('/api/v1/')[1])
    const session = new URL(url).searchParams.get('session_id') === 'checkout'
    return Response.json({ status: true, data: { transaction: {
      merchant_requested_order_id: '1', reference: 'ref', total_price: 12, currency_type: 'KWD',
      track_id: session ? 'card2' : 'card1', result: session ? 'CAPTURED' : 'NOT CAPTURED', isTerminalStatus: session,
    } } })
  })
  await reconcilePayment(1, 'card1', 'redirect')
  for (let i = 0; i < 5; i++) {
    await startAbandonedOrderCleanup()
    t.mock.timers.tick(8 * 60_000)
  }
  assert.deepEqual(reads.slice(1), ['get-payment-status/card1', 'get-payment-status/card1', 'get-payment-status?session_id=checkout'])
  assert.deepEqual(db.prepare('SELECT status,payment_status,upi_track_id FROM orders').get(),
    { status: 'confirmed', payment_status: 'paid', upi_track_id: 'card2' })
  assert.equal(db.prepare("SELECT count(*) FROM order_history WHERE new_value='confirmed'").pluck().get(), 1)
  assert.equal(db.prepare('SELECT stock FROM products WHERE id=2').pluck().get(), 4)
})

it('limits repeated checks during an outage and retains the reservation for review across restarts', async t => {
  let db = createTestDb()
  const { startAbandonedOrderCleanup } = await import('../../lib/abandonedOrders.js')
  db.exec(`INSERT INTO orders (id,total,upi_status,upi_session_id,created_at)
    VALUES (21,12,'pending','unavailable',datetime('now','-31 minutes'))`)
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 60_000 })
  const api = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 429 }))
  for (let i = 0; i < 6; i++) {
    await startAbandonedOrderCleanup()
    db = restart(db)
    t.mock.timers.tick(60 * 60_000)
  }
  assert.equal(api.mock.callCount(), 3)
  assert.equal(db.prepare('SELECT status FROM orders').pluck().get(), 'placed')
  assert.match(String(db.prepare('SELECT message FROM webhook_errors WHERE order_id=21').pluck().get()), /review/i)
})

it('expires unused links and settles only the matching attempt on the final session check', async t => {
  const db = createTestDb()
  const { reconcilePayment } = await import('../../lib/paymentOrchestrator.js')
  const { startAbandonedOrderCleanup } = await import('../../lib/abandonedOrders.js')
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  for (let id = 11; id <= 15; id++) db.prepare(`INSERT INTO orders (id,total,upi_status,upi_session_id,upi_reference,created_at)
    VALUES (?,12,'pending',?,'ref',datetime('now','-31 minutes'))`).run(id, String(id))
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const session = new URL(url).searchParams.get('session_id')
    const id = session ?? url.split('/').at(-1)
    return Response.json({ status: true, data: { transaction: {
      merchant_requested_order_id: id, reference: 'ref', currency_type: 'KWD',
      total_price: id === '13' ? '0.001' : '12.000',
      track_id: id === '12' && session ? 'older' : id === '12' || id === '15' ? id : undefined,
      isTerminalStatus: id === '15' ? !!session : undefined,
      result: !session ? null : id === '12' ? 'FAILED' : id === '13' ? 'CAPTURED' : 'NOT CAPTURED',
    } } })
  })
  await reconcilePayment(12, '12', 'redirect')
  await reconcilePayment(14, '14', 'redirect')
  await reconcilePayment(15, '15', 'webhook')
  await startAbandonedOrderCleanup()
  t.mock.timers.tick(8 * 60_000)
  await startAbandonedOrderCleanup()
  t.mock.timers.tick(16 * 60_000)
  await startAbandonedOrderCleanup()
  assert.deepEqual(db.prepare('SELECT status FROM orders ORDER BY id').pluck().all(), ['cancelled', 'placed', 'placed', 'placed', 'cancelled'])
  assert.equal(db.prepare("SELECT count(*) FROM order_history WHERE new_value='cancelled'").pluck().get(), 2)
})

for (const [outcome, transaction, released] of [
  ['inconclusive session', { result: 'NOT CAPTURED' }, false],
  ['unrelated failure', { result: 'FAILED', isTerminalStatus: true, track_id: 'older' }, false],
  ['matching failure', { result: 'FAILED', isTerminalStatus: true, track_id: 'attempt' }, true],
] as const) {
  it(`${released ? 'releases' : 'holds'} a rate-limited webhook reservation after a final ${outcome}`, async t => {
    const db = createTestDb()
    seedBasicTestData(db)
    seedTestCoupons(db)
    await seedTestUsers(db)
    const { createOrder } = await import('../../lib/createOrder.js')
    const { reconcilePayment } = await import('../../lib/paymentOrchestrator.js')
    const { startAbandonedOrderCleanup } = await import('../../lib/abandonedOrders.js')
    const { orderId, grandTotal } = createOrder({ userId: 1, couponCode: 'FLAT500', items: [{ product_id: 2, quantity: 1 }] })
    db.exec(`UPDATE orders SET upi_status='pending', upi_session_id='checkout', upi_reference='ref', created_at=datetime('now','-31 minutes')`)
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
    const api = t.mock.method(globalThis, 'fetch', async (url: string) => {
      if (url.endsWith('/attempt')) return new Response(null, { status: 429 })
      return Response.json({ status: true, data: { transaction: {
        merchant_requested_order_id: orderId, reference: 'ref', currency_type: 'KWD', total_price: grandTotal, ...transaction,
      } } })
    })
    await reconcilePayment(orderId, 'attempt', 'webhook')
    for (let i = 0; i < 4; i++) {
      await startAbandonedOrderCleanup()
      t.mock.timers.tick(16 * 60_000)
    }
    assert.equal(api.mock.callCount(), 4)
    const reservation = db.prepare(`SELECT status, upi_status, (SELECT stock FROM products WHERE id=2) AS stock,
      (SELECT used_count FROM coupons WHERE code='FLAT500') AS uses,
      (SELECT count(*) FROM webhook_errors WHERE track_id='attempt' AND message LIKE '%Review%') AS reviews FROM orders`).get()
    assert.deepEqual(reservation, released
      ? { status: 'cancelled', upi_status: 'failed', stock: 5, uses: 0, reviews: 0 }
      : { status: 'placed', upi_status: 'pending', stock: 4, uses: 1, reviews: 1 })
  })
}

it('shares the browser inquiry budget across restarts and defers excess orders', async t => {
  const db = createTestDb()
  const { reconcilePayment } = await import('../../lib/paymentOrchestrator.js')
  const { startAbandonedOrderCleanup } = await import('../../lib/abandonedOrders.js')
  for (let id = 1; id <= 14; id++) db.prepare(`INSERT INTO orders (id,total,upi_status,upi_session_id,created_at)
    VALUES (?,12,'pending',?,datetime('now','-31 minutes'))`).run(id, String(id))
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const api = t.mock.method(globalThis, 'fetch', async (url: string) => Response.json({ status: true, data: { transaction: {
    merchant_requested_order_id: new URL(url).searchParams.get('session_id'), currency_type: 'KWD', total_price: 12, result: 'NOT CAPTURED',
  } } }))
  await reconcilePayment(1, '', 'poll')
  const reopened = restart(db)
  await startAbandonedOrderCleanup()
  const pending = () => reopened.prepare("SELECT count(*) FROM orders WHERE status='placed'").pluck().get()
  assert.deepEqual([api.mock.callCount(), pending()], [12, 3])
  t.mock.timers.tick(60_000)
  await startAbandonedOrderCleanup()
  assert.deepEqual([api.mock.callCount(), pending()], [15, 0])
})
