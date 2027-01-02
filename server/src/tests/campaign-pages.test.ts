import { after, before, it } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { campaignPages, homepageWithPoster } from '../../routes/homepage.js'
import { houseFilm, houseHero, originalSections, type CampaignSnapshot, type HeroCrop, type HomeSection, type PageEditor, type PageSummary } from '../../lib/homepage.js'
import { createFullTestApp, type TestApp } from './helpers.js'

const shell = '<html lang="ar" dir="rtl"><head><title>Store</title><meta name="description" content="Store text" /></head><body><div id="root"></div></body></html>'
let app: TestApp
let staff: { token: string; userId: number }, settings: typeof staff
before(async () => {
  app = await createFullTestApp()
  app.app.use('/p', campaignPages(() => shell, 'https://shop.test'))
  staff = await app.loginAs('staff', ['manage_pages_and_content'])
  settings = await app.loginAs('staff', ['edit_store_settings'])
})
after(() => app.server.close())

function request(path: string, body?: object, token = staff.token) {
  return app.fetch(`/api/admin${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}` }, body: body && JSON.stringify(body) })
}
async function data<T = PageEditor>(response: Promise<Response>, status = 200): Promise<T> {
  const res = await response
  assert.equal(res.status, status)
  return (await res.json() as { data: T }).data
}
const search = { title: { ar: 'عروض رمضان', en: 'Ramadan "oud" & <more>' }, description: { ar: 'عود وبخور', en: '' } }
const create = (slug: string) => data(request('/pages', { slug, search }), 201)
const sections: HomeSection[] = originalSections().slice(1)
const publish = (page: PageEditor, list = sections) => data(request(`/pages/${page.slug}/publish`, { revision: page.revision, sections: list }))
async function open(path: string) {
  const res = await app.fetch(path)
  const html = await res.text()
  const json = html.split('id="published-page" type="application/json">')[1].split('</script>')[0]
  return { status: res.status, cache: res.headers.get('cache-control'), html, snapshot: JSON.parse(json) as CampaignSnapshot<unknown> }
}
const statuses = async (slug: string) => [(await open(`/p/${slug}`)).status, (await app.fetch(`/api/pages/${slug}`)).status]

it('answers a campaign link with 200 only while the page is published', async () => {
  let page = await create('ramadan-2027')
  assert.deepEqual([page.kind, page.live, page.draft, page.published], ['campaign', false, null, null])
  assert.deepEqual(await statuses('ramadan-2027'), [404, 404])
  page = await data(request('/pages/ramadan-2027/draft', { revision: page.revision, sections }))
  assert.deepEqual(await statuses('ramadan-2027'), [404, 404])
  page = await publish(page)
  assert.equal(page.publishedBy?.id, staff.userId)
  assert.deepEqual(await statuses('ramadan-2027'), [200, 200])
  // Every spelling of the link opens the page and names the same address.
  for (const path of ['/p/%72amadan-2027', '/p/ramadan-2027/', '/p/Ramadan-2027', '/P/RAMADAN-2027/']) {
    const { status, snapshot, html } = await open(path)
    assert.deepEqual([status, snapshot.slug], [200, 'ramadan-2027'], path)
    assert.ok(html.includes('rel="canonical" href="https://shop.test/p/ramadan-2027"'), path)
  }
  assert.equal((await app.fetch('/api/pages/Ramadan-2027')).status, 200)

  // An unfinished draft survives. Without one, the published sections become the draft.
  page = await data(request('/pages/ramadan-2027/unpublish', { revision: page.revision }))
  assert.deepEqual([page.live, page.published, page.publishedBy, page.draft], [false, null, null, sections])
  const gone = await open('/p/ramadan-2027')
  assert.deepEqual([gone.status, gone.cache, gone.snapshot], [404, 'no-store', { slug: 'ramadan-2027', page: null }])
  assert.ok(!gone.html.includes('oud'))
  // The page can be published again before the shopper returns, so the store's own tags must be removable too.
  assert.ok(gone.html.includes('<title data-served="missing" lang="ar">غير موجود') && gone.html.includes('<meta data-served name="description"'))
  assert.equal((await request('/pages/ramadan-2027/unpublish', { revision: page.revision })).status, 422)
  page = await publish(page)
  const edited = [...sections, ...sections]
  page = await data(request('/pages/ramadan-2027/draft', { revision: page.revision, sections: edited }))
  page = await data(request('/pages/ramadan-2027/unpublish', { revision: page.revision }))
  assert.deepEqual(page.draft, edited)

  for (const path of ['/p/unknown', '/p/home', '/p', '/p/ramadan-2027/more', '/p/ramadan-2027%2F', '/p/ramadan-2027//', '/p/%']) assert.equal((await open(path)).status, 404, path)
  const actions = app.db.prepare("SELECT action FROM admin_audit WHERE target_type='page' AND json_extract(details,'$.slug')='ramadan-2027' ORDER BY id").pluck().all()
  assert.deepEqual(actions, ['create_page', 'publish_page', 'unpublish_page', 'publish_page', 'unpublish_page'])
})

