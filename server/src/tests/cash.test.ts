import { after, before, it } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { createFullTestApp, getLastUpayChargeBody, type TestApp } from './helpers.js'

let app: TestApp
let owner: { Authorization: string }
let customer: { Authorization: string }
before(async () => {
  process.env.ARMADA_BRANCH_FAHAD = 'b'.repeat(24)
  process.env.KAPSO_API_KEY = process.env.KAPSO_PHONE_NUMBER_ID = 'fixture'
  process.env.WHATSAPP_NOTIFY_NUMBER = '96500000000'
  app = await createFullTestApp()
  app.db.exec('UPDATE products SET price=12.345 WHERE id=2')
  owner = { Authorization: `Bearer ${(await app.loginAs('owner')).token}` }
  customer = { Authorization: `Bearer ${(await app.loginAs('customer')).token}` }
})
after(() => app.server.close())

const address = { city: 'Kuwait', area: 'السالمية', street: '3', block: '1' }
const checkout = (fields: object = {}, headers = {}) => app.fetch('/api/checkout', { method: 'POST', headers,
  body: JSON.stringify({ payment_method: 'cash_on_delivery', phone: '50000002', guest_email: 'guest@test.com',
    items: [{ product_id: 2, quantity: 1 }], address, ...fields }) })
async function read(id: number) {
  const response = await app.fetch(`/api/admin/orders/${id}`, { headers: owner })
  return (await response.json() as { data: { status: string; payment_status: string; payment_method: string; total: number; shipping_fee: number;
    settlement_status: string | null; settlement_received_on: string | null;
    history: { id: number; field: string; new_value: string; actor: string; staff_id: number; old_value: string; note: string; created_at: string }[] } }).data
}

it('checks the destination and final total before confirming a guest cash order without charging online', async () => {
  const limit = (cashOrderLimit: number) => app.fetch('/api/admin/settings', { method: 'PATCH', headers: owner, body: JSON.stringify({ cashOrderLimit }) })
  assert.equal((await limit(15.344)).status, 200)
  assert.match(await (await checkout({ expected_total: 12 })).text(), /CHECKOUT_TOTAL_CHANGED/)
  const charge = getLastUpayChargeBody()
  const over = await checkout({ total: 1 })
  assert.equal(over.status, 400)
  assert.match(await over.text(), /CASH_LIMIT/)
  assert.equal((await limit(15.345)).status, 200)
  for (const destination of [{ ...address, city: 'Dubai' }, { ...address, area: 'Riyadh' }, { ...address, country: 'SA' },
    { ...address, latitude: 25.2, longitude: 55.3 }, { ...address, latitude: 28.99, longitude: 46.7 },
    { ...address, city: 'Riyadh', latitude: 29.339, longitude: 48.076 },
    { ...address, country_code: 'SA', latitude: 29.339, longitude: 48.076 }]) {
    const quote = await app.fetch('/api/delivery/estimate', { method: 'POST', body: JSON.stringify({ address: destination }) })
    assert.equal((await quote.json() as { data: { kuwait_address: boolean } }).data.kuwait_address, false)
    const rejected = await checkout({ address: destination })
    assert.equal(rejected.status, 400)
    assert.match(await rejected.text(), /CASH_ADDRESS/)
  }
  assert.equal(app.armada.alerts.length, 0)
  const result = await checkout({ expected_total: 15.345 })
  assert.equal(result.status, 200)
  const { data } = await result.json() as { data: { order_id: number; sig: string; url?: string } }
  assert.ok(!data.url)
  const order = await read(data.order_id)
  assert.deepEqual([order.status, order.payment_status, order.payment_method, order.shipping_fee, order.total], ['confirmed', 'pending', 'cash_on_delivery', 3, 15.345])
  assert.deepEqual(order.history.map(e => [e.field, e.new_value, e.actor]), [
    ['settlement', 'pending', 'system'], ['payment', 'pending', 'customer'], ['fulfilment', 'confirmed', 'customer'],
  ])
  assert.equal(app.armada.alerts.length, 1)
  assert.ok(app.armada.alerts[0].includes(`#${data.order_id}`))
  assert.match(app.armada.alerts[0], /الدفع عند الاستلام/)
  const status = await app.fetch(`/api/payment/status?order_id=${data.order_id}&sig=${data.sig}`)
  assert.deepEqual(await status.json(), { ok: true, data: { status: 'cash_on_delivery', order_status: 'confirmed' } })
  const items = () => app.fetch(`/api/payment/order-items?order_id=${data.order_id}&sig=${data.sig}`)
  assert.partialDeepStrictEqual(await (await items()).json(), { ok: true, data: { order_id: data.order_id, total: 15.345, items: [{ product_id: 2, quantity: 1, unit_price: 12.345 }] } })
  assert.equal(getLastUpayChargeBody(), charge)
  assert.equal(app.armada.bookings.length, 0)
  const cancelled = await app.fetch(`/api/admin/orders/${data.order_id}/status`, { method: 'PATCH', headers: owner, body: '{"status":"cancelled"}' })
  assert.equal(cancelled.status, 200)
  const reopened = await app.fetch(`/api/payment/status?order_id=${data.order_id}&sig=${data.sig}`)
  assert.partialDeepStrictEqual(await reopened.json(), { ok: true, data: { status: 'cancelled' } })
  assert.equal((await items()).status, 404)
})

