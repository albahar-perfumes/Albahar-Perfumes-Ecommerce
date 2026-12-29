import { after, before, beforeEach, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { HomeBook, HomeLibrary, PageEditor } from '../../lib/homepage.js'
import { campaignPages, homepageWithPoster } from '../../routes/homepage.js'
import { createFullTestApp, type TestApp } from './helpers.js'

const shell = () => readFileSync(new URL('../../../client/index.html', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const title = { ar: 'من المكتبة', en: 'From the library' }
let app: TestApp
let token: string
let staffId: number

before(async () => {
  app = await createFullTestApp()
  app.app.use('/p', campaignPages(shell, 'https://shop.test'))
  const staff = await app.loginAs('staff', ['manage_pages_and_content'])
  token = staff.token
  staffId = staff.userId
})
beforeEach(() => {
  app.db.exec('DELETE FROM library_books')
  const add = app.db.prepare(`INSERT INTO library_books (id, slug, title_ar, title_en, description_ar, description_en, language, cover, file_key, size, published, position, created_by)
    VALUES (?, ?, ?, ?, 'وصف', 'Words', ?, NULL, ?, 100, ?, ?, ?)`)
  // The library shows the books in the order 8, 5, 2, 10 and so on, so it cannot be confused with newest or oldest first.
  for (let id = 1; id <= 10; id++) add.run(id, `book-${id}`, `كتاب ${id}`, id === 2 ? 'Oud & <you>' : `Book ${id}`, id === 2 ? 'ar' : 'en', `private-${id}.pdf`, id === 9 ? 0 : 1, id * 7 % 11, staffId)
})
after(() => app.server.close())

const section = (content: Partial<HomeLibrary> = {}, hidden = false) =>
  ({ type: 'library', hidden, content: { title, source: 'chosen', ids: [2, 9, 999, 10, 1], count: 4, ...content } })
function post(path: string, body: object) {
  return app.fetch(`/api/admin${path}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) })
}
async function data<T>(response: Promise<Response>) {
  const res = await response
  assert.ok(res.ok, `${res.status}`)
  return (await res.json() as { data: T }).data
}
const open = (path: string, headers = {}) => app.fetch(`/api/admin${path}`, { headers: { Authorization: `Bearer ${token}`, ...headers } })
const editor = (path = '/homepage') => data<PageEditor>(open(path, { 'X-Page-Sections': 'library' }))
type Shown = { type: string; content: { place: number; books: HomeBook[] } }
const ids = (sections: Shown[]) => sections.map(({ content }) => [content.place, content.books.map(book => book.id)])
const shop = (path: string) => app.fetch(`/api${path}`, { headers: { 'X-Page-Sections': 'library' } })
const live = async () => ids(await data<Shown[]>(shop('/homepage')))
const publish = (id: number, published: boolean) => app.db.prepare('UPDATE library_books SET published = ? WHERE id = ?').run(Number(published), id)

it('shows the chosen books in their order or the newest ones, and follows the library without another publication', async () => {
  const { revision } = await editor()
  const sections = [section(), section({ source: 'latest' }), section({ source: 'latest', count: 8 }), section({ ids: [9] }), section({ ids: [1] }, true)]
  await data(post('/homepage/publish', { revision, sections }))
  assert.deepEqual(await live(), [[0, [2, 10, 1]], [1, [10, 8, 7, 6]], [2, [10, 8, 7, 6, 5, 4, 3, 2]]])

  publish(10, false)
  publish(9, true)
  assert.deepEqual(await live(), [[0, [2, 9, 1]], [1, [9, 8, 7, 6]], [2, [9, 8, 7, 6, 5, 4, 3, 2]], [3, [9]]])
  app.db.prepare('DELETE FROM library_books WHERE id = 1').run()
  app.db.prepare("UPDATE library_books SET title_en = 'Renamed' WHERE id = 9").run()
  const [first] = await data<Shown[]>(shop('/homepage'))
  assert.deepEqual(first.content.books.map(book => book.title_en), ['Oud & <you>', 'Renamed'])

  app.db.exec('UPDATE library_books SET published = 0')
  assert.deepEqual(await live(), [])
  assert.ok(!homepageWithPoster(shell(), 'en').includes(title.en))
  // The editor keeps every choice, so the section returns once a book is published again.
  assert.deepEqual((await editor()).published, sections)
  publish(10, true)
  assert.deepEqual(await live(), [[0, [10]], [1, [10]], [2, [10]]])
})

it('links the books in the served homepage, campaign page and preview without naming an unpublished one', async () => {
  const page = await data<PageEditor>(post('/pages', { slug: 'reading', search: { title, description: title } }))
  await data(post('/pages/reading/publish', { revision: page.revision, sections: [section()] }))
  const saved = await data<PageEditor>(post('/homepage/draft', { revision: (await editor()).revision, sections: [section({ source: 'latest' })] }))
  const preview = await data<{ token: string }>(post('/homepage/preview', { revision: saved.revision }))
  const read = await (await post('/homepage/preview/read', { token: preview.token })).text()
  const items = await (await post('/homepage/items', { rows: [] })).text()
  await data(post('/homepage/publish', { revision: saved.revision, sections: [section()] }))

  const campaign = await (await app.fetch('/p/reading?lang=en')).text()
  for (const html of [campaign, homepageWithPoster(shell(), 'en')]) {
    assert.match(html, /<h2>From the library<\/h2><ul><li><h3><a href="\/library\/book-2\?lang=en">Oud &amp; &lt;you&gt;<\/a><\/h3>\s*<p>In Arabic<\/p><\/li><li><h3><a href="\/library\/book-10\?lang=en">Book 10<\/a><\/h3>\s*<p>In English<\/p><\/li><li><h3><a href="\/library\/book-1\?lang=en">Book 1<\/a><\/h3>\s*<p>In English<\/p><\/li><\/ul><p><a href="\/library\?lang=en">All books<\/a><\/p>/)
  }
  assert.match(homepageWithPoster(shell()), /<h2>من المكتبة<\/h2><ul><li><h3><a href="\/library\/book-2">كتاب 2<\/a><\/h3>\s*<p>بالعربية<\/p>/)
  const campaignApi = await (await shop('/pages/reading')).text()
  assert.deepEqual(ids((JSON.parse(campaignApi) as { data: { sections: Shown[] } }).data.sections), [[0, [2, 10, 1]]])
  assert.deepEqual(ids((JSON.parse(read) as { data: Shown[] }).data), [[0, [10, 8, 7, 6]]])
  assert.deepEqual((JSON.parse(items) as { data: { books: HomeBook[] } }).data.books.map(book => book.id), [10, 8, 7, 6, 5, 4, 3, 2, 1])
  for (const body of [campaign, campaignApi, homepageWithPoster(shell(), 'en'), read, items, await (await shop('/homepage')).text()]) {
    assert.ok(!/Book 9|كتاب 9|book-9|private-|file_key/.test(body))
  }
  // A tab opened before library sections existed does not say that it can show them.
  assert.deepEqual(await data(app.fetch('/api/homepage')), [])
  assert.deepEqual((await data<{ sections: Shown[] }>(app.fetch('/api/pages/reading'))).sections, [])
})

it('opens a page in an editor from before library sections only while no version of it has one', async () => {
  const faq = { type: 'faq', hidden: false, content: { title, items: [{ question: title, answer: title }] } }
  await data(post('/pages', { slug: 'older-tab', search: { title, description: title } }))
  for (const path of ['/homepage', '/pages/older-tab']) {
    const change = async (action: string, sections?: object[]) =>
      data<PageEditor>(post(`${path}/${action}`, { revision: (await editor(path)).revision, sections }))
    const older = async () => (await open(path)).status
    await change('publish', [faq])
    const { revision } = await change('publish', [faq])
    assert.equal(await older(), 200)

    // The editor stays open while someone else publishes, so none of its changes may bring the new section back.
    await change('publish', [faq, section({}, true)])
    assert.equal(await older(), 409)
    for (const [action, body] of [['draft', { sections: [faq] }], ['publish', { sections: [faq] }], ['discard'], ['restore'], ['preview'], ['search', { search: { title, description: title } }],
      ...path === '/homepage' ? [] : [['unpublish']]] as [string, object?][]) {
      assert.equal((await post(`${path}/${action}`, { revision, ...body })).status, 409, action)
    }

    await change('draft', [faq])
    assert.equal(await older(), 409)
    // Now only the version that staff can restore has the section.
    await change('publish', [faq])
    assert.equal(await older(), 409)
    await change('publish', [faq])
    assert.equal(await older(), 200)
    await change('draft', [section()])
    assert.equal(await older(), 409)
    await change('discard')
    assert.equal(await older(), 200)
  }
})

it('refuses a library section without a choice, with repeated books or with unknown settings', async () => {
  const { revision } = await editor()
  const save = (content: object) => post('/homepage/draft', { revision, sections: [section(content)] })
  for (const bad of [{ ids: [] }, { ids: [2, 2] }, { ids: [1, 2, 3, 4, 5, 6, 7, 8, 9] }, { count: 3 }, { source: 'sale' }, { title: { ar: '', en: 'Books' } }, { category: null }]) {
    assert.equal((await save(bad)).status, 422, JSON.stringify(bad))
  }
  assert.equal((await save({ source: 'latest', ids: [] })).status, 200)
})
