import { after, before, beforeEach, it } from 'node:test'
import { createHmac } from 'node:crypto'
import assert from 'node:assert/strict'
import { courierTag, type AdminDestination, type ExportQuote, type ProductShipping } from '../../lib/destinations.js'
import { createFullTestApp, getLastUpayChargeBody, pdfText, type TestApp } from './helpers.js'

let app: TestApp
type Auth = { Authorization: string }
let owner: Auth, customer: Auth, packer: Auth

const musk: ProductShipping = { hsCode: '33030010', origin: 'IN', contents: 'oil', agarwood: false, countries: ['SA', 'QA'],
  parcels: { 0: { weightG: 300, lengthCm: 10, widthCm: 10, heightCm: 5 } } }
const open = { enabled: true, estimate: { ar: '3 إلى 5 أيام عمل', en: '3 to 5 working days' }, duties: 'DAP', freeOver: null,
  rates: [{ upToKg: 0.5, fee: 6 }, { upToKg: 1, fee: 9.5 }], allowAlcohol: false, allowAgarwood: false, exchangeRate: 12.2 }
const riyadh = { country: 'SA', recipient: 'Sara Ali', street: '12 King Fahd Road', city: 'Riyadh', region: 'Riyadh', postal_code: '12211' }

type Json = { ok: boolean; error?: string; data: Record<string, unknown> & { order_id: number } }
async function send(method: string, path: string, body?: unknown, headers?: Auth) {
  const res = await app.fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: res.status, ...await res.json() as Json }
}
const save = (country: string, destination: object, revision = 0, headers = owner) =>
  send('PUT', `/api/admin/destinations/${country}`, { revision, destination }, headers)
const saveProduct = (shipping: object, revision = 0, id = 2) => send('PUT', `/api/admin/products/${id}/shipping`, { revision, shipping }, owner)
const quote = async (quantity = 1, country = 'SA') => {
  const result = await send('POST', '/api/shipping/quote', { country, items: [{ product_id: 2, quantity }] })
  return { ...result, data: result.data as unknown as ExportQuote }
}
const checkout = (body: object = {}) => send('POST', '/api/checkout', {
  items: [{ product_id: 2, quantity: 1 }], address: riyadh, phone: '+966501234567', expected_total: 1506, expected_duties: 'DAP',
  guest_email: 'sara@test.com', guest_name: 'Sara', ...body })
const accountCheckout = (body: object = {}) => send('POST', '/api/checkout', {
  items: [{ product_id: 2, quantity: 1 }], address: riyadh, phone: '+966501234567', expected_total: 1506, expected_duties: 'DAP', ...body }, customer)

async function paidOrder(body: object = {}) {
  const placed = await accountCheckout(body)
  assert.equal(placed.error, undefined)
  const id = placed.data.order_id
  const sig = createHmac('sha256', process.env.TOKEN_SECRET!).update(String(id)).digest('hex')
  await app.fetch(`/api/payment/return?order_id=${id}&sig=${sig}&track_id=ok`, { redirect: 'manual' })
  return id
}
const ship = (id: number, headers = packer) => send('POST', `/api/admin/orders/${id}/shipment`, undefined, headers)
const change = (id: number, status: string, headers = owner) => send('PATCH', `/api/admin/orders/${id}/status`, { status }, headers)
const read = async (id: number) => (await send('GET', `/api/admin/orders/${id}`, undefined, owner)).data
const refresh = (id: number) => send('POST', `/api/admin/orders/${id}/shipment/refresh`, undefined, packer)
const link = (id: number, attempt = 1) => send('POST', `/api/admin/orders/${id}/shipment/link`, { number: '12345678', reference: `ALB-${id}-${attempt}` }, packer)
const absent = (id: number) => send('POST', '/api/delivery/confirm-absent', { order_id: id, reference: `ALB-${id}-1`, note: 'Not in the portal' }, packer)
const settle = (id: number, request: number, approved: boolean) =>
  send('POST', `/api/admin/orders/${id}/shipment/cancellation`, { number: '99514490680', request, approved, note: 'Email from the carrier' }, packer)
const customs = (id: number, attempt = 1) => send('POST', `/api/admin/orders/${id}/customs`, { status: 'held', reference: `ALB-${id}-${attempt}` }, packer)
const addCoupon = (code: string, value: number) => app.db.prepare("INSERT INTO coupons (code, type, value, min_order, active) VALUES (?, 'fixed', ?, 0, 1)").run(code, value)
const stock = () => app.db.prepare('SELECT stock FROM products WHERE id=2').pluck().get()

before(async () => {
  process.env.KAPSO_API_KEY = process.env.KAPSO_PHONE_NUMBER_ID = 'fixture'
  process.env.WHATSAPP_NOTIFY_NUMBER = '96500000000'
  process.env.PNM_API_URL = 'https://pnm.test/api'
  process.env.PNM_API_KEY = 'test-pnm-key'
  process.env.PNM_SHIPPER_ID = '55'
  process.env.ARMADA_BRANCH_QURAIN = 'q'.repeat(24)
  app = await createFullTestApp()
  const auth = async (...login: Parameters<TestApp['loginAs']>) => ({ Authorization: `Bearer ${(await app.loginAs(...login)).token}` })
  owner = await auth('owner')
  customer = await auth('customer')
  packer = await auth('staff', ['view_orders', 'pack_and_book_courier'])
})
after(() => app.server.close())
beforeEach(async () => {
  app.carrier.requests.length = 0
  app.carrier.events.clear()
  app.carrier.shipment = undefined
  app.carrier.tracked = undefined
  app.carrier.history = undefined
  app.carrier.cancellation = () => Response.json({ data: { status: 'Pending' } })
  app.db.exec(`DELETE FROM return_items; DELETE FROM redemptions; DELETE FROM orders; DELETE FROM sales; DELETE FROM coupons WHERE id>6; DELETE FROM product_shipping; DELETE FROM addresses WHERE country<>'KW'; UPDATE products SET stock=5, price=1500 WHERE id=2;
    UPDATE addresses SET is_default=1 WHERE id=1;
    UPDATE destinations SET revision=0, data=json_set(data, '$.enabled', json('false'));
    UPDATE pages SET published=draft WHERE slug='policy:international'`)
  assert.equal((await saveProduct(musk)).status, 200)
  assert.equal((await save('SA', open)).status, 200)
})

