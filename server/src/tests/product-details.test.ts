import assert from 'node:assert/strict'
import { it } from 'node:test'
import { createFullTestApp } from './helpers.js'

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