it('uses the saved destination and charges the same fee, then records cash once on verified delivery', async () => {
  const saved = await app.fetch('/api/addresses', { headers: customer, method: 'POST', body: JSON.stringify({ ...address, city: 'Dubai' }) })
  const foreign = (await saved.json() as { data: { id: number } }).data
  assert.equal((await checkout({ address_id: foreign.id }, customer)).status, 400)
  assert.equal((await checkout({ address_id: 1, guest_email: 'customer@test.com' })).status, 400)
  const ids: number[] = []
  let confirmation = ''
  for (const payment_method of ['online', 'cash_on_delivery']) {
    const result = await checkout({ address_id: 1, payment_method, expected_total: 15.345 }, customer)
    assert.equal(result.status, 200)
    const { data } = await result.json() as { data: { order_id: number; sig?: string } }
    ids.push(data.order_id)
    if (data.sig) confirmation = `/api/payment/status?order_id=${data.order_id}&sig=${data.sig}`
  }
  const [online, id] = ids
  assert.equal((await read(online)).settlement_status, null)
  assert.equal((await read(online)).shipping_fee, (await read(id)).shipping_fee)
  const prepay = await app.fetch(`/api/admin/orders/${id}/pay`, { method: 'PATCH', headers: owner })
  assert.equal(prepay.status, 409, 'staff cannot bypass cash collection before delivery')
  const link = 'https://track.example/CASH1'
  app.armada.book = () => Response.json({ code: 'CASH1', status: 'pending', logistics: { tracking_url: link } })
  const pack = await app.fetch('/api/delivery/dispatch', { method: 'POST', headers: owner, body: JSON.stringify({ order_id: id, branch_key: 'fahad' }) })
  assert.equal(pack.status, 200)
  for (const url of ['/api/orders', `/api/orders/${id}`, `/api/orders/${id}/tracking`]) {
    const response = await app.fetch(url, { headers: customer })
    assert.equal(response.status, 200)
    assert.doesNotMatch(await response.text(), /track\.example/)
  }
  const [booking] = app.armada.bookings
  assert.deepEqual(booking.payment, { amount: 15.345, type: 'cash' })
  for (const [index, status] of ['en_route', 'completed', 'completed'].entries()) {
    app.armada.deliveries.set('CASH1', { code: 'CASH1', reference: booking.reference, status })
    await app.fetch('/api/delivery/webhook', { method: 'POST', headers: { 'x-armada-webhook-topic': 'order.updated', 'x-armada-webhook-id': `cash-${index}` }, body: JSON.stringify({ code: 'CASH1', status }) })
    await new Promise<void>(resolve => setImmediate(resolve))
    const order = await read(id)
    assert.equal(order.settlement_status, 'pending')
    assert.equal(order.settlement_received_on, null)
    const result = await app.fetch(`/api/orders/${id}/tracking`, { headers: customer })
    const { data } = await result.json() as { data: { steps: { status: string; time: string }[]; delivery_tracking_url: string } }
    assert.equal(data.delivery_tracking_url, link)
    const history = order.history.filter(e => e.field === 'fulfilment').reverse()
    assert.deepEqual(data.steps, [{ status: 'placed', time: history[0].created_at }, ...history.map(e => ({ status: e.new_value, time: e.created_at }))])
    assert.deepEqual([order.status, order.payment_status], index === 0 ? ['dispatched', 'pending'] : ['delivered', 'paid'])
  }
  assert.deepEqual((await read(id)).history.filter(e => e.new_value === 'paid').map(e => e.actor), ['armada'])
  assert.deepEqual(await (await app.fetch(confirmation)).json(), { ok: true, data: { status: 'cash_paid', order_status: 'delivered' } })
  assert.equal((await app.fetch(confirmation.replace('status', 'order-items'))).status, 200)
  const correction = await app.fetch(`/api/admin/orders/${id}/cash-payment`, {
    method: 'POST', headers: { ...owner, 'If-Match': `"${(await read(id)).history[0].id}"` },
    body: JSON.stringify({ payment_status: 'pending', note: 'Driver did not collect' }),
  })
  assert.equal(correction.status, 200)
  assert.deepEqual(await (await app.fetch(confirmation)).json(), { ok: true, data: { status: 'cash_on_delivery', order_status: 'delivered' } })
  const sig = createHmac('sha256', 'test-secret-for-integration-tests-32chars').update(String(online)).digest('hex')
  const unpaid = await app.fetch(`/api/payment/order-items?order_id=${online}&sig=${sig}`)
  assert.equal(unpaid.status, 404, 'an unpaid online order is not a purchase')
})