it('merges a profile label change but refuses to mix two delivery addresses', async () => {
  const { data: shown } = await send('POST', '/api/addresses', { ...riyadh, label: 'Work' }, customer)
  const path = `/api/addresses/${shown.id}`
  const edit = (fields: object) => send('PUT', path, { expected_address: shown, ...fields }, customer)
  const destination = { street: '99 Test Road', recipient: 'Mariam Ali', region: '' }
  assert.equal((await edit(destination)).status, 200)
  const renamed = await edit({ label: 'Office' })
  assert.partialDeepStrictEqual(renamed.data, { ...destination, region: null, label: 'Office' })
  for (const fields of [{ label: '' }, { recipient: 'Another recipient' }, { city: 'Jeddah' }]) {
    assert.equal((await edit(fields)).status, 409)
  }
  const { data } = await send('GET', '/api/addresses', undefined, customer)
  assert.partialDeepStrictEqual(data, [renamed.data])
})

it('deletes only the reviewed destination, even if the label and default changed', async () => {
  const { data: shown } = await send('POST', '/api/addresses', riyadh, customer)
  const path = `/api/addresses/${shown.id}`
  const remove = (expected_address: object) => send('DELETE', path, { expected_address }, customer)
  const { data: current } = await send('PUT', path, { recipient: 'Mariam Ali' }, customer)
  for (const stale of [shown, { ...current, id: 0 }]) {
    const result = await remove(stale)
    assert.deepEqual([result.status, result.error], [409, 'ADDRESS_CHANGED'])
  }
  assert.equal((await send('PUT', path, { label: 'Work', is_default: true }, customer)).status, 200)
  assert.equal((await remove(current)).status, 200)
  assert.equal((await remove(current)).status, 404)
})

it('keeps the previous default until the shopper chooses the changed recipient', async () => {
  const { data: shown } = await send('POST', '/api/addresses', riyadh, customer)
  const path = `/api/addresses/${shown.id}`
  const choose = (expected_address: object) => send('PUT', path, { is_default: true, expected_address }, customer)
  const { data: current } = await send('PUT', path, { recipient: 'Mariam Ali', expected_address: shown }, customer)
  const stale = await choose(shown)
  assert.deepEqual([stale.status, stale.error], [409, 'ADDRESS_CHANGED'])
  const { data } = await send('GET', '/api/addresses', undefined, customer)
  assert.partialDeepStrictEqual(data, [{ label: 'Home', is_default: 1 }, { ...current, is_default: 0 }])

  await send('PUT', path, { label: 'Office', expected_address: current }, customer)
  const selected = await choose(current)
  assert.partialDeepStrictEqual(selected.data, { label: 'Office', recipient: 'Mariam Ali', is_default: 1 })
  assert.deepEqual((await choose(current)).data, selected.data)
  assert.equal((await send('PUT', '/api/addresses/1', { is_default: true }, customer)).status, 200)
})

it('opens a country only when shoppers can see its price, estimate and policy', async () => {
  app.db.exec("UPDATE pages SET published=NULL WHERE slug='policy:international'")
  assert.equal((await save('QA', open)).error, 'POLICY_REQUIRED')
  assert.equal((await save('QA', { ...open, rates: [] })).error, 'RATES_REQUIRED')
  assert.equal((await save('QA', { ...open, exchangeRate: null })).error, 'EXCHANGE_RATE_REQUIRED')
  assert.equal((await save('QA', { ...open, estimate: { ar: '', en: '3 days' } })).error, 'ESTIMATE_REQUIRED')
  assert.equal((await save('QA', { ...open, rates: [{ upToKg: 2, fee: 5 }, { upToKg: 1, fee: 3 }] })).status, 400)
  assert.equal((await save('QA', { ...open, rates: [{ upToKg: 1, fee: 0 }] })).status, 400)
  assert.equal((await save('SA', open, 1, packer)).status, 403)
  app.db.exec("UPDATE pages SET published=draft WHERE slug='policy:international'")
  assert.equal((await save('SA', open)).error, 'DESTINATION_CHANGED', 'a colleague saved first')
  const { data } = await send('GET', '/api/shipping/destinations')
  assert.deepEqual((data as unknown as AdminDestination[]).map(d => d.country), ['SA'])
  assert.equal((await quote(1, 'QA')).error, 'DESTINATION_CLOSED')
})

it('charges for size or weight, whichever is higher, and refuses a parcel above the last rate', async () => {
  assert.equal((await quote(1)).data.fee, 6)
  assert.equal((await quote(2)).data.fee, 9.5)
  const heavy = await quote(4)
  assert.deepEqual([heavy.data.fee, heavy.data.tooHeavy], [null, true])
  // 20 × 20 × 10 cm counts as 0.8 kg.
  await saveProduct({ ...musk, parcels: { 0: { weightG: 100, lengthCm: 20, widthCm: 20, heightCm: 10 } } }, 1)
  assert.equal((await quote(1)).data.fee, 9.5)
  // Together these weigh 0.4 kg and measure 0.9 kg. The higher weight of each item would add up to 1.1 kg.
  await saveProduct({ ...musk, parcels: { 1: { weightG: 300, lengthCm: 10, widthCm: 10, heightCm: 5 } } }, 0, 1)
  const mixed = await send('POST', '/api/shipping/quote', { country: 'SA', items: [{ product_id: 2, quantity: 1 }, { product_id: 1, variant_id: 1, quantity: 1 }] })
  assert.equal(mixed.data.fee, 9.5)
  await save('SA', { ...open, rates: [{ upToKg: 1.005, fee: 7 }] }, 1)
  await saveProduct({ ...musk, parcels: { 0: { weightG: 1005, lengthCm: 1, widthCm: 1, heightCm: 1 } } }, 2)
  assert.equal((await quote(1)).data.fee, 7, 'the limit itself still fits')
  await saveProduct({ ...musk, parcels: { 0: { weightG: 1, lengthCm: 10, widthCm: 10, heightCm: 50.26 } } }, 3)
  assert.equal((await quote(1)).data.tooHeavy, true, '1005.2 g is above the limit')
})

