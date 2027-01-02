import { after, before, beforeEach, it } from 'node:test'
import assert from 'node:assert/strict'
import { createFullTestApp, type TestApp } from './helpers.js'

type Order = {
  id: number; status: string; payment_status: string; payment_method: string; settlement_status: string | null; total: number
  delivery_status: string | null; shipping_address: { street: string; phone?: string } | null
  history: { id: number; field: string; old_value: string | null; new_value: string; actor: string; staff_id: number | null; note: string | null }[]
}
let app: TestApp
let owner: string
let cashier: { token: string; userId: number }
let packer: string
let clerk: string
before(async () => {
  process.env.ARMADA_BRANCH_FAHAD = 'b'.repeat(24)
  process.env.KAPSO_API_KEY = process.env.KAPSO_PHONE_NUMBER_ID = 'fixture'
  process.env.WHATSAPP_NOTIFY_NUMBER = '96500000000'
  app = await createFullTestApp()
  owner = (await app.loginAs('owner')).token
  cashier = await app.loginAs('staff', ['view_orders', 'record_payments_and_refunds'])
  packer = (await app.loginAs('staff', ['pack_and_book_courier'])).token
  clerk = (await app.loginAs('staff', ['create_manual_orders'])).token
})
after(() => app.server.close())
beforeEach(() => {
  app.db.exec(`UPDATE products SET price=10, stock=50 WHERE id=2; UPDATE users SET phone='50000002' WHERE id=1;
    DELETE FROM delivery_refusals`)
  app.armada.deliveries.clear()
  app.armada.reads.length = app.armada.alerts.length = app.armada.bookings.length = 0
  app.armada.unavailable = false
  app.armada.hold = undefined
})

const call = (token: string, path: string, body?: object, headers = {}) => app.fetch(path, {
  method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...headers }, body: body && JSON.stringify(body),
})
const read = async (id: number) => (await (await call(owner, `/api/admin/orders/${id}`)).json() as { data: Order }).data
const answer = async (response: Response) => [response.status, (await response.json() as { error?: string }).error]

function seed(fields: Record<string, unknown> = {}) {
  const row = { user_id: 1, total: 12, status: 'delivered', payment_status: 'paid', payment_method: 'cash_on_delivery', ...fields }
  const keys = Object.keys(row)
  return Number(app.db.prepare(`INSERT INTO orders (${keys.join(',')}) VALUES (${keys.map(k => `@${k}`).join(',')})`).run(row).lastInsertRowid)
}
async function correct(id: number, payment_status: string, note: string | undefined = 'Driver came back without the money', token = cashier.token) {
  const revision = (await read(id)).history[0]?.id ?? 0
  return call(token, `/api/admin/orders/${id}/cash-payment`, { payment_status, note }, { 'If-Match': `"${revision}"` })
}

it('undoes and restores a cash payment with the staff member, both values and the note in the history', async () => {
  const id = seed()
  const settlements = async () => {
    const { data } = await (await call(owner, '/api/admin/stats')).json() as { data: { settlements: unknown } }
    return data.settlements
  }
  const list = async (query: string) => (await call(owner, `/api/admin/orders?${query}`)).json()
  assert.equal((await correct(id, 'pending', undefined, packer)).status, 403)
  assert.equal((await correct(id, 'pending', '   ')).status, 400)
  const stale = { 'If-Match': `"${(await read(id)).history[0]?.id ?? 0}"` }
  assert.equal((await correct(id, 'pending')).status, 200)
  assert.deepEqual(await settlements(), { orders: 0, total: 0 })
  assert.partialDeepStrictEqual(await list('view=queue'), { settlements: 0, data: [{ id, queue: 'placed' }] })
  assert.partialDeepStrictEqual(await list('view=settlement'), { total: 0 })
  assert.partialDeepStrictEqual(await list('settlement_status=pending'), { data: [{ id }] })
  assert.deepEqual(await answer(await call(cashier.token, `/api/admin/orders/${id}/cash-payment`, { payment_status: 'pending', note: 'Again' }, stale)), [412, 'STALE_ORDER'])
  assert.deepEqual(await answer(await correct(id, 'pending')), [409, 'CORRECTION_UNAVAILABLE'])
  assert.equal((await correct(id, 'paid', 'Money found in the van')).status, 200)
  assert.deepEqual(await settlements(), { orders: 1, total: 12 })
  assert.partialDeepStrictEqual(await list('view=queue'), { settlements: 1, data: [{ id, queue: 'settlement' }] })
  assert.partialDeepStrictEqual(await list('view=settlement'), { data: [{ id }] })
  const order = await read(id)
  assert.deepEqual([order.status, order.payment_status, order.settlement_status], ['delivered', 'paid', 'pending'])
  assert.deepEqual(order.history.map(h => [h.field, h.old_value, h.new_value, h.staff_id, h.note]), [
    ['payment', 'pending', 'paid', cashier.userId, 'Money found in the van'],
    ['payment', 'paid', 'pending', cashier.userId, 'Driver came back without the money'],
  ])
})

