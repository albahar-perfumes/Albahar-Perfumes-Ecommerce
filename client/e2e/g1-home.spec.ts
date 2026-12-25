import { expect, test, type Page } from '@playwright/test'
import { houseFilm, houseHero, originalSections, type HomeHero } from '../../server/lib/homepage'

const categorySlugs = ['perfumes', 'oud-oils', 'incense', 'musk-oils', 'flower-oils']
const categories = categorySlugs.map((slug, i) => ({ id: i + 1, slug, name_en: slug, name_ar: slug }))
const products = [
  [1, 'MUSK-SAFFRON', 'saffron-test', 4, 17.321, '12ml'],
  [2, 'OUD-PRACHIN', 'prachin-test', 2, 26.007, '3ml'],
  [3, 'ROSE-ISTANBUL', 'istanbul-test', 5, 4.005, '3ml'],
  [4, 'PERF-DISCOVERY', 'gift-test', 1, 19.456, 'set'],
  [5, 'OUD-SECOND', 'second-oud', 2, 12, '6ml'],
  [6, 'PERF-SIGNATURE', 'signature-test', 1, 60, '50ml'],
].map(([id, sku, slug, category_id, price, volume]) => ({ id, sku, slug, category_id, price, volume,
  name_en: `Sample ${sku}`, name_ar: `عينة ${sku}`, images: '[]', in_stock: true, has_variants: false,
  description_en: 'A catalogue description.', description_ar: 'وصف المنتج.' }))

async function storefront(page: Page, baseURL: string | undefined, campaign: HomeHero | null = null, enabled = false) {
  await page.addInitScript(() => localStorage.setItem('cookie-consent:v1', 'rejected'))
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== baseURL) return route.abort()
    if (url.pathname.startsWith('/imgs/')) return route.fulfill({ status: 204 })
    if (!url.pathname.startsWith('/api/')) return route.continue()
    let data: unknown = []
    if (url.pathname === '/api/settings') data = { homepageVideoEnabled: enabled, announcement: { enabled: false }, returnDays: 15 }
    if (url.pathname === '/api/homepage') data = originalSections(campaign ?? houseHero)
    if (url.pathname === '/api/categories') data = categories
    if (url.pathname === '/api/products/featured') data = products.slice(0, 4)
    if (url.pathname === '/api/products') {
      const id = categorySlugs.indexOf(url.searchParams.get('category_slug') ?? '') + 1
      const sku = url.searchParams.get('sku')
      data = products.filter(p => (!id || p.category_id === id) && (!sku || p.sku === sku))
    }
    if (/^\/api\/products\/\d+$/.test(url.pathname)) data = products.find(p => p.id === Number(url.pathname.split('/').at(-1)))
    return route.fulfill({ json: { ok: true, data, total: Array.isArray(data) ? data.length : 0 } })
  })
}