it('blocks a product until staff classify it and the country allows its contents', async () => {
  const cases: [Partial<ProductShipping>, number][] = [[{}, 0], [{ hsCode: '' }, 1], [{ origin: '' }, 1], [{ contents: null }, 1], [{ agarwood: null }, 1],
    [{ countries: ['QA'] }, 1], [{ parcels: {} }, 1], [{ contents: 'alcohol' }, 1], [{ agarwood: true }, 1]]
  for (const [i, [part, expected]] of cases.entries()) {
    await saveProduct({ ...musk, ...part }, i + 1)
    assert.equal((await quote()).data.blocked.length, expected, JSON.stringify(part))
  }
  assert.equal((await saveProduct({ ...musk, origin: 'ZZ' }, cases.length + 1)).status, 400, 'no country has this code')
  assert.equal((await checkout()).error, 'EXPORT_BLOCKED')
  assert.equal(stock(), 5)
  await save('SA', { ...open, allowAgarwood: true }, 1)
  assert.equal((await quote()).data.blocked.length, 0)
})

for (const classified of [false, true]) it(`a replacement invalidates ${classified ? 'saved shipping and open edits' : 'a first shipping draft'}`, async () => {
  const { data: { id } } = await send('POST', '/api/admin/products', { sku: `OIL-${classified}`, name_en: 'Musk oil', name_ar: 'زيت مسك', price: 10, stock: 3 }, owner)
  assert.ok(typeof id === 'number')
  const path = `/api/admin/products/${id}`
  const items = [{ product_id: id, quantity: 1 }]
  if (classified) assert.equal((await saveProduct(musk, 0, id)).status, 200)
  assert.equal((await send('PUT', path, { sku: `ROSE-${classified}`, name_en: 'Rose soap', name_ar: 'صابون الورد' }, owner)).status, 200)
  assert.equal((await checkout({ items, expected_total: 16 })).error, 'EXPORT_BLOCKED')
  assert.equal((await saveProduct(musk, classified ? 1 : 0, id)).status, 409)

  const { data } = await send('GET', `${path}/shipping`, undefined, owner)
  if (classified) assert.deepEqual(data.shipping, { ...musk, countries: [] })
  assert.equal((await saveProduct({ ...musk, contents: 'solid', hsCode: '340111' }, Number(data.revision), id)).status, 200)
  assert.equal((await checkout({ items, expected_total: 16 })).status, 200)
})

it('clears both export approval and the old parcel when a replacement changes weight', async () => {
  const { data: { id } } = await send('POST', '/api/admin/products', { sku: 'POWDER', name_en: 'Musk powder', name_ar: 'مسحوق المسك', volume: '30 g', price: 10, stock: 3 }, owner)
  assert.ok(typeof id === 'number')
  assert.equal((await saveProduct(musk, 0, id)).status, 200)
  const path = `/api/admin/products/${id}`
  assert.equal((await send('PUT', path, { sku: 'CHIPS', name_en: 'Oud chips', name_ar: 'بخور عود', volume: '1000 g' }, owner)).status, 200)
  const { data } = await send('GET', `${path}/shipping`, undefined, owner)
  assert.equal(data.revision, 2)
  assert.deepEqual(data.shipping, { ...musk, countries: [], parcels: {} })
})

it('requires a new parcel after the product measurement changes', async t => {
  app.db.exec("UPDATE products SET volume='30 g' WHERE id=2")
  t.after(() => { app.db.exec('UPDATE products SET volume=NULL WHERE id=2') })
  const edit = (volume: string) => send('PUT', '/api/admin/products/2', { volume }, owner)
  assert.equal((await edit('٣٠ غ')).status, 200)
  assert.equal((await edit('٣٠ جرام')).status, 200)
  assert.equal((await quote()).data.fee, 6)
  assert.equal((await edit('١٥٠٠ جرام')).status, 200)
  assert.equal((await quote()).data.blocked.length, 1)
  assert.equal((await checkout()).error, 'EXPORT_BLOCKED')
  assert.equal((await saveProduct(musk, 1)).status, 409)
  const { data } = await send('GET', '/api/admin/products/2/shipping', undefined, owner)
  assert.deepEqual(data.shipping, { ...musk, parcels: {} })
  const heavier = { ...musk, parcels: { 0: { ...musk.parcels[0], weightG: 1700 } } }
  assert.equal((await saveProduct(heavier, Number(data.revision))).status, 200)
  assert.equal((await quote()).data.tooHeavy, true)
})

it('expires a first shipping draft when a size measurement changes, then clears only that parcel on another change', async t => {
  app.db.exec("UPDATE product_variants SET name_en='30 ml', name_ar='٣٠ مل' WHERE id=1")
  t.after(() => { app.db.exec("UPDATE product_variants SET name_en='Small', name_ar='حجم صغير' WHERE id=1") })
  const edit = (body: object) => send('PUT', '/api/admin/variants/1', body, owner)
  const shipping = { ...musk, parcels: { 1: musk.parcels[0], 2: musk.parcels[0] } }
  assert.equal((await edit({ name_en: '60 ml', name_ar: '٦٠ مل' })).status, 200)
  assert.equal((await saveProduct(shipping, 0, 1)).status, 409)
  const latest = async () => (await send('GET', '/api/admin/products/1/shipping', undefined, owner)).data
  const draft = await latest()
  assert.equal((await edit({ name_ar: '60مل' })).status, 200)
  const saved = await saveProduct(shipping, Number(draft.revision), 1)
  assert.equal(saved.status, 200)
  assert.equal((await edit({ name_en: '90 ml', name_ar: '٩٠ مل' })).status, 200)
  assert.equal((await saveProduct(shipping, Number(saved.data.revision), 1)).status, 409)
  assert.deepEqual((await latest()).shipping, { ...shipping, parcels: { 2: musk.parcels[0] } })
})

it('asks for a card and keeps what the customer agreed to', async () => {
  const id = await paidOrder()
  assert.deepEqual(getLastUpayChargeBody()?.paymentGateway, { src: 'cc' })
  await save('SA', { ...open, duties: 'DDP', rates: [{ upToKg: 1, fee: 1 }] }, 1)
  const order = await read(id)
  assert.deepEqual([order.status, order.country, order.duties, order.shipping_fee, order.total], ['confirmed', 'SA', 'DAP', 6, 1506])
  assert.equal('export_data' in (await send('GET', `/api/orders/${id}`, undefined, customer)).data, false)
  assert.equal(app.armada.bookings.length, 0)
})