it('rejects the entire settlement if a cashier corrected a payment after staff opened it', async () => {
  const staff = await app.loginAs('staff', ['view_orders', 'mark_settlements_received'])
  const first = seed(), second = seed(), third = seed()
  const received_on = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kuwait' })
  const submit = (...orders: Order[]) => call(staff.token, '/api/admin/orders/settlements', { order_ids: orders.map(o => o.id), received_on },
    { 'If-Match': `"${orders.map(o => `${o.id}:${o.history.find(h => h.field === 'payment')?.id ?? 0}`).join(',')}"` })
  const initial = await read(first), paid = await read(second), last = await read(third)
  assert.equal((await correct(second, 'pending')).status, 200)
  const pending = await read(second)
  assert.deepEqual(await answer(await submit(initial, paid, last)), [412, 'STALE_ORDER'])
  assert.deepEqual(await answer(await submit(paid)), [412, 'STALE_ORDER'])
  assert.deepEqual([await read(first), await read(second), await read(third)], [initial, pending, last])
  assert.equal((await correct(second, 'paid')).status, 200)
  assert.equal((await submit(initial, paid, last)).status, 412)
  assert.equal((await submit(initial, await read(second), last)).status, 200)
})

it('refuses a correction for online orders, undelivered orders, refunds and received settlements', async () => {
  const refunded = seed()
  app.db.prepare("INSERT INTO refund_audit(order_id,admin_id,amount,method,state) VALUES (?,2,1,'cash','completed')").run(refunded)
  const cases: [number, string, string][] = [
    [seed({ payment_method: 'online', upi_status: 'paid' }), 'pending', 'NOT_CASH'],
    [seed({ payment_method: 'online', payment_status: 'pending' }), 'paid', 'NOT_CASH'],
    [seed({ status: 'dispatched', payment_status: 'pending' }), 'paid', 'CORRECTION_UNAVAILABLE'],
    [refunded, 'pending', 'REFUND_RECORDED'],
    [seed({ settlement_received_on: '2026-01-02' }), 'pending', 'SETTLEMENT_RECEIVED'],
    [seed({ settlement_received_on: '2026-01-02', payment_status: 'pending' }), 'paid', 'SETTLEMENT_RECEIVED'],
  ]
  for (const [id, payment, error] of cases) {
    const original = await read(id)
    assert.deepEqual(await answer(await correct(id, payment)), [409, error])
    assert.deepEqual(await read(id), original)
  }
})

const refresh = (id: number, token = packer) => call(token, '/api/delivery/refresh', { order_id: id })
const courier = (code: string) => ({ status: 'packed', payment_status: 'pending', delivery_id: code, delivery_status: 'pending', booking_reference: `REF-${code}` })

