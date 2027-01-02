import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createFullTestApp, getLastUpayChargeBody, type TestApp } from '../helpers.js'
import { initializeDb } from '../../../db/index.js'

function request(token: string, body?: object, method = body ? 'POST' : 'GET') {
  return { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
}

async function data<T>(response: Promise<Response>): Promise<T> {
  const r = await response
  const body = await r.json() as { data: T; error?: string }
  assert.ok(r.ok, `${r.status} ${body.error}`)
  return body.data
}

const running = { name: 'Winter', type: 'percentage', value: 20, starts_at: '2020-01-01T00:00:00Z', ends_at: '2090-01-01T00:00:00Z', targets: [{ product_id: 1 }] }
const small = { product_id: 1, variant_id: 1, quantity: 1 }
type Price = { price: number; list_price: number | null }

describe('Price confirmation', () => {
  let app: TestApp
  before(async () => { app = await createFullTestApp() })
  after(() => { app.server.close() })
  it('identifies the same unavailable product or size at quote and checkout', async () => {
    const { token } = await app.loginAs('customer')
    for (const stale of [{ product_id: 999, quantity: 1 }, { product_id: 1, quantity: 1 }, { ...small, variant_id: 999 }]) {
      const items = [small, stale]
      const quote = await app.fetch('/api/products/cart', { method: 'POST', body: JSON.stringify({ items }) })
      const checkout = await app.fetch('/api/checkout', request(token, { items, address_id: 1 }))
      for (const response of [quote, checkout]) {
        assert.equal(response.status, 400)
        assert.deepEqual(await response.json(), { ok: false, error: 'CART_UNAVAILABLE', data: { line_index: 1 } })
      }
    }
  })

  it('quotes public availability for each selected size and unsized product, even when sold out', async () => {
    const items = [small, { ...small, variant_id: 2 }, { product_id: 3, quantity: 1 }]
    const cart = await data<{ lines: { available_quantity: number }[] }>(app.fetch('/api/products/cart', {
      method: 'POST', body: JSON.stringify({ items }),
    }))
    assert.deepEqual(cart.lines.map(line => line.available_quantity), [5, 3, 0])
    for (const line of cart.lines) {
      assert.ok(!('stock' in line) && !('wholesale_price' in line))
    }
  })

  it('requires a fresh cart quote when a bottle shrinks at the same price', async () => {
    const { token } = await app.loginAs('customer')
    const items = [small, { product_id: 2, quantity: 1 }]
    const quote = () => data<{ lines: Price[] }>(app.fetch('/api/products/cart', request(token, { items })))
    const pay = (expected_prices: Price[]) => app.fetch('/api/checkout', request(token, { items, address_id: 1, expected_prices }))
    app.db.exec("UPDATE products SET volume='60 ml' WHERE id=2")
    const cart = await quote()
    app.db.exec("UPDATE products SET volume='30 ml' WHERE id=2")
    const stale = await pay(cart.lines)
    assert.equal(stale.status, 400)
    assert.match(await stale.text(), /CHECKOUT_SIZE_CHANGED/)
    const updated = await quote()
    app.db.exec("UPDATE product_variants SET name_ar='٣٠ مل' WHERE id=1")
    assert.match(await (await pay(updated.lines)).text(), /CHECKOUT_SIZE_CHANGED/)
    assert.equal((await pay((await quote()).lines)).status, 200)
  })

  it('rejects offsetting line changes and original price changes even when the total still matches', async () => {
    app.db.exec("UPDATE users SET phone='50000002' WHERE id=1")
    const owner = await app.loginAs('owner')
    const customer = await app.loginAs('customer')
    const items = [small, { product_id: 2, quantity: 1 }]
    const schedule = (targets: object[]) => data<{ id: number }>(app.fetch('/api/admin/sales', request(owner.token,
      { ...running, type: 'fixed', value: 3, targets })))
    const first = await schedule([small])
    const cart = await data<{ lines: Price[] }>(app.fetch('/api/products/cart', request(customer.token, { items })))
    await data(app.fetch(`/api/admin/sales/${first.id}`, request(owner.token, { active: false }, 'PATCH')))
    await schedule([{ product_id: 2 }])
    const pay = (expected_prices: Price[]) => app.fetch('/api/checkout', request(customer.token, { items, address_id: 1, expected_total: 3500, expected_prices }))
    const manual = app.fetch('/api/admin/orders/draft', request(owner.token, { user_id: 1, items, expected_subtotal: 3497, expected_prices: cart.lines }))
    for (const response of await Promise.all([manual, pay(cart.lines), pay([{ price: 2000, list_price: null }, { price: 1497, list_price: 1600 }])])) {
      assert.equal(response.status, 400)
      assert.match(await response.text(), /CHECKOUT_TOTAL_CHANGED/)
    }
    assert.equal((await pay([{ price: 2000, list_price: null }, { price: 1497, list_price: 1500 }])).status, 200)
  })
})

describe('Manual order pricing', () => {
  let app: TestApp
  before(async () => { app = await createFullTestApp() })
  after(() => { app.server.close() })
  it('protects wholesale edits, remembers the customer choice only for staff who can change it, and resolves each size independently', async () => {
    app.db.exec("UPDATE users SET phone='50000002' WHERE id=1")
    const staff = await app.loginAs('staff', ['create_manual_orders', 'edit_products_and_stock'])
    const editor = await app.loginAs('staff', ['edit_wholesale_prices', 'create_manual_orders'])
    const edit = (token: string, path: string, body: object) => app.fetch(`/api/admin/${path}`, request(token, body, 'PUT'))
    const variant = { wholesale_price: 6.125 }
    assert.equal((await edit(staff.token, 'variants/1', variant)).status, 403)
    assert.equal((await edit(editor.token, 'variants/1', { ...variant, stock: 99 })).status, 403)
    await data(edit(editor.token, 'variants/1', variant))
    await data(edit(editor.token, 'products/1', { wholesale_price: 10 }))
    const manual = (price_type: string, token = staff.token) => data<{ total: number; items: { unit_price: number }[] }>(app.fetch('/api/admin/orders/draft', request(token, {
      user_id: 1, price_type, items: [small, { ...small, variant_id: 2 }, { product_id: 2, quantity: 1 }],
    })))
    const choice = async () => {
      const options = await data<{ users: { id: number; is_wholesale: number }[] }>(app.fetch('/api/admin/orders/draft/options', request(staff.token)))
      return options.users.find(user => user.id === 1)?.is_wholesale
    }
    assert.equal(await choice(), 0)
    const wholesale = await manual('wholesale')
    assert.deepEqual(wholesale.items.map(i => i.unit_price), [6.125, 10, 1500])
    assert.equal(wholesale.total, 1516.125)
    assert.equal(await choice(), 0)
    assert.equal((await manual('wholesale', editor.token)).total, 1516.125)
    assert.equal(await choice(), 1)
    for (const path of ['products','products/featured','products/1','products/test-oud/variants','search/suggest?q=oud']) {
      const response = await app.fetch('/api/' + path)
      assert.equal(response.status, 200)
      assert.doesNotMatch(await response.text(), /wholesale|6\.125/i, path)
    }
    const customer = await app.loginAs('customer')
    const publicOrder = await data<{ total: number }>(app.fetch('/api/orders', request(customer.token, { price_type: 'wholesale', items: [small] })))
    assert.equal(publicOrder.total, 2000)
    assert.equal((await manual('retail')).total, 6500)
    assert.equal(await choice(), 1)
    await data(app.fetch('/api/admin/orders/draft', request(editor.token, { user_id: 1, price_type: 'retail', items: [small] })))
    assert.equal(await choice(), 0)
  })
})

describe('Partner report', () => {
  let app: TestApp
  before(async () => { app = await createFullTestApp() })
  after(() => { app.server.close() })
  it('keeps a partner inactive across independent edits and rejects a stale note without saving other fields', async () => {
    const { token } = await app.loginAs('staff', ['manage_sales_and_discount_codes'])
    const path = '/api/admin/partners'
    const original = await data<{ id: number }>(app.fetch(path, request(token, { name: 'Dana', phone: '50000001', notes: 'Winter' })))
    const edit = (changes: object) => app.fetch(`${path}/${original.id}`, request(token, changes, 'PATCH'))
    const coupon = (code: string) => app.fetch('/api/admin/coupons', request(token, { code, type: 'fixed', value: 2, partner_id: original.id }))
    assert.equal((await coupon('FIRST')).status, 201)
    await data(edit({ active: false, phone: '50000002', expected: original }))
    const saved = { ...original, active: 0, phone: '+96550000002', notes: 'Spring' }
    assert.deepEqual(await data(edit({ notes: 'Spring', expected: original })), saved)
    for (const stale of [{ notes: 'Summer', name: 'Other', expected: original }, { ...original, notes: 'Summer' }]) {
      const conflict = await edit(stale)
      assert.equal(conflict.status, 409)
      assert.match(await conflict.text(), /PARTNER_CHANGED/)
    }
    assert.deepEqual(await data(app.fetch(path, request(token))), [saved])
    assert.equal((await coupon('SECOND')).status, 400)
  })

  it('keeps the original partner per code, excludes cancellations and separates refunded orders by Kuwait date', async () => {
    const { token } = await app.loginAs('staff', ['manage_sales_and_discount_codes'])
    const reader = await app.loginAs('staff', ['view_partner_reports', 'view_orders'])
    const customer = await app.loginAs('customer')
    const report = '/api/admin/partner-report?from=2026-12-18&to=2026-12-18'
    assert.equal((await app.fetch(report, request(token))).status, 403)
    const { id } = await data<{ id: number }>(app.fetch('/api/admin/partners', request(token, { name: 'Noor', phone: '50000000', notes: 'Winter' })))
    const create = (code: string) => data<{ id: number }>(app.fetch('/api/admin/coupons', request(token, { code, type: 'percentage', value: 10, partner_id: id })))
    const first = await create('A10')
    await create('B10')
    const place = (coupon_code: string) => data<{ id: number }>(app.fetch('/api/orders', request(customer.token, { items: [small], coupon_code })))
    const order = await place('A10')
    const cancelled = await place('A10')
    await data(app.fetch(`/api/orders/${cancelled.id}/cancel`, request(customer.token, {}, 'PATCH')))
    const refund = await place('B10')
    const outside = await place('B10')
    await data(app.fetch(`/api/admin/coupons/${first.id}`, request(token, { partner_id: null, code: 'NEW', expected: first }, 'PATCH')))
    app.db.exec(`UPDATE redemptions SET redeemed_at='2026-12-17 21:00:00';
      UPDATE redemptions SET redeemed_at='2026-12-18 21:00:00' WHERE order_id=${outside.id};
      UPDATE orders SET payment_status='refunded' WHERE id=${refund.id}`)
    const saved = await data<{ partner_name: string; discount_code: string }>(app.fetch(`/api/admin/orders/${order.id}`, request(reader.token)))
    assert.deepEqual([saved.partner_name, saved.discount_code], ['Noor', 'A10'])
    const rows = await data<{ partner_name: string; code: string; orders: number; sales: number; discount: number; refunded: number }[]>(app.fetch(report, request(reader.token)))
    assert.deepEqual(rows.map(r => [r.partner_name, r.code, r.orders, r.sales, r.discount, r.refunded]), [
      ['Noor', 'A10', 1, 2000, 200, 0], ['Noor', 'B10', 1, 2000, 200, 1],
    ])
  })
})

describe('Discount codes', () => {
  let app: TestApp
  let manager: string
  let customer: string
  const plain = { product_id: 2, quantity: 1 }
  const code = { code: 'WINTER', type: 'percentage', value: 10, per_customer_limit: 1, usage_limit: 2 }
  before(async () => {
    app = await createFullTestApp()
    manager = (await app.loginAs('staff', ['manage_sales_and_discount_codes'])).token
    customer = (await app.loginAs('customer')).token
  })
  after(() => { app.server.close() })

  it('merges independent coupon edits after redemption and rejects overlapping changes as a unit', async () => {
    const original = await data<{ id: number }>(app.fetch('/api/admin/coupons', request(manager, { ...code, code: 'SHARED' })))
    const edit = (changes: object, expected = original) => app.fetch(`/api/admin/coupons/${original.id}`, request(manager, { ...changes, expected }, 'PATCH'))
    await data(app.fetch('/api/checkout', request(customer, {
      items: [plain], address_id: 1, coupon_code: 'SHARED', phone: '50000003', expected_total: 1353,
    })))
    const partner = await data<{ id: number }>(app.fetch('/api/admin/partners', request(manager, { name: 'Noor', phone: '50000000' })))
    const settings = { value: 5, min_order: 15, active: 0, partner_id: partner.id, expires_at: '2090-01-01T00:00:43.000Z' }
    await data(edit(settings))
    const current = await data<typeof original>(edit({ usage_limit: 15 }))
    assert.deepEqual(current, { ...original, ...settings, usage_limit: 15, used_count: 1 })
    // A tab opened before the update still submits the entire form without originals.
    const legacy = await app.fetch(`/api/admin/coupons/${original.id}`, request(manager, { ...original, usage_limit: 20 }, 'PATCH'))
    assert.equal(legacy.status, 409)
    for (const change of [{ value: 20 }, { type: 'fixed' }, { usage_limit: null }, { partner_id: null }]) {
      const conflict = await edit({ ...change, per_customer_limit: 12 })
      assert.equal(conflict.status, 409)
      assert.match(await conflict.text(), /COUPON_CHANGED/)
    }
    const saved = await data<object>(edit({ type: 'fixed', value: 2 }, current))
    assert.deepEqual(saved, { ...current, type: 'fixed', value: 2 })
    const used = await app.fetch(`/api/admin/coupons/${original.id}`, request(manager, { expected: saved }, 'DELETE'))
    assert.match(await used.text(), /CODE_IN_USE/)
  })

  it('activates only the reviewed offer and lets staff stop the same code after a price change', async () => {
    const original = await data<{ id: number }>(app.fetch('/api/admin/coupons', request(manager, { code: 'PAUSED', type: 'fixed', value: 2, active: 0 })))
    const edit = (expected: object, changes: object) => app.fetch(`/api/admin/coupons/${original.id}`, request(manager, { ...changes, expected }, 'PATCH'))
    const revised = await data<object>(edit(original, { value: 18 }))
    assert.equal((await edit(original, { active: 1 })).status, 409)
    const renamed = await data<object>(edit(revised, { code: 'RENAMED' }))
    assert.equal((await edit(revised, { active: true })).status, 409)
    const active = await data<object>(edit(renamed, { active: 1 }))
    for (const change of [{ value: 2 }, { code: 'PAUSED' }, { min_order: 100 }]) {
      const stale = await edit(renamed, change)
      assert.equal(stale.status, 409)
      assert.match(await stale.text(), /COUPON_CHANGED/)
    }
    const restored = await data<object>(edit(active, { code: 'PAUSED' }))
    assert.equal((await edit(active, { active: 0 })).status, 409)
    const latest = await data<object>(edit(restored, { value: 15 }))
    assert.deepEqual(await data(edit(restored, { active: 0 })), { ...latest, active: 0 })
  })

  it('requires the reviewed offer to delete a discount code', async () => {
    const original = await data<{ id: number }>(app.fetch('/api/admin/coupons', request(manager, { ...code, code: 'REMOVE' })))
    const path = `/api/admin/coupons/${original.id}`
    const remove = (expected?: object) => app.fetch(path, request(manager, expected && { expected }, 'DELETE'))
    const revised = await data<object>(app.fetch(path, request(manager, { min_order: 25, expected: original }, 'PATCH')))
    for (const expected of [original, undefined]) {
      const stale = await remove(expected)
      assert.equal(stale.status, 409)
      assert.match(await stale.text(), /COUPON_CHANGED/)
    }
    await data(remove(revised))
  })

  it('enforces dates, skips sale items unless enabled and caps the discount at eligible items', async () => {
    const validate = (items: object[]) => app.fetch('/api/coupons/validate', request(customer, { items, code: 'winter', phone: '50000000' }))
    let expected = await data<{ id: number }>(app.fetch('/api/admin/coupons', request(manager, { ...code, starts_at: '2090-01-01T00:00:00Z' })))
    async function edit(body: object) {
      expected = await data(app.fetch(`/api/admin/coupons/${expected.id}`, request(manager, { ...body, expected }, 'PATCH')))
    }
    assert.match(await (await validate([plain])).text(), /COUPON_NOT_STARTED/)
    await edit({ starts_at: null, expires_at: '2020-01-01T00:00:00Z' })
    assert.match(await (await validate([plain])).text(), /COUPON_EXPIRED/)
    await edit({ expires_at: null })
    await data(app.fetch('/api/admin/sales', request(manager, running)))
    assert.match(await (await validate([small])).text(), /COUPON_SALE_ITEMS/)
    const quote = () => data<{ discount: number; skipped: boolean }>(validate([small, plain]))
    const mixed = await quote()
    assert.equal(mixed.discount, 150)
    assert.equal(mixed.skipped, true)
    await edit({ type: 'fixed', value: 1900 })
    assert.equal((await quote()).discount, 1500)
    await edit({ applies_to_sale_items: 1 })
    assert.equal((await quote()).discount, 1900)
  })

  it('shares phone limits across formats, releases a cancellation and never consumes a failed checkout', async () => {
    await data(app.fetch('/api/admin/coupons', request(manager, { ...code, code: 'LIMITED' })))
    const place = (phone: string, expected_total = 1353) => app.fetch('/api/checkout', request(customer, {
      items: [plain], address_id: 1, coupon_code: 'limited', phone, expected_total,
    }))
    assert.equal((await place('50000003', 99)).status, 400)
    const order = await data<{ order_id: number }>(place('50000003'))
    assert.match(await (await place('+965 ٥٠٠٠٠٠٠٣')).text(), /COUPON_PHONE_LIMIT/)
    await data(app.fetch(`/api/orders/${order.order_id}/cancel`, request(customer, {}, 'PATCH')))
    await data(place('0096550000003'))
    await data(place('50000004'))
    assert.match(await (await place('50000005')).text(), /COUPON_USAGE_EXHAUSTED/)
  })

  it('rejects offsetting discount and delivery changes before charging or using the code', async () => {
    const owner = await app.loginAs('owner')
    await data(app.fetch('/api/admin/settings', request(owner.token, { deliveryFee: 3, freeDeliveryThreshold: 18 }, 'PATCH')))
    app.db.exec("UPDATE products SET price=10, stock=6 WHERE id=2; UPDATE addresses SET block='1' WHERE id=1")
    await data(app.fetch('/api/admin/coupons', request(manager, { code: 'SPRING', type: 'fixed', value: 5 })))
    const order = { items: [{ ...plain, quantity: 2 }], address_id: 1, phone: '50000002', coupon_code: 'SPRING', expected_total: 18 }
    const charge = getLastUpayChargeBody()
    for (const payment_method of ['online', 'cash_on_delivery']) {
      const stale = await app.fetch('/api/checkout', request(customer, {
        ...order, payment_method, expected_discount: 2, expected_shipping_fee: 0,
      }))
      assert.equal(stale.status, 400)
      assert.deepEqual(await stale.json(), { ok: false, error: 'CHECKOUT_BREAKDOWN_CHANGED' })
    }
    assert.equal(getLastUpayChargeBody(), charge)
    assert.equal(app.db.prepare('SELECT stock FROM products WHERE id=2').pluck().get(), 6)
    assert.equal(app.db.prepare("SELECT used_count FROM coupons WHERE code='SPRING'").pluck().get(), 0)
    const placed = await data<{ order_id: number }>(app.fetch('/api/checkout', request(customer, {
      ...order, expected_discount: 5, expected_shipping_fee: 3,
    })))
    assert.equal(app.db.prepare('SELECT paid_fils FROM order_items WHERE order_id=?').pluck().get(placed.order_id), 15000)
  })

  it('rejects a fully discounted online checkout with free delivery without holding stock or using the code', async () => {
    const owner = await app.loginAs('owner')
    await data(app.fetch('/api/admin/settings', request(owner.token, { deliveryFee: 0 }, 'PATCH')))
    await data(app.fetch('/api/admin/coupons', request(manager, { code: 'FREE', type: 'percentage', value: 100 })))
    const state = () => app.db.prepare(`SELECT stock, (SELECT COUNT(*) FROM orders) AS orders,
      (SELECT COUNT(*) FROM redemptions) AS redemptions, (SELECT used_count FROM coupons WHERE code='FREE') AS uses
      FROM products WHERE id=2`).get()
    const before = state()
    const charge = getLastUpayChargeBody()
    for (const path of ['/api/checkout', '/api/orders']) {
      const response = await app.fetch(path, request(customer, {
        items: [plain], address_id: 1, coupon_code: 'FREE', expected_total: 0,
      }))
      assert.equal(response.status, 400)
      assert.deepEqual(await response.json(), { ok: false, error: 'MIN_ORDER_NOT_MET' })
    }
    assert.deepEqual(state(), before)
    assert.equal(getLastUpayChargeBody(), charge)
  })
})

it('keeps a restocked size and its sale until staff confirm the new quantity', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  const { token } = await app.loginAs('owner')
  await data(app.fetch('/api/admin/sales', request(token, { ...running, type: 'fixed', value: 500, targets: [small] })))
  const path = '/api/admin/variants/1'
  const remove = (stock_was: number) => app.fetch(path, request(token, { stock_was }, 'DELETE'))
  const sizes = async () => (await data<(Price & { stock: number })[]>(app.fetch('/api/products/1/variants')))
    .map(size => [size.stock, size.price])
  await data(app.fetch(path, request(token, { stock: 8, stock_was: 5 }, 'PUT')))
  const stale = await remove(5)
  assert.deepEqual([stale.status, await stale.json()], [409, { ok: false, error: 'STOCK_CHANGED' }])
  assert.deepEqual(await sizes(), [[8, 1500], [3, 3000]])
  assert.equal((await remove(8)).status, 200)
  assert.deepEqual(await sizes(), [[3, 3000]])
})

