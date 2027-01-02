import { after, before, it } from 'node:test'
import assert from 'node:assert/strict'
import { createFullTestApp, type TestApp } from './helpers.js'
import { createOrder } from '../../lib/createOrder.js'
import { changeOrder, startOrder } from '../../lib/orderState.js'

let app: TestApp
let staff: { token: string }
before(async () => {
  app = await createFullTestApp()
  staff = await app.loginAs('staff', ['view_orders'])
})
after(() => app.server.close())

async function get<T>(path: string, user = staff, status = 200, headers = {}) {
  const res = await app.fetch(`/api/admin/${path}`, { headers: { Authorization: `Bearer ${user.token}`, ...headers } })
  assert.equal(res.status, status, path)
  return await res.json() as { data: T; total: number }
}
function order(total: number, method: 'online' | 'cash_on_delivery', values: { user?: number; phone?: string } = {}) {
  const id = Number(app.db.prepare('INSERT INTO orders(user_id,total,shipping_address) VALUES (?,?,?)')
    .run(values.user ?? 1, total, JSON.stringify({ phone: values.phone ?? '' })).lastInsertRowid)
  startOrder(id, undefined, method)
  return id
}
const kuwaitMidnight = "datetime('now', '+3 hours', 'start of day', '-3 hours')"
const move = (id: number, when: string) => app.db.prepare(`UPDATE order_history SET created_at=${when} WHERE order_id=? AND new_value='confirmed'`).run(id)

it('counts sales on the Kuwait day an order was first confirmed', async () => {
  type Sum = { orders: number; total: number }
  const stats = async () => (await get<{ online: Sum; cash: Sum; settlements: Sum }>('stats')).data
  assert.deepEqual(await stats(), { online: { orders: 0, total: 0 }, cash: { orders: 0, total: 0 }, international: { orders: 0, total: 0 },
    settlements: { orders: 0, total: 0 }, lowSizes: 2 })

  move(order(10, 'cash_on_delivery'), kuwaitMidnight)
  move(order(100, 'cash_on_delivery'), `datetime(${kuwaitMidnight}, '-1 second')`)
  order(1000, 'online') // Not paid, so not confirmed.
  const refunded = order(20.5, 'online')
  changeOrder(refunded, { status: 'confirmed', payment_status: 'paid' }, 'gateway')
  changeOrder(refunded, { payment_status: 'refunded' }, 'system')
  const cancelled = order(40, 'cash_on_delivery')
  changeOrder(cancelled, { status: 'cancelled' }, 'system')
  // Armada failed to deliver yesterday's order, and staff confirmed it again today.
  const failed = order(200, 'cash_on_delivery')
  move(failed, `datetime(${kuwaitMidnight}, '-1 second')`)
  for (const status of ['packed', 'delivery_failed', 'confirmed'] as const) changeOrder(failed, { status }, 'system')
  const { online, cash } = await stats()
  assert.deepEqual({ online, cash }, { online: { orders: 1, total: 20.5 }, cash: { orders: 1, total: 10 } })
})

it('counts pending settlements only when Armada collected the cash', async () => {
  const deliver = (total: number, paid: boolean) => {
    const id = order(total, 'cash_on_delivery')
    for (const status of ['packed', 'dispatched', 'delivered'] as const) changeOrder(id, { status }, 'armada')
    if (paid) changeOrder(id, { payment_status: 'paid' }, 'armada')
    return id
  }
  const delivered = deliver(5, true), returned = deliver(7, true)
  changeOrder(returned, { status: 'returned' }, 'system')
  changeOrder(deliver(11, false), { status: 'returned' }, 'system')
  app.db.prepare("UPDATE orders SET settlement_received_on='2026-01-01' WHERE id=?").run(deliver(13, true))
  assert.deepEqual((await get<{ settlements: unknown }>('stats')).data.settlements, { orders: 2, total: 12 })
  // Today links to the same orders.
  assert.deepEqual((await get<{ id: number }[]>('orders?view=settlement')).data.map(o => o.id), [returned, delivered])
})

