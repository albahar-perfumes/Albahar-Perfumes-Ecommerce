import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createOrder } from '../../../lib/createOrder.js'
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
    return (await result.json() as { data: { status: string; payment_status: string; refundable_fils: number | null; items: { id: number; variant_id: number | null; quantity: number }[];
      history: { id: number; new_value: string; actor: string; note: string; amount: number; method: string; items?: { item_id: number; quantity: number; stock_held: number }[] }[] } }).data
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
    assert.deepEqual(order.history[0].items, [{ ...one, stock_held: 0 }])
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

  it('limits cash and card refunds to the bottles received until the whole order comes back', async () => {
    const id = Number(app.db.prepare(`INSERT INTO orders(user_id,status,payment_status,total,upi_status,upi_refund_order_id)
      VALUES (1,'delivered','paid',30,'paid','three-bottles')`).run().lastInsertRowid)
    app.db.prepare(`INSERT INTO order_history(order_id,field,new_value,actor) VALUES (?,'fulfilment','delivered','armada')`).run(id)
    const line = app.db.prepare('INSERT INTO order_items(order_id,product_id,quantity,unit_price) VALUES (?,2,3,10)').run(id)
    const full = { kind: 'full', sealed: true, branch: 'fahad' }
    const one = { ...full, kind: 'partial', items: [{ item_id: line.lastInsertRowid, quantity: 1 }] }
    const cash = (amount: number) => post(id, 'refunds', { amount, method: 'cash', note: 'Branch payout' })

    assert.equal((await post(id, 'returns', one)).status, 200)
    assert.equal((await detail(id)).refundable_fils, 10000)
    assert.equal((await cash(30)).status, 409)
    const card = await app.fetch('/api/payment/refund', { method: 'POST', headers: auth(cashier),
      body: JSON.stringify({ order_id: id, amount: 30 }) })
    assert.equal(card.status, 400)
    assert.equal((await cash(10)).status, 200)
    assert.equal((await detail(id)).payment_status, 'paid')
    assert.equal((await post(id, 'returns', one)).status, 200)
    assert.equal((await detail(id)).refundable_fils, 10000)
    assert.equal((await cash(10.001)).status, 409)
    assert.equal((await post(id, 'returns', full)).status, 200)
    assert.equal((await cash(20)).status, 200)
    assert.equal((await detail(id)).payment_status, 'refunded')
  })

  it('limits Kuwait returns to the amount paid after a discount code skips sale items', async () => {
    app.db.exec(`UPDATE product_variants SET price=10 WHERE id=1;
      UPDATE products SET price=20 WHERE id=2;
      INSERT INTO sales(id,name,type,value,starts_at) VALUES (1,'Musk','percentage',50,'2020-01-01');
      INSERT INTO sale_targets(sale_id,product_id) VALUES (1,2);
      INSERT INTO coupons(code,type,value) VALUES ('FREE','percentage',100),('FIVE','fixed',5)`)
    const place = (couponCode: string, quantity: number) => {
      const order = createOrder({ userId: 1, shippingFee: 3, couponCode, items: [
        { product_id: 1, variant_id: 1, quantity }, { product_id: 2, quantity: 1 },
      ] })
      app.db.prepare(`UPDATE orders SET status='delivered', payment_status='paid', upi_status='paid', upi_refund_order_id='paid' WHERE id=?`).run(order.orderId)
      app.db.prepare(`INSERT INTO order_history(order_id,field,new_value,actor) VALUES (?,'fulfilment','delivered','armada')`).run(order.orderId)
      return order
    }
    const receive = async (id: number, quantity: number) => {
      const line = (await detail(id)).items.find(i => i.variant_id === 1)!
      assert.equal((await post(id, 'returns', { kind: 'partial', sealed: true, branch: 'fahad', items: [{ item_id: line.id, quantity }] })).status, 200)
      return (await detail(id)).refundable_fils
    }
    const { orderId, grandTotal } = place('FREE', 1)
    assert.equal(grandTotal, 13)
    assert.equal(await receive(orderId, 1), 0)
    assert.equal((await post(orderId, 'refunds', { amount: 10, method: 'cash', note: 'Branch payout' })).status, 409)
    const card = await app.fetch('/api/payment/refund', { method: 'POST', headers: auth(cashier),
      body: JSON.stringify({ order_id: orderId, amount: 10 }) })
    assert.equal(card.status, 400)
    assert.deepEqual(await card.json(), { ok: false, error: 'Order no longer available for refund' })
    const uneven = place('FIVE', 3)
    assert.equal(await receive(uneven.orderId, 1), 8334)
    assert.equal(await receive(uneven.orderId, 2), 25000)
  })

  it('uses the saved discount for the returned line of an international order', async () => {
    const lines = [{ product_id: 1, quantity: 1, unitPrice: 10, paidFils: 10000 },
      { product_id: 2, quantity: 3, unitPrice: 10, paidFils: 25000 }]
    const id = Number(app.db.prepare(`INSERT INTO orders(user_id,status,payment_status,total,country,discount,shipping_fee,export_data)
      VALUES (1,'delivered','paid',41,'SA',5,6,?)`).run(JSON.stringify({ lines })).lastInsertRowid)
    app.db.prepare(`INSERT INTO order_history(order_id,field,new_value,actor) VALUES (?,'fulfilment','delivered','pack_n_move')`).run(id)
    const line = app.db.prepare('INSERT INTO order_items(order_id,product_id,quantity,unit_price) VALUES (?,1,1,10),(?,2,3,10)').run(id, id)
    const requested = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10)
    const receive = (quantity: number) => post(id, 'returns', { kind: 'partial', sealed: true, branch: 'fahad', requested,
      items: [{ item_id: line.lastInsertRowid, quantity }] })
    assert.equal((await receive(1)).status, 200)
    assert.equal((await detail(id)).refundable_fils, 8334)
    assert.equal((await receive(2)).status, 200)
    assert.equal((await detail(id)).refundable_fils, 25000)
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

  it('holds returns for replacement products of the same size but restocks a corrected SKU', async () => {
    app.db.exec(`UPDATE products SET stock=5, volume='30 ml' WHERE id IN (2,3);
      UPDATE product_variants SET stock=5 WHERE id=1`)
    const { orderId: id } = createOrder({ userId: 1, items: [
      { product_id: 1, variant_id: 1, quantity: 2 }, { product_id: 2, quantity: 2 }, { product_id: 3, quantity: 1 },
    ] })
    app.db.exec(`UPDATE orders SET status='delivered', payment_status='paid' WHERE id=${id};
      INSERT INTO order_history(order_id,field,new_value,actor) VALUES (${id},'fulfilment','delivered','armada');
      UPDATE products SET sku='ROSE-' || id, name_en='Red Rose', name_ar='ورد أحمر' WHERE id IN (1,2);
      UPDATE products SET sku='CORRECTED' WHERE id=3`)

    const result = await post(id, 'returns', { kind: 'full', sealed: true, branch: 'fahad' })
    assert.deepEqual(await result.json(), { ok: true, data: { stock_held: true } })
    assert.deepEqual(app.db.prepare('SELECT stock FROM products WHERE id IN (2,3) ORDER BY id').pluck().all(), [3, 5])
    assert.equal(app.db.prepare('SELECT stock FROM product_variants WHERE id=1').pluck().get(), 3)
  })

  it('holds returned bottles for manual stock adjustment when their size changed or product stock is hidden', async () => {
    app.db.exec(`UPDATE products SET stock=5, volume='30 ml', price=10 WHERE id IN (2,3);
      UPDATE product_variants SET stock=5 WHERE id IN (1,2)`)
    const { orderId: id } = createOrder({ userId: 1, items: [
      { product_id: 3, quantity: 2 }, { product_id: 2, quantity: 1 },
      { product_id: 1, variant_id: 1, quantity: 1 }, { product_id: 1, variant_id: 2, quantity: 1 },
    ] })
    app.db.exec(`UPDATE orders SET status='delivered', payment_status='paid' WHERE id=${id};
      INSERT INTO order_history(order_id,field,new_value,actor) VALUES (${id},'fulfilment','delivered','armada');
      UPDATE products SET volume='60 ml' WHERE id=3;
      INSERT INTO product_variants(product_id,name_en,name_ar,sku,stock) VALUES (2,'30 ml','30 مل','FIRST',1);
      UPDATE product_variants SET name_ar='حجم متوسط' WHERE id=1`)
    const full = { kind: 'full', sealed: true, branch: 'fahad' }
    const items = (await detail(id)).items
    const changed = items.find(i => i.quantity === 2)!
    const partial = await post(id, 'returns', { ...full, kind: 'partial', items: [{ item_id: changed.id, quantity: 1 }] })
    assert.equal(partial.status, 200)
    assert.equal((await detail(id)).refundable_fils, 10000)
    assert.equal((await post(id, 'returns', full)).status, 200)
    assert.deepEqual(app.db.prepare('SELECT stock FROM products WHERE id IN (2,3) ORDER BY id').pluck().all(), [4, 3])
    assert.deepEqual(app.db.prepare('SELECT stock FROM product_variants ORDER BY id').pluck().all(), [4, 5, 1])
    assert.deepEqual(await partial.json(), { ok: true, data: { stock_held: true } })
    app.db.exec("UPDATE products SET volume='30 ml' WHERE id=3")
    const { history } = await detail(id)
    assert.deepEqual(history[1].items, [{ item_id: changed.id, quantity: 1, stock_held: 1 }])
    assert.deepEqual(history[0].items, items.map(i => ({ item_id: i.id, quantity: 1, stock_held: i.variant_id === 2 ? 0 : 1 })))
  })
})
