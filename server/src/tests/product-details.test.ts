import assert from 'node:assert/strict'
import { it } from 'node:test'
import { matchMenuPage } from '../../lib/menu.js'
import { productPage } from '../../lib/productMetadata.js'
import { createFullTestApp } from './helpers.js'

it('opens the new product by its generated slug even for reserved, empty or repeated names', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  const { token } = await app.loginAs('owner')
  const create = (sku: string, name_en: string, slug?: string) => app.fetch('/api/admin/products', {
    method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ sku, name_ar: 'عطر', name_en, slug }),
  })
  const open = async (slug: string) => {
    const response = await app.fetch(`/api/products/${slug}?full=1`)
    return (await response.json() as { data: { id: number } }).data.id
  }
  const names = ['Saffron Musk', 'Featured', '2', '1e2', 'عود', 'مسك', 'Saffron Musk', 'Saffron Musk!']
  for (const [index, name] of names.entries()) {
    const response = await create(`NEW-${index}`, name)
    assert.equal(response.status, 201, name)
    const { data } = await response.json() as { data: { id: number; slug: string } }
    if (index === 0) assert.equal(data.slug, 'saffron-musk')
    assert.equal(await open(data.slug), data.id, name)
    assert.ok(matchMenuPage(`/products/${data.slug}`), name)
  }
  assert.equal(await open('2'), 2)
  assert.equal((await create('NEW-0', 'Different name')).status, 400)
  assert.equal((await create('CUSTOM', 'Different name', 'saffron-musk')).status, 400)
})

it('serves a product page with the same public data as the API and leaves unknown products alone', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  const name = '</script><script>alert(1)</script>'
  app.db.prepare('UPDATE products SET name_en = ?, wholesale_price = 777 WHERE id = 1').run(name)
  const page = { lang: 'en', site: 'https://shop.test', path: '/products/test-oud' } as const
  const html = productPage('<div id="root"></div>', { ...page, slug: 'test-oud' })!
  assert.ok(!html.includes(name))
  const json = html.match(/<script id="served-product" type="application\/json">([^<>&]*)<\/script><\/div>$/)?.[1]
  assert.ok(json)
  assert.doesNotMatch(json, /wholesale|details_version|matched_stock/)
  const read = async (path: string) => (await (await app.fetch(`/api${path}`)).json() as { data: unknown }).data
  const served = JSON.parse(json)
  assert.equal(served.product.name_en, name)
  assert.deepEqual(served, {
    slug: 'test-oud', product: await read('/products/test-oud?full=1'), variants: await read('/products/test-oud/variants'),
    categories: await read('/categories'), settings: await read('/settings'),
  })
  assert.equal(productPage('<div id="root"></div>', { ...page, slug: 'unknown' }), null)
})

it('adds the related products and reviews only for the product page', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  app.db.prepare("INSERT INTO reviews (product_id, user_id, rating, comment, approved) SELECT 1, min(id), 5, 'Lovely', 1 FROM users").run()
  app.db.prepare('UPDATE products SET category_id = 1 WHERE id = 2').run()
  const read = async (path: string) => (await (await app.fetch(`/api${path}`)).json() as { data: object }).data
  const { related, reviews, ...plain } = await read('/products/test-oud?full=1') as { related: object[]; reviews: object[] }
  assert.ok(related.length && reviews.length)
  assert.deepEqual(related, (await read('/products?category=1&limit=5') as { id: number }[]).filter(product => product.id !== 1).slice(0, 4))
  assert.deepEqual(reviews, await read('/reviews?product_id=1'))
  for (const path of ['/products/test-oud', '/products/1']) {
    const product = await read(path)
    assert.ok(!('related' in product) && !('reviews' in product))
    assert.deepEqual(product, plain)
  }
})