it('finds customers by name, email or part of a profile or order phone number', async () => {
  const add = app.db.prepare("INSERT INTO users(email,password_hash,name_ar,name_en,phone,role) VALUES (?,'',?,?,?,'customer')")
  const noura = Number(add.run('noura@example.test', 'نورة السدرة', 'Noura Al Sidra', '+965 3000 0142').lastInsertRowid)
  const guest = Number(add.run('guest142@example.test', 'سارة', 'Sara', null).lastInsertRowid)
  order(3, 'cash_on_delivery', { user: guest, phone: '50001111' })
  const latest = order(4, 'cash_on_delivery', { user: guest, phone: '+96555550142' })
  const find = async (q: string) => (await get<{ id: number; phone: string }[]>('customers', staff, 200, { 'X-Customer-Search': encodeURIComponent(q) })).data.map(({ id }) => id)
  assert.deepEqual(await find('noura al'), [noura])
  assert.deepEqual(await find('نورة'), [noura])
  assert.deepEqual(await find('GUEST142@'), [guest])
  assert.deepEqual(await find('3000 0142'), [noura])
  assert.deepEqual(await find('٠١٤٢'), [guest, noura])
  const second = await get<{ id: number }[]>('customers?limit=1&page=2', staff, 200, { 'X-Customer-Search': '0142' })
  assert.deepEqual([second.data.map(({ id }) => id), second.total], [[noura], 2])
  assert.deepEqual(await find('0096550001111'), [guest])
  assert.deepEqual(await find('000111'), [guest])
  assert.deepEqual(await find('%'), [])
  assert.deepEqual(await find('owner@test.com'), [])

  const { data } = await get<{ phone: string; order_count: number; orders: { id: number }[]; password_hash?: string }>(`customers/${guest}`)
  assert.partialDeepStrictEqual(data, { phone: '+96555550142', order_count: 2, is_wholesale: 0 })
  assert.equal(data.orders[0].id, latest)
  assert.equal(data.password_hash, undefined)
  await get('customers/2', staff, 404)
  await get('customers', staff, 400, { 'X-Customer-Search': '%' })
})

it('sends wholesale prices only to staff who can edit them', async () => {
  const catalogue = await app.loginAs('staff', ['edit_products_and_stock'])
  const wholesale = await app.loginAs('staff', ['edit_wholesale_prices'])
  const { product_id } = app.db.prepare('SELECT product_id FROM product_variants LIMIT 1').get() as { product_id: number }
  const paths = [`products?id=${product_id}`, `products/${product_id}/variants`]
  for (const path of paths) {
    assert.ok(!JSON.stringify(await get(path, catalogue)).includes('wholesale_price'), path)
    assert.ok(JSON.stringify(await get(path, wholesale)).includes('wholesale_price'), path)
  }
  const saved = await app.fetch(`/api/admin/products/${product_id}`, {
    method: 'PUT', headers: { Authorization: `Bearer ${catalogue.token}` }, body: '{"featured":0}',
  })
  assert.equal(saved.status, 200)
  assert.ok(!(await saved.text()).includes('wholesale_price'))
})

it('checks the original bottle and only the prices being saved, including blank overrides', async () => {
  const owner = await app.loginAs('owner'), wholesale = await app.loginAs('staff', ['edit_wholesale_prices'])
  const put = (path: string, body: object, user = owner) => app.fetch(`/api/admin/${path}`, {
    method: 'PUT', headers: { Authorization: `Bearer ${user.token}` }, body: JSON.stringify(body),
  })
  const product = { sku: 'TEST-002', name_en: 'Test Musk', name_ar: 'مسك اختبار', volume: null }
  const size = { sku: 'TEST-001', name_en: 'Test Oud', name_ar: 'عود اختبار', size_en: 'Small', size_ar: 'حجم صغير' }
  for (const [path, target, price] of [['products/2', product, 1500], ['variants/1', size, 2000]] as const) {
    const retail = { price: 20, price_target: { ...target, price } }
    const trade = { wholesale_price: 8, price_target: { ...target, wholesale_price: null } }
    for (const key of Object.keys(target)) {
      const stale = await put(path, { ...retail, price_target: { ...retail.price_target, [key]: 'different' } })
      assert.deepEqual([stale.status, await stale.json()], [409, { ok: false, error: 'PRICE_TARGET_CHANGED' }], key)
    }
    assert.equal((await put(path, retail)).status, 200)
    assert.equal((await put(path, { ...trade, price: 1 }, wholesale)).status, 403)
    assert.equal((await put(path, trade, wholesale)).status, 200)
    assert.equal((await put(path, { ...trade, wholesale_price: 5 }, wholesale)).status, 409)
    const combined = { price: 10, wholesale_price: null, price_target: { ...target, price, wholesale_price: 8 } }
    const stale = await put(path, combined)
    assert.deepEqual([stale.status, await stale.json()], [409, { ok: false, error: 'PRICE_CHANGED' }])
    const retry = await put(path, { ...combined, price_target: { ...target, price: 20, wholesale_price: 8 } })
    assert.equal(retry.status, 200)
    assert.partialDeepStrictEqual(await retry.json(), { data: { price: 10, wholesale_price: null } })
  }
})

it('shows customers to staff who can view orders and nobody else', async () => {
  const other = await app.loginAs('staff', ['manage_staff', 'edit_wholesale_prices', 'create_manual_orders'])
  await get('customers', other, 403)
  await get('customers/1', other, 403)
  const wholesale = (user: { token: string }) => app.fetch('/api/admin/users/1/wholesale', {
    method: 'PATCH', headers: { Authorization: `Bearer ${user.token}` }, body: '{"is_wholesale":true}',
  })
  assert.equal((await wholesale(staff)).status, 403)
  assert.equal((await wholesale(other)).status, 200)
})