test('reordered FAQs keep their own controls, visible keyboard focus and hidden answers above the catalogue', async ({ page, baseURL }) => {
  await storefront(page, baseURL)
  const faq = originalSections()[1]
  await page.route('**/api/homepage', route => route.fulfill({ json: { ok: true, data: [faq, faq, ...originalSections().slice(0, 1)] } }))
  await page.goto('/?lang=en')
  const questions = page.getByRole('button', { name: 'Do you deliver within Kuwait?' })
  await expect(questions).toHaveCount(2)
  const first = questions.first(), last = questions.last()
  expect(await first.getAttribute('aria-controls')).not.toBe(await last.getAttribute('aria-controls'))
  await expect(page.getByRole('region', { name: 'Do you deliver within Kuwait?' })).toHaveCount(0)
  await first.press('Enter')
  await expect(page.getByRole('region', { name: 'Do you deliver within Kuwait?' })).toHaveCount(1)
  await expect(last).toHaveAttribute('aria-expanded', 'false')
  await expect(first).toBeFocused()
  await expect(first).toHaveCSS('outline-style', 'solid')
  await first.press('Space')
  await expect(page.getByRole('region', { name: 'Do you deliver within Kuwait?' })).toHaveCount(0)
  expect(await page.locator('.shop-masthead').evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual((await page.getByRole('heading', {name:'FAQ'}).first().boundingBox())!.y)
})

test('Gifts never opens a different department while the current set loads', async ({ page, baseURL }) => {
  await storefront(page, baseURL)
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route(url => url.searchParams.get('sku') === 'PERF-DISCOVERY', async route => {
    await held
    await route.fallback()
  })
  await page.goto('/?lang=en')
  const shelf = page.getByRole('main').getByRole('navigation', { name: 'Departments' })
  await expect(shelf.getByText('Gifts')).toBeVisible()
  const link = shelf.getByRole('link', { name: 'Gifts' })
  try {
    expect(await link.count()).toBe(0)
  } finally {
    release()
  }
  await expect(link).toHaveAttribute('href', '/products/gift-test')

  // A previous visit must not supply a stale destination while Back revalidates it.
  await shelf.getByRole('link', { name: 'Perfumes' }).click()
  await expect(page).toHaveURL(/category_slug=perfumes/)
  await expect(page.getByRole('main').getByRole('heading', { name: 'perfumes', level: 1 })).toBeVisible()
  let finish!: () => void
  const removal = new Promise<void>(resolve => { finish = resolve })
  await page.route(url => url.searchParams.get('sku') === 'PERF-DISCOVERY', async route => {
    await removal
    await route.fulfill({ json: { ok: true, data: [], total: 0 } })
  })
  const lookup = page.waitForRequest(req => new URL(req.url()).searchParams.get('sku') === 'PERF-DISCOVERY')
  await page.goBack()
  await lookup
  try {
    await expect(shelf.getByText('Gifts')).toBeVisible()
    expect(await link.count()).toBe(0)
    expect(await page.locator('a[href="/products/gift-test"]').filter({ hasText: 'Gifts' }).count()).toBe(0)
  } finally {
    finish()
  }
})

test('Back clears a previous department error when the homepage loads successfully', async ({ page, baseURL }) => {
  await storefront(page, baseURL)
  await page.goto('/?lang=en')
  const shelf = page.getByRole('main').getByRole('navigation', { name: 'Departments' })
  const gifts = shelf.getByRole('link', { name: 'Gifts' })
  await expect(gifts).toHaveAttribute('href', '/products/gift-test')

  let failures = 0
  await page.route('**/api/categories', async route => {
    await route.fulfill({ status: 503, json: { ok: false } })
    failures++
  })
  await shelf.getByRole('link', { name: 'Perfumes' }).click()
  await expect(page.getByRole('alert')).toHaveText('Failed to load categories')
  // Both the catalogue and shared navigation exhaust their three attempts.
  await expect.poll(() => failures).toBeGreaterThanOrEqual(6)
  await page.route('**/api/categories', route => route.fulfill({ json: { ok: true, data: [
    ...categories, { id: 10, slug: 'gifts', name_en: 'Gifts', name_ar: 'الهدايا' },
  ] } }))
  await page.goBack()
  await expect(gifts).toHaveAttribute('href', '/products?category_slug=gifts')
  await expect(page.locator('#discovery .home-primary')).toHaveAttribute('href', '/products/gift-test')
  await expect(page.getByText('Failed to load products')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Retry' })).toHaveCount(0)
})

test('a late Gifts category takes priority over Discovery without moving a menu target', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await storefront(page, baseURL)
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/categories', async route => {
    await held
    await route.fulfill({ json: { ok: true, data: [...categories, { id: 10, slug: 'gifts', name_en: 'Gifts', name_ar: 'الهدايا' }] } })
  })
  await page.goto('/?lang=en')
  await expect(page.locator('#discovery')).toBeAttached()
  const gift = page.locator('main .home-departments a').filter({ hasText: 'Gifts' })
  await page.locator('#store-menu').click()
  const menu = page.getByRole('dialog')
  const all = menu.getByRole('link', { name: 'All products' })
  const initial = (await all.boundingBox())!
  expect.soft(await gift.count()).toBe(0)
  release()
  const target = '/products?category_slug=gifts'
  await expect(menu.getByRole('link', { name: 'Gifts' })).toHaveAttribute('href', target)
  await expect.soft(gift).toHaveAttribute('href', target)
  await expect(page.locator('footer a').filter({ hasText: 'Gifts' })).toHaveAttribute('href', target)
  await page.mouse.click(initial.x + 30, initial.y + initial.height / 2)
  await expect(page).toHaveURL(/\/products$/)
  await expect(page.locator('.g1-collection-head')).toBeVisible()
  let finish!: () => void
  const refreshing = new Promise<void>(resolve => { finish = resolve })
  await page.route('**/api/categories', async route => {
    await refreshing
    await route.fulfill({ json: { ok: true, data: categories } })
  })
  await page.goBack()
  await expect(page.locator('#discovery')).toBeAttached()
  try {
    expect(await gift.count()).toBe(0)
    expect(await page.locator(`a[href="${target}"]`).count()).toBe(0)
  } finally {
    finish()
  }
  await expect(gift).toHaveAttribute('href', '/products/gift-test')
})