it('requires review of a changed delivery estimate before taking payment', async () => {
  const shown = (await quote()).data.estimate
  const estimate = { ...shown, ar: '15 إلى 20 يوم عمل' }
  assert.equal((await save('SA', { ...open, estimate }, 1)).status, 200)
  const form = { locale: 'ar', coupon_code: 'FLAT500', expected_total: 1006 }
  const lastCharge = getLastUpayChargeBody()
  const stale = await accountCheckout({ ...form, expected_estimate: shown.ar })
  assert.equal(stale.error, 'CHECKOUT_ESTIMATE_CHANGED')
  assert.equal(getLastUpayChargeBody(), lastCharge)
  assert.equal(stock(), 5)
  assert.equal(app.db.prepare('SELECT count(*) FROM orders').pluck().get(), 0)
  assert.equal(app.db.prepare('SELECT count(*) FROM redemptions').pluck().get(), 0)

  const reviewed = (await quote()).data.estimate
  const id = await paidOrder({ ...form, expected_estimate: reviewed.ar })
  assert.equal((await save('SA', open, 2)).status, 200)
  assert.deepEqual((await send('GET', `/api/orders/${id}/tracking`, undefined, customer)).data.estimate, estimate)
})

it('refuses cash, a changed price or terms, and an incomplete address or phone', async () => {
  assert.equal((await checkout({ payment_method: 'cash_on_delivery' })).status, 400)
  assert.equal((await checkout({ expected_total: 1503 })).error, 'CHECKOUT_TOTAL_CHANGED')
  assert.equal((await checkout({ expected_duties: 'DDP' })).error, 'CHECKOUT_TOTAL_CHANGED')
  assert.equal((await checkout({ address: { ...riyadh, postal_code: '' } })).error, 'INVALID_ADDRESS')
  assert.equal((await checkout({ address: { ...riyadh, country: 'QA' } })).error, 'DESTINATION_CLOSED')
  for (const phone of ['50000002', '+966 call 501234567']) assert.equal((await checkout({ phone })).error, 'INTERNATIONAL_PHONE')
  assert.equal(app.db.prepare('SELECT count(*) FROM orders').pluck().get(), 0)
  assert.equal(app.db.prepare("SELECT count(*) FROM addresses WHERE country<>'KW'").pluck().get(), 0)
})

it('uses the free delivery amount of the country, after the discount', async () => {
  await save('SA', { ...open, freeOver: 1500 }, 1)
  assert.equal((await checkout({ expected_total: 1500 })).status, 200)
  assert.equal((await checkout({ expected_total: 1006, coupon_code: 'FLAT500' })).status, 200)
})

it('declares the discount only on the products that it applies to', async () => {
  await saveProduct({ ...musk, origin: 'KW', parcels: { 1: { weightG: 300, lengthCm: 10, widthCm: 10, heightCm: 5 } } }, 0, 1)
  const sale = app.db.prepare("INSERT INTO sales (name, type, value, starts_at) VALUES ('Musk', 'fixed', 650, '2020-01-01')").run().lastInsertRowid
  app.db.prepare('INSERT INTO sale_targets (sale_id, product_id) VALUES (?, 2)').run(sale)
  const id = await paidOrder({ items: [{ product_id: 1, variant_id: 1, quantity: 1 }, { product_id: 2, quantity: 2 }], expected_total: 3209.5, coupon_code: 'FLAT500' })
  await ship(id)
  const { customs_value_amount, goods_origin_country_code, items } = app.carrier.requests.at(-1)!.body
  assert.deepEqual([customs_value_amount, goods_origin_country_code, (items as { price: number }[]).map(i => i.price)], [3200, 'IN', [1500, 850]])
})

it('declares the exact total of a line whose price does not divide evenly', async () => {
  app.db.exec('UPDATE products SET stock=2000, price=1 WHERE id=2')
  await saveProduct({ ...musk, parcels: { 0: { weightG: 1, lengthCm: 1, widthCm: 1, heightCm: 1 } } }, 1)
  await save('SA', { ...open, rates: [{ upToKg: 5, fee: 6 }] }, 1)
  addCoupon('ONEFILS', 0.001)
  const id = await paidOrder({ items: [{ product_id: 2, quantity: 2000 }], expected_total: 2005.999, coupon_code: 'ONEFILS' })
  assert.equal((await ship(id)).status, 200)
  const { customs_value_amount, items } = app.carrier.requests.at(-1)!.body
  assert.equal(customs_value_amount, 1999.999)
  assert.deepEqual((items as { qty: number; price: number; weight: number }[]).map(i => [i.qty, i.price, i.weight]), [[1, 0.999, 0.001], [1999, 1, 1.999]])
})

it('accepts goods worth exactly 100 fils after the discount and nothing less', async () => {
  addCoupon('LEAVES100', 1499.9)
  addCoupon('LEAVES99', 1499.901)
  assert.equal((await checkout({ coupon_code: 'LEAVES99', expected_total: 6.099 })).error, 'EXPORT_VALUE')
  assert.equal((await checkout({ coupon_code: 'LEAVES100', expected_total: 6.1 })).status, 200)
})

it('keeps a guest apart from the account that has the same email', async () => {
  app.db.exec("UPDATE users SET phone='+96550000001' WHERE id=1")
  const guest = { guest_email: 'customer@test.com', guest_name: undefined }
  assert.equal((await checkout({ ...guest, phone: undefined })).error, 'INTERNATIONAL_PHONE')
  const placed = await checkout(guest)
  assert.equal(placed.status, 200)
  assert.equal((await read(placed.data.order_id)).user_name_en, 'Guest')
  const { customer: payer, customerExtraData } = getLastUpayChargeBody() as { customer: { name: string; mobile: string }; customerExtraData: string }
  assert.deepEqual([payer.name, payer.mobile, JSON.parse(customerExtraData).city], ['Guest', '+966501234567', 'Riyadh'])
  assert.equal(app.db.prepare("SELECT count(*) FROM addresses WHERE country<>'KW'").pluck().get(), 0)
})