it('keeps pending and approved reviews on the original product when staff try to replace it', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  const headers = { Authorization: `Bearer ${(await app.loginAs('owner')).token}` }
  const edit = (body: object) => app.fetch('/api/admin/products/2', { method: 'PUT', headers, body: JSON.stringify(body) })
  const { lastInsertRowid } = app.db.prepare("INSERT INTO reviews (product_id, user_id, rating, comment) VALUES (2, 1, 5, 'Lovely musk')").run()
  const read = () => app.db.prepare(`SELECT p.sku, p.name_en, p.name_ar, p.stock, r.comment, r.approved
    FROM products p JOIN reviews r ON r.product_id = p.id WHERE r.id = ?`).get(lastInsertRowid)
  const replace = async () => {
    const before = read()
    const result = await edit({ sku: 'ROSE', name_en: 'Red Rose', name_ar: 'ورد أحمر', stock: 8 })
    assert.deepEqual([result.status, await result.json()], [409, { ok: false, error: 'PRODUCT_HAS_REVIEWS' }])
    assert.deepEqual(read(), before)
  }
  await replace()
  assert.equal((await edit({ sku: 'MUSK' })).status, 200)
  assert.equal((await app.fetch(`/api/admin/reviews/${lastInsertRowid}/approve`, { method: 'POST', headers })).status, 200)
  await replace()
  assert.equal((await edit({ name_ar: 'المسك' })).status, 200)
})

it('publishes bilingual product details and keeps photo descriptions with the original files', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  const { token } = await app.loginAs('staff', ['edit_products_and_stock'])
  const headers = { Authorization: `Bearer ${token}` }
  const details = {
    top: { en: 'Mint', ar: 'نعناع' }, heart: { ar: 'ورد', en: 'Rose' }, base: { ar: 'مسك', en: 'Musk' },
    ingredients: { en: 'Water', ar: 'ماء' }, usage: { en: 'Shake', ar: 'رج العبوة' },
    faq: [{ question: { en: 'Size?', ar: 'الحجم؟' }, answer: { ar: 'صغير', en: 'Small' } }],
    alt: { 'box.jpg': { ar: 'علبة', en: 'Box' }, 'jar.jpg': { ar: 'وعاء', en: 'Jar' } },
  }
  const created = await app.fetch('/api/admin/products', { method: 'POST', headers, body: JSON.stringify({
    sku: 'MINT', name_ar: 'نعناع', name_en: 'Mint', images: ['box.jpg', 'jar.jpg'], details,
  }) })
  assert.equal(created.status, 201)
  const { data } = await created.json() as { data: { id: number; details: unknown } }
  assert.deepEqual(data.details, details)
  const edit = (patch: object) => app.fetch(`/api/admin/products/${data.id}`, { method: 'PUT', headers, body: JSON.stringify(patch) })
  const read = async () => (await (await app.fetch('/api/products/mint')).json() as { data: { details: unknown; images: string } }).data
  assert.equal((await edit({ images: ['jar.jpg', 'box.jpg'] })).status, 200)
  assert.deepEqual((await read()).details, details)
  assert.deepEqual(JSON.parse((await read()).images), ['jar.jpg', 'box.jpg'])
  assert.equal((await edit({ details: { top: { en: 42 } }, details_version: 1 })).status, 400)
  assert.deepEqual((await read()).details, details)
  assert.equal((await edit({ images: ['box.jpg'], details: { ...details, faq: [] }, details_version: 1 })).status, 200)
  assert.deepEqual((await read()).details, { ...details, faq: [], alt: { 'box.jpg': details.alt['box.jpg'] } })
})

