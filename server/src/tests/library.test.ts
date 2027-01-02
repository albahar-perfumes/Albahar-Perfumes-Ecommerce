import { after, before, beforeEach, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync } from 'node:fs'
import files from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import type { AdminBook, LibraryBook } from '../../lib/library.js'
import { createFullTestApp, type TestApp } from './helpers.js'

const root = mkdtempSync(join(tmpdir(), 'library-'))
const pdfs = join(root, 'documents'), images = join(root, 'imgs')
const site = 'https://shop.test'
const words = {
  title_ar: 'دليل العود', title_en: 'Oud & you', description_ar: 'كيف تختار العود', description_en: 'How to choose <oud>', language: 'ar',
}
type Library = { books: AdminBook[]; id: number }
let app: TestApp
let staff: { token: string; userId: number }
let cover: string

before(async () => {
  Object.assign(process.env, { DOCUMENTS_DIR: pdfs, UPLOAD_DIR: images })
  mkdirSync(pdfs)
  mkdirSync(images)
  app = await createFullTestApp()
  const { shopPages } = await import('../../routes/shopPages.js')
  app.app.use(shopPages(() => readFileSync(new URL('../../../client/index.html', import.meta.url), 'utf8').replaceAll('\r\n', '\n'), site))
  staff = await app.loginAs('staff', ['manage_documents_and_library'])
  cover = await addCover()
})
beforeEach(() => app.db.exec('DELETE FROM library_books; DELETE FROM library_slugs'))
after(() => {
  app.server.close()
  delete process.env.DOCUMENTS_DIR
  delete process.env.UPLOAD_DIR
  rmSync(root, { recursive: true, force: true })
})

const pdf = (text: string) => Buffer.from(`%PDF-1.7\n${text}\nstartxref\n9\n%%EOF\n`)
function admin(path: string, method = 'GET', body?: object, token = staff.token) {
  return app.fetch(`/api/admin${path}`, {
    method, headers: { Authorization: `Bearer ${token}` }, body: body instanceof FormData ? body : body && JSON.stringify(body),
  })
}
function form(bytes: Buffer, fields: Record<string, string> = {}) {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  data.set('file', new Blob([new Uint8Array(bytes)]), 'file')
  return data
}
async function read<T = Library>(response: Promise<Response>) {
  const res = await response
  assert.equal(res.status, 200)
  return (await res.json() as { data: T }).data
}
async function photo() {
  return sharp({ create: { width: 1500, height: 2000, channels: 3, background: '#521912' } }).png().toBuffer()
}
async function addCover() { return read<string>(admin('/library/cover', 'POST', form(await photo()))) }
async function create(text: string, fields: Partial<typeof words> = {}, published = true) {
  const { id } = await read(admin('/library', 'POST', form(pdf(text), { ...words, ...fields, cover })))
  if (!published) return id
  await read(admin(`/library/${id}`, 'PATCH', { published }))
  return id
}
const served = (html: string) => JSON.parse(html.match(/<script data-served lang="\w+" type="application\/ld\+json">(.*?)<\/script>/)![1])
async function open(path: string) {
  const response = await app.fetch(path)
  return { status: response.status, html: await response.text() }
}
const audit = (id: number) => app.db.prepare("SELECT action FROM admin_audit WHERE target_type = 'library_book' AND target_id = ? AND admin_id = ? ORDER BY id")
  .pluck().all(id, staff.userId)

it('requires the documents permission for every library action', async () => {
  const other = await app.loginAs('staff', ['edit_products_and_stock', 'manage_pages_and_content'])
  for (const [method, path] of [['GET', '/library'], ['GET', '/library/1/file'], ['POST', '/library'], ['POST', '/library/cover'],
    ['PUT', '/library/1/file'], ['PUT', '/library/order'], ['PATCH', '/library/1'], ['DELETE', '/library/1']]) {
    assert.equal((await admin(path, method, undefined, other.token)).status, 403, `${method} ${path}`)
    assert.equal((await app.fetch(`/api/admin${path}`, { method })).status, 401, `${method} ${path}`)
  }
})