it('keeps each international guest buyer separate from the recipient when an email is reused', async () => {
  const guest = { guest_email: 'customer@test.com', address: { ...riyadh, recipient: 'Huda' } }
  const first = await checkout({ ...guest, guest_name: 'Sara' })
  const second = await checkout({ ...guest, guest_name: 'Mariam' })
  const id = second.data.order_id
  assert.partialDeepStrictEqual(getLastUpayChargeBody(), { customer: { name: 'Mariam' } })
  const url = new URL(String(getLastUpayChargeBody()?.returnUrl))
  await app.fetch(`${url.pathname}${url.search}&track_id=ok`, { redirect: 'manual' })
  assert.partialDeepStrictEqual(await read(id), { user_name_en: 'Mariam', user_name_ar: 'Mariam', shipping_address: { recipient: 'Huda' } })
  assert.equal((await read(first.data.order_id)).user_name_en, 'Sara')
  const matches = await app.fetch('/api/admin/orders', { headers: { ...owner, 'X-Order-Search': 'Mariam' } })
  assert.deepEqual((await matches.json() as { data: { id: number }[] }).data.map(o => o.id), [id])
  assert.match(app.armada.alerts.at(-1)!, /العميل: Mariam\n/)
  for (const path of ['/api/orders', `/api/orders/${id}`, `/api/orders/${id}/tracking`]) {
    const response = await send('GET', path, undefined, customer)
    assert.equal(response.status, 200)
    assert.doesNotMatch(JSON.stringify(response.data), /Mariam/)
  }
  assert.equal((await ship(id)).status, 200)
  assert.equal(app.carrier.requests[0].body.person_name, 'Huda')
  assert.doesNotMatch(JSON.stringify(app.carrier.requests), /Mariam/)
  const dispatched = await change(id, 'dispatched', packer)
  assert.equal(dispatched.status, 200)
  assert.equal('export_data' in dispatched.data, false)
})

it('books one parcel with the paid value and the customs details', async () => {
  const id = await paidOrder({ items: [{ product_id: 2, quantity: 3 }], expected_total: 4059.5, coupon_code: 'PERCENT10' })
  assert.equal((await ship(id, customer)).status, 403)
  const [first, second] = await Promise.all([ship(id), ship(id)])
  assert.deepEqual([first.status, second.status].sort(), [200, 409])
  assert.equal(app.carrier.requests.length, 2)
  const [{ body: contact }, { body: booking }] = app.carrier.requests
  assert.deepEqual([contact.person_name, contact.phone, contact.country_code, contact.post_code], ['Sara Ali', '+966501234567', 'SA', '12211'])
  assert.deepEqual([booking.reference_1, booking.customs_value_amount, booking.goods_origin_country_code, booking.shipper_id, booking.receiver_id],
    [`ALB-${id}-1`, 4050, 'IN', 55, 77])
  assert.deepEqual(booking.items, [{ name: 'Test Musk', qty: 3, price: 1350, package_type: 'liquid', hs_code: '33030010', weight: 0.9, length: 10, width: 10, height: 15 }])
  const order = await read(id)
  assert.deepEqual([order.status, order.delivery_id, order.delivery_status], ['packed', '99514490680', 'waiting_pickup'])
  const invoice = await pdfText(await app.fetch(`/api/admin/orders/${id}/commercial-invoice`, { headers: packer }))
  for (const text of ['99514490680', 'Sara Ali', 'Test Musk 4050.000 KWD', '3 × 1500.000 KWD Discount 450.000 KWD HS 33030010 Origin IN 0.900 kg',
    'Declared value of goods 4050.000 KWD', 'Shipping paid by the buyer 9.500 KWD', 'DAP']) assert.ok(invoice.includes(text), `${text} in ${invoice}`)
})

it('keeps the error of the courier that Pack N Move uses, and any label it sends', async () => {
  const book = async (answer: object) => {
    const id = await paidOrder()
    app.carrier.shipment = () => Response.json({ data: { pnm_number: String(70000000 + id), status: 'waiting_validation', label_url: null, ...answer } }, { status: 201 })
    await ship(id)
    const order = await read(id)
    return [order.status, order.delivery_label_url, order.delivery_error]
  }
  assert.deepEqual(await book({ provider_error: 'Invalid receiver address' }), ['packed', null, 'Invalid receiver address'])
  assert.deepEqual(await book({ provider_label_url: 'https://pnm.test/label/2' }), ['packed', 'https://pnm.test/label/2', null])
})

it('does not mistake an undocumented booking status for one of its own', async () => {
  const id = await paidOrder()
  app.carrier.shipment = () => Response.json({ data: { pnm_number: '99514490680', status: 'failed' } }, { status: 201 })
  assert.equal((await ship(id)).status, 200)
  assert.equal((await read(id)).delivery_status, 'waiting_pickup')
  assert.equal((await change(id, 'cancelled')).error, 'SHIPMENT_CANCEL_PENDING')
  assert.equal(stock(), 4)
})

it('never sends an order abroad with Armada or a Kuwait order with Pack N Move', async () => {
  const id = await paidOrder()
  assert.equal((await send('POST', '/api/delivery/dispatch', { order_id: id, branch_key: 'fahad' }, packer)).ok, false)
  assert.equal((await send('POST', '/api/delivery/estimate', { address: { ...riyadh, area: 'Olaya' } })).data.kuwait_address, false)
  const { data: saved } = await send('POST', '/api/addresses', riyadh, customer)
  assert.equal((await send('POST', '/api/delivery/estimate', { address_id: saved.id }, customer)).data.kuwait_address, false)
  const mixed = { street: 'Street 1', area: 'Olaya', city: 'Riyadh', block: '1', country_code: 'SA' }
  assert.equal((await accountCheckout({ address: mixed })).error, 'INVALID_ADDRESS')
  assert.equal((await send('POST', '/api/addresses', mixed, customer)).error, 'INVALID_ADDRESS')
  assert.equal(app.armada.estimates.length, 0)
  await send('POST', '/api/delivery/estimate', { address: { area: 'Salmiya', street: 'Street 1', block: '1' } })
  assert.equal(app.armada.estimates.length, 1)
  app.db.exec("INSERT INTO orders (id,user_id,total,status,payment_status,upi_status) VALUES (9000,1,15,'confirmed','paid','paid')")
  assert.equal((await ship(9000)).status, 409)
  assert.deepEqual([app.armada.bookings.length, app.carrier.requests.length], [0, 0])
})

it('lets staff retry a refused booking', async () => {
  const id = await paidOrder()
  app.carrier.shipment = () => Response.json({ message: 'The HS code is invalid' }, { status: 422 })
  const refused = await ship(id)
  assert.deepEqual([refused.status, refused.error, refused.data], [502, 'SHIPMENT_REFUSED', { reason: 'The HS code is invalid' }])
  app.carrier.shipment = undefined
  assert.equal((await ship(id)).status, 200)
  assert.equal(app.carrier.requests.at(-1)?.body.reference_1, `ALB-${id}-2`)
})