it('quotes and books a Kuwait map location even when the district spelling is missing from the area list', async () => {
  const location = { latitude: 29.2392, longitude: 48.0778 }
  for (const area of ['Masayel', 'المسايل', 'Al Masayel Block 2']) {
    const destination = { ...address, ...location, area, building: '42' }
    const quote = await app.fetch('/api/delivery/estimate', { method: 'POST', body: JSON.stringify({ address: destination }) })
    assert.equal((await quote.json() as { data: { kuwait_address: boolean } }).data.kuwait_address, true)
    const result = await checkout({ address: destination })
    assert.equal(result.status, 200)
    const { data } = await result.json() as { data: { order_id: number } }
    app.armada.book = () => Response.json({ code: `D${data.order_id}`, status: 'pending' })
    const pack = await app.fetch('/api/delivery/dispatch', { method: 'POST', headers: owner, body: JSON.stringify({ order_id: data.order_id, branch_key: 'fahad' }) })
    assert.equal(pack.status, 200)
    assert.partialDeepStrictEqual(app.armada.bookings.at(-1), { destination_format: 'location_format', destination: { ...location, first_line: `${area}, 1, 3, 42` } })
  }
})

it('confirms a direct cash attempt once across concurrent retries and rejects reuse for another order', async () => {
  app.db.exec('UPDATE product_variants SET price=4 WHERE id=1')
  const item = { product_id: 1, variant_id: 1, quantity: 2 }
  const fields = { buy_now: true, cash_attempt: '8326741d-1506-485b-a3d2-cb647710077f', items: [item], expected_total: 11 }
  const alerts = app.armada.alerts.length
  const [first, retry] = await Promise.all([checkout(fields), checkout(fields)])
  assert.equal(first.status, 200)
  const confirmed = await first.json()
  assert.deepEqual(await retry.json(), confirmed)
  assert.equal(app.armada.alerts.length, alerts + 1)
  const sizes = await app.fetch('/api/products/1/variants')
  assert.partialDeepStrictEqual(await sizes.json(), { data: [{ id: 1, stock: 3 }] })
  for (const different of [{ guest_email: 'other@example.test' }, { items: [{ ...item, quantity: 1 }] }, { phone: '50000001' }]) {
    assert.equal((await checkout({ ...fields, ...different })).status, 409)
  }
  assert.equal((await checkout(fields, customer)).status, 409)
  assert.equal((await checkout({ ...fields, cash_attempt: '0998b68a-258f-4bb4-a53e-e35f97e725a1' })).status, 200)
  const recover = (extra: object = {}, headers = {}) => app.fetch('/api/checkout/cash-attempt', {
    method: 'POST', headers, body: JSON.stringify({ cash_attempt: fields.cash_attempt, guest_email: 'guest@test.com', phone: '50000002', ...extra }),
  })
  app.db.exec('UPDATE product_variants SET price=8, stock=0 WHERE id=1')
  assert.equal((await recover({ phone: '50000001' })).status, 403)
  assert.equal((await recover({ guest_email: 'other@example.test' })).status, 403)
  assert.equal((await recover({}, customer)).status, 403)
  assert.deepEqual(await (await recover()).json(), confirmed)
  assert.equal(app.armada.alerts.length, alerts + 2)
  app.db.exec("UPDATE orders SET created_at=datetime('now','-1 day') WHERE buy_now=1")
  assert.equal((await recover()).status, 410)
  assert.equal((await checkout(fields)).status, 409, 'expiry must not reopen a previous order or accept a duplicate')
})

