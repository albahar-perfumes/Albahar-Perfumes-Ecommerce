import { after, before, it } from 'node:test'
import assert from 'node:assert/strict'
import { createFullTestApp, type TestApp } from './helpers.js'

let app: TestApp
let staff: { token: string }
const ids: Record<string, number> = {}

type CustomerNames = { user_name_en: string; user_name_ar: string }
type Listed = { total: number; queues?: Record<string, number>; settlements?: number; data: (CustomerNames & { id: number; queue: string | null; contact_phone: string | null; payment_review_required: boolean })[] }
async function list({ q, ...query }: Record<string, string>) {
  const response = await app.fetch(`/api/admin/orders?${new URLSearchParams(query)}`, { headers: { Authorization: `Bearer ${staff.token}`, ...q && { 'X-Order-Search': encodeURIComponent(q) } } })
  assert.equal(response.status, 200)
  return await response.json() as Listed
}
const found = async (q: string, filters = {}) => (await list({ q, ...filters })).data.map(o => o.id)

type Fixture = { status: string; method?: string; paid?: string; phone?: string; booked?: string; received?: string; upi?: string }
function order(name: string, { status, method = 'online', paid = 'pending', phone, booked, received, upi }: Fixture) {
  ids[name] = Number(app.db.prepare(`INSERT INTO orders(user_id,total,status,payment_method,payment_status,shipping_address,booking_phone,settlement_received_on,upi_status)
    VALUES (1,10,?,?,?,?,?,?,?)`).run(status, method, paid, JSON.stringify({ phone }), booked ?? null, received ?? null, upi ?? null).lastInsertRowid)
}

before(async () => {
  app = await createFullTestApp()
  staff = await app.loginAs('staff', ['view_orders'])
  // Order 701 is the first one.
  app.db.exec(`UPDATE users SET phone='66660001' WHERE id=1; INSERT INTO orders(id,user_id,total) VALUES (700,1,1); DELETE FROM orders`)
  const cash = 'cash_on_delivery'
  order('placed', { status: 'placed', upi: 'pending', phone: '٥٠٠٠ ٠١٤٢' })
  order('settlement', { status: 'delivered', method: cash, paid: 'paid', phone: '+965 5000-0318' })
  order('settled', { status: 'delivered', method: cash, paid: 'paid', received: '2026-12-01' })
  order('onlineDone', { status: 'delivered', paid: 'paid' })
  order('courier', { status: 'dispatched', paid: 'paid', phone: '50000999', booked: '+96555554321' })
  order('latePayment', { status: 'cancelled', paid: 'paid', upi: 'paid' })
  order('refunded', { status: 'returned', paid: 'paid', upi: 'paid' })
  order('refundPending', { status: 'delivered', paid: 'paid', upi: 'refund_pending' })
  order('returnedCash', { status: 'returned', method: cash, paid: 'refunded' })
  order('returnedUnpaid', { status: 'returned', method: cash })
  order('cancelled', { status: 'cancelled' })
  order('failed', { status: 'delivery_failed', method: cash })
  order('partialReturn', { status: 'delivered', method: cash, paid: 'paid' })
  const receipt = app.db.prepare("INSERT INTO order_history(order_id,field,new_value,actor) VALUES (?,'fulfilment','partial_return','staff')").run(ids.partialReturn)
  const line = app.db.prepare('INSERT INTO order_items(order_id,product_id,quantity,unit_price) VALUES (?,2,2,5)').run(ids.partialReturn)
  app.db.prepare('INSERT INTO return_items(history_id,item_id,quantity) VALUES (?,?,1)').run(receipt.lastInsertRowid, line.lastInsertRowid)
  order('pack', { status: 'confirmed', paid: 'paid', phone: '55550701' })
  const event = app.db.prepare("INSERT INTO order_history(order_id,field,new_value,actor) VALUES (?,'payment','refund','staff')").run(ids.refunded).lastInsertRowid
  app.db.prepare(`INSERT INTO refund_audit(order_id,admin_id,amount,method,history_id,state) VALUES (?,1,4,'cash',?,'completed')`).run(ids.refunded, event)
})
after(() => app.server.close())