it('holds a booking with an unclear answer until staff find or rule out the parcel', async () => {
  const id = await paidOrder(), other = await paidOrder()
  app.carrier.shipment = () => new Response('gateway', { status: 504 })
  assert.equal((await ship(id)).error, 'SHIPMENT_UNKNOWN')
  assert.equal((await ship(other)).error, 'SHIPMENT_UNKNOWN')
  assert.equal((await ship(id)).status, 409)
  assert.equal((await change(id, 'cancelled')).status, 409)
  assert.equal((await link(id)).status, 409, 'the carrier does not know this number')
  app.carrier.events.set('12345678', 'Waiting Pickup')
  const linked = await Promise.all([link(id), link(other)])
  assert.deepEqual(linked.map(result => result.status), [200, 409], 'one parcel belongs to one order')
  const order = await read(id)
  assert.deepEqual([order.status, order.delivery_id], ['packed', '12345678'])
  assert.equal((await absent(other)).status, 200)
  assert.equal((await ship(other)).error, 'SHIPMENT_UNKNOWN')
  app.db.prepare("UPDATE orders SET delivery_id='99999999' WHERE id=?").run(id)
  app.carrier.events.set('12345678', 'Delivered')
  assert.equal((await link(other, 1)).status, 409, 'the form shows the first booking')
  assert.equal((await link(other, 2)).status, 200)
  assert.equal((await read(other)).status, 'delivered', 'the parcel arrived before staff found it')
})

it('marks a booking or cancellation interrupted by a restart as unclear', async () => {
  const id = await paidOrder(), other = await paidOrder()
  app.db.prepare("UPDATE orders SET delivery_id='reserving', booking_reference=? WHERE id=?").run(`ALB-${id}-1`, id)
  await ship(other)
  app.db.prepare("UPDATE orders SET delivery_status='cancel_sending' WHERE id=?").run(other)
  const { startShipmentTracking } = await import('../../lib/shipments.js')
  startShipmentTracking()
  assert.equal((await read(id)).delivery_status, 'booking_unknown')
  assert.equal((await read(other)).delivery_status, 'cancel_unknown')
})

it('follows known tracking events and only shows the others', async () => {
  const id = await paidOrder()
  await ship(id)
  const track = async (title: string) => {
    app.carrier.events.set('99514490680', title)
    assert.equal((await refresh(id)).status, 200)
    return (await read(id)).status
  }
  const url = async () => (await send('GET', `/api/orders/${id}/tracking`, undefined, customer)).data.delivery_tracking_url
  assert.equal(await track('Waiting Pickup'), 'packed')
  assert.equal(await track('Customs inspection'), 'packed')
  assert.equal(await url(), null)
  app.carrier.events.set('99514490680', 'Picked Up')
  assert.deepEqual((await refresh(id)).data, { changed: true, delivery_status: 'picked_up', title: 'Picked Up' })
  assert.equal((await read(id)).status, 'dispatched')
  assert.equal(await url(), 'https://pnm.test/tracking?num=99514490680')
  assert.equal(await track('Waiting Pickup'), 'dispatched')
  assert.equal((await read(id)).delivery_status, 'picked_up')
  for (const title of ['Out for delivery', 'In transit', 'Picked Up']) await track(title)
  const late = await read(id)
  assert.deepEqual([late.delivery_status, (late.delivery_event as { title: string }).title], ['out_for_delivery', 'Picked Up'])
  assert.equal(await track('Delivered'), 'delivered')
  assert.equal((await refresh(id)).status, 409)
})

it('reads the newest tracking event when the carrier does not mark the current one', async () => {
  const id = await paidOrder()
  await ship(id)
  const cancelled = { title: 'Cancelled', updated_at: '2026-12-30T13:00:00.123001Z' }, delivered = { title: 'Delivered', updated_at: '2026-12-30T13:00:00.123999Z' }
  app.carrier.history = [delivered, cancelled]
  await refresh(id)
  assert.equal((await read(id)).status, 'delivered')
})

it('never frees a parcel for a second booking because of a tracking event', async () => {
  const id = await paidOrder()
  await ship(id)
  const track = async (title: string, time: string) => {
    app.carrier.history = [{ title, updated_at: `2026-12-30T${time}:00Z` }]
    assert.equal((await refresh(id)).status, 200)
    const order = await read(id)
    return [order.status, order.delivery_status, (order.delivery_event as { title: string }).title]
  }
  assert.deepEqual(await track('Waiting Pickup', '09:00'), ['packed', 'waiting_pickup', 'Waiting Pickup'])
  assert.deepEqual(await track('Cancelled', '10:00'), ['packed', 'cancel_reported', 'Cancelled'])
  for (const result of [await ship(id), await change(id, 'dispatched'), await change(id, 'cancelled')]) assert.ok(result.status >= 400)
  assert.equal((await settle(id, 1, false)).status, 200)
  assert.deepEqual(await track('Cancelled', '10:00'), ['packed', 'waiting_pickup', 'Cancelled'], 'staff have already checked this event')
  assert.deepEqual(await track('Out for delivery', '14:00'), ['dispatched', 'out_for_delivery', 'Out for delivery'])
  assert.deepEqual(await track('Picked Up', '10:00'), ['dispatched', 'out_for_delivery', 'Out for delivery'])
  assert.deepEqual(await track('Cancelled', '12:00'), ['dispatched', 'out_for_delivery', 'Out for delivery'])
  assert.deepEqual(await track('Cancelled', '15:00'), ['dispatched', 'out_for_delivery', 'Cancelled'])
  assert.equal((await ship(id)).status, 409)
})

it('knows that the courier has a parcel whose pickup and cancellation arrive together', async () => {
  const id = await paidOrder()
  await ship(id)
  app.carrier.history = ['Picked Up', 'In transit', 'Cancelled'].map((title, i) => ({ title, updated_at: `2026-12-30T10:${i}0:00Z` }))
  assert.deepEqual((await refresh(id)).data, { changed: true, delivery_status: 'in_transit', title: 'Cancelled' })
  assert.equal((await read(id)).status, 'dispatched')
  assert.equal((await ship(id)).status, 409)
  app.carrier.history = ['Delivered', 'Survey sent'].map((title, i) => ({ title, updated_at: `2026-12-30T11:${i}0:00Z` }))
  await refresh(id)
  assert.equal((await read(id)).status, 'delivered')
})

