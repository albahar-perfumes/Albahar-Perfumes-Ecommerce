import { afterEach, beforeEach, it } from 'node:test'
import assert from 'node:assert/strict'
import { createOrder } from '../../lib/createOrder.js'
import { changeOrder } from '../../lib/orderState.js'
import { createFullTestApp, type TestApp } from './helpers.js'

let app: TestApp
let headers: { Authorization: string }
beforeEach(async () => {
  app = await createFullTestApp()
  headers = { Authorization: `Bearer ${(await app.loginAs('owner')).token}` }
})
afterEach(() => app.server.close())

const addSize = (stock: number, stock_was?: number, stock_target?: object) => app.fetch('/api/admin/products/2/variants', {
  method: 'POST', headers, body: JSON.stringify({ sku: 'MUSK-15', name_en: '15 ml', name_ar: '15 مل', stock, stock_was, stock_target }),
})
const editProduct = (body: object) => app.fetch('/api/admin/products/2', { method: 'PUT', headers, body: JSON.stringify(body) })
async function inventory() {
  const response = await app.fetch('/api/admin/products?id=2', { headers })
  const { data: [product] } = await response.json() as { data: { stock: number; effective_stock: number; sizes: unknown[] }[] }
  return [product.stock, product.effective_stock, product.sizes.length]
}

for (const stock of [0, 8]) it(`keeps the last size's current stock of ${stock} when staff delete it`, async () => {
  const added = await addSize(5, 5)
  assert.equal(added.status, 201)
  const { data: { id } } = await added.json() as { data: { id: number } }
  const path = `/api/admin/variants/${id}`
  const correction = await app.fetch(path, { method: 'PUT', headers, body: JSON.stringify({ stock, stock_was: 5 }) })
  assert.equal(correction.status, 200)
  const deleted = await app.fetch(path, { method: 'DELETE', headers })
  assert.equal(deleted.status, 200)
  assert.deepEqual(await inventory(), [stock, stock, 0])
  assert.deepEqual(await deleted.json(), { ok: true, data: { product_stock: stock } })
  const { data } = await (await app.fetch('/api/products/test-musk')).json() as { data: { available_quantity: number } }
  assert.equal(data.available_quantity, stock)
})

it('keeps the last size until the saved product matches its volume and retail price', async () => {
  app.db.exec('UPDATE products SET stock=0 WHERE id=2')
  const added = await app.fetch('/api/admin/products/2/variants', {
    method: 'POST', headers, body: JSON.stringify({ sku: 'MUSK-60', name_en: '60 ml', name_ar: '٦٠ مل', stock: 3, stock_was: 0, price: 20 }),
  })
  const { data: { id } } = await added.json() as { data: { id: number } }
  const remove = () => app.fetch(`/api/admin/variants/${id}`, { method: 'DELETE', headers })
  async function save(volume: string, price: number) {
    const saved = await app.fetch('/api/admin/products/2', { method: 'PUT', headers, body: JSON.stringify({ volume, price }) })
    assert.equal(saved.status, 200)
  }
  for (const [volume, price] of [['30ml', 10], ['60ml', 10], ['３０ ml', 20]] as const) {
    await save(volume, price)
    const refused = await remove()
    assert.equal(refused.status, 409)
    assert.deepEqual(await refused.json(), { ok: false, error: 'SIZE_STOCK_MISMATCH' })
    assert.deepEqual(await inventory(), [0, 3, 1])
  }
  await save('60ml', 20)
  assert.equal((await remove()).status, 200)
  assert.deepEqual(await inventory(), [3, 3, 0])
})

it('keeps stocked units on the last size until a wholesale editor matches its price', async () => {
  const catalogue = await app.loginAs('staff', ['edit_products_and_stock'])
  const wholesale = await app.loginAs('staff', ['edit_wholesale_prices'])
  const added = await addSize(5, 5)
  const { data: { id } } = await added.json() as { data: { id: number } }
  const path = `/api/admin/variants/${id}`
  const remove = () => app.fetch(path, { method: 'DELETE', headers: { Authorization: `Bearer ${catalogue.token}` } })
  const match = (url: string) => app.fetch(url, {
    method: 'PUT', headers: { Authorization: `Bearer ${wholesale.token}` }, body: JSON.stringify({ wholesale_price: 0 }),
  })
  assert.equal((await match(path)).status, 200)
  const refused = await remove()
  assert.deepEqual([refused.status, await refused.json()], [409, { ok: false, error: 'SIZE_STOCK_MISMATCH' }])
  assert.deepEqual(await inventory(), [5, 5, 1])
  assert.equal((await match('/api/admin/products/2')).status, 200)
  assert.equal((await remove()).status, 200)
  assert.deepEqual(await inventory(), [5, 5, 0])
})

