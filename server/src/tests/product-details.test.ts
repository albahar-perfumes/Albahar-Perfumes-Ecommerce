import assert from 'node:assert/strict'
import { it } from 'node:test'
import { productPage } from '../../lib/productMetadata.js'
import { createFullTestApp } from './helpers.js'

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
