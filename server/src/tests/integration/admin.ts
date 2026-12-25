import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { Router } from 'express'
import { checkedAdminRouter } from '../../../middleware/auth.js'
import { createFullTestApp, type TestApp } from '../helpers.js'

describe('admin', () => {
  let app: TestApp
  let adminToken: string
  let customerId: number

  // Fixtures: product 1 has variants (stock 5+3) over a raw stock of 10; product 2 stock 5; product 3 stock 0.
  before(async () => {
    app = await createFullTestApp()
    adminToken = (await app.loginAs('owner')).token
    customerId = (await app.loginAs('customer')).userId
  })
  after(() => { app.server.close() })

  const adminFetch = (path: string, init: RequestInit = {}) =>
    app.fetch(path, { ...init, headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${adminToken}` } })

  it('rejects an admin router at startup if a route has no permission', () => {
    const routes = Router()
    routes.get('/unprotected', (_req, res) => res.sendStatus(200))
    assert.throws(() => checkedAdminRouter(routes), /permission.*unprotected/i)
  })

  it('averages only revenue orders and reports a filtered order count', async () => {
    app.db.exec(`INSERT INTO orders (user_id, total, status) VALUES (1, 12.345, 'dispatched'), (1, 1, 'cancelled'), (1, 2, 'placed')`)
    const stats = await (await adminFetch('/api/admin/stats')).json() as { data: { averageOrderValue: number } }
    const orders = await (await adminFetch('/api/admin/orders?status=dispatched')).json() as { total: number }
    assert.equal(stats.data.averageOrderValue, 12.345)
    assert.equal(orders.total, 1)
  })

  it('counts only matching products, even beyond the last page of search results', async () => {
    const res = await adminFetch('/api/admin/products?q=Musk&page=2&limit=1')
    const result = await res.json() as { data: unknown[]; total: number }
    assert.strictEqual(result.total, 1)
    assert.deepStrictEqual(result.data, [])
  })

  it('rejects customers from admin routes', async () => {
    const { token } = await app.loginAs('customer')
    const res = await app.fetch('/api/admin/stats', { headers: { 'Authorization': `Bearer ${token}` } })
    assert.strictEqual(res.status, 403)
  })

  it('checks the current grants and account role before every admin request', async () => {
    const staff = await app.loginAs('staff', ['view_orders'])
    const headers = { Authorization: `Bearer ${staff.token}` }
    const orders = () => app.fetch('/api/admin/orders', { headers })
    assert.equal((await orders()).status, 200)
    assert.equal((await app.fetch('/api/admin/users', { headers })).status, 403)
    app.db.prepare('DELETE FROM staff_permissions WHERE user_id = ?').run(staff.userId)
    assert.equal((await orders()).status, 403)
    app.db.prepare('INSERT INTO staff_permissions VALUES (?, ?)').run(staff.userId, 'view_orders')
    assert.equal((await orders()).status, 200)
    app.db.prepare("UPDATE users SET role='customer' WHERE id = ?").run(staff.userId)
    assert.equal((await orders()).status, 403)
    app.db.prepare("UPDATE users SET role='staff' WHERE id = ?").run(staff.userId)
  })

  it('separates packing from cancellation, refunds and payment recording', async () => {
    const { token } = await app.loginAs('staff', ['pack_and_book_courier'])
    const headers = { Authorization: `Bearer ${token}` }
    const change = (status: string) => app.fetch('/api/admin/orders/999/status', { method: 'PATCH', headers, body: JSON.stringify({ status }) })
    assert.equal((await change('packed')).status, 404)
    assert.equal((await change('cancelled')).status, 403)
    assert.equal((await app.fetch('/api/admin/orders/999/pay', { method: 'PATCH', headers })).status, 403)
    assert.equal((await app.fetch('/api/payment/refund', { method: 'POST', headers, body: '{}' })).status, 403)
    assert.equal((await app.fetch('/api/delivery/dispatch', { method: 'POST', headers, body: '{}' })).status, 400)
  })

  it('requires the wholesale permission even when editing other product fields', async () => {
    const { token } = await app.loginAs('staff', ['edit_products_and_stock'])
    const headers = { Authorization: `Bearer ${token}` }
    const body = JSON.stringify({ price: 1500, wholesale_price: null })
    assert.equal((await app.fetch('/api/admin/products/2', { method: 'PUT', headers, body })).status, 403)
    assert.equal((await app.fetch('/api/admin/products', { method: 'POST', headers, body })).status, 403)
    assert.equal((await app.fetch('/api/admin/products/2', { method: 'PUT', headers, body: '{"price":1500}' })).status, 200)
  })

  it('lets a wholesale editor change only the wholesale price', async () => {
    const { token } = await app.loginAs('staff', ['edit_wholesale_prices'])
    const headers = { Authorization: `Bearer ${token}` }
    const edit = (body: object) => app.fetch('/api/admin/products/3', { method: 'PUT', headers, body: JSON.stringify(body) })
    assert.equal((await edit({ wholesale_price: 900 })).status, 200)
    assert.equal((await edit({ wholesale_price: null, stock: 1 })).status, 403)
    assert.equal((await edit({ price: 100 })).status, 403)
    assert.equal((await app.fetch('/api/admin/products', { headers })).status, 200)
  })

  it('records who set or changed each product and size price, and nothing when prices stay the same', async () => {
    const staff = await app.loginAs('staff', ['edit_products_and_stock', 'edit_wholesale_prices'])
    const send = async (method: string, path: string, body: object, status = 200) => {
      const res = await app.fetch(`/api/admin/${path}`, { method, headers: { Authorization: `Bearer ${staff.token}` }, body: JSON.stringify(body) })
      assert.equal(res.status, status)
      return (await res.json() as { data: { id: number } }).data?.id
    }
    const log = (type: string, id: number) => (app.db.prepare(`SELECT admin_id, details, created_at FROM admin_audit
      WHERE action='price_change' AND target_type=? AND target_id=? ORDER BY id`).all(type, id) as { admin_id: number; details: string; created_at: string }[])
      .map(row => {
        assert.equal(row.admin_id, staff.userId)
        assert.ok(row.created_at)
        return JSON.parse(row.details) as unknown
      })
    const product = await send('POST', 'products', { sku: 'AUDIT', name_ar: 'أ', name_en: 'Audit', price: 10 }, 201)
    await send('PUT', `products/${product}`, { price: 10, name_en: 'Renamed' })
    await send('PUT', `products/${product}`, { price: 12.5, wholesale_price: 9 })
    assert.deepEqual(log('product', product), [{ price: { from: null, to: 10 } }, { price: { from: 10, to: 12.5 }, wholesale_price: { from: null, to: 9 } }])
    const size = await send('POST', `products/${product}/variants`, { sku: 'AUDIT-3', name_ar: 'أ', name_en: '3 ml', price: 4, wholesale_price: 3 }, 201)
    await send('PUT', `variants/${size}`, { price: 4, stock: 6 })
    await send('PUT', `variants/${size}`, { price: null })
    assert.deepEqual(log('product_variant', size), [{ price: { from: null, to: 4 }, wholesale_price: { from: null, to: 3 } }, { price: { from: 4, to: null } }])

    app.db.exec("CREATE TRIGGER refuse_audit BEFORE INSERT ON admin_audit WHEN NEW.action='price_change' BEGIN SELECT RAISE(ABORT, 'refused'); END")
    await send('PUT', `products/${product}`, { price: 1 }, 500)
    await send('PUT', `variants/${size}`, { price: 1 }, 500)
    await send('POST', `products/${product}/variants`, { sku: 'AUDIT-6', name_ar: 'أ', name_en: '6 ml', price: 7 }, 500)
    await send('POST', 'products', { sku: 'AUDIT-2', name_ar: 'أ', name_en: 'Audit two', price: 7 }, 400)
    app.db.exec('DROP TRIGGER refuse_audit')
    assert.deepEqual(app.db.prepare('SELECT price FROM products WHERE id=?').get(product), { price: 12.5 })
    assert.deepEqual(app.db.prepare('SELECT price FROM product_variants WHERE product_id=?').all(product), [{ price: null }])
    assert.equal(app.db.prepare("SELECT 1 FROM products WHERE sku='AUDIT-2'").get(), undefined)
    app.db.prepare('DELETE FROM products WHERE id=?').run(product)
  })

  it('does not let a staff manager change the owner or revoke their sessions', async () => {
    const { token } = await app.loginAs('staff', ['manage_staff', 'edit_wholesale_prices'])
    const headers = { Authorization: `Bearer ${token}` }
    const owner = await app.loginAs('owner')
    const user = `/api/admin/users/${owner.userId}`
    assert.equal((await app.fetch(`${user}/wholesale`, { method: 'PATCH', headers, body: '{"is_wholesale":true}' })).status, 403)
    assert.equal((await app.fetch(`${user}/revoke-sessions`, { method: 'POST', headers })).status, 403)
    assert.equal((await adminFetch('/api/admin/users')).status, 200)
  })

  it('offers manual orders only customer and catalogue choices without staff or editing access', async () => {
    const { token } = await app.loginAs('staff', ['create_manual_orders'])
    const headers = { Authorization: `Bearer ${token}` }
    app.db.prepare('UPDATE users SET is_wholesale=1 WHERE id=?').run(customerId)
    assert.equal((await app.fetch('/api/admin/users', { headers })).status, 403)
    assert.equal((await app.fetch('/api/admin/products', { headers })).status, 403)
    const result = await app.fetch('/api/admin/orders/draft/options', { headers })
    assert.equal(result.status, 200)
    const { data } = await result.json() as { data: { users: unknown[]; products: { id: number }[]; variants: { product_id: number }[] } }
    assert.deepStrictEqual(data.users, [{ id: customerId, email: 'customer@test.com', name_en: 'Test Customer', name_ar: 'عميل', is_wholesale: 1 }])
    assert.ok(data.products.some(product => product.id === 1))
    assert.equal(data.variants.filter(variant => variant.product_id === 1).length, 2)
    const body = JSON.stringify({ user_id: 2, items: [{ product_id: 2, quantity: 1 }] })
    assert.equal((await app.fetch('/api/admin/orders/draft', { method: 'POST', headers, body })).status, 400)
  })

  it('lists products with stock derived from variants when they exist', async () => {
    const json = await (await adminFetch('/api/admin/products')).json() as any
    const p1 = json.data.find((p: any) => p.id === 1)
    assert.strictEqual(p1.effective_stock, 8, 'variant products show the sum of their sizes')
    const p2 = json.data.find((p: any) => p.id === 2)
    assert.strictEqual(p2.effective_stock, 5, 'products without variants fall back to products.stock')
  })

  it('rejects invalid price and stock changes without changing the product', async () => {
    const read = () => app.db.prepare('SELECT price, wholesale_price, stock FROM products WHERE id=2').get()
    const before = read()
    for (const invalid of [{ price: -1 }, { stock: -2 }, { stock: 1.5 }, { wholesale_price: -1 }, { price: null }, { stock: '3' }]) {
      const res = await adminFetch('/api/admin/products/2', { method: 'PUT', body: JSON.stringify(invalid) })
      assert.equal(res.status, 400, JSON.stringify(invalid))
      assert.deepEqual(read(), before)
    }
    const overflow = await adminFetch('/api/admin/products/2', { method: 'PUT', body: '{"price":1e400}' })
    assert.equal(overflow.status, 400)
    assert.deepEqual(read(), before)
  })

  it('rejects stock writes on variant-bearing products (sealed whole-product ledger)', async () => {
    const res = await adminFetch('/api/admin/products/1', { method: 'PUT', body: JSON.stringify({ stock: 999 }) })
    assert.strictEqual(res.status, 409)
    assert.match((await res.json() as any).error, /managed per size/)
    const product = app.db.prepare('SELECT stock FROM products WHERE id = 1').get() as { stock: number }
    assert.strictEqual(product.stock, 10, 'the dead bucket must not have been written')

    const ok = await adminFetch('/api/admin/products/2', { method: 'PUT', body: JSON.stringify({ stock: 7 }) })
    assert.strictEqual(ok.status, 200, 'products without variants still accept stock writes')
  })

  it('defaults manual orders to retail and decrements variant stock only', async () => {
    app.db.prepare('UPDATE products SET wholesale_price = 1800 WHERE id = 1').run()
    const res = await adminFetch('/api/admin/orders/draft', {
      method: 'POST',
      body: JSON.stringify({ user_id: customerId, items: [{ product_id: 1, variant_id: 1, quantity: 2 }] }),
    })
    assert.strictEqual(res.status, 201)
    const json = await res.json() as any
    assert.strictEqual(json.data.total, 4000, 'variant lines bill the variant retail price, not wholesale')
    assert.strictEqual(json.data.items[0].variant_name_en, 'Small', 'draft should surface the variant name')

    const variant = app.db.prepare('SELECT stock FROM product_variants WHERE id = 1').get() as { stock: number }
    const product = app.db.prepare('SELECT stock FROM products WHERE id = 1').get() as { stock: number }
    assert.strictEqual(variant.stock, 3, 'variant stock should decrease')
    assert.strictEqual(product.stock, 10, 'product stock should not change for variant items')
  })

  it('bills an explicitly wholesale manual order at the product wholesale price', async () => {
    app.db.prepare('UPDATE products SET wholesale_price = 1200 WHERE id = 2').run()
    const res = await adminFetch('/api/admin/orders/draft', {
      method: 'POST',
      body: JSON.stringify({ user_id: customerId, price_type: 'wholesale', items: [{ product_id: 2, quantity: 1 }] }),
    })
    assert.strictEqual(res.status, 201)
    const json = await res.json() as any
    assert.strictEqual(json.data.total, 1200, 'draft should bill the wholesale price')
    assert.equal(json.data.status, 'confirmed')
    assert.equal(json.data.payment_status, 'pending')
    assert.equal(json.data.shipping_address.street, 'Test Street 123')
    const path = `/api/admin/orders/${json.data.id}`
    assert.equal((await adminFetch(`${path}/status`, { method: 'PATCH', body: '{"status":"delivered"}' })).status, 400)
    assert.equal((await adminFetch(`${path}/pay`, { method: 'PATCH' })).status, 200)
    const { data } = await (await adminFetch(path)).json() as { data: { history: { staff_id: number; new_value: string }[] } }
    assert.deepEqual(data.history.map(h => [h.staff_id, h.new_value]), [[2, 'paid'], [2, 'pending'], [2, 'confirmed']])
  })

  it('creates one manual order when concurrent requests and later retries share an attempt ID', async () => {
    const orders = () => app.db.prepare('SELECT count(*) FROM orders').pluck().get() as number
    const stock = () => app.db.prepare('SELECT stock FROM products WHERE id = 2').pluck().get() as number
    const initial = app.db.prepare('SELECT price, stock FROM products WHERE id = 2').get()
    const fields = { attempt: '5d0c1c0e-6a53-4a55-9f0e-0f8a1f2f6c11', user_id: customerId, items: [{ product_id: 2, quantity: 1 }] }
    const create = async (extra: object = {}) => {
      const res = await adminFetch('/api/admin/orders/draft', { method: 'POST', body: JSON.stringify({ ...fields, ...extra }) })
      return { status: res.status, body: await res.json() as { error?: string; data: { id: number; already_created?: boolean } } }
    }
    app.db.prepare('UPDATE products SET stock = 2 WHERE id = 2').run()
    const before = orders()
    const pair = await Promise.all([create(), create()])
    assert.deepEqual(pair.map(r => r.status).sort(), [200, 201])
    assert.equal(pair[0].body.data.id, pair[1].body.data.id)
    assert.deepEqual([orders() - before, stock()], [1, 1])

    // The retry must find its order even after the price and stock have changed.
    app.db.prepare('UPDATE products SET stock = 0, price = price + 1 WHERE id = 2').run()
    const retry = await create()
    assert.deepEqual([retry.status, retry.body.data.id, retry.body.data.already_created], [200, pair[0].body.data.id, true])

    app.db.prepare('UPDATE products SET stock = 1 WHERE id = 2').run()
    const edited = await create({ items: [{ product_id: 1, variant_id: 1, quantity: 1 }] })
    assert.deepEqual([edited.status, edited.body.data.id], [409, retry.body.data.id])
    app.db.prepare("UPDATE orders SET status = 'cancelled' WHERE id = ?").run(retry.body.data.id)
    assert.equal((await create()).status, 409, 'a cancelled order must not look like a new one')
    assert.equal((await create({ attempt: 'not-a-key' })).status, 400)
    assert.deepEqual([orders() - before, stock()], [1, 1])

    assert.equal((await create({ attempt: 'a7f1f7f2-0d3c-4a0e-8a52-0a4d1f5b7c22' })).status, 201)
    assert.deepEqual([orders() - before, stock()], [2, 0])
    app.db.prepare('UPDATE products SET price = @price, stock = @stock WHERE id = 2').run(initial)
  })

  it('counts low and out-of-stock products from the derived (variant-aware) stock', async () => {
    const readStats = async () => (await (await adminFetch('/api/admin/stats')).json() as any).data as { lowStock: number; outOfStock: number }
    app.db.prepare('UPDATE product_variants SET stock = 0 WHERE product_id = 1').run()
    assert.strictEqual((await readStats()).outOfStock, 2, 'sold-out variant products count as out of stock')

    app.db.prepare('UPDATE product_variants SET stock = 2 WHERE id = 1').run()
    const stats = await readStats()
    assert.strictEqual(stats.lowStock, 1, 'a variant product at 2 units is low stock')
    assert.strictEqual(stats.outOfStock, 1)
  })
})