test('the published offer uses its own caption, destination and catalogue price', async ({ page, baseURL }) => {
  await storefront(page, baseURL, { ...houseHero, destination: { type: 'product', id: 4 },
    en: { title: 'A winter gift', cta: 'See the box', alt: 'The winter gift' } })
  let publish!: () => void
  const released = new Promise<void>(resolve => { publish = resolve })
  await page.route('**/api/homepage', async route => { await released; await route.fallback() })
  await page.goto('/?lang=en')
  try {
    await expect(page.getByRole('heading', { name: 'Saffron Musk' })).toHaveCount(0)
    expect(await page.getByRole('contentinfo').evaluate(footer => footer.getBoundingClientRect().top >= innerHeight)).toBe(true)
  } finally { publish() }
  const hero = page.getByRole('region', { name: 'A winter gift' })
  await expect(hero.getByRole('heading', { level: 1 })).toHaveText('A winter gift')
  await expect(hero.getByRole('link', { name: 'See the box' })).toHaveAttribute('href', '/products/gift-test')
  await expect(hero).toContainText('19.456')
})

test('desktop pauses behind a modal, resumes and respects a manual pause across rotation', async ({ page, baseURL }) => {
  await storefront(page, baseURL, houseFilm, true)
  // Exercise browser playback signals independently of installed H.264 codecs.
  await page.addInitScript(() => {
    const active = new WeakSet<HTMLVideoElement>()
    Object.defineProperties(HTMLVideoElement.prototype, {
      paused: { get() { return !active.has(this) } },
      play: { value() { active.add(this); this.dispatchEvent(new Event('playing')); return Promise.resolve() } },
      pause: { value() { active.delete(this); this.dispatchEvent(new Event('pause')) } },
    })
  })
  await page.goto('/?lang=en')
  const hero = page.getByRole('region', { name: 'Saffron Musk' })
  const pause = hero.getByRole('button', { name: 'Pause video' })
  const play = hero.getByRole('button', { name: 'Play video' })
  await expect(pause).toBeVisible()
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(play).toBeVisible()
  await page.evaluate(() => {
    Reflect.deleteProperty(document, 'hidden')
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(pause).toBeVisible()
  await page.evaluate(() => document.body.appendChild(document.createElement('dialog')).showModal())
  await expect(page.locator('main video')).toHaveJSProperty('paused', true)
  await page.keyboard.press('Escape')
  await pause.click()
  await expect(play).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(hero.getByRole('img')).toHaveJSProperty('currentSrc', `${baseURL}/g1/portrait.webp`)
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(hero.getByRole('img')).toHaveJSProperty('currentSrc', `${baseURL}/g1/horizon.webp`)
  await expect(play).toBeVisible()
  await expect(hero.locator('video[src]')).toHaveCount(0)
})

for (const setting of ['off', 'reduce', 'saveData', 'phone-still'] as const) {
  test(`poster only before interaction: ${setting}`, async ({ page, baseURL }) => {
    const phone = setting === 'phone-still'
    if (phone) await page.setViewportSize({ width: 390, height: 844 })
    if (setting === 'reduce') await page.emulateMedia({ reducedMotion: 'reduce' })
    if (setting === 'saveData') await page.addInitScript(() => {
      Object.defineProperty(navigator, 'connection', { value: Object.assign(new EventTarget(), { saveData: true }) })
    })
    await storefront(page, baseURL, phone ? { ...houseFilm, mobile: houseHero.desk } : houseFilm, setting !== 'off')
    await page.goto('/?lang=en')
    const hero = page.getByRole('region', { name: 'Saffron Musk' })
    await expect(hero.getByRole('link')).toHaveAttribute('href', '/products/saffron-test', { timeout: 10000 })
    await expect(hero.getByRole('button')).toHaveCount(phone || setting === 'off' ? 0 : 1)
    await expect(hero.locator('video')).toHaveCount(0)
  })
}

test('a phone can pause a requested film before the first frame', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await storefront(page, baseURL, houseFilm, true)
  await page.addInitScript(() => {
    const pending = new WeakSet<HTMLVideoElement>()
    Object.defineProperties(HTMLVideoElement.prototype, {
      paused: { get() { return !pending.has(this) } },
      play: { value() { pending.add(this); return new Promise<void>(() => {}) } },
      pause: { value() { pending.delete(this); this.dispatchEvent(new Event('pause')) } },
    })
  })
  await page.goto('/?lang=en')
  const control = page.locator('.home-video-button')
  await control.press('Enter')
  await expect(control).toHaveAccessibleName('Pause video')
  await expect(page.locator('video')).toHaveAttribute('data-playing', 'false')
  await control.press('Space')
  await expect(control).toHaveAccessibleName('Play video')
  await expect(page.locator('video')).toHaveJSProperty('paused', true)
  await page.locator('video').evaluate(video => video.dispatchEvent(new Event('error')))
  await expect(control).toHaveAccessibleName('Play video')
  await expect(page.locator('.home-film-error')).toHaveCount(0)
  await control.press('Enter')
  await expect(control).toHaveAccessibleName('Pause video')
})

test('a phone waits for activation and keeps the offer when the separate film fails', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 320, height: 844 })
  // The native media pipeline can bypass browser request interception. This
  // phone file is absent on the isolated server as well as in the fixture.
  const missing = '/api/homepage/media/00000000-0000-4000-8000-000000000000.mp4'
  const title = 'The winter fragrances of Al Mubarakiya'
  await storefront(page, baseURL, { ...houseFilm, en: { ...houseFilm.en, title }, mobile: { ...houseHero.desk, video: missing } }, true)
  await page.route(`**${missing}`, route => route.fulfill({ status: 404 }))
  await page.goto('/?lang=en')
  const hero = page.getByRole('region', { name: title })
  const poster = hero.getByRole('img')
  await expect(poster).toHaveJSProperty('currentSrc', `${baseURL}/g1/portrait.webp`)
  await expect(hero.getByRole('link')).toHaveAttribute('href', '/products/saffron-test')
  await expect(hero).toContainText('17.321')
  await expect(hero.locator('video')).toHaveCount(0)
  await hero.getByRole('button', { name: 'Play video' }).press('Enter')
  await expect(hero.getByRole('status')).toContainText('Video unavailable')
  await expect(hero.getByRole('button', { name: 'Retry' })).toBeFocused()
  await page.evaluate(() => document.fonts.ready)
  const heading = (await hero.getByRole('heading').boundingBox())!
  const notice = (await hero.getByRole('status').boundingBox())!
  expect(notice.y).toBeGreaterThanOrEqual(heading.y + heading.height)
  const offer = (await hero.getByRole('link').boundingBox())!
  expect(notice.y).toBeGreaterThanOrEqual(offer.y + offer.height)
  await expect(hero.locator('video')).toHaveAttribute('src', missing)
  await expect(poster).toBeVisible()
  await expect(hero.getByRole('link')).toBeVisible()
})