it('gives staff every order that still needs work, grouped by the next job, across pages', async () => {
  const { data, total, queues, settlements } = await list({ view: 'queue' })
  const names = Object.fromEntries(Object.entries(ids).map(([name, id]) => [id, name]))
  assert.deepEqual(data.map(o => [o.queue, names[o.id]]), [
    ['pack', 'pack'], ['failed', 'failed'], ['refund', 'partialReturn'], ['refund', 'refundPending'], ['refund', 'latePayment'], ['courier', 'courier'],
    ['settlement', 'returnedCash'], ['settlement', 'settlement'], ['placed', 'placed'],
  ])
  assert.equal(total, 9)
  assert.deepEqual(queues, { pack: 1, failed: 1, refund: 3, courier: 1, settlement: 2, placed: 1 })
  const second = await list({ view: 'queue', limit: '3', page: '2' })
  assert.deepEqual(second.data.map(o => names[o.id]), ['refundPending', 'latePayment', 'courier'])
  assert.deepEqual(second.queues, queues)
  const matching = await list({ view: 'queue', q: 'customer@test.com', status: 'delivered', limit: '2', page: '2' })
  assert.deepEqual([matching.data.map(o => names[o.id]), matching.total, matching.queues], [['settlement'], 3, { refund: 2, settlement: 1 }])
  assert.deepEqual((await list({ view: 'queue', page: '9' })).data, [])
  assert.equal((await list({})).total, 14)
  // A second return after a refund puts the order back.
  const returnAgain = app.db.prepare("INSERT INTO order_history(order_id,field,new_value,actor) VALUES (?,'fulfilment','partial_return','staff')")
  assert.equal((await list({ q: String(ids.refunded) })).data[0].queue, null)
  const event = returnAgain.run(ids.refunded).lastInsertRowid
  assert.equal((await list({ q: String(ids.refunded) })).data[0].queue, 'refund')
  app.db.prepare('DELETE FROM order_history WHERE id=?').run(event)
  // One transfer can also cover an order that still needs a refund.
  assert.equal(settlements, 3)
  assert.deepEqual((await list({ view: 'settlement' })).data.map(o => names[o.id]), ['partialReturn', 'returnedCash', 'settlement'])
})

it('flags an unconfirmed payment for staff only after cleanup stops and until the order closes', async t => {
  const { startAbandonedOrderCleanup } = await import('../../lib/abandonedOrders.js')
  const id = app.db.prepare(`INSERT INTO orders(user_id,total,upi_status,upi_session_id,created_at)
    VALUES (1,12,'pending','checkout',datetime('now','-31 minutes'))`).run().lastInsertRowid
  t.after(() => { app.db.prepare('DELETE FROM orders WHERE id=?').run(id) })
  const review = async () => {
    const response = await app.fetch(`/api/admin/orders/${id}`, { headers: { Authorization: `Bearer ${staff.token}` } })
    return (await response.json() as { data: { payment_review_required: boolean } }).data.payment_review_required
  }
  const original = globalThis.fetch
  t.mock.method(globalThis, 'fetch', (url: string, init?: RequestInit) => url.startsWith(`http://localhost:${app.port}/`)
    ? original(url, init) : Response.json({ status: true, data: { transaction: {
      merchant_requested_order_id: String(id), currency_type: 'KWD', total_price: 12, result: 'PROCESSING',
    } } }))
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  await startAbandonedOrderCleanup()
  t.mock.timers.tick(8 * 60_000)
  await startAbandonedOrderCleanup()
  assert.equal(await review(), false)
  t.mock.timers.tick(16 * 60_000)
  await startAbandonedOrderCleanup()
  assert.deepEqual((await list({ view: 'queue' })).data.filter(o => o.payment_review_required).map(o => o.id), [id])
  assert.equal(await review(), true)
  app.db.prepare("UPDATE orders SET status='cancelled' WHERE id=?").run(id)
  assert.equal(await review(), false)
})

