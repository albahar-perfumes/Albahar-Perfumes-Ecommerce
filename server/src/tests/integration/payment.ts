import { describe, it, before, after, mock } from 'node:test'
import assert from 'node:assert'
import { createHmac } from 'node:crypto'
import { createFullTestApp, getLastUpayChargeBody, paymentFake, type TestApp } from '../helpers.js'

// Mirrors signOrderId in routes/payments/core.ts. Importing that module here
// would load it before createFullTestApp sets the uPayments env vars it reads.
const signOrderId = (orderId: number) =>
  createHmac('sha256', 'test-secret-for-integration-tests-32chars').update(String(orderId)).digest('hex')

describe('payment', () => {
  let app: TestApp
  let token: string

  before(async () => {
    app = await createFullTestApp()
    token = (await app.loginAs('customer')).token
  })
  after(() => { app.server.close() })

  const checkout = async (body: Record<string, unknown>, bearer: string | null = token) => {
    const res = await app.fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(bearer ? { 'Authorization': `Bearer ${bearer}` } : {}) },
      body: JSON.stringify(body),
    })
    return { res, json: await res.json() as any }
  }
  const customerCheckout = () => checkout({ items: [{ product_id: 1, variant_id: 1, quantity: 1 }], address_id: 1 })
  const orderRow = (id: number) => app.db.prepare('SELECT status, upi_status FROM orders WHERE id = ?').get(id) as { status: string; upi_status: string }
  const variantStock = () => (app.db.prepare('SELECT stock FROM product_variants WHERE id = 1').get() as { stock: number }).stock
  const paymentReturn = (query: string) => app.fetch(`/api/payment/return?${query}`, { redirect: 'manual' })

  it('saves the order source for cash and online checkout before redirect, or null for untagged orders', async () => {
    const reader = await app.loginAs('staff', ['view_orders'])
    const source = async (id: number) => {
      const response = await app.fetch(`/api/admin/orders/${id}`, { headers: { Authorization: `Bearer ${reader.token}` } })
      const { data } = await response.json() as { data: Record<string, unknown> }
      return [data.utm_source, data.utm_medium, data.utm_campaign]
    }
    app.db.exec('UPDATE products SET price=10, stock=3 WHERE id=3')
    const items = [{ product_id: 3, quantity: 1 }]
    const tags = { utm_source: 'tiktok', utm_medium: 'social', utm_campaign: 'شتاء' }
    const online = await checkout({ items, address_id: 1, ...tags })
    const id = online.json.data.order_id
    assert.deepStrictEqual(await source(id), ['tiktok', 'social', 'شتاء'])
    assert.doesNotMatch(JSON.stringify(getLastUpayChargeBody()), /utm_|tiktok|شتاء/)
    const result = await paymentReturn(`order_id=${id}&sig=${signOrderId(id)}&result=CAPTURED&track_id=track_123`)
    assert.match(result.headers.get('location') ?? '', /status=success/)
    assert.deepStrictEqual(await source(id), ['tiktok', 'social', 'شتاء'])

    const cash = await checkout({ items, payment_method: 'cash_on_delivery', guest_email: 'guest@example.test',
      address: { street: '3', city: 'Kuwait', area: 'Salmiya' }, phone: '50000012', ...tags }, null)
    assert.deepStrictEqual(await source(cash.json.data.order_id), ['tiktok', 'social', 'شتاء'])
    const untagged = await checkout({ items, address_id: 1 })
    assert.deepStrictEqual(await source(untagged.json.data.order_id), [null, null, null])
  })

  it('confirms a captured payment and serves the order items to the return page', async () => {
    const { res, json } = await customerCheckout()
    assert.strictEqual(res.status, 200)
    assert.ok(json.data.url.includes('upayments.com'))
    const orderId = json.data.order_id as number

    // Regression guard: a projection-shape mismatch used to send `name: undefined`,
    // which JSON-drops the key and makes uPayments reject the whole charge (422).
    assert.partialDeepStrictEqual(getLastUpayChargeBody(), { language: 'ar', products: [{ name: 'عود اختبار (حجم صغير)' }] })

    const sig = signOrderId(orderId)
    const ret = await paymentReturn(`order_id=${orderId}&sig=${sig}&result=CAPTURED&track_id=track_123`)
    assert.strictEqual(ret.status, 302)
    assert.match(ret.headers.get('location') ?? '', /status=success/)
    assert.deepStrictEqual(orderRow(orderId), { status: 'confirmed', upi_status: 'paid' })
    const admin = await app.loginAs('owner')
    const response = await app.fetch(`/api/admin/orders/${orderId}`, { headers: { Authorization: `Bearer ${admin.token}` } })
    const { data } = await response.json() as { data: { payment_status: string; history: Array<{ actor: string; field: string; old_value: string | null; new_value: string; created_at: string }> } }
    assert.equal(data.payment_status, 'paid')
    assert.ok(data.history.every(event => event.created_at))
    assert.deepEqual(data.history.map(h => [h.actor, h.field, h.old_value, h.new_value]), [
      ['gateway', 'fulfilment', 'placed', 'confirmed'], ['gateway', 'payment', 'pending', 'paid'],
      ['customer', 'payment', null, 'pending'], ['customer', 'fulfilment', null, 'placed'],
    ])

    const items = await (await app.fetch(`/api/payment/order-items?order_id=${orderId}&sig=${sig}`)).json() as any
    assert.strictEqual(items.data.items[0].name_en, 'Test Oud')
    assert.strictEqual(items.data.items[0].unit_price, 2000)
    const { total } = app.db.prepare('SELECT total FROM orders WHERE id = ?').get(orderId) as { total: number }
    assert.strictEqual(items.data.total, total)
  })

  it('cancels the order and restores stock when the payment is not captured', async () => {
    const before = variantStock()
    const { json } = await customerCheckout()
    assert.strictEqual(variantStock(), before - 1)

    const ret = await paymentReturn(`order_id=${json.data.order_id}&sig=${signOrderId(json.data.order_id)}&result=FAILED&track_id=failed`)
    assert.match(ret.headers.get('location') ?? '', /status=cancelled/)
    assert.deepStrictEqual(orderRow(json.data.order_id), { status: 'cancelled', upi_status: 'failed' })
    assert.strictEqual(variantStock(), before)
  })

  it('keeps stock reserved for processing payments until a terminal result arrives', async () => {
    const { json } = await customerCheckout()
    const id = json.data.order_id
    const reserved = variantStock()
    const ret = await paymentReturn(`order_id=${id}&sig=${signOrderId(id)}&result=PENDING&track_id=processing`)
    assert.match(ret.headers.get('location') ?? '', /status=pending/)
    assert.strictEqual(orderRow(id).upi_status, 'pending')
    assert.strictEqual(variantStock(), reserved)
    const session = await paymentReturn(`order_id=${id}&sig=${signOrderId(id)}`)
    assert.match(session.headers.get('location') ?? '', /status=pending/)
    assert.strictEqual(variantStock(), reserved, 'an unused sandbox payment link reports NOT CAPTURED')
    paymentFake.captured = true
    const status = await app.fetch(`/api/payment/status?order_id=${id}&sig=${signOrderId(id)}`)
    assert.deepStrictEqual(await status.json(), { ok: true, data: { status: 'success' } })
  })

  it('rejects a return callback with a forged signature', async () => {
    const { json } = await customerCheckout()
    const ret = await paymentReturn(`order_id=${json.data.order_id}&sig=${'0'.repeat(64)}&result=CAPTURED&track_id=t`)
    assert.match(ret.headers.get('location') ?? '', /status=error/)
    assert.strictEqual(orderRow(json.data.order_id).upi_status, 'pending')
  })

  for (const type of ['application/x-www-form-urlencoded', 'application/json']) {
    it(`confirms a capture via ${type} after the status API agrees`, async () => {
      const { json } = await checkout({ items: [{ product_id: 2, quantity: 1 }], address_id: 1 })
      const event = { requested_order_id: String(json.data.order_id), track_id: 'track_webhook', result: 'CAPTURED' }
      const res = await app.fetch('/api/payment/webhook', {
        method: 'POST',
        headers: { 'Content-Type': type },
        body: type === 'application/json' ? JSON.stringify(event) : new URLSearchParams(event).toString(),
      })
      assert.strictEqual(res.status, 200)
      // The webhook answers immediately and confirms in the background.
      for (let i = 0; i < 50 && orderRow(json.data.order_id).upi_status !== 'paid'; i++) {
        await new Promise((r) => setTimeout(r, 10))
      }
      assert.strictEqual(orderRow(json.data.order_id).upi_status, 'paid')
    })
  }

  it('uses the checkout language for the gateway and size even when the account language differs', async () => {
    const items = [{ product_id: 1, variant_id: 2, quantity: 1 }]
    const { res } = await checkout({ items, address_id: 1, locale: 'en' })
    assert.strictEqual(res.status, 200)
    assert.partialDeepStrictEqual(getLastUpayChargeBody(), { language: 'en', products: [{ name: 'Test Oud (Large)' }] })
    assert.strictEqual(app.db.prepare('SELECT locale FROM users WHERE id=1').pluck().get(), 'ar')
  })

  it('rejects an invalid delivery phone before charging or saving a Kuwait order', async () => {
    const address = { street: '3', city: 'Kuwait', area: 'Salmiya' }
    const items = [{ product_id: 2, quantity: 1 }]
    const state = () => app.db.prepare(`SELECT stock, (SELECT count(*) FROM orders) AS orders,
      (SELECT count(*) FROM addresses) AS addresses, (SELECT count(*) FROM redemptions) AS redemptions,
      (SELECT used_count FROM coupons WHERE code='PERCENT10') AS uses FROM products WHERE id=2`).get()
    const before = state()
    const charge = getLastUpayChargeBody()
    for (const buy_now of [undefined, true]) {
      const body = { address, items, buy_now, coupon_code: 'PERCENT10' }
      const guest = await checkout({ ...body, guest_email: 'guest@test.com', phone: 'abc' }, null)
      const account = await checkout({ ...body, phone: '5000000' })
      for (const { res, json } of [guest, account]) {
        assert.strictEqual(res.status, 400)
        assert.strictEqual(json.error, 'INVALID_PHONE')
      }
    }
    assert.deepStrictEqual(state(), before)
    assert.strictEqual(getLastUpayChargeBody(), charge)
  })

  it('only falls back to a saved delivery phone for the signed-in customer', async () => {
    app.db.exec("UPDATE users SET phone='5000 0001' WHERE id=1")
    const items = [{ product_id: 1, variant_id: 2, quantity: 1 }]
    const guest = { items, guest_email: 'customer@test.com', address: { street: '3', area: 'Salmiya' } }
    assert.strictEqual((await checkout(guest, null)).json.error, 'INVALID_PHONE')
    assert.strictEqual((await checkout({ ...guest, payment_method: 'cash_on_delivery' }, null)).json.error, 'CASH_PHONE')
    assert.strictEqual((await checkout({ items, address_id: 1, phone: '' })).json.error, 'INVALID_PHONE')
    const { res, json } = await checkout({ items, address_id: 1 })
    assert.strictEqual(res.status, 200)
    assert.partialDeepStrictEqual(getLastUpayChargeBody(), { customer: { mobile: '+96550000001' } })
    await app.fetch(`/api/orders/${json.data.order_id}/cancel`, { method: 'PATCH', headers: { Authorization: `Bearer ${token}` } })
  })

  it('accepts guest checkout with an email and inline address', async () => {
    const { res, json } = await checkout({
      items: [{ product_id: 1, variant_id: 1, quantity: 1 }],
      guest_email: 'guest@test.com',
      locale: 'ar',
      address: { street: 'Salem Al-Mubarak St', city: 'Kuwait', area: 'Salmiya', block: '10', building: 'Bldg 5', floor: '4', apartment: '42' },
    }, null)
    assert.strictEqual(res.status, 200, JSON.stringify(json))
    assert.ok(json.data.order_id > 0)
    assert.partialDeepStrictEqual(getLastUpayChargeBody(), { language: 'ar', products: [{ name: 'عود اختبار (حجم صغير)' }] })
    const order = app.db.prepare('SELECT shipping_address FROM orders WHERE id = ?').get(json.data.order_id) as { shipping_address: string }
    const address = JSON.parse(order.shipping_address)
    assert.deepStrictEqual([address.floor, address.apartment], ['4', '42'])
  })

  it('withholds the payment link when the customer cancels during the charge', async () => {
    const before = variantStock()
    const original = globalThis.fetch
    let started!: () => void, release!: () => void
    const ready = new Promise<void>(resolve => { started = resolve })
    const held = new Promise<void>(resolve => { release = resolve })
    globalThis.fetch = async (url, init) => {
      const response = await original(url, init)
      if (String(url).endsWith('/charge')) { started(); await held }
      return response
    }
    try {
      const pending = customerCheckout()
      await Promise.race([ready, pending.then(() => assert.fail('No charge request'))])
      const { order } = getLastUpayChargeBody() as { order: { id: string } }
      const id = Number(order.id)
      assert.strictEqual(variantStock(), before - 1)
      const cancel = await app.fetch(`/api/orders/${id}/cancel`, { method: 'PATCH', headers: { Authorization: `Bearer ${token}` } })
      assert.strictEqual(cancel.status, 200)
      assert.deepStrictEqual(orderRow(id), { status: 'cancelled', upi_status: 'cancelled' })
      assert.strictEqual(variantStock(), before)
      release()
      const { res, json } = await pending
      const session = app.db.prepare('SELECT upi_session_id FROM orders WHERE id=?').pluck().get(id)
      assert.deepStrictEqual([res.status, json.data?.url, session], [409, undefined, null])
      assert.strictEqual(variantStock(), before)

      const late = await paymentReturn(`order_id=${id}&sig=${signOrderId(id)}&track_id=late`)
      assert.match(late.headers.get('location') ?? '', /status=review/)
      assert.deepStrictEqual(orderRow(id), { status: 'cancelled', upi_status: 'paid' })
      assert.strictEqual(variantStock(), before)
    } finally { release(); globalThis.fetch = original }
  })

  it('restores stock once when the customer cancels and the gateway sends a cancellation later', async () => {
    const before = variantStock()
    const { json } = await customerCheckout()
    const id = json.data.order_id
    const cancel = await app.fetch(`/api/orders/${id}/cancel`, { method: 'PATCH', headers: { Authorization: `Bearer ${token}` } })
    assert.strictEqual(cancel.status, 200)
    await app.fetch(`/api/payment/cancel?order_id=${id}&sig=${signOrderId(id)}`, { redirect: 'manual' })
    assert.strictEqual(variantStock(), before)
    const status = await app.fetch(`/api/payment/status?order_id=${id}&sig=${signOrderId(id)}`)
    assert.deepStrictEqual(await status.json(), { ok: true, data: { status: 'cancelled', address_id: 1 } })
    for (let i = 0; i < 2; i++) {
      const late = await paymentReturn(`order_id=${id}&sig=${signOrderId(id)}&track_id=late`)
      assert.match(late.headers.get('location') ?? '', /status=review/)
    }
    assert.deepStrictEqual(orderRow(id), { status: 'cancelled', upi_status: 'paid' })
    assert.strictEqual(variantStock(), before)
    assert.strictEqual(app.db.prepare('SELECT * FROM webhook_errors WHERE order_id = ?').all(id).length, 1)
  })

  const plainCheckout = () => checkout({ items: [{ product_id: 2, quantity: 1 }], address_id: 1 })

  it('recovers legacy card attempts and refund IDs through the saved checkout session', async () => {
    const id = Number(app.db.prepare(`INSERT INTO orders (user_id,total,status,upi_status,upi_session_id,upi_track_id)
      VALUES (1,12,'placed','pending','legacy-session','old-track')`).run().lastInsertRowid)
    const original = globalThis.fetch
    const reads: string[] = []
    const transaction = {
      result: 'CAPTURED', merchant_requested_order_id: String(id), currency_type: 'KWD', total_price: '12.000',
      session_id: 'rotated', track_id: 'card-track', payment_id: 'card-payment', refund_order_id: 'card-refund',
    }
    globalThis.fetch = async (url, init) => {
      if (String(url).includes('/get-payment-status')) {
        reads.push(new URL(String(url)).search)
        return Response.json({ status: true, data: { transaction } })
      }
      if (String(url).endsWith('/create-refund')) {
        assert.equal(JSON.parse(String(init?.body)).orderId, 'card-refund')
        return Response.json({ status: true, data: { refundOrderId: 'request' } })
      }
      return original(url, init)
    }
    try {
      await paymentReturn(`order_id=${id}&sig=${signOrderId(id)}&track_id=untrusted`)
      assert.equal(orderRow(id).upi_status, 'paid')
      assert.deepEqual(app.db.prepare('SELECT upi_track_id FROM orders WHERE id=?').get(id), { upi_track_id: 'card-track' })
      app.db.prepare("UPDATE orders SET upi_refund_order_id=NULL, status='cancelled' WHERE id=?").run(id)
      const admin = await app.loginAs('owner')
      assert.equal((await app.fetch('/api/payment/refund', { method: 'POST', headers: { Authorization: `Bearer ${admin.token}` },
        body: JSON.stringify({ order_id: id, amount: 1 }) })).status, 200)
      assert.deepEqual(reads, ['?session_id=legacy-session', '?session_id=legacy-session'])
    } finally { globalThis.fetch = original }
  })

  it('accepts a rotated gateway session only for the exact checkout reference and amount', async () => {
    const { json } = await plainCheckout()
    const id = json.data.order_id
    const charge = getLastUpayChargeBody() as { reference: { id: string }; order: { amount: number } }
    const original = globalThis.fetch
    const transaction = {
      merchant_requested_order_id: String(id), reference: 'other-charge', session_id: 'gateway-session-after-card-selection',
      track_id: 'card-track', total_price: charge.order.amount.toFixed(3), currency_type: 'KWD', result: 'CAPTURED',
      payment_id: 'qa-paid', refund_order_id: 'qa-refund',
    }
    globalThis.fetch = async (url, init) => String(url).includes('/get-payment-status')
      ? Response.json({ status: true, data: { transaction } }) : original(url, init)
    const verify = () => paymentReturn(`order_id=${id}&sig=${signOrderId(id)}&track_id=card-track`)
    try {
      await verify()
      assert.equal(orderRow(id).upi_status, 'pending')
      transaction.reference = charge.reference.id
      transaction.total_price = '0.001'
      await verify()
      assert.equal(orderRow(id).upi_status, 'pending')
      transaction.total_price = charge.order.amount.toFixed(3)
      await verify()
      assert.equal(orderRow(id).upi_status, 'paid')
    } finally { globalThis.fetch = original }
  })

  it('uses the delivery phone for this purchase and allows a paid review after shipment', async () => {
    app.db.prepare("UPDATE users SET phone = '+96550000001' WHERE id = 1").run()
    const { json } = await checkout({ items: [{ product_id: 2, quantity: 1 }], address_id: 1, phone: '50000002' })
    const id = json.data.order_id
    const charge = getLastUpayChargeBody() as { customer: { mobile: string } }
    assert.equal(charge.customer.mobile, '+96550000002')
    assert.deepEqual(app.db.prepare('SELECT phone FROM users WHERE id=1').get(), { phone: '+96550000001' })
    app.db.prepare("UPDATE orders SET status='dispatched', payment_status='paid', upi_status='paid' WHERE id=?").run(id)
    const submit = () => app.fetch('/api/reviews/guest', { method: 'POST', body: JSON.stringify({ order_id: id, sig: signOrderId(id), product_id: 2, rating: 5, approved: 1 }) })
    assert.equal((await submit()).status, 201)
    assert.equal((await submit()).status, 409)
    assert.deepEqual(await (await app.fetch('/api/reviews?product_id=2')).json(), { ok: true, data: [] })
    assert.deepEqual(app.db.prepare('SELECT approved FROM reviews WHERE product_id = 2').get(), { approved: 0 })
  })

  it('does not open a payment link after the coupon is exhausted or the price changes', async () => {
    const previousCharge = getLastUpayChargeBody()
    const body = { items: [{ product_id: 2, quantity: 1 }], address_id: 1 }
    for (const extra of [{ coupon_code: 'EXHAUSTED' }, { expected_total: 100 }]) {
      const { res } = await checkout({ ...body, ...extra })
      assert.strictEqual(res.status, 400)
      assert.strictEqual(getLastUpayChargeBody(), previousCharge)
    }
  })

  it('tries a charge again after a quick error but not after a timeout', async () => {
    const original = globalThis.fetch
    const before = variantStock()
    const connect = Object.assign(new Error('Connect Timeout Error'), { name: 'ConnectTimeoutError' })
    let calls = 0
    let fail: () => Response = () => Response.json({}, { status: 503 })
    globalThis.fetch = async (url, init) => String(url).endsWith('/charge') && ++calls === 1 ? fail() : original(url, init)
    try {
      const { res, json } = await customerCheckout()
      assert.deepEqual([res.status, calls], [200, 2])
      await app.fetch(`/api/orders/${json.data.order_id}/cancel`, { method: 'PATCH', headers: { Authorization: `Bearer ${token}` } })
      for (const error of [new DOMException('Timed out', 'TimeoutError'), new TypeError('fetch failed', { cause: connect })]) {
        calls = 0
        fail = () => { throw error }
        assert.deepEqual([(await customerCheckout()).res.status, calls], [502, 1])
        const id = app.db.prepare('SELECT max(id) FROM orders').pluck().get() as number
        assert.deepEqual(orderRow(id), { status: 'cancelled', upi_status: 'gateway_error' })
        assert.equal(variantStock(), before)
      }
    } finally { globalThis.fetch = original }
  })

  // The return page asks about the whole session, which can still report an earlier declined attempt.
  it('sends the shopper on only after the payment check ends, even when it is slow', async () => {
    const { json } = await customerCheckout()
    const id = json.data.order_id
    const original = globalThis.fetch
    let started!: () => void, answer!: () => void
    const asked = new Promise<void>(resolve => { started = resolve })
    const held = new Promise<void>(resolve => { answer = resolve })
    globalThis.fetch = async (url, init) => {
      if (String(url).includes('/get-payment-status')) { started(); await held }
      return original(url, init)
    }
    mock.timers.enable({ apis: ['setTimeout'] })
    try {
      const back = paymentReturn(`order_id=${id}&sig=${signOrderId(id)}&track_id=slow`)
      await asked
      mock.timers.tick(30_000)
      await new Promise(resolve => { setImmediate(resolve) })
      answer()
      assert.match((await back).headers.get('location') ?? '', /status=success/)
      assert.deepEqual(orderRow(id), { status: 'confirmed', upi_status: 'paid' })
    } finally { answer(); mock.timers.reset(); globalThis.fetch = original }
  })

  it('prevents admin confirmation before payment and releases stock once on terminal ERROR', async () => {
    const { json } = await plainCheckout()
    const id = json.data.order_id
    const admin = await app.loginAs('owner')
    const result = await app.fetch(`/api/admin/orders/${id}/status`, { method: 'PATCH', headers: { Authorization: `Bearer ${admin.token}` }, body: JSON.stringify({ status: 'confirmed' }) })
    assert.strictEqual(result.status, 400)
    await paymentReturn(`order_id=${id}&sig=${signOrderId(id)}&track_id=terminal`)
    assert.deepStrictEqual(orderRow(id), { status: 'cancelled', upi_status: 'failed' })
  })

  it('bounds provider inquiries during repeated browser polling', async () => {
    const { json } = await plainCheckout()
    const id = json.data.order_id
    const before = paymentFake.reads
    for (let n = 0; n < 3; n++) await app.fetch(`/api/payment/status?order_id=${id}&sig=${signOrderId(id)}`)
    assert.strictEqual(paymentFake.reads - before, 1)
  })

  it('only submits a refund once across concurrent requests and lost responses', async () => {
    const admin = await app.loginAs('owner')
    const post = (id: number) => app.fetch('/api/payment/refund', { method: 'POST', headers: { Authorization: `Bearer ${admin.token}` }, body: JSON.stringify({ order_id: id, amount: 10 }) })
    const insert = app.db.prepare(`INSERT INTO orders (user_id, total, status, payment_status, upi_status, upi_refund_order_id) VALUES (1, 10, 'returned', 'paid', 'paid', 'fake-refund')`)
    const id = Number(insert.run().lastInsertRowid)
    const original = globalThis.fetch
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    let started!: () => void
    const ready = new Promise<void>(resolve => { started = resolve })
    let calls = 0
    let lost = false
    globalThis.fetch = async (input, init) => {
      if (String(input).endsWith('/check-refund/fake-refund')) return Response.json({ status: true,
        data: { refund: [{ order_id: 'verified-request', status: 'Completed', is_refunded: true }] } })
      if (!String(input).endsWith('/create-refund')) return original(input, init)
      calls++
      if (lost) throw new Error('Lost response')
      started()
      if (calls === 1) await held
      return Response.json({ status: true, data: { refundOrderId: 'test', refundArn: '123' } })
    }
    try {
      const first = post(id)
      await Promise.race([ready, first.then(() => assert.fail('No refund request'))])
      const second = await post(id)
      release()
      assert.equal((await first).status, 200)
      const detail = await app.fetch(`/api/admin/orders/${id}`, { headers: { Authorization: `Bearer ${admin.token}` } })
      const { data } = await detail.json() as { data: { payment_status: string; history: { new_value: string; amount: number; method: string; note: string }[] } }
      assert.equal(data.payment_status, 'paid', 'refund initiation is not settlement')
      const payment = () => app.fetch(`/api/payment/status?order_id=${id}&sig=${signOrderId(id)}`).then(r => r.json())
      assert.deepEqual(await payment(), { ok: true, data: { status: 'refund_pending' } })
      const [request] = data.history
      assert.deepEqual([request.new_value, request.amount, request.method, request.note], ['refund_pending', 10, 'original_card', 'uPayments'])
      assert.ok(!second.ok)
      assert.equal(calls, 1)
      assert.equal(app.db.prepare('SELECT * FROM refund_audit WHERE order_id=?').all(id).length, 1)
      lost = true
      const other = Number(insert.run().lastInsertRowid)
      assert.ok(!(await post(other)).ok)
      assert.ok(!(await post(other)).ok)
      assert.equal(calls, 2)
      const check = (reference: string) => app.fetch(`/api/admin/orders/${other}/check-refund`, { method: 'POST',
        headers: { Authorization: `Bearer ${admin.token}` }, body: JSON.stringify({ reference }) })
      assert.equal((await check('incorrect')).status, 409)
      assert.equal((await check('verified-request')).status, 200)
      const status = await app.fetch(`/api/payment/status?order_id=${other}&sig=${signOrderId(other)}`)
      assert.deepEqual(await status.json(), { ok: true, data: { status: 'refunded' } })
    } finally { release(); globalThis.fetch = original }
  })

  it('refuses refunds from customers', async () => {
    const res = await app.fetch('/api/payment/refund', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ order_id: 1, amount: 100 }),
    })
    assert.strictEqual(res.status, 403)
  })

  it('charges only the Buy Now size and quantity and leaves saved cart rows untouched', async () => {
    app.db.exec(`INSERT INTO cart(session_id, product_id, variant_id, quantity) VALUES ('1',1,2,1), ('1',2,NULL,2)`)
    const saved = () => app.db.prepare('SELECT * FROM cart ORDER BY id').all()
    const before = saved()
    const item = { product_id: 1, variant_id: 2, quantity: 2 }
    const extra = await checkout({ buy_now: true, items: [item, { product_id: 2, quantity: 1 }], address_id: 1 })
    assert.strictEqual(extra.res.status, 400)

    const { res, json } = await checkout({ buy_now: true, items: [item], address_id: 1,
      expected_prices: [{ price: 3000, list_price: null }], expected_total: 6003 })
    assert.strictEqual(res.status, 200)
    const id = json.data.order_id
    const query = `order_id=${id}&sig=${signOrderId(id)}`
    const status = await app.fetch(`/api/payment/status?${query}`)
    assert.deepStrictEqual(await status.json(), { ok: true, data: { status: 'pending', buy_now: item } })
    await paymentReturn(`${query}&track_id=track_123`)
    const receipt = await app.fetch(`/api/payment/order-items?${query}`)
    const { data } = await receipt.json() as { data: { total: number; items: { product_id: number; variant_name_en: string; quantity: number }[] } }
    assert.strictEqual(data.total, 6003)
    assert.deepStrictEqual(data.items.map(i => [i.product_id, i.variant_name_en, i.quantity]), [[1, 'Large', 2]])
    assert.deepStrictEqual(saved(), before)
  })
})
