import { after, before, it } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { execFileSync } from 'node:child_process'
import { houseFilm, houseHero } from '../../lib/homepage.js'
import { homepageWithPoster } from '../../routes/homepage.js'
import { createFullTestApp, type TestApp } from './helpers.js'
import type { HomepageEditor, HomeHero, HeroCrop, HomeOpening, HomeSection } from '../../lib/homepage.js'

let app: TestApp
let author: { token: string; userId: number }, publisher: typeof author, settings: typeof author
before(async () => {
  app = await createFullTestApp()
  author = await app.loginAs('staff', ['manage_pages_and_content'])
  publisher = await app.loginAs('staff', ['manage_pages_and_content'])
  settings = await app.loginAs('staff', ['edit_store_settings'])
})
after(() => app.server.close())

const publicCampaign: HomeHero = {
  ar: { title: 'العود', cta: 'تسوق العود', alt: 'زجاجة دهن العود' },
  en: { title: 'Oud', cta: 'Shop oud', alt: 'A bottle of oud oil' },
  destination: { type: 'product', id: 1 }, shade: 68, kind: 'still',
  desk: { poster: null, video: null, x: 50, y: 50 }, mobile: null,
}
const campaign: HomeHero = { ...publicCampaign, destination: { type: 'product', id: 1,
  choice: { sku: 'TEST-001', name_ar: 'عود اختبار', name_en: 'Test Oud' } } }
function request(token: string, path = '', body?: object) {
  return app.fetch(`/api/admin/homepage${path}`, {
    headers: { Authorization: `Bearer ${token}` }, method: body ? 'POST' : 'GET',
    body: body && JSON.stringify(body),
  })
}
async function data<T>(response: Promise<Response> | Response): Promise<T> {
  const res = await response
  assert.equal(res.status, 200)
  return (await res.json() as { data: T }).data
}
const editor = (token = author.token) => data<HomepageEditor>(request(token))
const live = () => data<HomeSection[]>(app.fetch('/api/homepage'))
const single = (content: object) => [{ type: 'hero', hidden: false, content }]
const change = (revision: number, hero: object) => ({ revision, sections: single(hero) })

it('opens existing campaigns and drafts with their original captions and the store FAQ', async () => {
  assert.deepEqual((await live())[0].content, houseHero)
  const encode = (content: HomeHero) => JSON.stringify([{ type: 'hero', content }])
  const film = { ...houseFilm, mobile: { ...houseHero.desk, video: '/g1/saffron-phone.mp4' } }
  app.db.prepare("UPDATE pages SET published=?, draft=? WHERE slug='home'").run(encode(publicCampaign), encode(film))
  const page = await editor()
  assert.deepEqual(page.draft?.[0].content, houseFilm)
  assert.deepEqual((await live())[0].content, publicCampaign)
  assert.equal((await live())[1].type, 'faq')
})

it('publishes ordered sections without exposing hidden content or draft media', async () => {
  const { revision } = await editor()
  const file = await data<HeroCrop>(upload(await photo(600), 'image/png'))
  const phone = await data<HeroCrop>(upload(await photo(360), 'image/png'))
  const title = { en: 'New oils', ar: 'أدهان جديدة' }
  const image = { desk: { ...file.poster, alt: title }, mobile: { ...phone.poster, alt: { en: 'Phone photo', ar: 'صورة الهاتف' } } }
  const banner = { type: 'banner', hidden: false, content: { title, ...image, destination: { type: 'all' }, cta: title } }
  const faq = { type: 'faq', hidden: false, content: { title, items: [{ question: title, answer: title }] } }
  const story = { type: 'text-image', hidden: true, content: { title: { ...title, en: 'Not for sale' }, text: title, desk: image.mobile, mobile: null } }
  const sections = [banner, { type: 'hero', hidden: false, content: campaign }, story, faq]
  const saved = await data<HomepageEditor>(request(author.token, '/draft', { revision, sections }))
  assert.deepEqual((await editor(publisher.token)).draft, sections)
  const { token } = await data<{token: string}>(request(author.token, '/preview', { revision: saved.revision }))
  const preview = await request(publisher.token, '/preview/read', { token })
  assert.match(preview.headers.get('cache-control')!, /private, no-store/)
  const visible = [banner, ...single(publicCampaign), faq]
  assert.deepEqual(await data(preview), visible)
  const render = () => homepageWithPoster('<!--published-poster--><div id="root"></div>')
  assert.ok(!render().includes(title.en))
  assert.equal((await app.fetch(file.poster!.url)).status, 404)
  await data(request(publisher.token, '/publish', { revision: saved.revision, sections }))
  const published = await app.fetch('/api/homepage')
  assert.match(published.headers.get('cache-control')!, /no-store/)
  assert.deepEqual(await data(published), visible)
  assert.ok(render().includes(title.en) && !render().includes('Not for sale') && !render().includes('home-opening'))
  assert.equal((await app.fetch(file.poster!.url)).status, 200)
  assert.equal((await app.fetch(phone.poster!.url)).status, 200)
  assert.equal((await request(author.token, '/preview/read', { token })).status, 410)
  assert.equal((await request(author.token, '/discard', { revision: saved.revision })).status, 409)
  await data(request(author.token, '/publish', { revision: saved.revision + 1, sections: [story, faq] }))
  assert.equal((await app.fetch(phone.poster!.url)).status, 404)
  assert.deepEqual(await live(), [faq])
})