it('finds an order by its number or by the phone number on the order', async () => {
  for (const q of ['50000142', '0142', '٠١٤٢', '+965 5000 0142', '0096550000142']) assert.deepEqual(await found(q), [ids.placed], q)
  assert.deepEqual(await found('5000 0318'), [ids.settlement])
  // The courier has the booking phone. The earlier number is no longer on the order.
  assert.deepEqual(await found('5555-4321'), [ids.courier])
  assert.deepEqual(await found('50000999'), [])
  for (const q of ['714', '#714', '٧١٤', 'ALB-714', 'alb-٧١٤']) assert.deepEqual(await found(q), [ids.pack], q)
  assert.equal((await list({ q: '50000142' })).data[0].contact_phone, '+96550000142')
  // The middle of a number can start with 00, which is not a country prefix there.
  assert.deepEqual(await found('000142'), [ids.placed])
  assert.deepEqual(await found('00999'), [])
  for (const q of ['%', '_', '50%42', 'ALB-', 'ALB-714x']) assert.deepEqual(await found(q), [], q)
})

it('puts a full order number first and combines search with filters', async () => {
  app.db.prepare("UPDATE orders SET created_at='2020-01-01 00:00:00' WHERE id=701").run()
  assert.deepEqual(await found('701'), [ids.placed, ids.pack])
  const second = await list({ q: '701', limit: '1', page: '2' })
  assert.deepEqual([second.data.map(o => o.id), second.total], [[ids.pack], 2])
  assert.deepEqual(await found('70', { status: 'delivered', payment_method: 'cash_on_delivery' }), [ids.settled, ids.settlement])
  assert.equal((await found('customer@test.com')).length, 14)
  assert.deepEqual(await found('customer701@test.com'), [])
  const get = (path: string, search?: string) => app.fetch(`/api/admin/orders${path}`, { headers: { Authorization: `Bearer ${staff.token}`, ...search && { 'X-Order-Search': search } } })
  assert.equal((await get('', '%')).status, 400)
  // A tab opened before the search moved to a header.
  assert.deepEqual((await (await get('?q=701')).json() as Listed).data.map(o => o.id), [ids.placed, ids.pack])
  const packer = await app.loginAs('staff', ['pack_and_book_courier'])
  assert.equal((await app.fetch('/api/admin/orders', { headers: { Authorization: `Bearer ${packer.token}`, 'X-Order-Search': '0142' } })).status, 403)
})

it('shows and searches the Kuwait guest name on each order sharing an email', async t => {
  const email = 'family@example.test'
  const user = app.db.prepare(`INSERT INTO users(email,password_hash,name_en,name_ar) VALUES (?,'test','Sara','سارة')`).run(email).lastInsertRowid
  t.after(() => {
    app.db.prepare('DELETE FROM orders WHERE user_id=?').run(user)
    app.db.prepare('DELETE FROM users WHERE id=?').run(user)
  })
  const add = app.db.prepare('INSERT INTO orders(user_id,total,country,guest_locale,shipping_address) VALUES (?,10,?,?,?)')
  const address = JSON.stringify({ recipient: 'مها' })
  const signedIn = Number(add.run(user, 'KW', null, address).lastInsertRowid)
  const abroad = Number(add.run(user, 'AE', 'ar', address).lastInsertRowid)
  const legacy = Number(add.run(user, 'KW', 'en', 'Old address').lastInsertRowid)
  const guest = Number(add.run(user, 'KW', 'ar', address).lastInsertRowid)

  const { data } = await list({ q: email })
  assert.deepEqual(data.map(o => [o.id, o.user_name_en, o.user_name_ar]), [
    [guest, 'مها', 'مها'], [legacy, 'Sara', 'سارة'], [abroad, 'Sara', 'سارة'], [signedIn, 'Sara', 'سارة'],
  ])
  assert.deepEqual(await found('مها'), [guest])
  for (const q of ['Sara', 'سارة']) assert.deepEqual(await found(q), [legacy, abroad, signedIn])
  const response = await app.fetch(`/api/admin/orders/${guest}`, { headers: { Authorization: `Bearer ${staff.token}` } })
  const { data: detail } = await response.json() as { data: CustomerNames }
  assert.deepEqual([detail.user_name_en, detail.user_name_ar], ['مها', 'مها'])
})
