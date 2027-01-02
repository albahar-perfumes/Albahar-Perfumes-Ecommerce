import { after, before, beforeEach, it } from 'node:test'
import { createHmac } from 'node:crypto'
import assert from 'node:assert/strict'
import { createFullTestApp, type TestApp } from './helpers.js'

let app: TestApp
let headers: { Authorization: string }
let staffId: number
before(async () => {
  process.env.ARMADA_BRANCH_QURAIN = 'a'.repeat(24)
  process.env.ARMADA_BRANCH_FAHAD = 'b'.repeat(24)
  process.env.KAPSO_API_KEY = 'fixture'
  process.env.KAPSO_PHONE_NUMBER_ID = 'fixture'
  process.env.WHATSAPP_NOTIFY_NUMBER = '96500000000,96500000001'
  app = await createFullTestApp()
  const staff = await app.loginAs('staff', ['view_orders', 'pack_and_book_courier'])
  headers = { Authorization: `Bearer ${staff.token}` }
  staffId = staff.userId
})
after(() => app.server.close())
beforeEach(() => {
  app.armada.bookings.length = app.armada.alerts.length = app.armada.reads.length = 0
  app.armada.deliveries.clear()
  app.armada.book = () => Response.json({ code: 'D1', status: 'pending', delivery_fee: 2 })
  app.db.exec(`DELETE FROM orders;
    INSERT INTO orders (id,user_id,total,status,payment_status,upi_status,shipping_address) VALUES
    (1,1,15,'confirmed','paid','paid','{"street":"Old street","area":"Salwa","block":"9","building":"12","floor":"4","apartment":"42","phone":"+96550000002"}')`)
})

const pack = (body: object = { branch_key: 'fahad' }, auth = headers) => app.fetch('/api/delivery/dispatch', {
  method: 'POST', headers: auth, body: JSON.stringify({ order_id: 1, ...body }),
})
const change = (status: string) => app.fetch('/api/admin/orders/1/status', { headers, method: 'PATCH', body: JSON.stringify({ status }) })
async function read() {
  const response = await app.fetch('/api/admin/orders/1', { headers })
  return (await response.json() as { data: { status: string; user_phone: string; delivery_id: string; delivery_status: string; delivery_branch: string; history: { staff_id: number; new_value: string }[] } }).data
}

it('waits for staff to pack after capture and books the chosen branch once', async () => {
  const customer = await app.loginAs('customer')
  const checkout = await app.fetch('/api/checkout', { method: 'POST', headers: { Authorization: `Bearer ${customer.token}` },
    body: JSON.stringify({ address_id: 1, phone: '50000002', items: [{ product_id: 2, quantity: 1 }] }) })
  const { data: { order_id } } = await checkout.json() as { data: { order_id: number } }
  const sig = createHmac('sha256', process.env.TOKEN_SECRET!).update(String(order_id)).digest('hex')
  const result = await app.fetch(`/api/payment/return?order_id=${order_id}&sig=${sig}&track_id=ok`, { redirect: 'manual' })
  assert.match(result.headers.get('location') ?? '', /status=success/)
  assert.equal(app.armada.bookings.length, 0)
  assert.equal((await pack({ order_id, branch_key: 'fahad' })).status, 200)
  assert.equal(app.armada.bookings.length, 1)
  const [booking] = app.armada.bookings
  assert.equal(booking.origin.branch_id, 'b'.repeat(24))
  assert.deepEqual(booking.payment, { amount: 1503, type: 'paid' })
  assert.equal('scheduled_date' in booking, false)
})

it('books each guest cash order with its own recipient when the email is reused', async () => {
  app.db.exec('UPDATE product_variants SET price=12 WHERE id=1')
  const orders: number[] = []
  for (const guest_name of ['Sara', 'Mariam']) {
    const checkout = await app.fetch('/api/checkout', { method: 'POST', body: JSON.stringify({
      guest_name, guest_email: 'guest@example.test', phone: '50000002', payment_method: 'cash_on_delivery',
      address: { city: 'Kuwait', area: 'Salmiya', block: '1', street: '3', building: '12' },
      items: [{ product_id: 1, variant_id: 1, quantity: 1 }],
    }) })
    assert.equal(checkout.status, 200)
    orders.push((await checkout.json() as { data: { order_id: number } }).data.order_id)
  }
  for (const order_id of orders) {
    app.armada.book = () => Response.json({ code: `D${order_id}`, status: 'pending' })
    assert.equal((await pack({ order_id, branch_key: 'fahad' })).status, 200)
  }
  assert.partialDeepStrictEqual(app.armada.bookings, [
    { destination: { contact_name: 'Sara' } },
    { destination: { contact_name: 'Mariam' } },
  ])
})