it('stores a cover as WebP and refuses anything that is not a photo', async () => {
  const { format, width } = await sharp(readFileSync(join(images, cover))).metadata()
  assert.deepEqual([format, width], ['webp', 1200])
  assert.equal((await admin('/library/cover', 'POST', form(pdf('renamed')))).status, 415)
  assert.equal((await admin('/library/cover', 'POST', form(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>')))).status, 415)
  assert.equal((await admin('/library/cover', 'POST', form(Buffer.alloc(8 * 1024 * 1024 + 1)))).status, 413)
})

it('refuses a book with a missing text, language or PDF, or an unknown cover, and keeps no file', async () => {
  const before = readdirSync(pdfs)
  const complete = { ...words, cover }
  for (const wrong of [{ title_en: ' ' }, { description_ar: '' }, { description_en: 'x'.repeat(601) }, { language: 'fr' }, { cover: '../store.db' },
    { cover: 'book-00000000-0000-4000-8000-000000000000.webp' }]) {
    assert.equal((await admin('/library', 'POST', form(pdf('x'), { ...complete, ...wrong }))).status, 422, JSON.stringify(wrong))
  }
  assert.equal((await admin('/library', 'POST', form(Buffer.from('PK renamed.pdf'), complete))).status, 415)
  assert.deepEqual(readdirSync(pdfs), before)
  assert.deepEqual((await read(admin('/library'))).books, [])
})

it('shows a book, its PDF and its sitemap entry only while it is published', async () => {
  const id = await create('oud', {}, false)
  const file = '/documents/library/oud-you?lang=en'
  const listed = async () => (await (await app.fetch('/sitemap.xml')).text()).match(/\.com\/library[^<]*/g)
  const hidden = async () => {
    assert.equal((await open('/library/oud-you')).status, 404)
    assert.equal((await app.fetch(file)).status, 404)
    assert.deepEqual(await read<LibraryBook[]>(app.fetch('/api/library')), [])
    assert.equal(await listed(), null)
  }
  await hidden()
  assert.equal((await admin(`/library/${id}/file`)).status, 200)

  await read(admin(`/library/${id}`, 'PATCH', { published: true }))
  assert.equal((await open('/library/oud-you')).status, 200)
  assert.equal(await (await app.fetch(file)).text(), pdf('oud').toString())
  assert.match((await app.fetch(`${file}&download`)).headers.get('content-disposition')!, /^attachment; filename="Oud & you\.pdf"/)
  assert.deepEqual(await listed(), ['.com/library', '.com/library/oud-you'])
  const [book] = await read<object[]>(app.fetch('/api/library'))
  assert.deepEqual(Object.keys(book).sort(), ['cover', 'description_ar', 'description_en', 'language', 'size', 'slug', 'title_ar', 'title_en'])

  await read(admin(`/library/${id}`, 'PATCH', { published: false }))
  await hidden()
  await read(admin(`/library/${id}`, 'PATCH', { published: true }))
  await read(admin(`/library/${id}`, 'DELETE'))
  await hidden()
  assert.deepEqual(audit(id), ['create', 'publish', 'unpublish', 'publish', 'delete'].map(action => `library_${action}`))
  assert.equal((await open('/library/%')).status, 404)
})

it('serves the library and the book page in both languages with search tags and structured data', async () => {
  await create('oud')
  const { html } = await open('/library/oud-you?lang=en')
  assert.match(html, /<title data-served lang="en">Oud &amp; you — AlBahar Perfumes<\/title>/)
  assert.match(html, /name="description" content="How to choose &lt;oud&gt;"/)
  assert.match(html, /rel="canonical" href="https:\/\/shop\.test\/library\/oud-you"/)
  assert.match(html, /<h1>Oud &amp; you<\/h1>\s*<p>In Arabic<\/p><p dir="auto">How to choose &lt;oud&gt;<\/p>/)
  assert.match(html, /<p>PDF, 1 KB<\/p>\s*<p><a href="\/documents\/library\/oud-you\?lang=en" target="_blank" rel="noopener">Read the book</)
  const data = served(html)
  assert.deepEqual([data['@type'], data.name, data.inLanguage, data.image], ['Book', words.title_en, 'ar', `${site}/imgs/${cover}`])
  assert.equal(data.encoding.contentUrl, `${site}/documents/library/oud-you?lang=en`)

  assert.match((await open('/library/oud-you')).html, /<h1>دليل العود<\/h1>\s*<p>بالعربية<\/p>/)
  const { status, html: list } = await open('/library')
  assert.equal(status, 200)
  assert.match(list, /<h1>مكتبة العطور<\/h1>[^]*<a href="\/library\/oud-you">دليل العود<\/a>/)
  assert.match(html, /<a href="\/library\?lang=en">All books<\/a>/)
  assert.match((await open('/library?lang=en')).html, /<a href="\/library\/oud-you\?lang=en">Oud &amp; you<\/a>/)
})

it('publishes a book without a cover, and staff can add and remove one later', async () => {
  const { id } = await read(admin('/library', 'POST', form(pdf('plain'), words)))
  const path = `/library/${id}`
  await read(admin(path, 'PATCH', { published: true }))
  const [book] = await read<LibraryBook[]>(app.fetch('/api/library'))
  assert.equal(book.cover, null)
  const { status, html } = await open('/library/oud-you?lang=en')
  assert.equal(status, 200)
  assert.doesNotMatch(html, /og:image/)
  assert.equal('image' in served(html), false)
  assert.equal(await (await app.fetch('/documents/library/oud-you?lang=en')).text(), pdf('plain').toString())
  assert.equal((await app.fetch('/documents/library/oud-you?lang=en&download')).status, 200)

  assert.equal((await read(admin(path, 'PATCH', { cover }))).books[0].cover, cover)
  assert.equal((await admin(path, 'PATCH', { cover: 'book-00000000-0000-4000-8000-000000000000.webp' })).status, 422)
  assert.equal((await read(admin(path, 'PATCH', { cover: null }))).books[0].cover, null)
})

it('keeps the link when staff rename a book or replace its PDF, and gives a second book its own link', async () => {
  const id = await create('first')
  const before = readdirSync(pdfs)
  await read(admin(`/library/${id}`, 'PATCH', { title_en: 'New name' }))
  assert.equal((await admin(`/library/${id}/file`, 'PUT', form(Buffer.from('not a pdf')))).status, 415)
  assert.equal(await (await app.fetch('/documents/library/oud-you')).text(), pdf('first').toString())
  const { books } = await read(admin(`/library/${id}/file`, 'PUT', form(pdf('second'), { published_was: 'true' })))
  assert.deepEqual([books[0].slug, books[0].title_en, books[0].size], ['oud-you', 'New name', pdf('second').length])
  assert.equal(await (await app.fetch('/documents/library/oud-you')).text(), pdf('second').toString())
  assert.equal(readdirSync(pdfs).length, before.length)
  assert.deepEqual(audit(id), ['create', 'publish', 'edit', 'replace_file'].map(action => `library_${action}`))

  const other = await create('other')
  assert.deepEqual((await read(admin('/library'))).books.map(book => book.slug), ['oud-you', 'oud-you-2'])
  assert.match((await open('/library/oud-you?lang=en')).html, /<h2>More books<\/h2><ul><li><a href="\/library\/oud-you-2\?lang=en">Oud &amp; you<\/a><\/li><\/ul>/)

  // The link of a deleted book keeps showing "Page Not Found" after staff add a book with the same title.
  await read(admin(`/library/${other}`, 'DELETE'))
  await create('third')
  assert.deepEqual((await read(admin('/library'))).books.map(book => book.slug), ['oud-you', 'oud-you-3'])
  assert.equal((await app.fetch('/documents/library/oud-you-2')).status, 404)
})

it('keeps the published PDF when staff chose a replacement for a hidden book', async () => {
  const id = await create('original', {}, false)
  const path = `/library/${id}`
  const link = '/documents/library/oud-you'
  const stored = readdirSync(pdfs)
  await read(admin(path, 'PATCH', { published: true }))
  const replace = (published_was: string) => admin(`${path}/file`, 'PUT', form(pdf('draft'), { published_was }))
  assert.equal((await replace('false')).status, 409)
  assert.deepEqual(readdirSync(pdfs), stored)
  assert.equal(await (await admin(`${path}/file`)).text(), pdf('original').toString())
  assert.equal(await (await app.fetch(link)).text(), pdf('original').toString())

  await read(admin(path, 'PATCH', { published: false }))
  await read(replace('true'))
  assert.equal((await app.fetch(link)).status, 404)
  assert.equal(await (await admin(`${path}/file`)).text(), pdf('draft').toString())
})

it('refuses to publish, replace or delete a different PDF of the same size', async () => {
  const { id, books: [original] } = await read(admin('/library', 'POST', form(pdf('A'), words)))
  const path = `/library/${id}`
  const { books: [current] } = await read(admin(`${path}/file`, 'PUT', form(pdf('B'), { file_version: original.file_version })))
  const before = readdirSync(pdfs)
  const write = (book: AdminBook, change?: object) => app.fetch(`/api/admin${path}`, {
    method: change ? 'PATCH' : 'DELETE', headers: { Authorization: `Bearer ${staff.token}`, 'If-Match': `"${book.file_version}"` },
    body: JSON.stringify(change),
  })
  assert.equal((await write(original, { published: true })).status, 409)
  assert.equal((await admin(`${path}/file`, 'PUT', form(pdf('C'), { file_version: original.file_version }))).status, 409)
  assert.equal((await write(original)).status, 409)
  assert.deepEqual(readdirSync(pdfs), before)
  assert.equal((await app.fetch('/documents/library/oud-you')).status, 404)
  await read(write(original, { title_en: 'New title' }))
  await read(write(current, { published: true }))
  assert.equal(await (await app.fetch('/documents/library/oud-you')).text(), pdf('B').toString())
  await read(write(original, { published: false }))
  assert.deepEqual(audit(id), ['library_create', 'library_replace_file', 'library_edit', 'library_publish', 'library_unpublish'])
})

it('lists books in the order staff set and refuses an order based on an old list', async () => {
  const [a, b, c] = [await create('a', { title_en: 'A' }), await create('b', { title_en: 'B' }), await create('c', { title_en: 'C' }, false)]
  const from = [a, b, c], to = [c, b, a]
  await read(admin('/library/order', 'PUT', { from, to }))
  assert.deepEqual((await read<LibraryBook[]>(app.fetch('/api/library'))).map(book => book.slug), ['b', 'a'])
  assert.equal((await admin('/library/order', 'PUT', { from, to: from })).status, 409)
  assert.equal((await admin('/library/order', 'PUT', { from: to, to: [a, b] })).status, 409)
  assert.deepEqual((await read(admin('/library'))).books.map(book => book.id), to)
  assert.deepEqual(audit(0), ['library_reorder'])

  // The library has no size limit, so neither does its order.
  const add = app.db.prepare(`INSERT INTO library_books (slug, title_ar, title_en, description_ar, description_en, language, file_key, size, position, created_by)
    VALUES (?, 't', 't', 'd', 'd', 'ar', ?, 1, ?, ?)`)
  for (let i = 0; i < 1000; i++) add.run(`many-${i}`, `many-${i}`, 10 + i, staff.userId)
  const all = (await read(admin('/library'))).books.map(book => book.id)
  await read(admin('/library/order', 'PUT', { from: all, to: [all[1], all[0], ...all.slice(2)] }))
})

it('never clears a file that a book or a product document still uses', async () => {
  const id = await create('book')
  const titles = { title_ar: 'دليل', title_en: 'Guide' }
  await read(admin('/documents', 'POST', form(pdf('document'), titles)))
  const unused = await addCover()
  for (const name of readdirSync(pdfs)) utimesSync(join(pdfs, name), 0, 0)
  for (const name of [cover, unused]) utimesSync(join(images, name), 0, 0)

  await read(admin('/documents', 'POST', form(pdf('new'), titles)))
  assert.equal(await (await app.fetch('/documents/library/oud-you')).text(), pdf('book').toString())
  await read(admin(`/library/${id}/file`, 'PUT', form(pdf('newer'), { published_was: 'true' })))
  // Both documents and the new file of the book.
  assert.equal(readdirSync(pdfs).length, 3)
  assert.equal(await (await app.fetch('/documents/library/oud-you')).text(), pdf('newer').toString())
  const next = await addCover()
  assert.deepEqual(readdirSync(images).sort(), [cover, next].sort())
})

it('keeps an old cover that a book starts to use while the clean-up runs', { timeout: 10_000 }, async () => {
  const { id } = await read(admin('/library', 'POST', form(pdf('book'), words)))
  const unused = await addCover()
  utimesSync(join(images, unused), 0, 0)
  const { stat } = files
  let reached = () => {}, release = () => {}
  const checking = new Promise<void>(resolve => { reached = resolve }), saved = new Promise<void>(resolve => { release = resolve })
  const held = mock.method(files, 'stat', async (path: string) => {
    const found = await stat(path)
    if (path.endsWith(unused)) {
      reached()
      await saved
    }
    return found
  })
  syncBuiltinESMExports()
  try {
    const other = addCover()
    await checking
    await read(admin(`/library/${id}`, 'PATCH', { cover: unused, published: true }))
    release()
    await other
  } finally {
    release()
    held.mock.restore()
    syncBuiltinESMExports()
  }
  assert.ok(readdirSync(images).includes(unused))
})