it('keeps running and upcoming sales on the original products until staff pause them', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  const { token } = await app.loginAs('owner')
  const schedule = (sale: object) => data<{ id: number }>(app.fetch('/api/admin/sales', request(token, { ...running, ...sale })))
  const edit = (id: number, body: object) => app.fetch(`/api/admin/products/${id}`, request(token, body, 'PUT'))
  const replacement = { sku: 'ROSE', name_en: 'Red Rose', name_ar: 'ورد أحمر' }
  const fixed = await schedule({ type: 'fixed', value: 500, targets: [small, { product_id: 2 }] })
  app.db.prepare('UPDATE sales SET ends_at=NULL WHERE id=?').run(fixed.id) // Migrated sales have no end date.
  await schedule({ starts_at: '2080-01-01T00:00:00Z', targets: [{ product_id: 3 }] })
  await schedule({ ends_at: '2021-01-01T00:00:00Z' })
  await data(edit(1, { name_ar: 'عود' }))
  for (const id of [1, 3]) {
    const attempt = await edit(id, replacement)
    assert.deepEqual([attempt.status, await attempt.json()], [409, { ok: false, error: 'PRODUCT_REPLACEMENT_ON_SALE' }])
  }
  const cart = await data<{ lines: (Price & { product_name_en: string })[] }>(app.fetch('/api/products/cart', request(token, {
    items: [small, { product_id: 2, quantity: 1 }],
  })))
  assert.deepEqual(cart.lines.map(line => [line.product_name_en, line.price]), [['Test Oud', 1500], ['Test Musk', 1000]])
  await data(app.fetch(`/api/admin/sales/${fixed.id}`, request(token, { active: false }, 'PATCH')))
  await data(edit(1, replacement))
})