it('keeps a shared draft private until another editor publishes it, with attribution', async () => {
  const before = await live()
  assert.equal((await app.fetch('/api/admin/homepage')).status, 401)
  assert.equal((await request(settings.token)).status, 403)
  const { revision } = await editor()
  const save = change(revision, campaign)
  assert.equal((await request(settings.token, '/draft', save)).status, 403)
  await data(request(author.token, '/draft', save))
  const reopened = await editor(publisher.token)
  assert.deepEqual(reopened.draft, single(campaign))
  assert.equal(reopened.updated?.id, author.userId)
  assert.deepEqual(await live(), before)
  const publish = change(reopened.revision, campaign)
  assert.equal((await request(settings.token, '/publish', publish)).status, 403)
  await data(request(publisher.token, '/publish', publish))
  const published = await editor()
  assert.equal(published.draft, null)
  assert.equal(published.publishedBy?.id, publisher.userId)
  assert.ok(Date.parse(published.publishedBy!.at))
  assert.deepEqual(await live(), single(publicCampaign))
})

it('keeps the original banner choice in a shared draft until staff select the replacement', async () => {
  const { revision } = await editor()
  const { poster } = await data<HeroCrop>(upload(await photo(480), 'image/png'))
  const title = { en: 'White Musk', ar: 'مسك أبيض' }
  const choice = { sku: 'WM', name_en: title.en, name_ar: title.ar }
  app.db.exec(`INSERT INTO products (id, sku, name_ar, name_en, description_ar, description_en, price, slug)
    VALUES (81, 'WM', 'مسك أبيض', 'White Musk', '', '', 10, 'musk')`)
  const banner = { type: 'banner', hidden: false, content: { title, cta: title, desk: { ...poster, alt: title },
    mobile: null, destination: { type: 'product', id: 81, choice } } }
  const sections = [...single(campaign), banner]
  const before = await live()
  await data(request(author.token, '/draft', { revision, sections }))
  app.db.exec("UPDATE products SET sku='RR', name_ar='ورد أحمر', name_en='Red Rose' WHERE id=81")
  const saved = await editor(publisher.token)
  assert.deepEqual(saved.draft, sections)
  const publish = (sections: object[]) => request(publisher.token, '/publish', { revision: saved.revision, sections })
  const rejected = await publish(saved.draft!)
  assert.equal(rejected.status, 409)
  assert.deepEqual(await rejected.json(), { ok: false, error: 'Choose the product again before publishing.', data: { productSection: 1 } })
  assert.deepEqual(await editor(), saved)
  assert.deepEqual(await live(), before)
  banner.content.destination.choice = { sku: 'RR', name_en: 'Red Rose', name_ar: 'ورد أحمر' }
  await data(publish(sections))
  const shown = (await live())[1]
  assert.equal(shown.type, 'banner')
  assert.deepEqual(shown.content.destination, { type: 'product', id: 81 })
})