it('recovers a missed delivery once and never moves the order backwards', async () => {
  const id = seed(courier('LOST'))
  const report = (status: string, reference = 'REF-LOST') => app.armada.deliveries.set('LOST', { code: 'LOST', reference, status })
  report('completed')
  assert.equal((await refresh(id, cashier.token)).status, 403)
  assert.equal(app.armada.reads.length, 0)
  const both = await Promise.all([refresh(id), refresh(id)])
  assert.ok(both.some(r => r.status === 200))
  const delivered = await read(id)
  assert.deepEqual([delivered.status, delivered.payment_status, delivered.delivery_status], ['delivered', 'paid', 'completed'])
  assert.deepEqual(delivered.history.map(h => [h.new_value, h.actor]), [['delivered', 'armada'], ['paid', 'armada'], ['dispatched', 'armada']])
  assert.equal(app.armada.alerts.length, 1)
  assert.equal((await refresh(id)).status, 409)

  // Staff corrected the payment. A repeated webhook must not mark it paid again.
  assert.equal((await correct(id, 'pending')).status, 200)
  await app.fetch('/api/delivery/webhook', { method: 'POST', headers: { 'x-armada-webhook-topic': 'order.updated', 'x-armada-webhook-id': 'late' },
    body: JSON.stringify({ code: 'LOST', status: 'completed' }) })
  await new Promise<void>(resolve => setImmediate(resolve))
  assert.equal((await read(id)).payment_status, 'pending')

  const moving = seed({ ...courier('MOVING'), status: 'dispatched', delivery_status: 'en_route' })
  const original = await read(moving)
  app.armada.deliveries.set('MOVING', { code: 'MOVING', reference: 'REF-MOVING', status: 'accepted' })
  assert.deepEqual(await (await refresh(moving)).json(), { ok: true, data: { changed: false, delivery_status: 'en_route' } })
  assert.deepEqual(await read(moving), original)
})

it('changes nothing when Armada cannot be reached or answers about another booking', async () => {
  const id = seed(courier('CHECK'))
  const original = await read(id)
  app.armada.unavailable = true
  assert.deepEqual(await answer(await refresh(id)), [502, 'ARMADA_UNCONFIRMED'])
  app.armada.unavailable = false
  for (const wrong of [{ code: 'OTHER', status: 'completed' }, { code: 'CHECK', reference: 'REF-OTHER', status: 'completed' }]) {
    app.armada.deliveries.set('CHECK', wrong)
    assert.deepEqual(await answer(await refresh(id)), [502, 'ARMADA_UNCONFIRMED'])
  }
  assert.deepEqual(await read(id), original)
  for (const other of [seed({ status: 'confirmed', payment_status: 'pending' }), seed({ status: 'confirmed', payment_status: 'pending', delivery_id: 'reserving' })]) {
    assert.equal((await refresh(other)).status, 409)
  }
  const legacy = '0123456789abcdef01234567'
  const old = seed({ ...courier(legacy), booking_reference: null })
  app.armada.deliveries.set(legacy, { id: legacy, code: 'PUBLIC', status: 'accepted' })
  app.armada.deliveries.set('PUBLIC', { id: legacy, code: 'PUBLIC', status: 'accepted' })
  assert.deepEqual(await (await refresh(old)).json(), { ok: true, data: { changed: true, delivery_status: 'accepted' } })
  const ahead = seed({ ...courier('0123456789abcdef89abcdef'), status: 'dispatched', delivery_status: 'en_route', booking_reference: null })
  const enRoute = await read(ahead)
  for (const code of ['0123456789abcdef89abcdef', 'EARLIER']) {
    app.armada.deliveries.set(code, { id: '0123456789abcdef89abcdef', code: 'EARLIER', status: 'accepted' })
  }
  assert.deepEqual(await (await refresh(ahead)).json(), { ok: true, data: { changed: false, delivery_status: 'en_route' } })
  assert.deepEqual(await read(ahead), enRoute)

  // Neither lookup may move this order, or another one, on conflicting answers.
  const [mine, theirs] = ['aaaaaaaaaaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbbbbbbbbbb']
  const selected = seed({ ...courier(mine), booking_reference: null })
  const other = seed({ ...courier(theirs), booking_reference: null })
  const untouched = [await read(selected), await read(other)]
  const conflicts = [
    [{ id: mine, code: 'SHARED', status: 'completed' }, { id: theirs, code: 'SHARED', reference: `ALB-${other}`, status: 'completed' }],
    [{ id: mine, code: 'SHARED', reference: `ALB-${other}`, status: 'completed' }, { id: mine, code: 'SHARED', status: 'completed' }],
  ]
  for (const [first, second] of conflicts) {
    app.armada.deliveries.set(mine, first)
    app.armada.deliveries.set('SHARED', second)
    assert.deepEqual(await answer(await refresh(selected)), [502, 'ARMADA_UNCONFIRMED'])
    assert.deepEqual([await read(selected), await read(other)], untouched)
  }
})