it('requires a branch, a confirmed order and packing permission, and keeps a rejected booking retryable', async () => {
  const viewer = await app.loginAs('staff', ['view_orders'])
  assert.equal((await pack(undefined, { Authorization: `Bearer ${viewer.token}` })).status, 403)
  assert.equal((await pack({})).status, 400)
  assert.equal((await change('packed')).status, 400)
  assert.equal((await change('dispatched')).status, 400)
  app.armada.book = () => Response.json({ message: 'Pickup branch closed' }, { status: 400 })
  const rejected = await pack()
  assert.equal(rejected.status, 502)
  assert.match(await rejected.text(), /Pickup branch closed/)
  assert.equal((await read()).status, 'confirmed')
  app.armada.book = () => Response.json({ code: 'D2', status: 'pending' })
  assert.equal((await pack()).status, 200)
  const order = await read()
  assert.equal(order.status, 'packed')
  assert.equal(order.delivery_branch, 'fahad')
  assert.deepEqual(order.history.map(e => [e.new_value, e.staff_id]), [['packed', staffId]])
  assert.equal((await change('delivery_failed')).status, 400, 'staff cannot bypass the active courier')
  assert.equal((await change('dispatched')).status, 400)
  assert.equal((await pack()).ok, false)
  assert.equal(app.armada.bookings.length, 2)
  assert.deepEqual(app.armada.bookings[1].destination, { street: 'Old street', area: 'Salwa', block: '9', building: '12', floor: '4', apartment: '42', contact_name: 'Test Customer', contact_phone: '+96550000002' })
})

it('does not turn a pending payment into a cash collection or send it as prepaid', async () => {
  app.db.exec("UPDATE orders SET payment_status='pending', upi_status=NULL WHERE id=1")
  assert.equal((await pack()).status, 400)
  assert.equal(app.armada.bookings.length, 0)
})

let event = 0
async function notify(code: string, status: string, reference: string) {
  app.armada.deliveries.set(code, { code, status, reference })
  await app.fetch('/api/delivery/webhook', { method: 'POST', headers: { 'x-armada-webhook-topic': 'order.updated', 'x-armada-webhook-id': `packing-${++event}` }, body: JSON.stringify({ code, status }) })
  await new Promise<void>(resolve => setImmediate(resolve))
}

it('returns the verified booking when a webhook beats a create timeout', async () => {
  app.armada.book = async () => {
    await notify('D1', 'accepted', app.armada.bookings[0].reference)
    throw new Error('Timeout')
  }
  const response = await pack()
  assert.equal(response.status, 200)
  assert.equal((await response.json() as {data: {delivery_id: string}}).data.delivery_id, 'D1')
  assert.equal((await read()).status, 'packed')
  assert.equal((await pack()).ok, false)
  assert.equal(app.armada.bookings.length, 1)
})

it('requires an audited absence confirmation for this timed-out attempt before a fresh booking', async () => {
  app.armada.book = () => { throw new Error('Timeout') }
  assert.equal((await pack()).status, 409)
  const reference = app.armada.bookings[0].reference
  const release = (ref: string, note: string, auth = headers) => app.fetch('/api/delivery/confirm-absent', {
    method: 'POST', headers: auth, body: JSON.stringify({ order_id: 1, reference: ref, note }),
  })
  const check = await app.fetch('/api/delivery/check', { headers, method: 'POST', body: '{"order_id":1,"code":"UNKNOWN"}' })
  assert.equal(check.status, 409)
  assert.equal((await pack()).status, 409)
  const viewer = await app.loginAs('staff', ['view_orders'])
  const note = 'Armada support confirmed no delivery in case 42'
  assert.equal((await release(reference, note, { Authorization: `Bearer ${viewer.token}` })).status, 403)
  assert.equal((await release(reference, '')).status, 400)
  assert.equal((await release('wrong', note)).status, 409)
  assert.equal((await release(reference, note)).status, 200)
  assert.equal((await read()).delivery_id, null)
  assert.deepEqual(app.db.prepare("SELECT admin_id, details FROM admin_audit WHERE action='confirm_booking_absent' AND target_id=1").get(),
    { admin_id: staffId, details: JSON.stringify({ reference, note }) })
  assert.equal((await pack()).status, 409)
  assert.equal((await release(reference, note)).status, 409)
  assert.equal((await pack()).status, 409)
  assert.equal(app.armada.bookings.length, 2)
})

