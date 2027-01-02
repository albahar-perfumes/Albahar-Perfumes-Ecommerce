import { after, before, it } from 'node:test'
import assert from 'node:assert/strict'
import { createFullTestApp, type TestApp } from './helpers.js'

let app: TestApp
let staff: { token: string; userId: number }
let customer: { token: string }
before(async () => {
  app = await createFullTestApp()
  app.db.exec('UPDATE products SET price=10, stock=20 WHERE id=2')
  staff = await app.loginAs('staff', ['view_orders', 'mark_settlements_received'])
  customer = await app.loginAs('customer')
})
after(() => app.server.close())

const auth = ({ token }: { token: string }) => ({ Authorization: `Bearer ${token}` })
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kuwait' })
async function checkout(payment_method = 'cash_on_delivery') {
  const response = await app.fetch('/api/checkout', { method: 'POST', headers: auth(customer),
    body: JSON.stringify({ address_id: 1, phone: '50000002', payment_method, items: [{ product_id: 2, quantity: 1 }] }) })
  assert.equal(response.status, 200)
  return (await response.json() as { data: { order_id: number; sig: string } }).data
}
function paymentTag(ids: number[]) {
  const latest = app.db.prepare("SELECT MAX(id) FROM order_history WHERE order_id = ? AND field = 'payment'").pluck()
  return `"${ids.map(id => `${id}:${latest.get(id) ?? 0}`).join(',')}"`
}
const receive = (order_ids: number[], received_on: string, user = staff) => app.fetch('/api/admin/orders/settlements', {
  method: 'POST', headers: { ...auth(user), 'If-Match': paymentTag(order_ids) }, body: JSON.stringify({ order_ids, received_on }),
})

it('counts only matching orders when filtering payment method and settlement together', async () => {
  const cash = await checkout()
  const online = await checkout('online')
  const list = async (query: string) => {
    const response = await app.fetch(`/api/admin/orders?${query}`, { headers: auth(staff) })
    const result = await response.json() as { total: number; data: { id: number }[] }
    return [result.total, ...result.data.map(o => o.id)]
  }
  assert.deepEqual(await list('payment_method=online'), [1, online.order_id])
  assert.deepEqual(await list('settlement_status=pending'), [1, cash.order_id])
  assert.deepEqual(await list('payment_status=paid&payment_method=cash_on_delivery'), [0])
  assert.equal((await receive([cash.order_id], today)).status, 200)
  assert.deepEqual(await list('payment_method=online&settlement_status=received'), [0])
  assert.deepEqual(await list('status=confirmed&payment_method=cash_on_delivery&settlement_status=received'), [1, cash.order_id])
})

it('records one transfer on each cash order or rejects the whole selection', async () => {
  const first = await checkout()
  const second = await checkout()
  const online = await checkout('online')
  const ids = [first.order_id, second.order_id]
  const date = today
  const cashier = await app.loginAs('staff', ['view_orders', 'record_payments_and_refunds'])
  assert.equal((await receive(ids, date, cashier)).status, 403)
  const unversioned = await app.fetch('/api/admin/orders/settlements', { method: 'POST', headers: auth(staff), body: JSON.stringify({ order_ids: ids, received_on: date }) })
  assert.equal(unversioned.status, 412)
  assert.equal((await receive(ids, '2025-02-29')).status, 400)
  assert.equal((await receive(ids, '2999-01-01')).status, 400)
  assert.equal((await receive(ids, '2000-01-01')).status, 409)
  assert.equal((await receive([...ids, online.order_id], date)).status, 409)
  assert.equal((await receive(ids, date)).status, 200)
  assert.equal((await receive(ids, date)).status, 409)
  for (const id of ids) {
    const response = await app.fetch(`/api/admin/orders/${id}`, { headers: auth(staff) })
    const { data } = await response.json() as { data: { history: { field: string }[] } }
    assert.partialDeepStrictEqual(data, { settlement_status: 'received', settlement_received_on: date, payment_status: 'pending' })
    const history = data.history.filter(e => e.field === 'settlement')
    assert.equal(history.length, 2)
    assert.partialDeepStrictEqual(history[0], { actor: 'staff', staff_id: staff.userId, old_value: 'pending', new_value: 'received', note: date })
  }
})

it('does not date a migrated order at its later confirmation', async () => {
  const id = app.db.prepare(`INSERT INTO orders(user_id,total,status) VALUES (1,5,'placed')`).run().lastInsertRowid
  app.db.prepare(`INSERT INTO order_history(order_id,field,old_value,new_value,actor,note)
    VALUES (?,'fulfilment','pending','placed','system','migration')`).run(id)
  const owner = await app.loginAs('owner')
  const result = await app.fetch(`/api/admin/orders/${id}/status`, { method: 'PATCH', headers: auth(owner), body: '{"status":"confirmed"}' })
  assert.equal(result.status, 200)
  const response = await app.fetch(`/api/orders/${id}/tracking`, { headers: auth(customer) })
  const { data } = await response.json() as { data: { steps: { status: string }[] } }
  assert.deepEqual(data.steps.map(step => step.status), ['confirmed'])
})

it('shares only fulfilment times with the customer and signed guest, even after settlement', async () => {
  const { order_id: id, sig } = await checkout()
  assert.equal((await receive([id], today)).status, 200)
  const path = `/api/orders/${id}/tracking`
  const signed = `${path}?sig=${sig}`
  const other = await app.loginAs('owner')
  assert.equal((await app.fetch(path)).status, 404)
  assert.equal((await app.fetch(`${path}?sig=invalid`)).status, 404)
  assert.equal((await app.fetch(signed, { headers: auth(other) })).status, 404)
  const admin = await app.fetch(`/api/admin/orders/${id}`, { headers: auth(staff) })
  const { data } = await admin.json() as { data: { history: { field: string; created_at: string }[] } }
  const time = data.history.find(e => e.field === 'fulfilment')!.created_at
  for (const response of [await app.fetch(path, { headers: auth(customer) }), await app.fetch(signed)]) {
    assert.deepEqual(await response.json(), { ok: true, data: { id, status: 'confirmed', country: 'KW', duties: null, estimate: null, delivery_tracking_url: null,
      steps: [{ status: 'placed', time }, { status: 'confirmed', time }] } })
  }
  for (const url of ['/api/orders', `/api/orders/${id}`, `/api/payment/status?order_id=${id}&sig=${sig}`]) {
    const response = await app.fetch(url, { headers: auth(customer) })
    assert.equal(response.status, 200)
    assert.doesNotMatch(await response.text(), /settlement|received_on/i)
  }
})
