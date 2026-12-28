import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createFullTestApp, type TestApp } from '../helpers.js'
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
  it('rejects offsetting line changes and original price changes even when the total still matches', async () => {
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
    await data(app.fetch(`/api/admin/coupons/${first.id}`, request(token, { partner_id: null, code: 'NEW' }, 'PATCH')))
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

  it('enforces dates, skips sale items unless enabled and caps the discount at eligible items', async () => {
    const validate = (items: object[]) => app.fetch('/api/coupons/validate', request(customer, { items, code: 'winter', phone: '50000000' }))
    const { id } = await data<{ id: number }>(app.fetch('/api/admin/coupons', request(manager, { ...code, starts_at: '2090-01-01T00:00:00Z' })))
    const edit = (body: object) => data(app.fetch(`/api/admin/coupons/${id}`, request(manager, body, 'PATCH')))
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