it('holds an interrupted Kuwait booking after restart until staff confirm its absence', async () => {
  app.db.exec("UPDATE orders SET delivery_id='reserving', booking_reference='ALB-1-1', delivery_retry_attempt=1 WHERE id=1")
  const { startShipmentTracking } = await import('../../lib/shipments.js')
  startShipmentTracking()
  const order = await read()
  assert.equal((await pack()).status, 409)
  const release = await app.fetch('/api/delivery/confirm-absent', { method: 'POST', headers,
    body: JSON.stringify({ order_id: 1, reference: 'ALB-1-1', note: 'Armada confirmed no delivery' }) })
  assert.deepEqual([order.delivery_id, order.delivery_status, release.status], ['reserving', 'booking_unknown', 200])
  assert.equal((await read()).delivery_id, null)
  assert.equal(app.armada.bookings.length, 0)
  assert.equal((await pack()).status, 200)
  assert.equal(app.armada.bookings[0].reference, 'ALB-1-2')
})

it('reads back a lost booking, alerts each owner once and ignores the old delivery during rebooking', async () => {
  app.armada.book = () => { throw new Error('Timeout') }
  assert.equal((await pack()).status, 409)
  assert.equal((await pack()).status, 409)
  const reference = app.armada.bookings[0].reference
  const check = () => app.fetch('/api/delivery/check', { headers, method: 'POST', body: '{"order_id":1,"code":"D1"}' })
  app.armada.deliveries.set('D1', { code: 'D1', status: 'accepted', reference: 'ALB-99' })
  assert.equal((await check()).status, 409)
  assert.equal((await read()).status, 'confirmed')
  app.armada.deliveries.set('D1', { code: 'D1', status: 'accepted', reference })
  assert.equal((await check()).status, 200)
  assert.deepEqual(app.armada.reads, ['/v2/deliveries/D1', '/v2/deliveries/D1'])
  assert.equal(app.armada.bookings.length, 1)
  await notify('D1', 'accepted', reference)
  assert.equal((await read()).history[0].staff_id, staffId)
  assert.equal(app.armada.alerts.filter(text => text.includes('السائق')).length, 2)
  await notify('D1', 'failed', reference)
  assert.equal((await pack()).status, 400)
  assert.equal((await change('confirmed')).status, 200)
  app.armada.book = async () => {
    await notify('D1', 'completed', reference)
    await notify('D2', 'accepted', app.armada.bookings[1].reference)
    return Response.json({ code: 'D2', status: 'pending' })
  }
  assert.equal((await pack()).status, 200)
  const current = await read()
  assert.equal(current.delivery_id, 'D2')
  assert.equal(current.delivery_status, 'accepted')
  assert.equal(current.status, 'packed')
  assert.equal(app.armada.bookings.length, 2)
  assert.notEqual(app.armada.bookings[1].reference, reference)
  assert.deepEqual(current.history.map(e => e.new_value), ['packed', 'confirmed', 'delivery_failed', 'packed'])
})

it('keeps the phone sent to the courier on older orders after a customer updates their profile', async () => {
  app.db.exec(`UPDATE orders SET shipping_address=json_remove(shipping_address,'$.phone');
    UPDATE users SET phone='50000001' WHERE id=1`)
  assert.equal((await pack()).status, 200)
  app.db.exec("UPDATE users SET phone='50000002' WHERE id=1")
  await notify('D1', 'failed', app.armada.bookings[0].reference)
  assert.equal((await read()).user_phone, '50000001')
})

// A colleague's first booking fails and the order is ready to pack again.
let failures = 0
async function failDelivery(code: string) {
  app.armada.deliveries.set(code, { code, status: 'failed' })
  await app.fetch('/api/delivery/webhook', { method: 'POST', headers: { 'x-armada-webhook-id': `failed-${++failures}`, 'x-armada-webhook-topic': 'order.updated' }, body: JSON.stringify({ code, status: 'failed' }) })
  for (let i = 0; i < 50 && (await read()).status !== 'delivery_failed'; i++) await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal((await read()).status, 'delivery_failed')
}
const tag = async () => {
  const response = await app.fetch('/api/admin/orders/1', { headers })
  return { 'If-Match': `"${(await response.json() as { data: { history: { id: number }[] } }).data.history[0]?.id ?? 0}"` }
}

// The courier attempt and the newest event that concerns the courier.
const courierTag = async () => {
  const response = await app.fetch('/api/admin/orders/1', { headers })
  const { delivery_retry_attempt: attempt, history } = (await response.json() as { data: { delivery_retry_attempt: number; history: { id: number; field: string }[] } }).data
  return { 'If-Match': `"${attempt}-${history.find(h => !['invoice', 'settlement'].includes(h.field))?.id ?? 0}"` }
}