it('restores only the last publication as a draft, rejects stale writes and discards without going live', async () => {
  const { revision } = await editor()
  await data(request(author.token, '/publish', change(revision, campaign)))
  const next = { ...campaign, en: { ...campaign.en, title: 'New oud' } }
  await data(request(author.token, '/publish', change(revision + 1, next)))
  const restored = await data<HomepageEditor>(request(author.token, '/restore', { revision: revision + 2 }))
  assert.deepEqual(restored.draft, single(campaign))
  assert.deepEqual(await live(), single({ ...publicCampaign, en: next.en }))
  for (const path of ['/draft', '/publish', '/discard', '/restore']) {
    const stale = ['/draft', '/publish'].includes(path) ? change(revision, campaign) : { revision }
    assert.equal((await request(publisher.token, path, stale)).status, 409)
  }
  assert.deepEqual((await editor()).draft, single(campaign))
  const discarded = await data<HomepageEditor>(request(author.token, '/discard', { revision: restored.revision }))
  assert.equal(discarded.draft, null)
  assert.equal(discarded.updated, null)
  assert.deepEqual(discarded.published, single(next))
})

it('serves the published action and current public offer before the client loads', async () => {
  const { revision } = await editor()
  const title = `Oud & $& </script><b>"'`
  const hero = { ...campaign, en: { ...campaign.en, title } }
  await data(request(author.token, '/publish', change(revision, hero)))
  const render = () => homepageWithPoster('<div id="root"></div>')
  const html = render()
  assert.match(html, /href="\/products\/test-oud"/)
  assert.ok(!html.includes('</script><b>'))
  assert.ok(html.includes('Oud &amp; $&amp; &lt;/script&gt;'))
  const opening = () => JSON.parse(render().split('type="application/json">')[1].split('</script>')[0]) as HomeOpening<unknown>
  assert.deepEqual(opening().sections, single({ ...publicCampaign, en: hero.en }))
  assert.deepEqual(opening().target?.product, { price: 2000, list_price: null, volume: null })
  app.db.prepare('UPDATE product_variants SET stock = 0 WHERE id=1').run()
  assert.equal(opening().target?.product?.price, 3000)
  app.db.prepare('UPDATE product_variants SET stock = 5 WHERE id=1').run()
})

it('gives the app the featured products that the API returns', async () => {
  app.db.prepare('UPDATE products SET featured = 1, wholesale_price = 77.125').run()
  const json = homepageWithPoster('<div id="root"></div>').match(/<script id="published-home" type="application\/json">([^<>&]*)<\/script>/)![1]
  const { featured } = JSON.parse(json) as HomeOpening<{ id: number }>
  assert.ok(featured?.length)
  assert.deepEqual(featured, await data(app.fetch('/api/products/featured')))
  assert.doesNotMatch(json, /wholesale|77\.125|"stock"/)
})

it('writes the size and price of the hero product as the app does', async () => {
  app.db.prepare("UPDATE products SET volume = '1000ml' WHERE id = 2").run()
  const { revision } = await editor()
  const choice = { sku: 'TEST-002', name_ar: 'مسك اختبار', name_en: 'Test Musk' }
  await data(request(author.token, '/publish', change(revision, { ...campaign, destination: { type: 'product', id: 2, choice } })))
  const render = (lang: 'ar' | 'en') => homepageWithPoster('<div id="root"></div>', lang)
  assert.ok(render('en').includes('<bdi>1,000 ml</bdi> <bdi>1500.000 KWD</bdi>'))
  assert.ok(render('ar').includes('<bdi>١٬٠٠٠ مل</bdi> <bdi>١٬٥٠٠٫٠٠٠ د.ك</bdi>'))
})

it('expires a staff preview after fifteen minutes or the next save', async () => {
  const { revision } = await editor()
  const saved = await data<HomepageEditor>(request(author.token, '/draft', change(revision, campaign)))
  const { token } = await data<{ token: string }>(request(author.token, '/preview', { revision: saved.revision }))
  const read = () => request(publisher.token, '/preview/read', { token })
  assert.deepEqual(await data(read()), single(publicCampaign))
  const revoked = await app.loginAs('staff', ['manage_pages_and_content'])
  app.db.prepare('DELETE FROM staff_permissions WHERE user_id=?').run(revoked.userId)
  assert.equal((await request(revoked.token, '/preview/read', { token })).status, 403)
  assert.equal((await request(revoked.token, '/draft', change(saved.revision, campaign))).status, 403)
  assert.equal((await request(settings.token, '/preview/read', { token })).status, 403)
  assert.equal((await app.fetch('/api/admin/homepage/preview/read', { method: 'POST', body: JSON.stringify({ token }) })).status, 401)
  const now = Date.now
  try {
    Date.now = () => now() + 16 * 60_000
    assert.equal((await read()).status, 410)
  } finally { Date.now = now }
  await data(request(author.token, '/discard', { revision: saved.revision }))
  assert.equal((await read()).status, 410)
})

