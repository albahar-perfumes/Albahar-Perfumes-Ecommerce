import { it } from 'node:test'
import assert from 'node:assert/strict'
import { createFullTestApp } from './helpers.js'

it('keeps a published category link and parent when a second editor translates the name', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  const { token } = await app.loginAs('owner')
  const headers = { Authorization: `Bearer ${token}` }
  const original = { name_en: 'Musk', name_ar: 'المسك', slug: 'musk', parent_id: null }
  const save = (data: object) => app.fetch('/api/admin/categories/2', { method: 'PUT', headers, body: JSON.stringify(data) })
  const published = { ...original, slug: 'musk-oils', parent_id: 1 }
  assert.equal((await save({ ...published, original })).status, 200)
  const translated = await save({ ...original, name_ar: 'زيوت المسك', original })
  assert.equal(translated.status, 200)
  const saved = await translated.json() as { data: { parent_id: number | null } }
  assert.equal(saved.data.parent_id, 1)
  const products = await app.fetch('/api/products?category_slug=musk-oils')
  const result = await products.json() as { data: { id: number }[] }
  assert.deepEqual(result.data.map(p => p.id), [2])
  assert.equal(app.db.prepare('SELECT name_ar FROM categories WHERE id = 2').pluck().get(), 'زيوت المسك')
})

it('keeps products on the Services page after staff restore the slug and another editor translates the category', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  const { token } = await app.loginAs('staff', ['edit_products_and_stock'])
  const headers = { Authorization: `Bearer ${token}` }
  const save = (data: object) => app.fetch('/api/admin/categories/2', { method: 'PUT', headers, body: JSON.stringify(data) })
  const original = { name_en: 'Musk', name_ar: 'المسك', slug: 'musk', parent_id: null }
  assert.equal((await save({ ...original, slug: 'services', original })).status, 200)
  const translated = { ...original, name_ar: 'خدمات', parent_id: 1 }
  assert.equal((await save({ ...translated, original })).status, 200)

  const published = app.db.prepare('SELECT name_en, name_ar, slug, parent_id FROM categories WHERE id = 2').get()
  assert.deepEqual(published, { ...translated, slug: 'services' })
  assert.equal((await save({ ...published, slug: 'lab-services', original: published })).status, 400)
  const products = await app.fetch('/api/products?category_slug=services')
  const result = await products.json() as { data: { id: number }[] }
  assert.deepEqual(result.data.map(p => p.id), [2])
})

it('rejects the whole conflicting edit and accepts a fresh retry with an explicit parent clear', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  const { token } = await app.loginAs('owner')
  const headers = { Authorization: `Bearer ${token}` }
  const save = (data: object) => app.fetch('/api/admin/categories/2', { method: 'PUT', headers, body: JSON.stringify(data) })
  const original = { name_en: 'Musk', name_ar: 'المسك', slug: 'musk', parent_id: null }
  const published = { ...original, slug: 'musk-oils', parent_id: 1 }
  assert.equal((await save(published)).status, 200)
  const draft = { ...original, name_en: 'White Musk', slug: 'white-musk' }
  assert.equal((await save({ ...draft, original })).status, 409)
  const read = () => app.db.prepare('SELECT name_en, name_ar, slug, parent_id FROM categories WHERE id = 2').get()
  assert.deepEqual(read(), published)
  assert.equal((await save({ ...draft, original: published })).status, 200)
  assert.deepEqual(read(), draft)
})

it('protects the published category until staff confirm its current names, slug and parent', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  const { token } = await app.loginAs('owner')
  const headers = { Authorization: `Bearer ${token}` }
  const path = '/api/admin/categories/2'
  const remove = (original: object) => app.fetch(path, { method: 'DELETE', headers, body: JSON.stringify({ original }) })
  const published = { name_en: 'Musk Oils', name_ar: 'زيوت المسك', slug: 'musk-oils', parent_id: 1 }
  assert.equal((await app.fetch(path, { method: 'PUT', headers, body: JSON.stringify(published) })).status, 200)

  assert.equal((await remove({ slug: 'musk' })).status, 400)
  for (const previous of [{ name_en: 'Musk' }, { name_ar: 'المسك' }, { slug: 'musk' }, { parent_id: null }]) {
    assert.equal((await remove({ ...published, ...previous })).status, 409)
  }
  const products = await app.fetch('/api/products?category_slug=musk-oils')
  const result = await products.json() as { data: { id: number }[] }
  assert.deepEqual(result.data.map(p => p.id), [2])
  assert.equal((await app.fetch('/api/admin/categories/1', { method: 'DELETE', headers })).status, 409)

  app.db.exec('UPDATE products SET category_id = 1 WHERE id = 2; UPDATE products SET category_id = 2 WHERE id = 1')
  assert.equal((await remove(published)).status, 200)
  assert.deepEqual(app.db.prepare('SELECT category_id FROM products WHERE id IN (1, 2) ORDER BY id').pluck().all(), [null, 1])
  assert.equal((await app.fetch('/api/admin/categories/1', { method: 'DELETE', headers })).status, 200)
})

it('rejects cyclic category parents and lets staff move a category out of an existing cycle', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  const { token } = await app.loginAs('staff', ['edit_products_and_stock'])
  const headers = { Authorization: `Bearer ${token}` }
  const body = (parent_id: number | null) => JSON.stringify({ name_en: 'Rose', name_ar: 'ورد', slug: 'rose', parent_id })
  const create = (parent: number) => app.fetch('/api/admin/categories', { method: 'POST', headers, body: body(parent) })
  const move = (parent: number | null) => app.fetch('/api/admin/categories/3', { method: 'PUT', headers, body: body(parent) })

  assert.equal((await create(3)).status, 400)
  assert.equal((await create(2)).status, 201)
  app.db.exec(`INSERT INTO categories (id, name_en, name_ar, slug, parent_id) VALUES (4, 'Oils', 'زيوت', 'oils', 3);
    UPDATE categories SET parent_id = 4 WHERE id = 1`)
  assert.equal((await move(3)).status, 400)
  assert.equal((await move(1)).status, 400)
  assert.equal(app.db.prepare('SELECT parent_id FROM categories WHERE id = 3').pluck().get(), 2)

  app.db.exec('UPDATE categories SET parent_id = 1 WHERE id = 2')
  assert.equal((await move(2)).status, 400)
  assert.equal((await move(null)).status, 200)
  assert.equal(app.db.prepare('SELECT parent_id FROM categories WHERE id = 3').pluck().get(), null)
})