const items = [{ product_id: 2, quantity: 1 }]
const draft = (fields: object = {}) => call(clerk, '/api/admin/orders/draft', { user_id: 1, items, payment_method: 'cash_on_delivery', address_id: 1, ...fields })
const address = (user_id: number, city: string, area: string, street: string) => Number(app.db.prepare(
  'INSERT INTO addresses (user_id,street,city,area,block) VALUES (?,?,?,?,?)').run(user_id, street, city, area, '1').lastInsertRowid)

it('books a manual cash order for its total at the chosen address and lists it in pending settlements', async () => {
  const work = address(1, 'Kuwait', 'Salmiya', 'Work Street')
  const choices = await call(clerk, '/api/admin/orders/draft/addresses/1')
  assert.deepEqual((await choices.json() as { data: { id: number }[] }).data.map(a => a.id), [1, work])
  assert.equal((await call(cashier.token, '/api/admin/orders/draft/addresses/1')).status, 403)
  assert.deepEqual((await (await call(clerk, '/api/admin/orders/draft/addresses/2')).json() as { data: unknown[] }).data, [], 'staff addresses stay private')

  const attempt = '1a6f2f0e-7f0a-4c39-9d0e-5f5c3f0f9b11'
  const [first, retry] = await Promise.all([draft({ attempt, address_id: work }), draft({ attempt, address_id: work })])
  assert.deepEqual([first.status, retry.status].sort(), [200, 201])
  const { id } = (await first.json() as { data: { id: number } }).data
  assert.equal((await retry.json() as { data: { id: number } }).data.id, id)
  for (const edited of [{ address_id: 1 }, { address_id: work, payment_method: 'online' }]) {
    assert.deepEqual(await answer(await draft({ attempt, ...edited })), [409, 'ORDER_ALREADY_CREATED'])
  }

  app.db.prepare("UPDATE addresses SET street='New Street' WHERE id=?").run(work)
  assert.deepEqual(await answer(await draft({ attempt, address_id: work })), [409, 'ORDER_ALREADY_CREATED'], 'staff now see another destination')

  const order = await read(id)
  assert.partialDeepStrictEqual(order, { status: 'confirmed', payment_status: 'pending', payment_method: 'cash_on_delivery',
    settlement_status: 'pending', total: 10, shipping_address: { street: 'Work Street', phone: '+96550000002' } })
  const pending = await (await call(owner, '/api/admin/orders?settlement_status=pending')).json() as { data: { id: number }[] }
  assert.ok(pending.data.some(o => o.id === id))
  app.armada.book = () => Response.json({ code: 'MANUAL', status: 'pending' })
  assert.equal((await call(packer, '/api/delivery/dispatch', { order_id: id, branch_key: 'fahad' })).status, 200)
  assert.partialDeepStrictEqual(app.armada.bookings, [{ payment: { amount: 10, type: 'cash' }, destination: { street: 'Work Street', contact_phone: '+96550000002' } }])
})

function orderAndStockCounts() {
  return app.db.prepare(`SELECT (SELECT count(*) FROM orders) AS orders,
    (SELECT stock FROM product_variants WHERE id=1) AS variant, (SELECT stock FROM products WHERE id=2) AS product`).get()
}

