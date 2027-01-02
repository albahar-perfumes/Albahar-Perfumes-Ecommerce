import { after, before, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { campaignPages, homepageWithPoster } from '../../routes/homepage.js'
import { shopPages } from '../../routes/shopPages.js'
import { seoRedirects } from '../../middleware/seo.js'
import { originalSections, type PageEditor } from '../../lib/homepage.js'
import { productPage } from '../../lib/productMetadata.js'
import { arabic } from '../../lib/shopHtml.js'
import { createFullTestApp, type TestApp } from './helpers.js'

const client = (path: string) => readFileSync(new URL(`../../../client/${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const site = 'https://shop.test'
let app: TestApp
before(async () => {
  app = await createFullTestApp()
  const shell = () => client('index.html')
  app.app.use(seoRedirects)
  app.app.use('/p', campaignPages(shell, site))
  app.app.use(shopPages(shell, site))
})
after(() => app.server.close())

async function open(path: string) {
  const response = await app.fetch(path)
  const html = await response.text()
  return { status: response.status, html, body: html.slice(html.indexOf('<body>')).replace(/<script[^]*?<\/script>/g, '') }
}

it('puts the name, price of the selected size and breadcrumbs of a product in the body', async () => {
  const { status, html, body } = await open('/products/test-oud?lang=en&variant=2')
  assert.equal(status, 200)
  assert.match(body, /<h1>Test Oud<\/h1><p><bdi dir="ltr">3000\.000 KWD<\/bdi><\/p>/)
  assert.match(body, /<a href="\/">Home<\/a>[^]*<a href="\/products">All products<\/a>[^]*<a href="\/products\?category_slug=oud">Oud<\/a>[^]*aria-current="page">Test Oud</)
  assert.match(html, /"@type":"Product"[^\n]*"price":"3000\.000"/)
  assert.match((await open('/products/test-oud')).body, /<h1>عود اختبار<\/h1><p><bdi dir="ltr">2000\.000 KWD/)
  assert.match((await open('/products/test-out-of-stock?lang=en')).body, /<h1>Out of Stock<\/h1><p>.*Sold out/)

  app.db.prepare("UPDATE products SET name_en = 'Renamed & <b>' WHERE id = 1").run()
  assert.match((await open('/products/test-oud?lang=en')).body, /<h1>Renamed &amp; &lt;b&gt;<\/h1>/)
})

it('asks early for the photo that the gallery shows', async () => {
  const preloads = async (images: string[]) => {
    app.db.prepare('UPDATE products SET images = ? WHERE id = 1').run(JSON.stringify(images))
    return [...(await open('/products/test-oud')).html.matchAll(/<link rel="preload" as="image"[^>]*(?:href|imagesrcset)="([^"]*)"/g)].map(match => match[1])
  }
  // The client leaves out the first photo, because its labels are wrong.
  assert.deepEqual(await preloads(['product-discovery-set-2.webp', 'a"b".jpg']),
    ['/imgs/a&quot;b&quot;.webp?w=800', '/imgs/a&quot;b&quot;.webp?w=800 1x, /imgs/a&quot;b&quot;.webp?w=1600 2x'])
  assert.deepEqual(await preloads(['product-signature-perfume-1.webp']), [])
  assert.deepEqual(await preloads([]), [])
})

it('lists a category under its own name and address', async () => {
  const { html, body } = await open('/products?category_slug=musk&lang=en')
  assert.match(body, /<h1>Musk<\/h1>[^]*<h2><a href="\/products\/test-musk">Test Musk<\/a><\/h2>\s*<p dir="auto">Test description<\/p><p><bdi dir="ltr">1500\.000 KWD/)
  assert.ok(!body.includes('test-oud'))
  const byId = await app.fetch('/products?category=02&lang=en', { redirect: 'manual' })
  assert.equal(byId.headers.get('location'), '/products?lang=en&category_slug=musk')
  // The app reads the first of two values.
  assert.match((await open('/products?category_slug=musk&category_slug=oud&lang=en')).body, /<h1>Musk</)
  assert.match((await open('/products?lang=en&sort=&in_stock=0')).body, /Out of Stock<\/a><\/h2>[^]*?<p>Sold Out<\/p>/)
  for (const filter of ['in_stock=1', 'sort=price_asc&min_price=1500', 'sort=newest&max_price=1500', 'sku=TEST-002', 'min_price=none']) {
    const { data = [] } = await (await app.fetch(`/api/products?${filter}`)).json() as { data?: { slug: string }[] }
    const listing = (await open(`/products?${filter}`)).body
    assert.deepEqual([...listing.matchAll(/<h2><a href="\/products\/([^"?]+)/g)].map(match => match[1]), data.map(({ slug }) => slug), filter)
  }
  assert.ok(html.includes(`rel="canonical" href="${site}/products?category_slug=musk"`))
  for (const [query, address] of [['category_slug=nope', '/products?category_slug=nope'], ['category=99', '/products']]) {
    const unknown = await open(`/products?${query}&lang=en`)
    assert.match(unknown.body, /<h1>Products<\/h1>/)
    assert.ok(unknown.html.includes(`rel="canonical" href="${site}${address}"`) && !unknown.body.includes('<h2>'), query)
  }
  assert.ok(html.includes(`hreflang="en" href="${site}/products?category_slug=musk&amp;lang=en"`))
})

it('puts the sections of a published page in the body, and the next publication replaces them', async () => {
  const { token } = await app.loginAs('staff', ['manage_pages_and_content'])
  const post = async (path: string, body: object) => (await (await app.fetch(`/api/admin${path}`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body),
  })).json() as { data: PageEditor }).data
  const title = { ar: 'هدايا', en: 'Gifts' }
  let page = await post('/pages', { slug: 'gifts', search: { title, description: title } })
  const [, faq] = originalSections()
  const row = (name: string) => ({ type: 'product-row', hidden: false, content: { title: { ar: name, en: name }, source: 'category', category: 2, ids: [], count: 4 } })
  page = await post('/pages/gifts/publish', { revision: page.revision, sections: [row('First row'), faq] })
  const first = (await open('/p/gifts?lang=en')).body
  assert.match(first, /<h1>Gifts<\/h1><h2><a href="\/products\?category_slug=musk">First row<\/a><\/h2>[^]*href="\/products\/test-musk"[^]*<h2>FAQ<\/h2>/)
  assert.match(first, /within 14 days of delivery/)
  await post('/pages/gifts/publish', { revision: page.revision, sections: [row('Second row')] })
  // The app reads the first of two values.
  const second = (await open('/p/gifts?lang=en&lang=ar')).body
  assert.ok(second.includes('<h1>Gifts</h1>') && second.includes('Second row') && !second.includes('First row'))

  app.db.prepare("UPDATE products SET sku = 'PERF-DISCOVERY', slug = 'هدية' WHERE id = 3").run()
  app.db.prepare("INSERT INTO categories (name_ar, name_en, slug) VALUES ('دهن الورد', 'Flower Oils', 'flower-oils')").run()
  const home = await (await app.fetch('/api/admin/homepage', { headers: { Authorization: `Bearer ${token}` } })).json() as { data: PageEditor }
  await post('/homepage/publish', { revision: home.data.revision, sections: [row('Home row'), faq] })
  assert.match((await open('/?lang=en')).body, /Home row[^]*<h2>FAQ<\/h2>[^]*<a href="\/products\?category_slug=flower-oils">Rose oils<[^]*<a href="\/products\/%D9%87%D8%AF%D9%8A%D8%A9">Gifts</)
  app.db.prepare("UPDATE categories SET slug = 'rose-collection' WHERE slug = 'flower-oils'").run()
  assert.doesNotMatch((await open('/?lang=en')).body, /category_slug=flower-oils/)
})

it('keeps a corrected blog post hidden when an older editor saves', async () => {
  const a = await app.loginAs('staff', ['manage_pages_and_content'])
  const b = await app.loginAs('staff', ['manage_pages_and_content'])
  const posts = '/api/admin/blog'
  const read = async () => (await (await app.fetch(posts, { headers: { Authorization: `Bearer ${a.token}` } })).json() as {
    data: { id: number; updated_at: string; body_en: string; published: number; title_ar: string }[]
  }).data[0]
  // Force the clock to stay behind the saved version, even on a slow test run.
  app.db.prepare(`INSERT INTO blog_posts (title_ar, title_en, slug, body_ar, body_en, published, updated_at)
    VALUES ('مقال', 'Oud guide', 'oud-guide', 'نص', 'Burn it <slowly>', 1, datetime('now', '+1 minute'))`).run()
  const opened = await read()
  const save = (token: string, body: object) => app.fetch(`${posts}/${opened.id}`, {
    method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body),
  })
  assert.match((await open('/blog/oud-guide?lang=en')).body, /<h1>Oud guide<\/h1><p dir="auto">Burn it &lt;slowly&gt;<\/p>/)
  assert.match((await open('/blog?lang=en')).body, /<a href="\/blog\/oud-guide">Oud guide<\/a>/)
  assert.equal((await save(b.token, { ...opened, body_en: 'Corrected', published: 0 })).status, 200)
  assert.equal((await save(a.token, { ...opened, title_ar: 'دليل العود' })).status, 409)
  assert.equal((await save(a.token, { published: 1 })).status, 400)
  assert.equal((await open('/blog/oud-guide')).status, 404)
  const fresh = await read()
  assert.ok(fresh.updated_at > opened.updated_at)
  assert.equal(fresh.body_en, 'Corrected')
  assert.equal(fresh.published, 0)
  assert.equal((await save(a.token, { updated_at: fresh.updated_at, title_ar: 'دليل العود' })).status, 200)
  assert.equal((await read()).title_ar, 'دليل العود')
})

it('shows a policy only after staff publish it, with the current store settings', async () => {
  const { token } = await app.loginAs('staff', ['manage_pages_and_content', 'edit_store_settings'])
  const post = (path: string, html: string) => app.fetch(`/api/admin/policies/${path}`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ revision: revision++, content: { ar: html, en: html } }),
  })
  const listed = async () => [...(await (await app.fetch('/sitemap.xml')).text()).matchAll(/\.com\/(shipping|returns|privacy|terms)</g)].map(match => match[1])
  let revision = 0
  assert.equal((await post('shipping/draft', '<p>Private words</p>')).status, 200)
  const hidden = await open('/shipping?lang=en')
  assert.equal(hidden.status, 404)
  assert.ok(!hidden.html.includes('Private words') && hidden.body.includes('<h1>Page Not Found</h1>'))
  assert.deepEqual(await listed(), ['returns', 'privacy', 'terms'])

  const returns = await open('/returns')
  assert.match(returns.body, /<h1>الإرجاع<\/h1><p>[^<]*<bdi>١٤<\/bdi>[^]*<a href="\/privacy">سياسة الخصوصية<\/a>/)
  assert.ok(!returns.body.includes('/shipping'))
  // The app fills these with the store's earlier texts. The new texts are still private.
  for (const [slug, title] of [['terms', 'Terms &amp; Conditions'], ['privacy', 'Privacy policy']]) {
    const { status, html, body } = await open(`/${slug}?lang=en`)
    assert.equal(status, 200, slug)
    assert.ok(html.includes(`>${title} — AlBahar Perfumes</title>`) && body.includes(`<div class="served-copy"><h1>${title}</h1></div>`), slug)
  }

  const words = '<h2>Areas &amp; fees</h2><p>We deliver to all of <strong>Kuwait</strong>. See <a href="/returns">returns</a>.</p>'
  assert.equal((await post('shipping/publish', words)).status, 200)
  const { status, html, body } = await open('/shipping?lang=en')
  assert.equal(status, 200)
  assert.ok(body.includes('<h1>Shipping</h1><h2 id="part-1" tabindex="-1">Areas &amp; fees</h2><p>We deliver to all of <strong>Kuwait</strong>. See <a href="/returns">returns</a>.</p>'))
  for (const tag of ['<title data-served lang="en">Shipping — AlBahar Perfumes</title>', 'name="description" content="We deliver to all of Kuwait. See returns."',
    `rel="canonical" href="${site}/shipping"`, `hreflang="ar" href="${site}/shipping?lang=ar"`]) assert.ok(html.includes(tag), tag)
  await post('shipping/draft', '<p>Private words</p>')
  assert.ok(!(await open('/shipping')).html.includes('Private words'))
  assert.deepEqual(await listed(), ['shipping', 'returns', 'privacy', 'terms'])

  // An unfinished store setting from before the bracket check stays out of every page.
  assert.equal((await post('shipping/publish', '<p>{deliveryEstimate}</p>')).status, 200)
  const change = app.db.prepare('UPDATE store_settings SET value=? WHERE key=?')
  for (const key of ['deliveryEstimate', 'shipping', 'returns']) change.run(JSON.stringify({ ar: 'خلال [عدد] أيام', en: 'Within [number] days' }), key)
  const saved = await app.fetch('/api/admin/settings', { method: 'PATCH', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ returnDays: 14 }) })
  assert.equal(saved.status, 200)
  for (const path of ['/shipping', '/products/test-oud']) for (const lang of ['ar', 'en']) {
    const { status, html } = await open(`${path}?lang=${lang}`)
    assert.equal(status, 200)
    assert.doesNotMatch(html, /\[(عدد|number)\]/, `${path} ${lang}`)
  }
  assert.ok((await open('/shipping?lang=en')).html.includes('name="description" content="Shipping — AlBahar Perfumes"'))
})

it('answers every address the app knows, and 404 for the rest', async () => {
  for (const [, path] of client('src/lib/routes.tsx').matchAll(/<Route (?:id="admin" )?path="(\/[^":]*(?::id\/tracking)?)"/g)) {
    assert.equal((await open(path.replace(':id', '7'))).status, 200, path)
  }
  for (const path of ['/admin/pages/home', '/cart/', '/products/', '/products/test-oud/', '/prod%75cts/test-oud']) assert.equal((await open(path)).status, 200, path)
  for (const path of ['/unknown', '/products/unknown', '/products/%', '/products/test-oud/more', '/products?category_slug=unknown', '/products?category=99', '/blog/unknown', '/cartoon', '/orders/7']) {
    const { status, html } = await open(path)
    assert.equal(status, 404, path)
    assert.equal(html.match(/<title/g)?.length, 1, path)
  }
  assert.match((await open('/unknown?lang=en')).body, /<h1>Page Not Found<\/h1>[^]*<a href="\/products">/)
})

const built = `<!doctype html>
<html lang="ar" dir="rtl">
  <head>
    <title>Store</title>
    <script>start()</script>
    <script type="module" crossorigin src="/a.js"></script>
    <link rel="modulepreload" crossorigin href="/b.js">
    <link rel="stylesheet" crossorigin href="/1.css">
    <link rel="stylesheet" crossorigin href="/2.css">
  </head>
  <body>
    <div id="root"></div>
    <noscript>No script</noscript>
  </body>
</html>`

it('loads the stylesheets of a product page between the inline and the module scripts, in their own order', () => {
  const html = productPage(built, { slug: 'test-oud', lang: 'en', site, path: '/products/test-oud' })
  assert.deepEqual(html?.match(/<script>|\/(?:a\.js|\d\.css)/g), ['<script>', '/1.css', '/2.css', '/a.js'])
})

const [hero, faq] = originalSections()
for (const [name, sections, images] of [
  ['with a hero', [hero, faq], [
    '<link rel="preload" as="image" fetchpriority="high" media="(max-width: 660px)" href="/g1/portrait.webp">',
    '<link rel="preload" as="image" fetchpriority="high" media="(width > 660px)" href="/g1/horizon.webp">',
  ]],
  ['without a hero', [faq], []],
] as const) {
  it(`loads the module script of a homepage ${name} last, after its images, stylesheets and words`, () => {
    app.db.prepare("UPDATE pages SET published = ? WHERE slug = 'home'").run(JSON.stringify(sections))
    assert.deepEqual(homepageWithPoster(built).match(/<link rel=.*>|<script.*?>|<\/head>|<h2>الأسئلة الشائعة|<noscript>|<\/body>/g), [
      ...images,
      '<script>',
      '<link rel="stylesheet" crossorigin href="/1.css">',
      '<link rel="stylesheet" crossorigin href="/2.css">',
      '<link rel="modulepreload" crossorigin href="/b.js">',
      '</head>',
      '<h2>الأسئلة الشائعة',
      '<script id="published-home" type="application/json">',
      '<noscript>',
      '<script type="module" crossorigin src="/a.js">',
      '</body>',
    ])
  })
}

it('uses the wording of the app', async () => {
  const messages = client('src/i18n/ar/messages.po').replaceAll('"\n"', '')
  for (const [english, translation] of Object.entries(arabic)) assert.ok(messages.includes(`msgid "${english}"\nmsgstr "${translation}"`), english)
  const { html } = await open('/unknown?lang=en')
  for (const [, words] of client('src/pages/NotFoundPage.tsx').matchAll(/i18n\.t\('([^']+)'\)/g)) assert.ok(html.includes(words), words)
})
