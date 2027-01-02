import { after, before, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { productIdentity, type DocumentLibrary } from '../../lib/productDocuments.js'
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

const ending = '\nstartxref\n9\n%%EOF\n'
const pdf = (text: string) => Buffer.from(`%PDF-1.7\n${text}${ending}`)
const pdfOfSize = (size: number) => pdf('x'.repeat(size - pdf('').length))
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
async function until(done: () => boolean) {
  for (let i = 0; i < 100 && !done(); i++) await wait(20)
  assert.ok(done())
}
/** Sends the start of an upload and waits until the server is writing it. */
async function startUpload(token: string, fields: Record<string, string> = {}) {
  const count = files().length
  const upload = request({ port: app.port, path: '/api/admin/documents', method: 'POST', headers: {
    Authorization: `Bearer ${token}`, 'Content-Type': 'multipart/form-data; boundary=x',
  } })
  const status = new Promise<number | undefined>(resolve => {
    upload.on('response', res => { res.resume(); resolve(res.statusCode) })
    upload.on('error', () => resolve(undefined))
  })
  const parts = Object.entries({ ...titles, ...fields }).map(([name, value]) => `--x\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`)
  upload.write(`${parts.join('')}--x\r\nContent-Disposition: form-data; name="file"; filename="a.pdf"\r\n\r\n%PDF-1.7 partial`)
  await until(() => files().length === count + 1)
  return { upload, status }
}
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
  // An upload clears what a crash left behind, but not a recent file that another process may be saving.
  const old = '00000000-0000-4000-8000-000000000000.pdf', recent = '11111111-0000-4000-8000-000000000000.pdf'
  for (const name of [old, `${old}.part`, recent, 'notes.txt']) writeFileSync(join(dir, name), 'x')
  for (const name of [old, `${old}.part`, 'notes.txt']) utimesSync(join(dir, name), 0, 0)
  const before = [recent, 'notes.txt']
  assert.equal((await admin('/documents', 'POST', form(Buffer.from('PK renamed.pdf')))).status, 415)
  assert.equal((await admin('/documents', 'POST', form(pdfOfSize(limit + 1)))).status, 413)
  assert.equal((await admin('/documents', 'POST', form(pdf('x'), { title_ar: 'دليل', title_en: ' ' }))).status, 422)
  const noBoundary = { Authorization: `Bearer ${staff.token}`, 'Content-Type': 'multipart/form-data' }
  assert.equal((await app.fetch('/api/admin/documents', { method: 'POST', headers: noBoundary, body: 'x' })).status, 422)
  // A disk error is not the uploader's mistake.
  renameSync(dir, `${dir}-away`)
  writeFileSync(dir, '')
  assert.equal((await admin('/documents', 'POST', form(pdf('x')))).status, 500)
  rmSync(dir)
  renameSync(`${dir}-away`, dir)
  assert.deepEqual(files(), before)

  const { upload } = await startUpload(staff.token)
  upload.destroy()
  await until(() => files().length === before.length)

  const { id } = await read(admin('/documents', 'POST', form(pdfOfSize(limit))))
  await read(admin(`/documents/${id}`, 'DELETE'))
  assert.deepEqual(files(), before)
})

it('refuses an upload that finishes after the owner revokes access', async () => {
  const before = files()
  const { token, userId } = await app.loginAs('staff', ['manage_documents_and_library'])
  const { upload, status } = await startUpload(token)
  app.db.prepare('DELETE FROM staff_permissions WHERE user_id = ?').run(userId)
  upload.end(`${ending}\r\n--x--\r\n`)
  assert.equal(await status, 403)
  assert.deepEqual(files(), before)
})