it('keeps an old packing request from choosing the branch of a later attempt that left no history', async () => {
  const booked = app.armada.book
  const opened = await courierTag()
  app.armada.book = () => Response.json({ message: 'Branch closed' }, { status: 400 })
  assert.equal((await pack({ branch_key: 'qurain' }, { ...headers, ...opened })).status, 502)
  app.armada.book = booked
  assert.equal((await pack({ branch_key: 'fahad' }, { ...headers, ...opened })).status, 412)
  const refused = await courierTag()
  app.armada.book = () => Response.json({}, { status: 503 })
  assert.equal((await pack({ branch_key: 'qurain' }, { ...headers, ...refused })).status, 409)
  const { booking_reference: reference } = app.db.prepare('SELECT booking_reference FROM orders WHERE id=1').get() as { booking_reference: string }
  const release = await app.fetch('/api/delivery/confirm-absent', { method: 'POST', headers, body: JSON.stringify({ order_id: 1, reference, note: 'Armada confirmed by phone' }) })
  assert.equal(release.status, 200)
  app.armada.book = booked
  const before = app.armada.bookings.length
  assert.equal((await pack({ branch_key: 'fahad' }, { ...headers, ...refused })).status, 412)
  assert.equal(app.armada.bookings.length, before)
  assert.equal((await pack({ branch_key: 'fahad' }, { ...headers, ...await courierTag() })).status, 200)
})

it('still packs or cancels after an invoice is sent or a settlement arrives', async () => {
  const canceller = await app.loginAs('staff', ['cancel_orders'])
  const note = app.db.prepare("INSERT INTO order_history(order_id,field,new_value,actor) VALUES (1,?,?,'staff')")
  const opened = await courierTag()
  note.run('invoice', 'whatsapp')
  assert.equal((await pack(undefined, { ...headers, ...opened })).status, 200)
  await failDelivery('D1') // Without an active booking, cancelling does not need Armada.
  const failed = await courierTag()
  note.run('settlement', 'received')
  const cancelled = await app.fetch('/api/admin/orders/1/status', { method: 'PATCH', headers: { Authorization: `Bearer ${canceller.token}`, ...failed }, body: '{"status":"cancelled"}' })
  assert.equal(cancelled.status, 200)
})

it('refuses to pack or cancel an order that a colleague has booked since staff opened it', async () => {
  const canceller = await app.loginAs('staff', ['cancel_orders'])
  const cancel = (revision: object) => app.fetch('/api/admin/orders/1/status', { method: 'PATCH', headers: { Authorization: `Bearer ${canceller.token}`, ...revision }, body: '{"status":"cancelled"}' })
  const opened = await courierTag()
  assert.equal((await pack({ branch_key: 'qurain' }, { ...headers, ...opened })).status, 200)
  assert.equal((await cancel(opened)).status, 412)
  assert.equal((await read()).status, 'packed')
  await failDelivery('D1')
  assert.equal((await change('confirmed')).status, 200)
  const late = await pack({ branch_key: 'fahad' }, { ...headers, ...opened })
  assert.deepEqual([late.status, (await late.json() as { error: string }).error], [412, 'STALE_ORDER'])
  assert.equal(app.armada.bookings.length, 1)
  assert.equal((await cancel(await courierTag())).status, 200)
})

it('records refusals for the delivery and phone staff saw and keeps refused stock unavailable after clearing the block', async () => {
  const cashier = await app.loginAs('staff', ['record_payments_and_refunds'])
  const post = (action: string, revision: object, body = {}, token = headers.Authorization) => app.fetch(`/api/admin/orders/1/${action}`, { method: 'POST', headers: { Authorization: token, ...revision }, body: JSON.stringify(body) })
  app.db.exec(`DELETE FROM delivery_refusals;
    INSERT INTO order_items (order_id,product_id,quantity,unit_price) VALUES (1,3,1,15)`)
  assert.equal((await pack()).status, 200)
  await failDelivery('D1')
  const first = await tag()
  assert.equal((await post('refusal', first)).status, 200)
  assert.equal((await change('confirmed')).status, 200)
  app.armada.book = () => Response.json({ code: 'D2', status: 'pending' })
  assert.equal((await pack()).status, 200)
  await failDelivery('D2')
  assert.equal((await post('refusal', first)).status, 412)
  assert.equal(app.db.prepare('SELECT count(*) FROM delivery_refusals').pluck().get(), 1)
  assert.equal((await post('refusal', await tag())).status, 200)
  const clear = async (phone: string) => (await post('clear-cash-block', await tag(), { phone }, `Bearer ${cashier.token}`)).status
  assert.equal(await clear('50000099'), 412)
  assert.equal(await clear('50000002'), 200)

  assert.equal((await change('confirmed')).status, 200)
  const canceller = await app.loginAs('staff', ['cancel_orders'])
  const cancelled = await app.fetch('/api/admin/orders/1/status', { method: 'PATCH',
    headers: { Authorization: `Bearer ${canceller.token}`, ...await courierTag() }, body: '{"status":"cancelled"}' })
  assert.equal(cancelled.status, 200)
  assert.equal(app.db.prepare('SELECT stock FROM products WHERE id=3').pluck().get(), 0)
  assert.equal((await read()).history.some(event => event.new_value === 'dispatched'), false)
})