it('holds a parcel for every new cancellation, whatever its time or place in the history', async () => {
  const id = await paidOrder()
  await ship(id)
  const pickup = { title: 'Waiting Pickup', updated_at: '2026-12-30T12:00:00Z' }
  const track = async (...history: object[]) => {
    app.carrier.history = history
    await refresh(id)
    return (await read(id)).delivery_status
  }
  assert.equal(await track(pickup), 'waiting_pickup')
  const histories = [
    [{ title: 'Cancelled', updated_at: '2026-12-30T13:00:00Z' }, { title: 'Refund processed', updated_at: '2026-12-30T13:05:00Z' }],
    ...['2026-12-30T12:00:00.000+00:00', 'bad', ''].map(updated_at => [{ title: 'Cancelled', updated_at }, pickup]),
  ]
  for (const [i, history] of histories.entries()) {
    assert.equal(await track(...history), 'cancel_reported', JSON.stringify(history))
    assert.equal((await change(id, 'dispatched')).status, 400)
    assert.equal((await settle(id, i + 1, false)).status, 200)
    assert.equal(await track(...history), 'waiting_pickup', 'staff have already checked this cancellation')
  }
  assert.equal(await track(...histories[0], { title: 'Picked Up', updated_at: '2026-12-30T14:00:00Z' }), 'picked_up')
})

it('holds a cancelled parcel when another answer arrives first', async () => {
  const id = await paidOrder()
  await ship(id)
  app.db.prepare("UPDATE orders SET delivery_status='waiting_validation' WHERE id=?").run(id)
  let answer = () => {}
  const asked = new Promise<void>(received => {
    app.carrier.tracked = () => { received(); return new Promise(resolve => { answer = resolve }) }
  })
  const first = refresh(id)
  await asked
  app.carrier.tracked = undefined
  const pickup = { title: 'Waiting Pickup', updated_at: '2026-12-30T10:00:00Z' }
  app.carrier.history = [pickup]
  assert.equal((await refresh(id)).data.delivery_status, 'waiting_pickup')
  app.carrier.history = [pickup, { title: 'Cancelled', updated_at: '2026-12-30T12:00:00Z' }]
  answer()
  assert.deepEqual((await first).data, { changed: true, delivery_status: 'cancel_reported', title: 'Cancelled' })
  assert.equal((await change(id, 'dispatched')).status, 400)
  assert.equal((await ship(id)).status, 409)
})

it('holds a booking that the carrier has already cancelled', async () => {
  const id = await paidOrder()
  app.carrier.shipment = () => Response.json({ data: { pnm_number: '12345678', status: 'canceled' } }, { status: 201 })
  assert.equal((await ship(id)).error, 'SHIPMENT_UNKNOWN')
  app.carrier.events.set('12345678', 'Cancelled')
  assert.equal((await link(id)).status, 200)
  assert.equal((await read(id)).delivery_status, 'cancel_reported')
  assert.equal((await send('POST', `/api/admin/orders/${id}/shipment/cancellation`, { number: '12345678', request: 1, approved: true, note: 'Portal' }, owner)).status, 200)
  const order = await read(id)
  assert.deepEqual([order.status, order.delivery_status], ['confirmed', 'canceled'])
})

it('refuses a saved address that changed after the shopper saw it', async () => {
  const shown = (await send('POST', '/api/addresses', riyadh, customer)).data as unknown as { id: number }
  const pay = (expected_address: object) => send('POST', '/api/checkout', { items: [{ product_id: 2, quantity: 1 }], address_id: shown.id, expected_address, phone: '+966501234567',
    expected_total: 0 }, customer)
  assert.notEqual((await pay(shown)).error, 'ADDRESS_CHANGED')
  assert.equal((await pay({ ...shown, recipient: 'Someone Else' })).error, 'ADDRESS_CHANGED')
})

it('asks the shopper to choose again when another tab deletes the selected address', async () => {
  const { data: shown } = await send('POST', '/api/addresses', riyadh, customer)
  assert.equal((await send('DELETE', `/api/addresses/${shown.id}`, undefined, customer)).status, 200)
  const selection = { address: undefined, address_id: shown.id }
  const result = await accountCheckout({ ...selection, expected_address: shown })
  assert.deepEqual([result.status, result.error], [400, 'ADDRESS_CHANGED'])
  assert.equal((await accountCheckout(selection)).error, 'Invalid delivery address')
  assert.equal((await accountCheckout({ ...selection, expected_address: { ...shown, id: 1 } })).error, 'Invalid delivery address')
})

it('lets staff record the steps that the carrier does not report', async () => {
  const id = await paidOrder()
  await ship(id)
  assert.equal((await change(id, 'delivery_failed')).status, 400, 'the carrier has not collected the parcel, so a second booking could duplicate it')
  assert.equal((await customs(id)).status, 200)
  assert.equal((await read(id)).customs_status, 'held')
  for (const status of ['dispatched', 'delivery_failed', 'confirmed']) assert.equal((await change(id, status)).status, 200, status)
  assert.equal((await ship(id)).status, 200)
  assert.equal((await customs(id, 1)).status, 409, 'the form shows the first parcel')
  assert.equal((await read(id)).customs_status, null)
})

it('keeps the order and its stock until the carrier approves the cancellation', async () => {
  const id = await paidOrder()
  await ship(id)
  const pending = app.carrier.cancellation
  app.carrier.cancellation = () => new Response('gateway', { status: 504 })
  assert.equal((await change(id, 'cancelled')).error, 'SHIPMENT_CANCEL_UNKNOWN')
  app.carrier.events.set('99514490680', 'Cancelled')
  await refresh(id)
  assert.equal((await change(id, 'dispatched')).status, 400, 'the carrier may be cancelling this parcel')
  app.carrier.cancellation = () => Response.json({ message: 'Try later' }, { status: 422 })
  const again = await change(id, 'cancelled')
  assert.deepEqual([again.error, again.data], ['SHIPMENT_REFUSED', { reason: 'Try later' }])
  assert.equal((await read(id)).delivery_status, 'cancel_unknown', 'a refused retry says nothing about the first request')
  app.carrier.cancellation = pending
  app.carrier.requests.length = 0
  const both = await Promise.all([change(id, 'cancelled'), change(id, 'cancelled')])
  assert.ok(both.every(result => result.status === 409))
  assert.equal((await change(id, 'cancelled')).error, 'SHIPMENT_CANCEL_PENDING')
  assert.equal(app.carrier.requests.filter(r => r.path.endsWith('/cancel')).length, 1)
  for (const title of ['Waiting Pickup', 'Cancelled']) {
    app.carrier.events.set('99514490680', title)
    await refresh(id)
  }
  const waiting = await read(id)
  assert.deepEqual([waiting.status, waiting.delivery_status, stock()], ['packed', 'cancel_requested', 4])
  const first = Number(waiting.cancel_request)
  assert.equal((await settle(id, first, false)).status, 200)
  assert.equal((await read(id)).delivery_status, 'waiting_pickup')

  let answer = (_: Response) => {}
  const asked = new Promise<void>(received => {
    app.carrier.cancellation = () => { received(); return new Promise(resolve => { answer = resolve }) }
  })
  const asking = change(id, 'cancelled')
  await asked
  assert.equal((await settle(id, first + 1, true)).status, 409, 'the carrier has not answered yet')
  answer(Response.json({ data: { status: 'Pending' } }))
  assert.equal((await asking).error, 'SHIPMENT_CANCEL_PENDING')
  assert.equal((await settle(id, first, true)).status, 409, 'the decision is about the first request')
  assert.equal((await settle(id, first + 1, true)).status, 200)
  assert.equal((await settle(id, first + 1, true)).status, 409)
  assert.equal((await read(id)).status, 'confirmed')
  assert.equal((await change(id, 'cancelled')).status, 200)
  assert.equal(stock(), 5)
})