it('rejects the whole volume change while a cancellation can restock the original bottles', async () => {
  app.db.exec("UPDATE products SET volume='30 ml', price=10, stock=2 WHERE id=2")
  const customer = await app.loginAs('customer')
  const { orderId } = createOrder({ userId: customer.userId, items: [{ product_id: 2, quantity: 2 }] })
  const change = { volume: '60 ml', sku: 'MUSK-60', price: 15, stock: 3 }
  const stale = await editProduct({ ...change, stock_was: 2 })
  assert.deepEqual([stale.status, await stale.json()], [409, { ok: false, error: 'STOCK_CHANGED' }])
  const fresh = await editProduct({ ...change, stock_was: 0 })
  assert.deepEqual([fresh.status, await fresh.json()], [409, { ok: false, error: 'PRODUCT_STOCK_IN_USE' }])
  const product = () => app.db.prepare('SELECT volume, sku, price, stock FROM products WHERE id=2').get()
  assert.deepEqual(product(), { volume: '30 ml', sku: 'TEST-002', price: 10, stock: 0 })
  assert.equal((await editProduct({ volume: '30 ml', name_en: 'Musk' })).status, 200)
  assert.equal((await editProduct({ price: 12 })).status, 200)
  const cancelled = await app.fetch(`/api/orders/${orderId}/cancel`, {
    method: 'PATCH', headers: { Authorization: `Bearer ${customer.token}` },
  })
  assert.equal(cancelled.status, 200)
  assert.deepEqual(product(), { volume: '30 ml', sku: 'TEST-002', price: 12, stock: 2 })
  assert.equal((await editProduct({ ...change, stock_was: 2 })).status, 200)
  assert.deepEqual(product(), change)
})

it('requires explicit Arabic and English sizes to agree when adding or renaming a size', async () => {
  const add = (name_en: string, name_ar: string) => app.fetch('/api/admin/products/2/variants', {
    method: 'POST', headers, body: JSON.stringify({ sku: 'MUSK', name_en, name_ar, stock: 5, stock_was: 5 }),
  })
  const mismatch = [400, { ok: false, error: 'SIZE_LABEL_MISMATCH' }]
  for (const [en, ar] of [['30 ml', '٦٠ مل'], ['30 ml', '٣٠ جم'], ['30 g', '٦٠ جرام'], ['5x3.5ml', '٢ × ٣٫٥ مل']]) {
    const rejected = await add(en, ar)
    assert.deepEqual([rejected.status, await rejected.json()], mismatch)
  }
  assert.deepEqual(await inventory(), [5, 5, 0])
  const added = await add('5x3.5ml', '٥ × ٣٫٥ مل')
  assert.equal(added.status, 201)
  const { data: { id } } = await added.json() as { data: { id: number } }
  const edit = (body: object) => app.fetch(`/api/admin/variants/${id}`, { method: 'PUT', headers, body: JSON.stringify(body) })
  const rejected = await edit({ name_ar: '٣٠ مل' })
  assert.deepEqual([rejected.status, await rejected.json()], mismatch)
  assert.equal((await edit({ name_en: 'Sampler' })).status, 200)
})

it('allows restocking an existing size with conflicting labels', async () => {
  app.db.exec("UPDATE product_variants SET name_en='30 ml', name_ar='٦٠ مل' WHERE id=1")
  const updated = await app.fetch('/api/admin/variants/1', {
    method: 'PUT', headers, body: JSON.stringify({ stock: 8, stock_was: 5 }),
  })
  assert.equal(updated.status, 200)
})

it('checks the original product before adding either the first or another size', async () => {
  const target = { sku: 'TEST-002', name_en: 'Test Musk', name_ar: 'مسك اختبار', volume: null }
  for (const sized of [false, true]) {
    const size = { sku: sized ? 'MUSK-30' : 'MUSK-15', name_en: sized ? '30 ml' : '15 ml', name_ar: sized ? '30 مل' : '15 مل', stock: 2 }
    const post = (stock_target: object) => app.fetch('/api/admin/products/2/variants', {
      method: 'POST', headers, body: JSON.stringify({ ...size, stock_target, ...sized ? { expected_sized: true } : { stock_was: 5 } }),
    })
    for (const key of Object.keys(target)) {
      const stale = await post({ ...target, [key]: 'different' })
      assert.deepEqual([stale.status, await stale.json()], [409, { ok: false, error: 'STOCK_TARGET_CHANGED' }], key)
    }
    assert.equal((await post(target)).status, 201)
  }
  assert.deepEqual(await inventory(), [5, 4, 2])
})

