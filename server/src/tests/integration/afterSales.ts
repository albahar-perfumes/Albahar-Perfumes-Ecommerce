import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createFullTestApp, type TestApp } from '../helpers.js'

describe('staff order actions', () => {
  let app: TestApp
  let packer: string
  let cashier: string
  before(async () => {
    app = await createFullTestApp()
    packer = (await app.loginAs('staff', ['pack_and_book_courier'])).token
    cashier = (await app.loginAs('staff', ['view_orders', 'record_payments_and_refunds'])).token
  })
  after(() => app.server.close())

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` })
  async function post(id: number, action: string, body = {}, token = cashier) {
    const revision = (await detail(id)).history[0]?.id ?? 0
    return app.fetch(`/api/admin/orders/${id}/${action}`, {
      method: 'POST', headers: { ...auth(token), 'If-Match': `"${revision}"` }, body: JSON.stringify(body),
    })
  }
  async function detail(id: number) {
    const result = await app.fetch(`/api/admin/orders/${id}`, { headers: auth(cashier) })
    return (await result.json() as { data: { status: string; payment_status: string; items: { id: number; quantity: number }[];
      history: { id: number; new_value: string; actor: string; note: string; amount: number; method: string; items?: { item_id: number; quantity: number }[] }[] } }).data
  }

  it('counts each failed delivery once across phone formats and accounts, then lets a cashier reset cash access', async () => {
    app.db.exec('UPDATE products SET price=10 WHERE id=2')
    const failed = (phone: string) => Number(app.db.prepare(`INSERT INTO orders(user_id,status,total,shipping_address)
      VALUES (1,'delivery_failed',13,?)`).run(JSON.stringify({ phone })).lastInsertRowid)
    const checkout = (phone: string, payment_method = 'cash_on_delivery') => app.fetch('/api/checkout', {
      method: 'POST', body: JSON.stringify({ guest_email: 'guest@test.com', phone, payment_method,
        address: { city: 'Kuwait', area: 'Salmiya', street: '3' }, items: [{ product_id: 2, quantity: 1 }] }),
    })
    const first = failed('5000 0002')
    const second = failed('+965-50000002')
    const refuse = (id: number) => post(id, 'refusal', {}, packer)
    assert.equal((await refuse(first)).status, 200)
    assert.equal((await refuse(first)).status, 409)
    const accepted = await checkout('50000002')
    assert.equal(accepted.status, 200)
    assert.equal((await refuse((await accepted.json() as { data: { order_id: number } }).data.order_id)).status, 409)
    assert.equal((await refuse(second)).status, 200)
    assert.equal((await post(first, 'clear-cash-block', {}, packer)).status, 403)
    const blocked = await checkout('00965 5000 0002')
    assert.equal(blocked.status, 400)
    assert.match(await blocked.text(), /CASH_BLOCKED/)
    assert.equal((await checkout('50000002', 'online')).status, 200)
    assert.equal((await checkout('50000003')).status, 200)
    assert.equal((await post(first, 'clear-cash-block')).status, 200)
    assert.equal((await refuse(first)).status, 409)
    assert.equal((await refuse(failed('50000002'))).status, 200)
    assert.equal((await checkout('+96550000002')).status, 200)
  })

  it('restocks only sealed units received within the window, once, even when a full return follows a partial one', async () => {
    const id = Number(app.db.prepare(`INSERT INTO orders(user_id,status,total,payment_status)
      VALUES (1,'dispatched',20,'paid')`).run().lastInsertRowid)
    app.db.prepare(`INSERT INTO order_items(order_id,product_id,variant_id,quantity,unit_price)
      VALUES (?,1,1,2,5),(?,2,NULL,1,10)`).run(id, id)
    const owner = await app.loginAs('owner')
    const stocks = async () => {
      const response = await app.fetch('/api/admin/products', { headers: auth(owner.token) })
      const { data } = await response.json() as { data: { id: number; effective_stock: number }[] }
      return data.find(p => p.id === 2)!.effective_stock
    }
    const variant = async () => (await (await app.fetch('/api/products/test-oud/variants')).json() as { data: { stock: number }[] }).data[0].stock
    const start = await stocks()
    const full = { sealed: true, branch: 'qurain', kind: 'full' }
    const receive = (body: object) => post(id, 'returns', body)
    assert.equal((await receive(full)).status, 409)
    const deliver = await app.fetch(`/api/admin/orders/${id}/status`, { method: 'PATCH', headers: auth(packer), body: '{"status":"delivered"}' })
    assert.equal(deliver.status, 200)
    assert.equal((await post(id, 'returns', full, packer)).status, 403)
    assert.equal((await receive({ ...full, sealed: false })).status, 400)
    const line = (await detail(id)).items.find(i => i.quantity === 2)!
    const one = { item_id: line.id, quantity: 1 }
    const partial = { ...full, kind: 'partial', items: [one] }
    assert.equal((await receive({ ...partial, items: [one, one] })).status, 409)
    assert.equal((await receive(partial)).status, 200)
    const order = await detail(id)
    assert.equal(order.status, 'delivered')
    assert.deepEqual(order.history[0].items, [one])
    assert.equal(await variant(), 6)
    assert.equal(await stocks(), start)
    assert.equal((await receive({ ...partial, items: [{ ...one, quantity: 2 }] })).status, 409)
    assert.equal((await receive(full)).status, 200)
    assert.equal((await receive(full)).status, 409)
    assert.deepEqual((await detail(id)).history.map(h => [h.new_value, h.actor, h.note]), [
      ['returned', 'staff', 'qurain'], ['partial_return', 'staff', 'qurain'], ['delivered', 'staff', null],
    ])
    assert.equal(await variant(), 7)
    assert.equal(await stocks(), start + 1)
  })

  it('measures the configured window from delivery, not order creation', async () => {
    const owner = await app.loginAs('owner')
    await app.fetch('/api/admin/settings', { method: 'PATCH', headers: auth(owner.token), body: '{"returnDays":2}' })
    const id = Number(app.db.prepare(`INSERT INTO orders(user_id,status,total) VALUES (1,'delivered',10)`).run().lastInsertRowid)
    app.db.prepare(`INSERT INTO order_history(order_id,field,new_value,actor,created_at)
      VALUES (?,'fulfilment','delivered','armada',datetime('now','-3 days'))`).run(id)
    app.db.prepare('INSERT INTO order_items(order_id,product_id,quantity,unit_price) VALUES (?,2,1,10)').run(id)
    const result = await post(id, 'returns', { sealed: true, branch: 'fahad', kind: 'full' })
    assert.match(await result.text(), /RETURN_WINDOW/)
  })

  it('adds refunds in fils without overpaying or marking a partial refund as Refunded', async () => {
    const id = Number(app.db.prepare(`INSERT INTO orders(user_id,status,payment_status,total) VALUES (1,'cancelled','paid',12.345)`).run().lastInsertRowid)
    const first = { amount: 10.001, method: 'cash', note: 'First instalment' }
    assert.equal((await post(id, 'refunds', first, packer)).status, 403)
    for (const fields of [{ amount: 0.0001 }, { amount: -1 }, { method: 'unknown' }, { note: ' ' }]) {
      assert.equal((await post(id, 'refunds', { ...first, ...fields })).status, 400)
    }
    assert.equal((await post(id, 'refunds', first)).status, 200)
    assert.equal((await detail(id)).payment_status, 'paid')
    const last = { amount: 2.344, method: 'bank_transfer', note: 'Final instalment' }
    assert.equal((await post(id, 'refunds', { ...last, amount: 2.345 })).status, 409)
    assert.equal((await post(id, 'refunds', last)).status, 200)
    assert.equal((await post(id, 'refunds', last)).status, 409)
    const order = await detail(id)
    assert.equal(order.payment_status, 'refunded')
    assert.deepEqual(order.history.filter(h => h.new_value === 'refund').map(({ amount, method, note }) => ({ amount, method, note })), [last, first])
  })

  it('reserves only the balance for uPayments and settles only the matching confirmed request', async () => {
    const id = Number(app.db.prepare(`INSERT INTO orders(user_id,status,payment_status,total,upi_status,upi_refund_order_id)
      VALUES (1,'returned','paid',12,'paid','provider-order')`).run().lastInsertRowid)
    const manual = { amount: 2, method: 'other', note: 'Branch credit' }
    const gateway = (amount: number) => app.fetch('/api/payment/refund', { method: 'POST', headers: auth(cashier),
      body: JSON.stringify({ order_id: id, amount, note: 'Sent to card' }) })
    const original = globalThis.fetch
    let match = false
    let sent = 0
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith('/create-refund')) {
        sent++
        return Response.json({ status: true, data: { orderId: 'request', refundOrderId: 'refund' } })
      }
      if (String(url).endsWith('/check-refund/provider-order')) return Response.json({ status: true,
        data: { refund: [{ order_id: match ? 'request' : 'other', status: 'Completed', is_refunded: true }] } })
      return original(url, init)
    }
    try {
      assert.equal((await post(id, 'refunds', manual)).status, 200)
      assert.equal((await gateway(12)).status, 400)
      assert.equal((await gateway(9.999)).status, 400)
      assert.equal((await gateway(10)).status, 200)
      assert.equal(sent, 1)
      assert.equal((await post(id, 'refunds', manual)).status, 409)
      assert.equal((await post(id, 'check-refund')).status, 409)
      assert.equal((await detail(id)).payment_status, 'paid')
      match = true
      assert.equal((await post(id, 'check-refund')).status, 200)
      assert.equal((await post(id, 'check-refund')).status, 409)
      const order = await detail(id)
      assert.equal(order.payment_status, 'refunded')
      assert.deepEqual(order.history.map(h => h.new_value), ['refunded', 'refund_confirmed', 'refund_pending', 'refund'])
    } finally { globalThis.fetch = original }
  })

  it('does not refund a paid order while the courier is still delivering it', async () => {
    const id = Number(app.db.prepare(`INSERT INTO orders(user_id,status,payment_status,total) VALUES (1,'dispatched','paid',20)`).run().lastInsertRowid)
    assert.equal((await post(id, 'refunds', { amount: 20, method: 'cash', note: 'Not yet returned' })).status, 409)
  })

  it('accepts each receipt or payout once per order revision, even if the original response was lost', async () => {
    const id = Number(app.db.prepare(`INSERT INTO orders(user_id,status,payment_status,total) VALUES (1,'delivered','paid',30)`).run().lastInsertRowid)
    app.db.prepare(`INSERT INTO order_history(order_id,field,new_value,actor) VALUES (?,'fulfilment','delivered','armada')`).run(id)
    app.db.prepare('INSERT INTO order_items(order_id,product_id,quantity,unit_price) VALUES (?,2,3,10)').run(id)
    const initial = await detail(id)
    const receipt = { kind: 'partial', sealed: true, branch: 'fahad', items: [{ item_id: initial.items[0].id, quantity: 1 }] }
    const payout = { amount: 5, method: 'cash', note: 'Branch payout' }
    for (const [action, data] of [['returns', receipt], ['refunds', payout]] as const) {
      const write = (revision: number) => app.fetch(`/api/admin/orders/${id}/${action}`, {
        method: 'POST', headers: { ...auth(cashier), 'If-Match': `"${revision}"` }, body: JSON.stringify(data),
      })
      const revision = (await detail(id)).history[0].id
      assert.equal((await write(revision)).status, 200)
      assert.equal((await write(revision)).status, 412)
      assert.equal((await write((await detail(id)).history[0].id)).status, 200)
    }
    assert.deepEqual((await detail(id)).history.map(h => h.new_value), ['refund', 'refund', 'partial_return', 'partial_return', 'delivered'])
  })
})