it('checks the published Kuwait estimate in the checkout language only for new orders', async () => {
  app.db.exec(`UPDATE products SET stock=3 WHERE id=2;
    UPDATE store_settings SET value='{"en":"Within [number] days","ar":"غداً"}' WHERE key='deliveryEstimate'`)
  async function publish(deliveryEstimate: { ar?: string; en?: string }) {
    const result = await app.fetch('/api/admin/settings', { method: 'PATCH', headers: owner, body: JSON.stringify({ deliveryEstimate }) })
    assert.equal(result.status, 200)
  }
  await publish({ ar: 'خلال يومين' })
  const attempt = { cash_attempt: crypto.randomUUID(), locale: 'en', expected_estimate: '' }
  const confirmed = await checkout(attempt)
  assert.equal(confirmed.status, 200)
  await publish({ en: 'Within 14 days' })
  assert.deepEqual(await (await checkout(attempt)).json(), await confirmed.json())
  for (const fields of [{ payment_method: 'online', locale: 'en', expected_estimate: '' }, { locale: 'ar', expected_estimate: 'غداً' }]) {
    const rejected = await checkout(fields)
    assert.equal(rejected.status, 400)
    assert.deepEqual(await rejected.json(), { ok: false, error: 'CHECKOUT_ESTIMATE_CHANGED' })
  }
  assert.equal((await checkout({ locale: 'ar', expected_estimate: 'خلال يومين' })).status, 200)
})

it('retries a cart cash order without reserving stock, using a coupon or notifying staff twice', async () => {
  app.db.exec(`UPDATE products SET stock=6, price=5 WHERE id=2;
    INSERT INTO coupons (code, type, value, min_order, active) VALUES ('CART', 'fixed', 1, 0, 1)`)
  const fields = { cash_attempt: crypto.randomUUID(), items: [{ product_id: 2, quantity: 2 }], coupon_code: 'CART' }
  const alerts = app.armada.alerts.length
  const first = await checkout(fields)
  assert.equal(first.status, 200)
  const retry = await checkout(fields)
  assert.deepEqual(await retry.json(), await first.json())
  assert.equal(app.armada.alerts.length, alerts + 1)
  assert.equal(app.db.prepare('SELECT stock FROM products WHERE id=2').pluck().get(), 4)
  assert.equal(app.db.prepare("SELECT used_count FROM coupons WHERE code='CART'").pluck().get(), 1)
  assert.equal((await checkout({ ...fields, buy_now: true })).status, 409)
  assert.equal((await checkout({ ...fields, cash_attempt: '' })).status, 400)
  assert.equal((await checkout({ ...fields, cash_attempt: crypto.randomUUID() })).status, 200)
})

it('only the purchasing account can recover a signed-in cash order', async () => {
  app.db.exec('UPDATE products SET stock=3 WHERE id=2')
  const cash_attempt = '4b84d4a3-7fb4-4bb5-ad46-3500fa9166dd'
  const result = await checkout({ buy_now: true, cash_attempt, address_id: 1 }, customer)
  assert.equal(result.status, 200)
  const lookup = (headers = {}) => app.fetch('/api/checkout/cash-attempt', { method: 'POST', headers,
    body: JSON.stringify({ cash_attempt, phone: '50000002', guest_email: 'customer@test.com' }) })
  assert.equal((await lookup()).status, 403)
  assert.equal((await lookup(owner)).status, 403)
  assert.deepEqual(await (await lookup(customer)).json(), await result.json())
})

it('a negative cash lookup prevents a late checkout from committing after the delivery quote', async () => {
  const cash_attempt = '8b64e511-143f-45a5-b811-ddcab03a0d57'
  const body = { buy_now: true, cash_attempt, address_id: 1 }
  const original = globalThis.fetch
  const branch = process.env.ARMADA_DEFAULT_BRANCH
  process.env.ARMADA_DEFAULT_BRANCH = 'fahad'
  let started!: () => void, release!: () => void
  const quoting = new Promise<void>(resolve => { started = resolve })
  const held = new Promise<void>(resolve => { release = resolve })
  globalThis.fetch = async (input, init) => {
    if (!String(input).endsWith('/v2/deliveries/estimate')) return original(input, init)
    started()
    await held
    return Response.json({ delivery_fee: 2.75 })
  }
  const alerts = app.armada.alerts.length
  try {
    const late = checkout(body, customer)
    await Promise.race([quoting, late.then(() => assert.fail('checkout skipped the delivery quote'))])
    const result = await app.fetch('/api/checkout/cash-attempt', { method: 'POST', headers: customer, body: JSON.stringify({ cash_attempt }) })
    assert.deepEqual(await result.json(), { ok: true, data: null })
    release()
    assert.equal((await late).status, 409)
    assert.equal(app.armada.alerts.length, alerts)
  } finally {
    release()
    globalThis.fetch = original
    if (branch === undefined) delete process.env.ARMADA_DEFAULT_BRANCH
    else process.env.ARMADA_DEFAULT_BRANCH = branch
  }
})