it('checks manual order product names and SKUs even when sizes and prices stay the same', async () => {
  const attempt = crypto.randomUUID()
  const before = orderAndStockCounts()
  app.db.exec('UPDATE product_variants SET price=10 WHERE id=1')
  const { data } = await (await call(clerk, '/api/admin/orders/draft/options')).json() as { data: {
    products: { id: number; name_en: string; name_ar: string; sku: string }[]
  } }
  const lines = [{ product_id: 1, variant_id: 1, quantity: 1 }, ...items]
  const prices = lines.map(({ product_id }) => {
    const product = data.products.find(p => p.id === product_id)!
    return { price: 10, list_price: null, product_name_en: product.name_en, product_name_ar: product.name_ar, product_sku: product.sku }
  })
  const save = () => draft({ attempt, items: lines, expected_subtotal: 20, expected_prices: prices })
  for (const { product_id } of lines) {
    for (const field of ['name_en', 'name_ar', 'sku']) {
      const update = app.db.prepare(`UPDATE products SET ${field}=? WHERE id=?`)
      const current = app.db.prepare(`SELECT ${field} FROM products WHERE id=?`).pluck().get(product_id)
      update.run('changed', product_id)
      assert.deepEqual(await answer(await save()), [400, 'CHECKOUT_PRODUCT_CHANGED'], field)
      update.run(current, product_id)
    }
  }
  assert.deepEqual(orderAndStockCounts(), before)
  assert.equal((await save()).status, 201)
  const saved = orderAndStockCounts()
  app.db.exec("UPDATE products SET name_en='Red Rose' WHERE id=2")
  assert.equal((await save()).status, 200)
  assert.deepEqual(orderAndStockCounts(), saved)
})

it('checks manual order sizes even when the prices stay the same', async () => {
  const attempt = crypto.randomUUID()
  const before = orderAndStockCounts()
  app.db.exec("UPDATE product_variants SET price=10, name_en='60 ml', name_ar='٦٠ مل' WHERE id=1; UPDATE products SET volume='50 ml' WHERE id=2")
  const { data } = await (await call(clerk, '/api/admin/orders/draft/options')).json() as { data: {
    products: { id: number; volume: string }[]; variants: { id: number; name_en: string; name_ar: string }[]
  } }
  const variant = data.variants.find(v => v.id === 1)!, volume = data.products.find(p => p.id === 2)!.volume
  const save = (size_en: string, size_ar: string, plain: string) => draft({
    attempt, items: [{ product_id: 1, variant_id: 1, quantity: 1 }, ...items], expected_prices: [
      { price: 10, list_price: null, size_en, size_ar }, { price: 10, list_price: null, size_en: plain, size_ar: plain },
    ],
  })
  app.db.exec("UPDATE product_variants SET name_en='30 ml', name_ar='٣٠ مل' WHERE id=1; UPDATE products SET volume='15 ml' WHERE id=2")
  const changed = [400, 'CHECKOUT_SIZE_CHANGED']
  assert.deepEqual(await answer(await draft({ attempt, items: [...items, { product_id: 1, variant_id: 999, quantity: 1 }] })), changed)
  assert.deepEqual(await answer(await save(variant.name_en, '٣٠ مل', '15 ml')), changed)
  assert.deepEqual(await answer(await save('30 ml', variant.name_ar, '15 ml')), changed)
  assert.deepEqual(await answer(await save('30 ml', '٣٠ مل', volume)), changed)
  assert.deepEqual(orderAndStockCounts(), before)
  assert.equal((await save('30 ml', '٣٠ مل', '15 ml')).status, 201)
  const saved = orderAndStockCounts()
  assert.equal((await save('30 ml', '٣٠ مل', '15 ml')).status, 200)
  assert.deepEqual(orderAndStockCounts(), saved)
})