for (const locale of ['en', 'ar']) {
  test(`all six departments fit the phone opening and gifts use the current Discovery URL in ${locale}`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await storefront(page, baseURL)
    await page.goto(`/?lang=${locale}`)
    const main = page.getByRole('main')
    const links = main.getByRole('navigation').first().getByRole('link')
    await expect(links).toHaveCount(6)
    await expect(links.last()).toHaveAttribute('href', '/products/gift-test')
    for (const [index, slug] of categorySlugs.entries()) {
      await expect(links.nth(index)).toHaveAttribute('href', `/products?category_slug=${slug}`)
    }
    await page.evaluate(() => document.fonts.ready)
    const bottom = await links.evaluateAll(items => Math.max(...items.map(el => el.getBoundingClientRect().bottom)))
    const top = await main.evaluate(el => el.getBoundingClientRect().top)
    expect(bottom - top).toBeLessThanOrEqual(844)
    await expect(page.locator('#discovery')).toContainText(locale === 'en' ? '19.456' : '١٩٫٤٥٦')
    await expect(page.locator('#discovery a[href="/products/signature-test"]')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  })
}

test('changing an oil updates its unit cost, product link and saved selection', async ({ page, baseURL }) => {
  await storefront(page, baseURL)
  await page.goto('/?lang=en')
  const comparison = page.getByRole('region', { name: 'Oud, musk or rose?' })
  await expect(comparison).toContainText('8.669')
  await comparison.getByRole('button', { name: 'Change oils' }).click()
  const dialog = page.getByRole('dialog', { name: 'Compare oils' })
  await dialog.getByRole('combobox').first().selectOption({ label: 'Sample OUD-SECOND' })
  await dialog.getByRole('button', { name: 'View comparison' }).click()
  await expect(comparison.getByRole('link', { name: /OUD-SECOND/ })).toHaveAttribute('href', '/products/second-oud')
  await expect(comparison).toContainText('2.000 KWD')
  await page.reload()
  await expect(comparison.getByRole('link', { name: /OUD-SECOND/ })).toBeVisible()
})