it('requires both alt texts for an independent phone poster and validates every hidden section', async () => {
  const { revision } = await editor()
  const phone = await data<HeroCrop>(upload(await photo(540), 'image/png'))
  const hero = { ...campaign, mobile: phone }
  const title = { ar: 'العود', en: 'Oud' }
  const story = { type: 'text-image', hidden: true, content: { title, text: title, desk: { ...phone.poster, alt: title }, mobile: null } }
  for (const sections of [single(hero), single({ ...hero, mobile: { ...phone, alt: { ...title, ar: ' ' } } }),
    [story], [...single(campaign), { ...story, type: 'html' }],
    [...single(campaign), { ...story, content: { ...story.content, desk: { ...story.content.desk, width: 1 } } }],
    [{ type: 'faq', hidden: false, content: { title, items: [] } }]]) {
    for (const action of ['/draft', '/publish']) {
      assert.equal((await request(author.token, action, { revision, sections })).status, 422)
    }
  }
  assert.equal((await editor()).revision, revision)
  const valid = { ...hero, mobile: { ...phone, alt: title } }
  await data(request(author.token, '/publish', change(revision, valid)))
  assert.deepEqual(await live(), single({ ...publicCampaign, mobile: valid.mobile }))
})

it('restores a campaign with a deleted product privately until its destination is repaired', async () => {
  const { revision } = await editor()
  const choice = { sku: 'TEST-003', name_ar: 'منتج نفذ', name_en: 'Out of Stock' }
  const first: HomeHero = { ...campaign, destination: { type: 'product', id: 3, choice } }
  await data(request(author.token, '/publish', change(revision, first)))
  await data(request(author.token, '/publish', change(revision + 1, campaign)))
  app.db.prepare('DELETE FROM products WHERE id=3').run()
  const restored = await data<HomepageEditor>(request(author.token, '/restore', { revision: revision + 2 }))
  assert.deepEqual(restored.draft, single(first))
  assert.deepEqual(await live(), single(publicCampaign))
  assert.equal((await request(author.token, '/publish', change(restored.revision, first))).status, 422)
  const repaired = { ...first, destination: { type: 'all' } }
  await data(request(author.token, '/publish', change(restored.revision, repaired)))
  assert.deepEqual(await live(), single(repaired))
})

it('rejects incomplete or invalid sections without changing the live page or draft', async () => {
  const { revision } = await editor()
  const before = await live()
  const incomplete = { ...campaign, en: { ...campaign.en, alt: ' ' } }
  assert.equal((await request(author.token, '/draft', change(revision, incomplete))).status, 422)
  for (const hero of [incomplete, { ...campaign, shade: 65 }, { ...campaign, destination: { type: 'category', id: 999 } },
    { ...campaign, destination: { type: 'all', url: 'https://example.invalid' } }]) {
    assert.equal((await request(author.token, '/publish', change(revision, hero))).status, 422)
  }
  assert.deepEqual(await live(), before)
  assert.equal((await editor()).revision, revision)
})