it('keeps every page action behind the pages permission', async () => {
  const { revision } = await create('private')
  const actions: [string, object?][] = [['/pages'], ['/pages/private'], ['/pages', { slug: 'other', search }], ['/homepage/search', { revision: 0, search }],
    ...['draft', 'publish'].map((action): [string, object] => [`/pages/private/${action}`, { revision, sections }]),
    ...['discard', 'restore', 'unpublish', 'preview'].map((action): [string, object] => [`/pages/private/${action}`, { revision }]),
    ['/pages/private/search', { revision, search }], ['/pages/private/preview/read', { token: 'x' }]]
  for (const [path, body] of actions) {
    assert.equal((await request(path, body, settings.token)).status, 403, path)
    assert.equal((await app.fetch(`/api/admin${path}`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body) })).status, 401, path)
  }
  assert.equal((await data(request('/pages/private'))).revision, revision)
  assert.ok(!(await data<PageSummary[]>(request('/pages'))).some(page => page.slug === 'other'))
})

it('accepts only a new, well-formed link and complete search titles', async () => {
  await create('eid')
  assert.equal((await request('/pages', { slug: 'eid', search })).status, 409)
  assert.equal((await request('/pages', { slug: 'home', search })).status, 409)
  for (const slug of ['', 'Eid', 'eid gifts', '-eid', 'eid--gifts', 'eid/gifts', 'عيد', 'a'.repeat(61)]) {
    assert.equal((await request('/pages', { slug, search })).status, 422, slug)
  }
  for (const title of [{ ar: ' ', en: 'Eid' }, { ar: 'عيد', en: 'E'.repeat(61) }]) {
    assert.equal((await request('/pages', { slug: 'new', search: { ...search, title } })).status, 422)
  }
  const missing: [string, object?][] = [[''], ['/publish', { revision: 0, sections }], ['/unpublish', { revision: 0 }], ['/search', { revision: 0, search }]]
  for (const [path, body] of missing) assert.equal((await request(`/pages/unknown${path}`, body)).status, 404, path)
})

it('stops linking to a product if its slug becomes another product ID or a reserved route', async () => {
  app.db.exec(`INSERT INTO products (id, sku, name_ar, name_en, description_ar, description_en, price, slug)
    VALUES (80, 'MUSK-SAFFRON', 'مسك', 'Saffron Musk', '', '', 80, 'saffron-musk')`)
  const choice = { sku: 'MUSK-SAFFRON', name_ar: 'مسك', name_en: 'Saffron Musk' }
  const hero: HomeSection = { type: 'hero', hidden: false, content: { ...houseHero, destination: { type: 'product', id: 80, choice } } }
  const page = await publish(await create('musk'), [hero])
  const path = '/p/musk?lang=en'
  assert.equal((await open(path)).snapshot.page?.target?.path, '/products/saffron-musk')
  for (const slug of ['1', 'Featured']) {
    app.db.prepare('UPDATE products SET slug=? WHERE id=80').run(slug)
    const { snapshot, html } = await open(path)
    assert.equal(snapshot.page?.target, null)
    assert.match(html, /href="\/products">Browse products</)
    assert.equal((await request('/pages/musk/publish', { revision: page.revision, sections: [hero] })).status, 422)
  }
  const { revision } = await data(request('/homepage'))
  assert.equal((await request('/homepage/publish', { revision, sections: originalSections() })).status, 422)
  app.db.exec('DELETE FROM products WHERE id=80')
})

it('requires a confirmed hero product on publish and accepts corrections to its names or SKU', async () => {
  const page = await create('product-choice')
  const choice = { sku: 'WM', name_en: 'White Musk', name_ar: 'مسك أبيض' }
  const destination = { type: 'product' as const, id: 81 }
  app.db.exec(`INSERT INTO products (id, sku, name_ar, name_en, description_ar, description_en, price, slug)
    VALUES (81, 'WM', 'مسك أبيض', 'White Musk', '', '', 10, 'musk')`)
  const hero: HomeSection = { type: 'hero', hidden: false, content: { ...houseHero, destination } }
  const attempt = () => request('/pages/product-choice/publish', { revision: page.revision, sections: [hero] })
  assert.equal((await attempt()).status, 409)
  hero.content.destination = { ...destination, choice }
  app.db.exec("UPDATE products SET sku='NEW', name_ar='ورد أحمر', name_en='Red Rose' WHERE id=81")
  assert.equal((await attempt()).status, 409)
  assert.deepEqual(await statuses(page.slug), [404, 404])
  app.db.exec("UPDATE products SET sku='WM', name_ar='المسك الأبيض', name_en='White Musk Oil' WHERE id=81")
  const current = await publish(page, [hero])
  assert.deepEqual((await open('/p/product-choice')).snapshot.page?.sections, [{ ...hero, content: { ...houseHero, destination } }])
  app.db.exec("UPDATE products SET sku='FIXED', name_ar='مسك أبيض', name_en='White Musk' WHERE id=81")
  await publish(current, [hero])
})