test('a direct comparison link scrolls to the requested oil after catalogue loading', async ({ page, baseURL }) => {
  await storefront(page, baseURL)
  await page.goto('/?lang=en&compare=5#compare')
  const comparison = page.getByRole('region', { name: 'Oud, musk or rose?' })
  await expect(comparison.getByRole('link', { name: /OUD-SECOND/ })).toBeInViewport()
  await comparison.getByRole('button', { name: /Change Sample OUD-SECOND/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: /ROSE-ISTANBUL/ }).click()
  await expect(page).toHaveURL(/\/\?lang=en#compare$/)
  await page.reload()
  await expect(comparison.getByRole('link', { name: /ROSE-ISTANBUL/ })).toBeInViewport()
  await expect(comparison.getByRole('link', { name: /OUD-SECOND/ })).toHaveCount(0)
})

test('the comparison uses the volume and link of the single variant', async ({ page, baseURL }) => {
  await storefront(page, baseURL)
  const oil = { ...products[4], price: 9.125, has_variants: true, volume: '12 ml',
    single_variant: { id: 73, name_en: '3 ml', name_ar: '٣ مل' } }
  const newer = Array.from({ length: 100 }, (_, index) => ({ ...products[1], id: 100 + index }))
  await page.route(url => url.searchParams.get('category_slug') === 'oud-oils', route => {
    const params = new URL(route.request().url()).searchParams
    const data = params.get('ids') === '5' ? [oil] : newer
    return route.fulfill({ json: { ok: true, data, total: data.length } })
  })
  await page.goto('/?lang=en&compare=5#compare')
  const row = page.locator('#compare article').filter({ hasText: 'OUD-SECOND' })
  await expect(row.getByRole('link')).toHaveAttribute('href', '/products/second-oud?variant=73')
  await expect(row).toContainText('3 ml')
  await expect(row).toContainText('3.042 KWD')
  await page.getByRole('button', { name: 'Change oils', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('combobox').last()).toHaveValue('5')
  await page.getByRole('button', { name: 'View comparison' }).click()
  await expect(page).toHaveURL(/\/\?lang=en#compare$/)
  await page.reload()
  await expect(row.getByRole('link')).toHaveAttribute('href', '/products/second-oud?variant=73')
})

test('a separate phone poster follows its own crop and the current category slug', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await storefront(page, baseURL, {
    ...houseFilm,
    desk: { ...houseFilm.desk, poster: { url: '/g1/wood.webp', width: 1240, height: 698 } },
    mobile: { poster: { url: '/g1/discovery.webp', width: 960, height: 960 }, video: null, x: 25, y: 75 },
    en: { title: 'The weekend collection', cta: 'Shop this collection', alt: 'A selection of oils' },
    destination: { type: 'category', id: 2 },
  }, true)
  await page.goto('/?lang=en')
  const hero = page.getByRole('region', { name: 'The weekend collection' })
  const image = hero.getByRole('img', { name: 'A selection of oils' })
  await expect(image).toHaveJSProperty('currentSrc', `${baseURL}/g1/discovery.webp`)
  await expect(image).toHaveCSS('object-position', '25% 75%')
  await expect(hero.getByRole('link')).toHaveAttribute('href', '/products?category_slug=oud-oils')
  await expect(hero.getByRole('button')).toHaveCount(0)
})

test('a campaign link shows its own sections and search text, and an ended campaign leads back to the shop', async ({ page, baseURL }) => {
  await storefront(page, baseURL)
  const search = { title: { ar: 'عروض رمضان', en: 'Ramadan offers' }, description: { ar: 'عود وبخور', en: 'Oud and bakhoor' } }
  let status = 200
  // The server puts search tags in the first response. They must not outlive the page.
  await page.route('**/p/ramadan-2027?lang=en', async route => {
    const response = await route.fetch()
    const html = (await response.text()).replace('<meta name="description"', '<meta data-served name="description"')
      .replace('</head>', '<link data-served rel="canonical" href="https://shop.test/old" /></head>')
    return route.fulfill({ response, body: html })
  })
  await page.route('**/api/pages/ramadan-2027', route => route.fulfill({ status, json: status === 200
    ? { ok: true, data: { sections: originalSections().slice(1), search } } : { ok: false, error: 'No page' } }))
  await page.goto('/p/ramadan-2027?lang=en')
  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { level: 1, name: 'Ramadan offers' })).toBeAttached()
  await expect(page).toHaveTitle('Ramadan offers')
  await main.getByRole('button', { name: 'Do you deliver within Kuwait?' }).click()
  await expect(main.getByRole('region', { name: 'Do you deliver within Kuwait?' })).toBeVisible()
  // The homepage catalogue stays on the homepage.
  await expect(main.getByRole('heading', { name: 'The house collection' })).toHaveCount(0)
  await page.getByRole('banner').getByRole('button', { name: 'Switch to Arabic' }).click()
  await expect(page).toHaveTitle('عروض رمضان')
  await expect(page.locator('meta[name=description]')).toHaveAttribute('content', 'عود وبخور')
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', /\/p\/ramadan-2027$/)

  status = 404
  await page.goto('/p/ramadan-2027?lang=en')
  await expect(main.getByRole('heading', { name: 'الصفحة غير موجودة' })).toBeVisible()
  await expect(main.getByRole('link', { name: 'العودة للرئيسية' })).toHaveAttribute('href', '/')
  await main.getByRole('link', { name: 'تصفح المنتجات' }).click()
  await expect(page).toHaveURL(/\/products$/)
  await expect(main.getByRole('heading', { name: 'الصفحة غير موجودة' })).toHaveCount(0)

  // Coming back asks the server again. A failure needs its own title and a way to retry.
  status = 429
  await page.goBack()
  await expect(page).toHaveTitle(/فشل تحميل البيانات/)
  status = 200
  await main.getByRole('button', { name: 'إعادة المحاولة' }).press('Enter')
  await expect(page).toHaveTitle('عروض رمضان')
})