it('accepts the bilingual page byte limit and rejects larger edits without changing the draft', async () => {
  const { revision } = await editor()
  const before = await live()
  const item = { question: { en: 'Q'.repeat(240), ar: 'س'.repeat(240) }, answer: { en: 'A'.repeat(1000), ar: 'ج'.repeat(1000) } }
  const faq = { type: 'faq', hidden: false, content: { title: { ar: 'أسئلة', en: 'FAQ' }, items: Array(20).fill(item) } }
  const sections = Array(10).fill(faq)
  const last = structuredClone(faq)
  last.content.items = []
  sections.push(last)
  const remaining = () => 768 * 1024 - Buffer.byteLength(JSON.stringify(sections))
  while (remaining() > 4000) last.content.items.push(item)
  while (remaining() > 1050) last.content.items.push({ question: { ar: 'س', en: 'Q' }, answer: { ar: 'ج', en: 'A'.repeat(900) } })
  const end = { question: { ar: 'س', en: 'Q' }, answer: { ar: 'ج', en: 'A' } }
  last.content.items.push(end)
  end.answer.en += 'A'.repeat(remaining())
  assert.equal(remaining(), 0)
  await data(request(author.token, '/draft', { revision, sections }))
  end.answer.en += 'B'
  for (const action of ['/draft', '/publish']) {
    assert.equal((await request(author.token, action, { revision: revision + 1, sections })).status, 413)
    assert.equal((await request(author.token, action, { revision: revision + 1, sections: Array(15).fill(faq) })).status, 413)
  }
  end.answer.en = end.answer.en.slice(0, -1)
  assert.deepEqual((await editor()).draft, sections)
  assert.deepEqual(await live(), before)
  await data(request(author.token, '/discard', { revision: revision + 1 }))
})

it('fills product rows with current products at the prices the shop and cart charge', async () => {
  const { revision } = await editor()
  app.db.exec(`INSERT INTO products (id, sku, name_ar, name_en, description_ar, description_en, price, category_id, stock, images, slug)
      VALUES (30, 'ROW-1', 'ورد', 'Rose', '', '', 20, 2, 4, '[]', 'row-rose'), (31, 'ROW-2', 'عنبر', 'Amber', '', '', 12, 2, 0, '[]', 'row-amber');
    INSERT INTO sales(name,type,value,starts_at) VALUES ('Winter','percentage',25,'2020-01-01T00:00:00.000Z');
    INSERT INTO sale_targets(sale_id,product_id) SELECT id,30 FROM sales WHERE name='Winter';
    INSERT INTO sales(name,type,value,starts_at) VALUES ('Large only','fixed',500,'2020-01-01T00:00:00.000Z');
    INSERT INTO sale_targets(sale_id,product_id,variant_id) SELECT id,1,2 FROM sales WHERE name='Large only'`)
  const title = { ar: 'مختارات', en: 'Picks' }
  const row = (content: object) => ({ type: 'product-row', hidden: false, content: { title, source: 'chosen', ids: [31, 999, 30], category: null, count: 4, ...content } })
  const sections = [row({}), row({ source: 'category', category: 2 }), row({ source: 'sale' }), row({ source: 'category', category: 999 })]
  await data(request(author.token, '/publish', { revision, sections }))
  type Row = { type: string; content: { path?: string; products: { id: number; price: number; list_price: number; in_stock: boolean; variant_id?: number }[] } }
  const rows = async () => await live() as unknown as Row[]
  const [chosen, category, sale, ...rest] = await rows()
  assert.equal(rest.length, 0)
  assert.deepEqual(chosen.content.products.map(p => [p.id, p.price, p.list_price, p.in_stock]), [[31, 12, null, false], [30, 15, 20, true]])
  assert.deepEqual([category.content.path, category.content.products.map(p => p.id)], ['/products?category_slug=musk', [31, 30, 2]])
  assert.deepEqual(sale.content.products.map(p => [p.id, p.price, p.list_price, p.variant_id]), [[30, 15, 20, null], [1, 2500, 3000, 2]])
  assert.ok([chosen, category, sale].every(r => r.content.products.every(p => !('stock' in p) && !('wholesale_price' in p))))
  const cart = await data<{ lines: { price: number }[] }>(app.fetch('/api/products/cart', { method: 'POST', body: JSON.stringify({
    items: sale.content.products.map(p => ({ product_id: p.id, variant_id: p.variant_id ?? undefined, quantity: 1 })) }) }))
  assert.deepEqual(cart.lines.map(l => l.price), [15, 2500])
  app.db.exec("DELETE FROM products WHERE id=31; UPDATE sales SET active=0")
  assert.deepEqual((await rows()).map(r => r.content.products.map(p => [p.id, p.price])), [[[30, 20]], [[30, 20], [2, 1500]]])
  for (const bad of [{ ids: [] }, { ids: [30, 30] }, { source: 'category' }, { count: 5 }]) {
    assert.equal((await request(author.token, '/draft', { revision: revision + 1, sections: [row(bad)] })).status, 422)
  }
})