it('keeps video on the homepage', async () => {
  const { revision } = await create('film')
  const film = originalSections(houseFilm)
  for (const list of [film, [{ ...film[0], hidden: true }, film[1]]]) {
    for (const action of ['draft', 'publish']) assert.equal((await request(`/pages/film/${action}`, { revision, sections: list })).status, 422)
  }
})

it('puts the search title and description of each language in the first response', async () => {
  const { revision } = await publish(await create('search-text'))
  const arabic = await open('/p/search-text'), english = await open('/p/search-text?lang=en')
  assert.match(arabic.html, /<html lang="ar" dir="rtl">/)
  assert.match(arabic.html, /<title data-served lang="ar">عروض رمضان<\/title>[^]*name="description" content="عود وبخور"/)
  assert.match(english.html, /<html lang="en" dir="ltr">/)
  assert.ok(english.html.includes('>Ramadan &quot;oud&quot; &amp; &lt;more&gt;</title>'))
  // The shell's description is in one language, so a blank description must not bring it back.
  assert.ok(!/<meta[^>]*description"/.test(english.html))
  assert.match(english.html, /rel="canonical" href="https:\/\/shop\.test\/p\/search-text"/)
  assert.deepEqual(arabic.snapshot.page?.search, search)

  const next = { title: { ar: 'العيد', en: 'Eid' }, description: { ar: 'هدايا', en: 'Gifts' } }
  await data(request('/pages/search-text/search', { revision, search: next }))
  assert.match((await open('/p/search-text?lang=en')).html, /<title data-served lang="en">Eid<\/title>[^]*name="description" content="Gifts"/)
  assert.equal((await request('/pages/search-text/search', { revision, search })).status, 409)
})

it('gives the homepage the store title until staff set its search text, and never unpublishes it', async () => {
  const render = (lang: 'ar' | 'en') => homepageWithPoster(shell, lang)
  const live = async () => (await app.fetch('/api/homepage')).text()
  const before = await live()
  // The app shows the same title as the first response.
  const { title } = (JSON.parse(before) as { search: typeof search }).search
  assert.ok(render('ar').includes(`<title data-served lang="ar">${title.ar}</title>`) && !render('ar').includes('<title>Store'))
  await publish(await create('elsewhere'))
  assert.equal(await live(), before)
  const { revision } = await data(request('/homepage'))
  assert.equal((await request('/homepage/unpublish', { revision })).status, 404)
  assert.equal((await request('/pages/home/unpublish', { revision })).status, 422)
  assert.equal((await request('/homepage/restore', { revision })).status, 409)
  await data(request('/homepage/search', { revision, search }))
  assert.match(render('ar'), /<title data-served lang="ar">عروض رمضان<\/title>[^]*<meta data-served name="description" content="عود وبخور" \/>/)
  assert.ok(render('en').includes('&lt;more&gt;</title>') && !/<meta[^>]*description"/.test(render('en')))
  // Later visits read the search text here. The sections stay where an open tab with the earlier code looks for them.
  assert.deepEqual(JSON.parse(await live()), { ...JSON.parse(before), search })
})

it('keeps drafts, previews and uploaded files of different pages apart', async () => {
  const first = await create('first'), second = await create('second')
  const draft = async (page: PageEditor, list: HomeSection[]) => data(request(`/pages/${page.slug}/draft`, { revision: page.revision, sections: list }))
  const form = new FormData()
  const bytes = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#fee' } }).png().toBuffer()
  form.set('file', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), 'photo.png')
  const upload = await app.fetch('/api/admin/homepage/upload', { method: 'POST', headers: { Authorization: `Bearer ${staff.token}` }, body: form })
  const { poster } = (await upload.json() as { data: HeroCrop }).data
  const title = { ar: 'هدايا', en: 'Gifts' }
  const story: HomeSection[] = [{ type: 'text-image', hidden: false, content: { title, text: title, desk: { ...poster!, alt: title }, mobile: null } }]
  const [a, b] = [await draft(first, story), await draft(second, sections)]
  assert.equal(a.revision, b.revision)
  const { token } = await data<{ token: string }>(request('/pages/first/preview', { revision: a.revision }))
  assert.deepEqual(await data(request('/pages/first/preview/read', { token })), story)
  assert.equal((await request('/pages/second/preview/read', { token })).status, 410)
  assert.equal((await app.fetch(poster!.url)).status, 404)
  const images = (await data<PageSummary[]>(request('/pages'))).filter(page => ['home', 'first'].includes(page.slug)).map(page => page.image)
  assert.deepEqual([images, first.image], [['/g1/horizon.webp', poster!.url], null])
  const published = await publish(a, story)
  assert.equal((await app.fetch(poster!.url)).status, 200)
  assert.match((await open('/p/first')).html, new RegExp(`og:image" content="https://shop.test${poster!.url}"`))
  await data(request('/pages/first/unpublish', { revision: published.revision }))
  assert.equal((await app.fetch(poster!.url)).status, 404)
})