it('serves a file only while its document is published', async () => {
  const { id, link } = await create('published')
  assert.equal((await app.fetch(link)).status, 404)
  assert.equal((await admin(`/documents/${id}/file`)).status, 200)
  await read(admin(`/documents/${id}`, 'PATCH', { published: true }))

  const open = await app.fetch(link)
  assert.equal(await open.text(), pdf('published').toString())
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
  const serves = async (text: string) => assert.equal(await (await app.fetch(link)).text(), pdf(text).toString())

  for (const bad of [Buffer.from('not a pdf'), pdf('cut off').subarray(0, 20), Buffer.concat([pdf('edited'), Buffer.from('1 0 obj')])]) {
    assert.equal((await admin(`/documents/${id}/file`, 'PUT', form(bad, {}))).status, 415)
  }
  app.db.exec("CREATE TRIGGER fail_replace BEFORE UPDATE OF file_key ON product_documents BEGIN SELECT RAISE(ABORT, 'disk full'); END")
  assert.equal((await admin(`/documents/${id}/file`, 'PUT', form(pdf('second'), { published_was: 'true' }))).status, 500)
  app.db.exec('DROP TRIGGER fail_replace')
  assert.deepEqual(files(), stored)
  await serves('first')

  // A failure after the record is saved must not remove the file it now uses.
  const pragma = app.db.pragma.bind(app.db)
  let restoring = false
  const fail = mock.method(app.db, 'pragma', (source: string, options?: { simple?: boolean }) => {
    if (restoring) throw new Error('disk error')
    restoring = source === 'synchronous = FULL'
    return pragma(source, options)
  })
  await read(admin(`/documents/${id}/file`, 'PUT', form(pdf('second'), { published_was: 'true' })))
  fail.mock.restore()
  await serves('second')
  assert.equal(files().length, stored.length)
  assert.notDeepEqual(files(), stored)
})

it('keeps the published PDF when staff chose a replacement for a hidden document', async () => {
  const { id, link } = await create('original')
  const path = `/documents/${id}`
  const stored = files()
  await read(admin(path, 'PATCH', { published: true }))
  const replace = (published_was: string) => admin(`${path}/file`, 'PUT', form(pdf('draft'), { published_was }))
  assert.equal((await replace('false')).status, 409)
  assert.deepEqual(files(), stored)
  assert.equal(await (await admin(`${path}/file`)).text(), pdf('original').toString())
  assert.equal(await (await app.fetch(link)).text(), pdf('original').toString())

  await read(replace('true'))
  assert.equal(await (await app.fetch(link)).text(), pdf('draft').toString())
})