const homeSearch = { title: { ar: 'متجر العطور', en: 'English store' }, description: { ar: 'تسوق العطور', en: '' } }
// Answers the first request as the server does once staff have set the search text. It is always in Arabic
// here, as it is when only the browser knows the saved language.
async function serveHomeSearch(page: Page, search = homeSearch) {
  const snapshot = JSON.stringify({ sections: originalSections(), search })
  await page.route(url => url.pathname === '/', async route => {
    const response = await route.fetch()
    const html = (await response.text()).replace(/<title>[^<]*/, `<title data-served>${search.title.ar}`)
      .replace(/<meta name="description" content="[^"]*/, `<meta data-served name="description" content="${search.description.ar}`)
      .replace('<div id="root"></div>', () => `<div id="root"><script id="published-home" type="application/json">${snapshot}</script></div>`)
    return route.fulfill({ response, body: html })
  })
}

test('homepage search text is current after a shopper leaves and returns', async ({ page, baseURL }) => {
  await storefront(page, baseURL)
  await serveHomeSearch(page)
  let search = homeSearch
  await page.route('**/api/homepage', route => route.fulfill({ json: { ok: true, data: originalSections(), search } }))
  await page.goto('/')
  await expect(page).toHaveTitle('متجر العطور')
  await page.getByRole('banner').getByRole('button', { name: 'التبديل إلى الإنجليزية' }).click()
  await expect(page).toHaveTitle('English store')
  for (const [title, leave] of [['Back', () => page.goBack()], ['Logo', () => page.locator('.shop-wordmark').first().click()]] as const) {
    await page.getByRole('banner').getByRole('link', { name: 'Cart' }).click()
    await expect(page).toHaveTitle(/Cart/)
    // Staff can change the text while the shopper is on another page.
    search = { ...homeSearch, title: { ...homeSearch.title, en: title } }
    await leave()
    await expect(page).toHaveTitle(title)
    await expect(page.locator('meta[name=description]')).toHaveCount(0)
  }
})

test('homepage search text follows the language, and a blank description leaves nothing behind', async ({ page, baseURL }) => {
  await storefront(page, baseURL)
  await serveHomeSearch(page)
  await page.goto('/')
  await expect(page).toHaveTitle('متجر العطور')
  await expect(page.locator('meta[name=description]')).toHaveAttribute('content', 'تسوق العطور')
  await page.getByRole('banner').getByRole('button', { name: 'التبديل إلى الإنجليزية' }).click()
  await expect(page).toHaveTitle('English store')
  await expect(page.locator('meta[name=description]')).toHaveCount(0)
  await page.reload()
  await expect(page).toHaveTitle('English store')
  await expect(page.locator('meta[name=description]')).toHaveCount(0)
})