it('refuses a cancellation from a page that is older than another cancellation or its decision', async () => {
  const id = await paidOrder()
  await ship(id)
  const page = async () => {
    const order = await read(id)
    const event = (order.history as { id: number }[])[0].id
    return { ...owner, 'If-Match': courierTag({ ...order, country: 'SA' }, event) }
  }
  const before = await page()
  app.carrier.cancellation = () => new Response('gateway', { status: 504 })
  assert.equal((await change(id, 'cancelled', before)).error, 'SHIPMENT_CANCEL_UNKNOWN')
  const waiting = await page()
  app.carrier.requests.length = 0
  app.carrier.cancellation = () => Response.json({ data: { status: 'Approved' } })
  assert.equal((await change(id, 'cancelled', before)).status, 412)
  assert.equal((await settle(id, 1, false)).status, 200)
  for (const old of [before, waiting]) assert.equal((await change(id, 'cancelled', old)).status, 412)
  assert.deepEqual([app.carrier.requests.length, (await read(id)).status, stock()], [0, 'packed', 4])
  assert.equal((await change(id, 'cancelled', await page())).status, 200)
})

it('lets staff record the decision on a cancellation without an answer', async () => {
  const id = await paidOrder()
  await ship(id)
  app.carrier.cancellation = () => new Response('gateway', { status: 504 })
  await change(id, 'cancelled')
  assert.equal((await settle(id, 1, false)).status, 200)
  assert.equal((await change(id, 'dispatched')).status, 200)
})

it('ignores a tracking answer that is older than the decision on a cancellation', async () => {
  const id = await paidOrder()
  await ship(id)
  app.carrier.events.set('99514490680', 'Cancelled')
  let answer = () => {}
  const asked = new Promise<void>(received => {
    app.carrier.tracked = () => { received(); return new Promise(resolve => { answer = resolve }) }
  })
  const reading = refresh(id)
  await asked
  await change(id, 'cancelled')
  assert.equal((await settle(id, 1, false)).status, 200)
  answer()
  await reading
  const order = await read(id)
  assert.deepEqual([order.status, order.delivery_status], ['packed', 'waiting_pickup'])
})

it('cancels at once when the carrier approves at once', async () => {
  const id = await paidOrder()
  await ship(id)
  app.carrier.cancellation = () => Response.json({ data: { status: 'Approved' } })
  assert.equal((await change(id, 'cancelled')).status, 200)
  assert.deepEqual([(await read(id)).status, stock()], ['cancelled', 5])
})

it('accepts a late parcel from abroad when the customer asked for the return in time', async () => {
  const id = await paidOrder()
  await ship(id)
  for (const status of ['dispatched', 'delivered']) assert.equal((await change(id, status)).status, 200, status)
  app.db.prepare("UPDATE order_history SET created_at=datetime('now','-40 days') WHERE order_id=? AND new_value='delivered'").run(id)
  const day = (ago: number) => new Date(Date.now() + 3 * 3600000 - ago * 86400000).toISOString().slice(0, 10)
  const giveBack = async (requested?: string, part: object = { kind: 'full' }) => {
    const event = app.db.prepare('SELECT max(id) FROM order_history WHERE order_id=?').pluck().get(id)
    const res = await app.fetch(`/api/admin/orders/${id}/returns`, { method: 'POST', headers: { ...owner, 'If-Match': `"${event}"` },
      body: JSON.stringify({ ...part, sealed: true, branch: 'fahad', requested }) })
    return (await res.json() as Json).error
  }
  assert.equal(await giveBack(), 'REQUEST_DATE_REQUIRED')
  assert.equal(await giveBack(day(41)), 'RETURN_WINDOW', 'before the delivery')
  assert.equal(await giveBack(day(0)), 'RETURN_WINDOW', 'after the window')
  const audits = () => app.db.prepare("SELECT count(*) FROM admin_audit WHERE action='record_international_return' AND target_id=?").pluck().get(id)
  assert.equal(await giveBack(day(39), { kind: 'partial', items: [{ item_id: 999999, quantity: 1 }] }), 'INVALID_RETURN')
  assert.equal(audits(), 0)
  assert.equal(await giveBack(day(39)), undefined)
  assert.equal(audits(), 1)
  assert.deepEqual([(await read(id)).status, stock()], ['returned', 5])
})

it('saves an address abroad in the account and hides it from staff drafts', async () => {
  const created = await send('POST', '/api/addresses', riyadh, customer)
  assert.equal(created.status, 201)
  const id = Number(created.data.id)
  assert.equal((await send('PUT', `/api/addresses/${id}`, { city: 'Jeddah' }, customer)).data.city, 'Jeddah')
  assert.equal((await send('PUT', `/api/addresses/${id}`, { country: 'KW' }, customer)).status, 400)
  assert.equal((await send('POST', '/api/addresses', { ...riyadh, country: 'US' }, customer)).status, 400)
  assert.equal((await accountCheckout({ address: undefined, address_id: id })).status, 200)
  const drafts = await send('GET', '/api/admin/orders/draft/addresses/1', undefined, owner)
  assert.deepEqual((drafts.data as unknown as { id: number }[]).map(a => a.id), [1])
})