it('shows only approved written reviews, with a first name and last initial, in the shop and the staff preview', async () => {
  const { revision } = await editor()
  const people = [['عبد الرحمن المطيري', 'Abdul Rahman Al Mutairi'], ['نورةالعتيبي', 'Noura Al Otaibi'], ['جابرالمطيري', 'janesmith'], ['سري', 'Hidden Person'], ['صامت', 'Silent Person'], ['خفي', 'Blank Person']]
  people.forEach(([ar, en], i) => {
    app.db.prepare("INSERT INTO users(id,email,password_hash,name_ar,name_en) VALUES (?,?,'x',?,?)").run(500 + i, `r${i}@example.test`, ar, en)
    app.db.prepare('INSERT INTO reviews(id,product_id,user_id,rating,comment,approved,created_at) VALUES (?,2,?,4,?,?,?)')
      .run(700 + i, 500 + i, i === 4 ? ' \n' : i === 5 ? '\u200b\u3164\u2800\u{e0020}\u{e0100} ' : `Comment ${i}`, i === 3 ? 0 : 1, `2026-01-0${9 - i} 10:00:00`)
  })
  const reviews = [{ type: 'reviews', hidden: false, content: { title: { ar: 'آراء', en: 'Reviews' }, count: 3 } }]
  const saved = await data<HomepageEditor>(request(author.token, '/draft', { revision, sections: reviews }))
  const { token } = await data<{ token: string }>(request(author.token, '/preview', { revision: saved.revision }))
  const preview = await (await request(publisher.token, '/preview/read', { token })).text()
  await data(request(author.token, '/publish', { revision: saved.revision, sections: reviews }))
  type Shown = { content: { reviews: { id: number; name: { ar: string | null; en: string | null } }[] } }
  const shown = async () => (await live() as unknown as Shown[]).flatMap(s => s.content.reviews)
  assert.deepEqual((await shown()).map(r => [r.id, r.name.ar, r.name.en]), [[700, 'عبد الرحمن م.', 'Abdul M.'], [701, 'Noura O.', 'Noura O.'], [702, null, null]])
  const items = await (await request(author.token, '/items', { rows: [] })).text()
  assert.equal((JSON.parse(items) as { data: { reviewCount: number } }).data.reviewCount, 3)
  for (const body of [preview, items, await (await app.fetch('/api/homepage')).text(), homepageWithPoster('<div id="root"></div>')]) {
    assert.ok(body.includes('Comment 0') && !/Comment 3|Mutairi|Otaibi|smith|المطيري|العتيبي|example\.test|user_id/i.test(body))
  }
  app.db.exec('UPDATE reviews SET approved=0 WHERE id=700; DELETE FROM reviews WHERE id=701')
  assert.deepEqual((await shown()).map(r => r.id), [702])
  app.db.exec('DELETE FROM reviews WHERE id>=700')
  assert.deepEqual(await live(), [])
})

function upload(bytes: Buffer, type: string, token = author.token) {
  const form = new FormData()
  form.set('file', new Blob([new Uint8Array(bytes)], { type }), `media.${type.split('/')[1]}`)
  return app.fetch('/api/admin/homepage/upload', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form })
}
const photo = (width: number) => sharp({ create: { width, height: 320, channels: 3, background: '#fee' } }).png().toBuffer()