it('checks the product and each size before deleting the stock staff reviewed', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  const { token } = await app.loginAs('staff', ['edit_products_and_stock'])
  const headers = { Authorization: `Bearer ${token}` }
  const path = '/api/admin/products/2'
  const remove = (seen: object) => app.fetch(path, { method: 'DELETE', headers, body: JSON.stringify(seen) })
  const original = { id: 2, sku: 'TEST-002', name_ar: 'مسك اختبار', name_en: 'Test Musk', volume: null, concentration: null, stock: 5, sizes: [] }
  const edit = (patch: object) => app.fetch(path, { method: 'PUT', headers, body: JSON.stringify(patch) })
  assert.equal((await edit({ stock: 8 })).status, 200)
  const stale = await remove(original)
  assert.equal(stale.status, 409)
  assert.deepEqual(await stale.json(), { ok: false, error: 'PRODUCT_CHANGED' })
  const restocked = { ...original, stock: 8 }
  assert.equal((await edit({ name_en: 'Red Rose' })).status, 200)
  assert.equal((await remove(restocked)).status, 409)

  const rose = { ...restocked, name_en: 'Red Rose' }
  const size = { sku: 'ROSE-15', name_ar: '١٥ مل', name_en: '15 ml', stock: 8 }
  const added = await app.fetch(`${path}/variants`, { method: 'POST', headers, body: JSON.stringify(size) })
  const { data: { id } } = await added.json() as { data: { id: number } }
  assert.equal((await remove(rose)).status, 409)
  const changed = await app.fetch(`/api/admin/variants/${id}`, { method: 'PUT', headers, body: JSON.stringify({ stock: 9 }) })
  assert.equal(changed.status, 200)
  assert.equal((await remove({ ...rose, sizes: [{ ...size, id }] })).status, 409)
  assert.equal((await remove({ ...rose, sizes: [{ ...size, id, stock: 9 }] })).status, 200)
})

it('allows independent translations but rejects stale identity edits and volume edits on a replacement', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  const { token } = await app.loginAs('staff', ['edit_products_and_stock'])
  const save = (body: object) => app.fetch('/api/admin/products/2', {
    method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body),
  })
  const read = () => app.db.prepare('SELECT sku, name_ar, name_en, volume FROM products WHERE id=2').get()
  const identity_was = read()
  assert.equal((await save({ name_ar: 'مسك أبيض' })).status, 200)
  assert.equal((await save({ name_ar: 'مسك', identity_was })).status, 409)
  assert.equal((await save({ name_en: 'White Musk', identity_was })).status, 200)
  assert.equal((await save({ name_en: 'Musk', identity_was })).status, 409)
  const beforeSku = read()
  assert.equal((await save({ sku: 'WHITE', identity_was })).status, 200)
  assert.equal((await save({ sku: 'MUSK', identity_was: beforeSku })).status, 409)
  const draft = { identity_was, volume: '60 ml', stock: 8, stock_was: 5 }
  const staleStock = await save({ ...draft, stock_was: 6 })
  assert.deepEqual(await staleStock.json(), { ok: false, error: 'STOCK_CHANGED' })
  const result = await save(draft)
  assert.deepEqual([result.status, await result.json()], [409, { ok: false, error: 'PRODUCT_IDENTITY_CHANGED' }])
  const latest = read()
  assert.deepEqual(latest, { sku: 'WHITE', name_ar: 'مسك أبيض', name_en: 'White Musk', volume: null })
  assert.equal(app.db.prepare('SELECT stock FROM products WHERE id=2').pluck().get(), 5)
  assert.equal((await save({ identity_was: latest, volume: '30 ml' })).status, 200)
  assert.equal((await save({ identity_was: latest, volume: '60 ml' })).status, 409)
})

it('rejects a stale product draft without undoing newer notes or photo descriptions', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  const { token } = await app.loginAs('staff', ['edit_products_and_stock'])
  const headers = { Authorization: `Bearer ${token}` }
  const read = async () => {
    const { data } = await (await app.fetch('/api/admin/products?q=TEST-002', { headers })).json() as {
      data: { details_version: number; details: object; images: string }[]
    }
    return data[0]
  }
  const save = (version: number, patch: object) => app.fetch('/api/admin/products/2', {
    method: 'PUT', headers, body: JSON.stringify({ details_version: version, ...patch }),
  })
  const original = await read()
  const details = { heart: { ar: 'ياسمين' }, alt: { 'box.jpg': { ar: 'علبة' } } }
  assert.equal((await save(original.details_version, { images: ['box.jpg'], details })).status, 200)
  assert.equal((await save(original.details_version, { details: { usage: { en: 'Spray' } } })).status, 409)
  assert.equal((await save(original.details_version, { images: [] })).status, 409)
  const latest = await read()
  assert.deepEqual(latest.details, details)
  assert.equal(latest.images, '["box.jpg"]')
  assert.equal((await save(latest.details_version, { details: {} })).status, 200)
  assert.deepEqual((await read()).details, {})
})