it('rejects an additional size when another editor removed the last size and restocked', async () => {
  const editor = await app.loginAs('staff', ['edit_products_and_stock'])
  const first = await addSize(5, 5)
  const { data: { id } } = await first.json() as { data: { id: number } }
  const addAnother = () => app.fetch('/api/admin/products/2/variants', {
    method: 'POST', headers: { Authorization: `Bearer ${editor.token}` },
    body: JSON.stringify({ sku: 'MUSK-30', name_en: '30 ml', name_ar: '30 مل', stock: 2, expected_sized: true }),
  })
  assert.equal((await app.fetch(`/api/admin/variants/${id}`, { method: 'DELETE', headers })).status, 200)
  const restock = await app.fetch('/api/admin/products/2', {
    method: 'PUT', headers, body: JSON.stringify({ stock: 8, stock_was: 5 }),
  })
  assert.equal(restock.status, 200)
  const audits = () => app.db.prepare('SELECT COUNT(*) FROM admin_audit').pluck().get()
  const before = audits()
  const stale = await addAnother()
  assert.deepEqual([stale.status, await stale.json()], [409, { ok: false, error: 'STOCK_CHANGED' }])
  assert.equal(audits(), before)
  assert.deepEqual(await inventory(), [8, 8, 0])
  assert.equal((await addSize(8, 8)).status, 201)
  assert.equal((await addAnother()).status, 201)
  assert.deepEqual(await inventory(), [8, 10, 2])
})

it('keeps cancelled units available by delaying the first size until cancellation', async () => {
  const customer = await app.loginAs('customer')
  const { orderId } = createOrder({ userId: customer.userId, items: [{ product_id: 2, quantity: 2 }] })
  assert.deepEqual(await inventory(), [3, 3, 0])
  const oldProduct = { sku: 'OLD', name_en: 'Old Musk', name_ar: 'مسك قديم', volume: null }
  const stale = await addSize(3, 5, oldProduct)
  assert.deepEqual([stale.status, await stale.json()], [409, { ok: false, error: 'STOCK_CHANGED' }])
  const attempt = await addSize(3, 3, oldProduct)
  const cancelled = await app.fetch(`/api/orders/${orderId}/cancel`, {
    method: 'PATCH', headers: { Authorization: `Bearer ${customer.token}` },
  })
  assert.equal(cancelled.status, 200)
  assert.deepEqual([attempt.status, ...await inventory()], [409, 5, 5, 0])
  assert.deepEqual(await attempt.json(), { ok: false, error: 'PRODUCT_STOCK_IN_USE' })
  assert.equal((await addSize(5, 5)).status, 201)
  const next = await app.fetch('/api/admin/products/2/variants', {
    method: 'POST', headers, body: JSON.stringify({ sku: 'MUSK-30', name_en: '30 ml', name_ar: '30 مل', stock: 4 }),
  })
  assert.equal(next.status, 201)
  assert.deepEqual(await inventory(), [5, 9, 2])
})

it('protects both labels of the ordered size until cancellation without blocking other edits', async () => {
  const customer = await app.loginAs('customer')
  const { orderId } = createOrder({ userId: customer.userId, items: [{ product_id: 1, variant_id: 1, quantity: 2 }] })
  const edit = (id: number, body: object) => app.fetch(`/api/admin/variants/${id}`, {
    method: 'PUT', headers, body: JSON.stringify(body),
  })
  const read = () => app.db.prepare('SELECT * FROM product_variants WHERE id=1').get()
  const before = read()
  const changes = { name_en: '60 ml', price: 20, wholesale_price: 15, stock: 8 }
  const stale = await edit(1, { ...changes, stock_was: 5 })
  assert.deepEqual([stale.status, await stale.json()], [409, { ok: false, error: 'STOCK_CHANGED' }])
  for (const body of [{ ...changes, stock_was: 3 }, { name_ar: '60 مل' }]) {
    const attempt = await edit(1, body)
    assert.deepEqual([attempt.status, await attempt.json()], [409, { ok: false, error: 'PRODUCT_STOCK_IN_USE' }])
  }
  assert.deepEqual(read(), before)
  assert.equal((await edit(2, { name_en: '90 ml' })).status, 200)
  assert.equal((await edit(1, { ...changes, name_en: 'Small', stock_was: 3 })).status, 200)
  const cancelled = await app.fetch(`/api/orders/${orderId}/cancel`, {
    method: 'PATCH', headers: { Authorization: `Bearer ${customer.token}` },
  })
  assert.equal(cancelled.status, 200)
  assert.equal((await edit(1, { name_en: '60 ml' })).status, 200)
})

