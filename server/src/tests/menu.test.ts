import { after, before, it } from 'node:test'
import assert from 'node:assert/strict'
import { createFullTestApp, type TestApp } from './helpers.js'
import type { MenuEditor } from '../../lib/menu.js'

let app: TestApp
let author: string, settings: string
before(async () => {
  app = await createFullTestApp()
  author = (await app.loginAs('staff', ['manage_pages_and_content'])).token
  settings = (await app.loginAs('staff', ['edit_store_settings'])).token
})
after(() => app.server.close())

const shop = { ar: 'المتجر', en: 'Shop' }
const oud = { ar: 'العود', en: 'Oud', url: '/products?category_slug=oud' }
const tree = {
  header: [{ ...shop, items: [{ ar: 'قارن', en: 'Compare', url: '/#compare' }] }],
  mega: [{ ...shop, items: [oud, { ...oud, url: '/products/test-oud' }] }],
  footer: [{ ar: 'الدعم', en: 'Support', items: [{ ar: 'الخصوصية', en: 'Privacy', url: '/terms#privacy' }] }],
}
function editor(token: string, body?: object) {
  return app.fetch('/api/admin/menu', {
    headers: { Authorization: `Bearer ${token}` }, method: body ? 'PUT' : 'GET', body: body && JSON.stringify(body),
  })
}
async function read<T = unknown>(response: Promise<Response>) {
  const res = await response
  assert.equal(res.status, 200)
  return (await res.json() as { data: T }).data
}

const current = () => read<MenuEditor>(editor(author))

it('lets only content editors publish both languages and keeps menu writes separate from general settings', async () => {
  assert.equal(await read(app.fetch('/api/menu')), null)
  const change = { revision: 0, menu: tree }
  assert.equal((await app.fetch('/api/admin/menu')).status, 401)
  assert.equal((await editor(settings)).status, 403)
  assert.equal((await editor(settings, change)).status, 403)
  assert.equal((await app.fetch('/api/admin/settings', {
    method: 'PATCH', headers: { Authorization: `Bearer ${settings}` }, body: JSON.stringify({ menu: tree }),
  })).status, 400)
  await read(editor(author, change))
  assert.deepEqual(await read(app.fetch('/api/menu')), tree)
  assert.deepEqual((await current()).menu, tree)
  assert.ok(!Object.hasOwn(await read<object>(app.fetch('/api/settings')), 'menu'))
})

it('rejects invalid trees and unknown destinations without replacing the last menu', async () => {
  const { revision } = await current()
  await read(editor(author, { revision, menu: tree }))
  const invalid = ['/oud', '/admin', '//other.test', '/\\other.test', 'https://other.test', 'javascript:alert(1)',
    '/terms#missing', '/products?category_slug=missing', '/products?category_slug=oud&next=bad',
    '/products/missing', '/blog/unpublished', '/products/../admin', '/%2fother.test', '/products?category_slug=%6fud']
  for (const item of [...invalid.map(url => ({ ...oud, url })), { ...oud, ar: ' ' }, { ...oud, en: '' }, { ...oud, html: 'extra' }]) {
    const bad = { ...tree, footer: [{ ...shop, items: [item] }] }
    assert.equal((await editor(author, { revision: revision + 1, menu: bad })).status, 400, JSON.stringify(item))
  }
  assert.deepEqual(await read(app.fetch('/api/menu')), tree)
  assert.ok((await current()).pages.some(page => page.url === oud.url))
})

it('excludes product slugs that the shop can interpret as a different product ID', async () => {
  app.db.prepare("UPDATE products SET slug = '1' WHERE id = 2").run()
  const { revision, pages } = await current()
  const url = '/products/1'
  assert.ok(!pages.some(page => page.url === url))
  const menu = { ...tree, mega: [{ ...shop, items: [{ ...oud, url }] }] }
  assert.equal((await editor(author, { revision, menu })).status, 400)
})

it('rejects a stale save and lets staff repair a removed destination without serving a broken link', async () => {
  const { revision } = await current()
  await read(editor(author, { revision, menu: tree }))
  assert.equal((await editor(author, { revision, menu: { ...tree, mega: [] } })).status, 409)
  app.db.prepare("UPDATE categories SET slug = 'changed' WHERE slug = 'oud'").run()
  const live = await read<typeof tree>(app.fetch('/api/menu'))
  assert.deepEqual(live.mega[0].items.map(link => link.url), ['/products/test-oud'])
  assert.deepEqual((await current()).menu, tree)
  app.db.prepare("UPDATE store_settings SET value = 'invalid json' WHERE key = 'menu'").run()
  assert.equal(await read(app.fetch('/api/menu')), null)
})