it('checks decoded image bytes and dimensions, then exposes only media used by the current publication', async () => {
  const bytes = await photo(480)
  assert.equal((await upload(bytes, 'image/png', settings.token)).status, 403)
  assert.equal((await upload(Buffer.from('not a PNG'), 'image/png')).status, 422)
  assert.equal((await upload(bytes, 'image/jpeg')).status, 422)
  assert.equal((await upload(await photo(239), 'image/png')).status, 422)
  assert.equal((await upload(Buffer.alloc(8 * 1024 * 1024 + 1), 'image/png')).status, 413)
  const desk = await data<HeroCrop>(upload(bytes, 'image/png'))
  assert.ok(desk.poster)
  const { width, height, url } = desk.poster
  assert.deepEqual([width, height], [480, 320])
  const privateMedia = () => app.fetch(url, { headers: { Cookie: `token=${publisher.token}` } })
  assert.equal((await app.fetch(url)).status, 404)
  const privatePhoto = await privateMedia()
  assert.equal(privatePhoto.headers.get('content-type'), 'image/webp')
  assert.match(privatePhoto.headers.get('cache-control')!, /no-store/)
  const { revision } = await editor()
  const hero = { ...campaign, desk }
  for (const bad of [{ url: '/imgs/unknown.webp' }, { width: 250 }]) {
    const forged: HomeHero = { ...hero, desk: { ...desk, poster: { ...desk.poster, ...bad } } }
    assert.equal((await request(author.token, '/draft', change(revision, forged))).status, 422)
  }
  await data(request(author.token, '/draft', change(revision, hero)))
  assert.equal((await app.fetch(url)).status, 404)
  const firstResponse = () => homepageWithPoster('<div id="root"></div>')
  assert.ok(!firstResponse().includes(url))
  await data(request(author.token, '/publish', change(revision + 1, hero)))
  assert.equal((await app.fetch(url)).status, 200)
  assert.ok(firstResponse().includes(url))
  assert.ok(!firstResponse().includes('/g1/'))
  await data(request(author.token, '/publish', change(revision + 2, campaign)))
  assert.equal((await app.fetch(url)).status, 404)
  assert.ok(!firstResponse().includes(url))
  assert.equal((await privateMedia()).status, 200)
})

it('allows the house clips only in the correct slots and keeps settings separate from publishing', async () => {
  const { revision } = await editor()
  assert.equal((await app.fetch('/api/admin/settings', {
    method: 'PATCH', headers: { Authorization: `Bearer ${author.token}` }, body: JSON.stringify({ homepageVideoEnabled: true }),
  })).status, 403)
  for (const video of ['https://example.invalid/file.mp4', '/g1/saffron-phone.mp4', null]) {
    const hero = { ...houseFilm, desk: { ...houseFilm.desk, video } }
    assert.equal((await request(author.token, '/publish', change(revision, hero))).status, 422)
  }
  await data(request(author.token, '/publish', change(revision, houseFilm)))
  assert.deepEqual(await live(), single(houseFilm))
  assert.equal((await data<{ homepageVideoEnabled: boolean }>(app.fetch('/api/settings'))).homepageVideoEnabled, false)
})

it('rejects malformed and oversized video uploads', async () => {
  assert.equal((await upload(Buffer.from('spoofed'), 'video/mp4')).status, 422)
  assert.equal((await upload(Buffer.alloc(40 * 1024 * 1024 + 1), 'video/webm')).status, 413)
})

it('decodes a real film, generates a poster and supports private and public byte ranges', { skip: !process.env.FFMPEG_PATH }, async () => {
  const film = (seconds: number) => execFileSync(process.env.FFMPEG_PATH!, [
    '-v', 'error', '-f', 'lavfi', '-i', 'color=size=480x320:rate=24', '-t', String(seconds),
    '-c:v', 'libvpx-vp9', '-f', 'webm', 'pipe:1',
  ])
  assert.equal((await upload(film(0.5), 'video/webm')).status, 422)
  const desk = await data<HeroCrop>(upload(film(2), 'video/webm'))
  assert.ok(desk.video && desk.poster)
  assert.equal(desk.poster.width, 480)
  const url = desk.video
  const bytes = (staff: boolean) => app.fetch(url, { headers: { Range: 'bytes=0-15', ...(staff ? { Cookie: `token=${author.token}` } : {}) } })
  assert.equal((await bytes(false)).status, 404)
  assert.equal((await bytes(true)).status, 206)
  const { revision } = await editor()
  const hero = { ...campaign, kind: 'video', desk, mobile: { ...desk, video: null, alt: { ar: 'عود', en: 'Oud' } } }
  await data(request(publisher.token, '/publish', change(revision, hero)))
  const first = await bytes(false)
  assert.equal(first.status, 206)
  assert.equal(first.headers.get('content-type'), 'video/mp4')
  assert.equal((await first.arrayBuffer()).byteLength, 16)
  assert.equal((await app.fetch(url, { headers: { Range: 'bytes=99999999-' } })).status, 416)
})