it('requires review when a fixed discount moves on or off a sale item at the same total', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  const { token } = await app.loginAs('customer')
  const owner = await app.loginAs('owner')
  await data(app.fetch('/api/admin/sales', request(owner.token, running)))
  const items = [small, { product_id: 2, quantity: 1 }]
  const validate = () => data<{ skipped: boolean }>(app.fetch('/api/coupons/validate', request(token, { items, code: 'FLAT500' })))
  const pay = (skipped: boolean) => app.fetch('/api/checkout', request(token, {
    items, address_id: 1, coupon_code: 'FLAT500', expected_total: 2603, expected_coupon_skipped: skipped,
  }))
  for (const allow of [1, 0]) {
    const shown = await validate()
    app.db.prepare("UPDATE coupons SET applies_to_sale_items=? WHERE code='FLAT500'").run(allow)
    const stale = await pay(shown.skipped)
    assert.equal(stale.status, 400)
    assert.deepEqual(await stale.json(), { ok: false, error: 'CHECKOUT_COUPON_SALE_CHANGED' })
    await data(pay((await validate()).skipped))
  }
})

it('drops only the unsized fixed target and its overlaps when a product gains its first size', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  const { token } = await app.loginAs('owner')
  const sale = { ...running, targets: [{ product_id: 2 }] }
  const fixed = await data<{ id: number }>(app.fetch('/api/admin/sales', request(token, { ...sale, name: 'Flat', type: 'fixed', value: 500 })))
  const percent = await data<{ id: number }>(app.fetch('/api/admin/sales', request(token, sale)))
  const summary = async () => {
    const { sales, targets } = await data<{ sales: { name: string; overlaps: string[] }[]; targets: { sale_id: number }[] }>(app.fetch('/api/admin/sales', request(token)))
    const { price } = await data<Price>(app.fetch('/api/products/test-musk'))
    return { price, targets: targets.map(t => t.sale_id).sort(), overlaps: Object.fromEntries(sales.map(s => [s.name, s.overlaps])) }
  }
  const unsized = { price: 1000, targets: [fixed.id, percent.id], overlaps: { Flat: ['Winter'], Winter: ['Flat'] } }
  assert.deepEqual(await summary(), unsized)
  const size = await data<{ id: number }>(app.fetch('/api/admin/products/2/variants', request(token, {
    name_en: 'Small', name_ar: 'صغير', stock: 1, sku: 'MUSK-S',
  })))
  assert.deepEqual(await summary(), { price: 1200, targets: [percent.id], overlaps: { Flat: [], Winter: [] } })
  await data(app.fetch(`/api/admin/variants/${size.id}`, request(token, undefined, 'DELETE')))
  assert.deepEqual(await summary(), unsized)
})