for (const sized of [false, true]) it(`protects a ${sized ? 'sized' : 'whole'} product from replacement until cancellation`, async () => {
  const customer = await app.loginAs('customer')
  const product_id = sized ? 1 : 2
  const { orderId } = createOrder({ userId: customer.userId, items: [{ product_id, variant_id: sized ? 1 : undefined, quantity: 5 }] })
  const edit = (body: object) => app.fetch(`/api/admin/products/${product_id}`, { method: 'PUT', headers, body: JSON.stringify(body) })
  const replacement = { sku: 'ROSE', name_en: 'Red Rose', name_ar: 'ورد أحمر' }
  assert.equal((await edit({ sku: 'CORRECTED' })).status, 200)
  assert.equal((await edit({ sku: 'CORRECTED', name_en: 'Perfume', name_ar: 'عطر' })).status, 200)
  if (!sized) {
    const stale = await edit({ ...replacement, stock: 3, stock_was: 5 })
    assert.deepEqual(await stale.json(), { ok: false, error: 'STOCK_CHANGED' })
  }
  const attempt = await edit(sized ? replacement : { ...replacement, stock: 3, stock_was: 0 })
  assert.deepEqual([attempt.status, await attempt.json()], [409, { ok: false, error: 'PRODUCT_REPLACEMENT_IN_USE' }])
  const cancelled = await app.fetch(`/api/orders/${orderId}/cancel`, {
    method: 'PATCH', headers: { Authorization: `Bearer ${customer.token}` },
  })
  assert.equal(cancelled.status, 200)
  const result = await app.fetch(`/api/admin/products?id=${product_id}`, { headers })
  const { data: [product] } = await result.json() as { data: { sku: string; stock: number; sizes: { stock: number }[] }[] }
  assert.deepEqual([product.sku, sized ? product.sizes[0].stock : product.stock], ['CORRECTED', 5])
  assert.equal((await edit(replacement)).status, 200)
})

it('waits for the last returnable unit of this product, even in a mixed order', async () => {
  const { orderId } = createOrder({ userId: 1, items: [{ product_id: 2, quantity: 2 }, { product_id: 1, variant_id: 1, quantity: 1 }] })
  for (const status of ['confirmed', 'packed', 'dispatched', 'delivered'] as const) changeOrder(orderId, { status }, 'system')
  const receiveOne = async () => {
    const order = await app.fetch(`/api/admin/orders/${orderId}`, { headers })
    const { data } = await order.json() as { data: { history: { id: number }[]; items: { id: number; product_id: number }[] } }
    const item_id = data.items.find(i => i.product_id === 2)!.id
    const result = await app.fetch(`/api/admin/orders/${orderId}/returns`, {
      method: 'POST', headers: { ...headers, 'If-Match': `"${data.history[0].id}"` },
      body: JSON.stringify({ kind: 'partial', sealed: true, branch: 'fahad', items: [{ item_id, quantity: 1 }] }),
    })
    assert.equal(result.status, 200)
  }
  await receiveOne()
  const attempt = await addSize(4)
  assert.equal((await editProduct({ volume: '60 ml' })).status, 409)
  await receiveOne()
  assert.deepEqual([attempt.status, ...await inventory()], [409, 5, 5, 0])
  assert.equal((await editProduct({ volume: '60 ml' })).status, 200)
  assert.equal((await addSize(5)).status, 201)
})

it('allows an expired Kuwait delivery but protects a late international return', async () => {
  const { orderId } = createOrder({ userId: 1, items: [{ product_id: 2, quantity: 1 }] })
  for (const status of ['confirmed', 'packed', 'dispatched', 'delivered'] as const) changeOrder(orderId, { status }, 'system')
  const settings = await app.fetch('/api/admin/settings', { method: 'PATCH', headers, body: '{"returnDays":2}' })
  assert.equal(settings.status, 200)
  app.db.prepare("UPDATE order_history SET created_at=datetime('now','-3 days') WHERE order_id=? AND new_value='delivered'").run(orderId)
  app.db.prepare("UPDATE orders SET country='SA' WHERE id=?").run(orderId)
  assert.equal((await addSize(4)).status, 409)
  assert.equal((await editProduct({ volume: '60 ml' })).status, 409)
  app.db.prepare("UPDATE orders SET country='KW' WHERE id=?").run(orderId)
  assert.equal((await editProduct({ volume: '60 ml' })).status, 200)
  assert.equal((await addSize(4)).status, 201)
})