it('lists each size and filters products with fewer than 5 bottles left in any size', async () => {
  const editor = await app.loginAs('staff', ['edit_products_and_stock'])
  type Row = { id: number; sizes: { id: number; stock: number }[] }
  const low = await get<Row[]>('products?low=1', editor)
  // Product 1 has sizes with 5 and 3 bottles. Product 3 has no sizes and no stock.
  assert.deepEqual([low.total, ...low.data.map(p => p.id)], [2, 3, 1])
  assert.deepEqual(low.data[1].sizes.map(s => [s.id, s.stock]), [[1, 5], [2, 3]])
  assert.deepEqual((await get<Row[]>('products?low=1&q=oud', editor)).data.map(p => p.id), [1])
  assert.deepEqual((await get<Row[]>('products?id=2', editor)).data.map(p => [p.id, p.sizes.length]), [[2, 0]])
})

it('refuses a stock change when an order changed the stock after staff opened the product', async () => {
  const editor = await app.loginAs('staff', ['edit_products_and_stock'])
  const put = (path: string, body: object) => app.fetch(`/api/admin/${path}`, {
    method: 'PUT', headers: { Authorization: `Bearer ${editor.token}` }, body: JSON.stringify(body),
  })
  const audits = () => app.db.prepare('SELECT COUNT(*) FROM admin_audit').pluck().get()
  for (const [path, table, id] of [['variants/1', 'product_variants', 1], ['products/2', 'products', 2]] as const) {
    const read = () => app.db.prepare(`SELECT price, stock FROM ${table} WHERE id=?`).get(id) as { price: number; stock: number }
    app.db.prepare(`UPDATE ${table} SET stock=8 WHERE id=?`).run(id)
    const before = read(), logged = audits()
    const stale = await put(path, { price: before.price + 1, price_target: { price: 0 }, stock: 20, stock_was: 9 })
    assert.deepEqual([stale.status, await stale.json()], [409, { ok: false, error: 'STOCK_CHANGED' }])
    assert.deepEqual([read(), audits()], [before, logged])
    assert.equal((await put(path, { stock: 20, stock_was: 8 })).status, 200)
    // Editors that do not send the quantity they showed keep working.
    assert.equal((await put(path, { stock: 6 })).status, 200)
    assert.equal(read().stock, 6)
  }
})

it('checks the bottle staff opened before saving its stock, even if the count is unchanged', async () => {
  const editor = await app.loginAs('staff', ['edit_products_and_stock'])
  const put = (path: string, body: object) => app.fetch(`/api/admin/${path}`, {
    method: 'PUT', headers: { Authorization: `Bearer ${editor.token}` }, body: JSON.stringify(body),
  })
  const product = { sku: 'TEST-003', name_en: 'Out of Stock', name_ar: 'منتج نفذ', volume: null }
  const size = { sku: 'TEST-001', name_en: 'Test Oud', name_ar: 'عود اختبار', size_en: 'Large', size_ar: 'حجم كبير' }
  for (const [path, target, stock, edit] of [
    ['products/3', product, 0, { volume: '30 ml' }], ['variants/2', size, 3, { name_ar: '٣٠ مل' }],
  ] as const) {
    const body = { stock: 7, stock_was: stock, stock_target: target }
    for (const key of Object.keys(target)) {
      const stale = await put(path, { ...body, stock_target: { ...target, [key]: 'different' } })
      assert.deepEqual([stale.status, await stale.json()], [409, { ok: false, error: 'STOCK_TARGET_CHANGED' }], key)
    }
    // A single save can deliberately change the label and the quantity together.
    assert.equal((await put(path, { ...body, ...edit })).status, 200)
    const stale = await put(path, body)
    assert.deepEqual([stale.status, await stale.json()], [409, { ok: false, error: 'STOCK_CHANGED' }])
  }
})

it('does not put the last bottle back on sale when staff add the first size after an order', async () => {
  const editor = await app.loginAs('staff', ['edit_products_and_stock'])
  const product = async () => (await get<{ stock: number; effective_stock: number; sizes: unknown[] }[]>('products?id=2', editor)).data[0]
  const add = (sku: string, stock: number, stock_was?: number) => app.fetch('/api/admin/products/2/variants', {
    method: 'POST', headers: { Authorization: `Bearer ${editor.token}` },
    body: JSON.stringify({ name_en: 'Small', name_ar: 'صغير', sku, stock, stock_was }),
  })
  app.db.exec('UPDATE products SET stock=1 WHERE id=2')
  const opened = await product()
  createOrder({ userId: 1, items: [{ product_id: 2, quantity: 1 }] })
  assert.equal((await product()).effective_stock, 0)
  const stale = await add('MUSK-S', 1, opened.stock)
  const after = await product()
  assert.deepEqual([stale.status, after.effective_stock, after.sizes.length], [409, 0, 0])
  assert.deepEqual(await stale.json(), { ok: false, error: 'STOCK_CHANGED' })
  const retry = await add('MUSK-S', 0, after.stock)
  assert.deepEqual([retry.status, await retry.json()], [409, { ok: false, error: 'PRODUCT_STOCK_IN_USE' }])
})