it('orders sizes by retail price even when a size inherits the product price', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  app.db.exec(`UPDATE products SET price=25 WHERE id=1;
    UPDATE product_variants SET price=10 WHERE id=1;
    UPDATE product_variants SET price=NULL WHERE id=2`)

  const sizes = await data<Price[]>(app.fetch('/api/products/test-oud/variants'))
  assert.deepEqual(sizes.map(size => size.price), [10, 25])
  assert.equal((await data<Price>(app.fetch('/api/products/test-oud'))).price, 10)
  for (const path of ['products?max_price=15', 'search/suggest?q=oud']) {
    const results = await data<Price[]>(app.fetch(`/api/${path}`))
    assert.deepEqual(results.map(product => product.price), [10], path)
  }
})

describe('Sale prices', () => {
  let app: TestApp
  before(async () => { app = await createFullTestApp() })
  after(() => { app.server.close() })

  it('uses only running sales and bills the same price as the default available size', async () => {
    const { token } = await app.loginAs('staff', ['manage_sales_and_discount_codes'])
    const customer = await app.loginAs('customer')
    const add = (sale: object) => data<{ id: number }>(app.fetch('/api/admin/sales', request(token, sale)))
    const product = () => data<Price>(app.fetch('/api/products/test-oud'))
    assert.equal((await app.fetch('/api/admin/sales', request(customer.token, running))).status, 403)
    await add({ ...running, starts_at: '2080-01-01T00:00:00Z', value: 75 })
    await add({ ...running, ends_at: '2021-01-01T00:00:00Z', value: 50 })
    assert.equal((await product()).price, 2000)
    const sale = await add(running)
    assert.equal((await product()).price, 1600)
    const sizes = await data<Price[]>(app.fetch('/api/products/1/variants'))
    assert.deepEqual(sizes.map(s => [s.price, s.list_price]), [[1600, 2000], [2400, 3000]])
    const list = await data<Price[]>(app.fetch('/api/products?category=1&min_price=1600&max_price=1600'))
    assert.deepEqual(list.map(p => p.list_price), [2000])
    const order = await data<{ total: number }>(app.fetch('/api/orders', request(customer.token, { items: [small] })))
    assert.equal(order.total, 1600)
    await data(app.fetch(`/api/admin/sales/${sale.id}`, request(token, { active: false }, 'PATCH')))
    assert.equal((await product()).price, 2000)
  })

  it('limits a fixed sale to checked sizes and quotes the best overlapping price', async () => {
    const { token } = await app.loginAs('owner')
    const add = (sale: object) => app.fetch('/api/admin/sales', request(token, sale))
    const fixed = { ...running, type: 'fixed', value: 501.125 }
    assert.equal((await add(fixed)).status, 400)
    await data(add(running))
    await data(add({ ...fixed, targets: [small] }))
    const cart = await data<{ lines: Price[]; subtotal: number }>(app.fetch('/api/products/cart', request(token, {
      items: [small, { ...small, variant_id: 2 }],
    })))
    assert.deepEqual(cart.lines.map(l => l.price), [1498.875, 2400])
    assert.equal(cart.subtotal, 3898.875)
    const sales = await data<{ sales: { status: string; overlaps: string[] }[] }>(app.fetch('/api/admin/sales', request(token)))
    assert.ok(sales.sales.some(s => s.status === 'running' && s.overlaps.includes('Winter')))
  })

  it('migrates only comparison prices above the selling price and changes no selling price', async () => {
    const migrate = (legacy: string) => {
      app.db.exec(`DROP VIEW prices; DROP TABLE sale_targets; DROP TABLE sales; ALTER TABLE product_variants DROP COLUMN wholesale_price;
        DELETE FROM _migrations WHERE name='2026-12-18-sales'; ALTER TABLE products ADD COLUMN compare_at_price REAL; ${legacy}`)
      initializeDb()
    }
    migrate(`UPDATE products SET price=31,compare_at_price=28 WHERE id=2;
      UPDATE products SET price=17,compare_at_price=20 WHERE id=3;
      INSERT INTO products(id,sku,name_ar,name_en,description_ar,description_en,price,compare_at_price,stock,slug) VALUES
        (4,'EQUAL','أ','Equal','','',25,25,1,'equal'),(5,'SIZED','أ','Sized','','',8,10,1,'sized'),(6,'MIXED','أ','Mixed','','',8,10,1,'mixed');
      INSERT INTO product_variants(id,product_id,name_ar,name_en,price,stock,sku) VALUES
        (51,5,'أ','Own price',5,1,'SIZED-1'),(61,6,'أ','Own price',5,1,'MIXED-1'),(62,6,'أ','Product price',NULL,1,'MIXED-2')`)
    assert.equal(app.db.prepare("SELECT 1 FROM pragma_table_info('products') WHERE name='compare_at_price'").get(), undefined)
    const owner = await app.loginAs('owner')
    const result = await data<{ sales: { name: string; status: string }[] }>(app.fetch('/api/admin/sales', request(owner.token)))
    assert.deepEqual(result.sales.map(s => [s.name, s.status]), [['Migrated sale', 'running']])
    assert.deepEqual(app.db.prepare('SELECT product_id,variant_id,price,list_price FROM prices WHERE product_id>1 ORDER BY 1,2').raw().all(), [
      [2, null, 31, null], [3, null, 17, 20], [4, null, 25, null], [5, 51, 5, null], [6, 61, 5, null], [6, 62, 8, 10],
    ])
    // 25% of 8.450 rounds up to a fil more than the old saving.
    migrate('UPDATE products SET price=15,compare_at_price=20 WHERE id=2; UPDATE products SET price=6.338,compare_at_price=8.45 WHERE id=3')
    assert.deepEqual(app.db.prepare('SELECT price,list_price FROM prices WHERE product_id IN (2,3) ORDER BY product_id').raw().all(), [[15, 20], [6.338, 8.45]])
  })
})
