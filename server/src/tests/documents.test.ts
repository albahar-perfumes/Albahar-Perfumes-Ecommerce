import { after, before, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import type { DocumentLibrary } from '../../lib/productDocuments.js'
import { createFullTestApp, type TestApp } from './helpers.js'

const dir = mkdtempSync(join(tmpdir(), 'documents-'))
const limit = 15 * 1024 * 1024
const titles = { title_ar: 'دليل العود', title_en: 'Oud guide' }
type Reply = { data: DocumentLibrary & { id: number } }
let app: TestApp
let staff: { token: string; userId: number }

before(async () => {
  process.env.DOCUMENTS_DIR = dir
  app = await createFullTestApp()
  staff = await app.loginAs('staff', ['manage_documents_and_library'])
})
after(() => {
  app.server.close()
  delete process.env.DOCUMENTS_DIR
  rmSync(dir, { recursive: true, force: true })
})

const pdf = (text: string) => Buffer.from(`%PDF-1.7\n${text}`)
function admin(path: string, method = 'GET', body?: object, token = staff.token) {
  return app.fetch(`/api/admin${path}`, {
    method, headers: { Authorization: `Bearer ${token}` }, body: body instanceof FormData ? body : body && JSON.stringify(body),
  })
}
function form(bytes: Buffer, fields: Record<string, string> = titles) {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  data.set('file', new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), 'guide.pdf')
  return data
}
async function read(response: Promise<Response>) {
  const res = await response
  assert.equal(res.status, 200)
  return (await res.json() as Reply).data
}
async function create(text: string, fields: Record<string, string> = {}) {
  const { documents, id } = await read(admin('/documents', 'POST', form(pdf(text), { ...titles, ...fields })))
  const { public_id } = documents.find(d => d.id === id)!
  return { id, link: `/documents/${public_id}` }
}
const files = () => readdirSync(dir).sort()
const audit = (id: number, type = 'product_document') => app.db.prepare(
  'SELECT action FROM admin_audit WHERE target_type = ? AND target_id = ? AND admin_id = ? ORDER BY id').pluck().all(type, id, staff.userId)

it('requires the documents permission for every admin action', async () => {
  const other = await app.loginAs('staff', ['edit_products_and_stock', 'manage_pages_and_content'])
  for (const [method, path] of [['GET', '/documents'], ['GET', '/documents/1/file'], ['POST', '/documents'], ['PUT', '/documents/1/file'],
    ['PATCH', '/documents/1'], ['DELETE', '/documents/1'], ['PUT', '/products/1/documents']]) {
    assert.equal((await admin(path, method, undefined, other.token)).status, 403, `${method} ${path}`)
    assert.equal((await app.fetch(`/api/admin${path}`, { method })).status, 401, `${method} ${path}`)
  }
})

it('stores only real PDFs up to the limit and leaves nothing behind after a rejected or interrupted upload', async () => {
  const before = files()
  assert.equal((await admin('/documents', 'POST', form(Buffer.from('PK renamed.pdf')))).status, 415)
  assert.equal((await admin('/documents', 'POST', form(Buffer.alloc(limit + 1, '%PDF-')))).status, 413)
  assert.equal((await admin('/documents', 'POST', form(pdf('x'), { title_ar: 'دليل', title_en: ' ' }))).status, 422)
  assert.deepEqual(files(), before)

  const interrupted = request({ port: app.port, path: '/api/admin/documents', method: 'POST', headers: {
    Authorization: `Bearer ${staff.token}`, 'Content-Type': 'multipart/form-data; boundary=x', 'Content-Length': 1_000_000,
  } })
  interrupted.on('error', () => {})
  interrupted.write('--x\r\nContent-Disposition: form-data; name="file"; filename="a.pdf"\r\n\r\n%PDF-1.7 partial')
  for (let i = 0; i < 100 && files().length === before.length; i++) await wait(20)
  assert.equal(files().length, before.length + 1)
  interrupted.destroy()
  for (let i = 0; i < 100 && files().length > before.length; i++) await wait(20)
  assert.deepEqual(files(), before)

  const { id } = await read(admin('/documents', 'POST', form(Buffer.alloc(limit, '%PDF-'))))
  await read(admin(`/documents/${id}`, 'DELETE'))
  assert.deepEqual(files(), before)
})