it('protects a replacement PDF from stale actions without blocking title and link edits', async () => {
  const { id, link } = await create('A')
  const path = `/documents/${id}`
  const version = (list: DocumentLibrary) => list.documents.find(d => d.id === id)!.file_version
  const original = version(await read(admin('/documents')))
  const next = await read(admin(`${path}/file`, 'PUT', form(pdf('B'), { file_version: original })))
  const stored = files()
  const act = (method: 'PATCH' | 'DELETE', seen: string) => app.fetch(`/api/admin${path}`, {
    method, headers: { Authorization: `Bearer ${staff.token}`, 'If-Match': `"${seen}"` },
    body: method === 'PATCH' ? JSON.stringify({ published: true }) : undefined,
  })
  assert.equal((await act('PATCH', original)).status, 409)
  assert.equal((await admin(`${path}/file`, 'PUT', form(pdf('C'), { file_version: original }))).status, 409)
  assert.equal((await act('DELETE', original)).status, 409)
  assert.deepEqual(files(), stored)
  assert.deepEqual(audit(id), ['documents_create', 'documents_replace_file'])
  assert.equal((await app.fetch(link)).status, 404)
  const edited = await read(admin(path, 'PATCH', { title_en: 'New title', add: [1] }))
  assert.equal(version(edited), version(next))
  assert.notEqual(version(next), original)
  assert.ok(!JSON.stringify(next).includes('file_key'))
  await read(act('PATCH', version(next)))
  assert.equal(await (await app.fetch(link)).text(), pdf('B').toString())
  await read(act('DELETE', version(next)))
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

it('checks the product selected in either editor and during upload before saving any part of a link change', async () => {
  const product = Number(app.db.prepare(`INSERT INTO products (sku, name_ar, name_en, description_ar, description_en, price, slug)
    VALUES ('WM', 'مسك أبيض', 'White Musk', '', '', 10, 'white-musk-guide')`).run().lastInsertRowid)
  const { id } = await create('ingredients', { product_id: '2' })
  const library = () => read(admin('/documents'))
  const choice = (list: DocumentLibrary, id: number) => ({ id, product_was: productIdentity(list.products.find(p => p.id === id)!) })
  const original = await library()
  const selected = choice(original, product)
  const before = files()
  const { upload, status } = await startUpload(staff.token, { product_id: String(product), product_was: selected.product_was })
  app.db.prepare("UPDATE products SET sku = 'RR', name_ar = 'ورد أحمر', name_en = 'Red Rose' WHERE id = ?").run(product)
  upload.end(`${ending}\r\n--x--\r\n`)
  assert.equal(await status, 409)
  assert.deepEqual(files(), before)

  const edit = { title_en: 'Ingredients', remove: [2], add: [choice(original, 1), selected] }
  const order = { from: [], to: [id], product_was: selected.product_was }
  assert.equal((await admin(`/documents/${id}`, 'PATCH', edit)).status, 409)
  assert.equal((await admin(`/products/${product}/documents`, 'PUT', order)).status, 409)
  const fresh = await library()
  assert.deepEqual(fresh.documents, original.documents)
  for (const { id, documents } of original.products) assert.deepEqual(fresh.products.find(p => p.id === id)?.documents, documents)
  assert.deepEqual(audit(id), ['documents_create'])
  assert.deepEqual(audit(product, 'product'), [])

  const current = choice(fresh, product)
  app.db.prepare("UPDATE products SET description_en = 'Long lasting' WHERE id = ?").run(product)
  await read(admin(`/products/${product}/documents`, 'PUT', { ...order, product_was: current.product_was }))
  const other = await create('guide', { product_id: String(product), product_was: current.product_was })
  await read(admin(`/documents/${id}`, 'PATCH', { remove: [product] }))
  const saved = await read(admin(`/documents/${id}`, 'PATCH', { ...edit, add: [current] }))
  assert.deepEqual(saved.products.find(p => p.id === product)?.documents, [other.id, id])
  assert.deepEqual(audit(product, 'product'), ['documents_change'])
})

it('allows corrections but requires staff to unlink even unpublished documents before replacing a product', async () => {
  const { token } = await app.loginAs('staff', ['edit_products_and_stock'])
  const edit = (body: object) => admin('/products/3', 'PUT', body, token)
  assert.equal((await edit({ sku: 'WM', name_ar: 'مسك أبيض', name_en: 'White Musk' })).status, 200)
  const sheet = await create('Musk ingredients', { product_id: '3', title_en: 'Musk ingredients', title_ar: 'مكونات المسك' })
  const draft = await create('Musk guide', { product_id: '3', title_en: 'Musk guide', title_ar: 'دليل المسك' })
  const { products } = await read(admin(`/documents/${sheet.id}`, 'PATCH', { published: true, add: [2] }))
  const shared = products.find(p => p.id === 2)!.documents
  assert.ok(shared.includes(sheet.id))
  const replacement = { sku: 'ROSE', name_ar: 'ورد أحمر', name_en: 'Red Rose' }
  assert.equal((await edit({ sku: 'MUSK' })).status, 200)
  assert.equal((await edit({ sku: 'MUSK', name_ar: 'المسك الأبيض', description_en: 'Soft musk' })).status, 200)

  const blocked = await edit(replacement)
  assert.deepEqual([blocked.status, await blocked.json()], [409, { ok: false, error: 'PRODUCT_REPLACEMENT_HAS_DOCUMENTS' }])
  const { data } = await (await app.fetch('/api/products/3')).json() as { data: { name_en: string; documents: { id: string }[] } }
  assert.equal(data.name_en, 'White Musk')
  assert.deepEqual(data.documents.map(d => `/documents/${d.id}`), [sheet.link])

  await read(admin('/products/3/documents', 'PUT', { from: [sheet.id, draft.id], to: [draft.id] }))
  assert.equal((await edit(replacement)).status, 409)
  await read(admin('/products/3/documents', 'PUT', { from: [draft.id], to: [] }))
  assert.equal((await edit(replacement)).status, 200)
  const after = await read(admin('/documents'))
  assert.equal(after.products.find(p => p.id === 3)!.name_en, 'Red Rose')
  assert.deepEqual(after.products.find(p => p.id === 2)!.documents, shared)
  assert.deepEqual(after.products.find(p => p.id === 3)!.documents, [])
  assert.equal(await (await app.fetch(sheet.link)).text(), pdf('Musk ingredients').toString())
  assert.equal(await (await admin(`/documents/${draft.id}/file`)).text(), pdf('Musk guide').toString())
})