it('requires staff to review an edited address before saving a manual order', async () => {
  const attempt = crypto.randomUUID()
  const home = async () => (await (await call(clerk, '/api/admin/orders/draft/addresses/1')).json() as { data: { id: number; building: string }[] }).data[0]
  app.db.exec("UPDATE addresses SET building='12' WHERE id=1")
  const shown = await home()
  assert.equal(shown.building, '12')
  app.db.exec("UPDATE addresses SET building='34' WHERE id=1")
  assert.deepEqual(await answer(await draft({ attempt, expected_address: shown })), [400, 'INVALID_ADDRESS'])
  assert.equal(app.db.prepare('SELECT stock FROM products WHERE id=2').pluck().get(), 50)

  const reviewed = { attempt, expected_address: await home() }
  const saved = await draft(reviewed)
  assert.equal(saved.status, 201)
  assert.partialDeepStrictEqual(await saved.json(), { data: { shipping_address: { building: '34' } } })
  assert.equal((await draft(reviewed)).status, 200)
  app.db.exec("UPDATE addresses SET building='56' WHERE id=1")
  assert.deepEqual(await answer(await draft(reviewed)), [409, 'ORDER_ALREADY_CREATED'])
})

it('refuses an online manual order without a delivery address before reserving stock', async () => {
  const customer = app.db.prepare("INSERT INTO users (email, password_hash, name_ar, name_en) VALUES ('new@example.test', 'x', 'عميل', 'Buyer')").run()
  const response = await draft({ user_id: Number(customer.lastInsertRowid), payment_method: 'online', address_id: undefined })
  assert.deepEqual(await answer(response), [400, 'INVALID_ADDRESS'])
  assert.equal(app.db.prepare('SELECT stock FROM products WHERE id=2').pluck().get(), 50)
})

it('requires a saved phone for an online manual order and keeps that number on retry', async () => {
  seed({ shipping_address: JSON.stringify({ phone: '+96550000001' }) })
  const input = { payment_method: 'online', attempt: crypto.randomUUID() }
  const setPhone = app.db.prepare('UPDATE users SET phone=? WHERE id=1')
  for (const phone of [null, '123']) {
    setPhone.run(phone)
    assert.deepEqual(await answer(await draft(input)), [400, 'INVALID_PHONE'])
  }
  assert.equal(app.db.prepare('SELECT stock FROM products WHERE id=2').pluck().get(), 50)

  setPhone.run('5000 0002')
  const saved = await draft(input)
  assert.equal(saved.status, 201)
  const { data } = await saved.json() as { data: Order }
  setPhone.run(null)
  const retry = await draft(input)
  assert.equal(retry.status, 200)
  assert.partialDeepStrictEqual(await retry.json(), { data: { id: data.id, shipping_address: { phone: '+96550000002' } } })
})

it('applies the checkout cash rules to manual orders and leaves stock alone when it refuses one', async () => {
  const stock = () => app.db.prepare('SELECT stock FROM products WHERE id=2').pluck().get()
  const abroad = address(1, 'Dubai', 'Marina', 'Sample Street')
  const foreign = address(2, 'Kuwait', 'Salmiya', 'Another Account')
  const refusals: [object, string][] = [[{ address_id: abroad }, 'CASH_ADDRESS'], [{ address_id: foreign }, 'INVALID_ADDRESS'],
    [{ items: [{ product_id: 2, quantity: 40 }] }, 'CASH_LIMIT'], [{ payment_method: 'card' }, 'Invalid payment method']]
  for (const [fields, error] of refusals) assert.deepEqual(await answer(await draft(fields)), [400, error])
  app.db.exec("UPDATE users SET phone=NULL WHERE id=1")
  assert.deepEqual(await answer(await draft()), [400, 'CASH_PHONE'])
  app.db.exec("UPDATE users SET phone='+965 5000 0002' WHERE id=1")
  for (const failure of [1, 2]) app.db.prepare('INSERT INTO delivery_refusals(order_id,failure_id,phone) VALUES (?,?,?)').run(seed(), failure, '+96550000002')
  assert.deepEqual(await answer(await draft()), [400, 'CASH_BLOCKED'])
  assert.equal(stock(), 50)
  const online = await draft({ payment_method: 'online', address_id: abroad })
  assert.equal(online.status, 201, 'online orders keep their own rules')
  assert.partialDeepStrictEqual(await online.json(), { data: { payment_method: 'online', settlement_status: null, shipping_address: { street: 'Sample Street' } } })
})