it('serves a file only while its document is published', async () => {
  const { id, link } = await create('published')
  assert.equal((await app.fetch(link)).status, 404)
  assert.equal((await admin(`/documents/${id}/file`)).status, 200)
  await read(admin(`/documents/${id}`, 'PATCH', { published: true }))

  const open = await app.fetch(link)
  assert.equal(await open.text(), '%PDF-1.7\npublished')
  assert.equal(open.headers.get('content-type'), 'application/pdf')
  assert.equal(open.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(open.headers.get('cache-control'), 'private, no-cache')
  const download = await app.fetch(`${link}?download`)
  assert.equal(download.headers.get('content-disposition'),
    `attachment; filename="document.pdf"; filename*=UTF-8''${encodeURIComponent(titles.title_ar)}.pdf`)
  // Node's fetch adds no-cache to conditional requests unless the header is set.
  const cached = { 'If-None-Match': open.headers.get('etag')!, 'Cache-Control': 'max-age=0' }
  assert.equal((await app.fetch(link, { headers: cached })).status, 304)

  await read(admin(`/documents/${id}`, 'PATCH', { published: false }))
  assert.equal((await app.fetch(link, { headers: cached })).status, 404)
  await read(admin(`/documents/${id}`, 'PATCH', { published: true }))
  await read(admin(`/documents/${id}`, 'DELETE'))
  assert.equal((await app.fetch(link, { headers: cached })).status, 404)
  assert.deepEqual(audit(id), ['create', 'publish', 'unpublish', 'publish', 'delete'].map(action => `documents_${action}`))
})

it('keeps the link when a file is replaced, and keeps the old file when the replacement fails', async () => {
  const { id, link } = await create('first')
  await read(admin(`/documents/${id}`, 'PATCH', { published: true }))
  const stored = files()
  const serves = async (text: string) => assert.equal(await (await app.fetch(link)).text(), `%PDF-1.7\n${text}`)

  assert.equal((await admin(`/documents/${id}/file`, 'PUT', form(Buffer.from('not a pdf'), {}))).status, 415)
  app.db.exec("CREATE TRIGGER fail_replace BEFORE UPDATE OF file_key ON product_documents BEGIN SELECT RAISE(ABORT, 'disk full'); END")
  assert.equal((await admin(`/documents/${id}/file`, 'PUT', form(pdf('second'), {}))).status, 500)
  app.db.exec('DROP TRIGGER fail_replace')
  assert.deepEqual(files(), stored)
  await serves('first')

  await read(admin(`/documents/${id}/file`, 'PUT', form(pdf('second'), {})))
  await serves('second')
  assert.equal(files().length, stored.length)
  assert.notDeepEqual(files(), stored)
})

it('lists only the published documents of a product, in the order staff set', async () => {
  const [a, b, hidden] = [await create('a', { product_id: '2' }), await create('b', { product_id: '2' }), await create('c', { product_id: '2' })]
  for (const { id } of [a, b]) await read(admin(`/documents/${id}`, 'PATCH', { published: true }))
  const from = [a.id, b.id, hidden.id]
  const to = [hidden.id, b.id, a.id]
  await read(admin('/products/2/documents', 'PUT', { from, to }))
  assert.equal((await admin('/products/2/documents', 'PUT', { from, to: [] })).status, 409)
  const { data } = await (await app.fetch('/api/products/2')).json() as { data: { documents: { id: string }[] } }
  assert.deepEqual(data.documents.map(d => `/documents/${d.id}`), [b.link, a.link])
  assert.deepEqual(audit(2, 'product'), ['documents_change'])

  const { products } = await read(admin(`/documents/${a.id}`, 'PATCH', { add: [1], remove: [2] }))
  assert.deepEqual(products.find(p => p.id === 1)!.documents, [a.id])
  assert.deepEqual(products.find(p => p.id === 2)!.documents, [hidden.id, b.id])
})
