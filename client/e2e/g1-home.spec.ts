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

test('the homepage drops missing category links after a rename and a deletion', async ({ page, baseURL }) => {
  await storefront(page, baseURL)
  const current = categories.filter(c => c.slug !== 'incense').map(c => c.slug === 'musk-oils' ? { ...c, slug: 'musk-collection' } : c)
  await page.route('**/api/categories', route => route.fulfill({ json: { ok: true, data: current } }))
  await page.goto('/?lang=en')
  const links = page.locator('main .home-departments a')
  await expect(links.last()).toHaveAttribute('href', '/products/gift-test')
  expect(await links.evaluateAll(items => items.map(item => item.getAttribute('href')))).toEqual([
    '/products?category_slug=perfumes', '/products?category_slug=oud-oils', '/products?category_slug=flower-oils', '/products/gift-test',
  ])
})

test('Gifts never opens a different department while the current set loads', async ({ page, baseURL }) => {
  await storefront(page, baseURL)
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route(url => url.searchParams.get('sku') === 'PERF-DISCOVERY', async route => {
    await held
    await route.fallback()
  })
  const perfumes = page.waitForResponse(res => /category_slug=perfumes.*limit=100/.test(res.url()))
  await page.goto('/?lang=en')
  const shelf = page.getByRole('main').getByRole('navigation', { name: 'Departments' })
  await expect(shelf.getByText('Gifts')).toBeVisible()
  const link = shelf.getByRole('link', { name: 'Gifts' })
  const bottle = page.locator('#discovery a[href="/products/signature-test"]')
  try {
    expect(await link.count()).toBe(0)
    // The whole section goes if there is no set, so its links must not take focus before then.
    await perfumes
    await page.waitForTimeout(300)
    expect(await bottle.count()).toBe(0)
  } finally {
    release()
  }
  await expect(link).toHaveAttribute('href', '/products/gift-test')
  await expect(bottle).toBeVisible()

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

test('a published hero falls back to the catalogue when its product slug becomes a product ID', async ({ page, baseURL }) => {
  await storefront(page, baseURL, { ...houseHero, destination: { type: 'product', id: 4 } })
  await page.route('**/api/products/4', route => route.fulfill({ json: { ok: true, data: { ...products[3], slug: '1' } } }))
  await page.goto('/?lang=en')
  const hero = page.getByRole('region', { name: 'Saffron Musk' })
  await expect(hero.getByRole('link')).toHaveAttribute('href', '/products')
  await expect(hero).not.toContainText('19.456')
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

for (const result of ['arrive', 'are missing', 'fail'] as const) for (const [width, lang] of [[390, 'ar'], [1440, 'en']] as const) {
  test(`the closing questions stay in place when the blocks above them ${result} in ${lang} at ${width}px`, async ({ page, baseURL }) => {
    await storefront(page, baseURL)
    // Safari has no scroll anchoring to hide the movement.
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.overflowAnchor = 'none' }))
    const gate = Promise.withResolvers<void>()
    let retried = false
    await page.route(url => url.pathname.startsWith('/api/products'), async route => {
      await gate.promise
      if (result === 'arrive' || retried) return route.fallback()
      return route.fulfill(result === 'fail' ? { status: 400, json: { ok: false } } : { json: { ok: true, data: [], total: 0 } })
    })
    await page.setViewportSize({ width, height: 844 })
    await page.goto(`/?lang=${lang}`)
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    // The Instagram feed takes its own height at once.
    await expect(page.locator('.home-more .animate-pulse')).toHaveCount(0)
    const questions = page.getByRole('main').getByRole('button', { expanded: false }).first()
    // Every late block is above the screen.
    await questions.evaluate(async el => {
      await document.fonts.ready
      el.scrollIntoView({ block: 'start', behavior: 'instant' })
    })
    const before = (await questions.boundingBox())!.y
    const settled = async (blocks: number) => {
      await expect(page.locator('main [aria-busy=true], main .animate-pulse')).toHaveCount(0)
      await expect(page.locator('#compare, #discovery')).toHaveCount(blocks)
      // Blocks give back the height they held once scrolling stops.
      await expect(page.locator('main [style*="min-height"], main [style*="max-height"]')).toHaveCount(0)
      expect(Math.abs((await questions.boundingBox())!.y - before)).toBeLessThan(2)
    }
    gate.resolve()
    await settled(result === 'arrive' ? 2 : 0)
    if (result !== 'fail') return
    retried = true
    await page.locator('.home-retry button').evaluate((button: HTMLButtonElement) => button.click())
    await settled(2)
  })
}

for (const pause of [600, 0]) for (const [width, lang] of [[390, 'ar'], [1440, 'en']] as const) {
  test(`late Instagram posts all appear on the way down to the questions ${pause ? 'with' : 'without'} pauses in ${lang} at ${width}px`, async ({ page, baseURL }) => {
    await storefront(page, baseURL)
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.overflowAnchor = 'none' }))
    const gate = Promise.withResolvers<void>()
    await page.route('**/api/instagram/posts', async route => {
      await gate.promise
      await route.fulfill({ json: { ok: true, data: Array.from({ length: 12 }, (_, id) => ({ id, permalink: '#' })) } })
    })
    await page.setViewportSize({ width, height: 844 })
    await page.goto(`/?lang=${lang}`)
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    await expect(page.locator('main [aria-busy=true]')).toHaveCount(0)
    const feed = page.locator('.home-more > section').last()
    const questions = page.locator('section.home-more')
    // At least half of each placeholder is on screen, so the end of the last row is too.
    const first = await feed.locator('.grid').evaluate(async el => {
      await document.fonts.ready
      scrollBy({ top: el.getBoundingClientRect().bottom - 700, behavior: 'instant' })
      const seen = new Set<number>()
      const look = () => {
        for (const [i, link] of document.querySelectorAll('.home-more a[href="#"]').entries()) {
          const { top, bottom, height } = link.getBoundingClientRect()
          const cut = link.closest('[style*="max-height"]')?.getBoundingClientRect().bottom ?? innerHeight
          if (Math.min(bottom, innerHeight, cut) - Math.max(top, 0) > height / 2) seen.add(i + 1)
        }
        requestAnimationFrame(look)
      }
      look()
      Object.assign(window, { seen })
      return el.getBoundingClientRect().top
    })
    gate.resolve()
    const posts = feed.locator('.grid > a')
    await expect(posts).toHaveCount(12)
    expect(Math.abs((await posts.first().boundingBox())!.y - first)).toBeLessThan(2)
    await page.mouse.move(width / 2, 500)
    await expect(async () => {
      await page.mouse.wheel(0, 100)
      await page.waitForTimeout(pause || 50)
      expect((await questions.boundingBox())!.y).toBeLessThan(100)
    }).toPass({ intervals: [0], timeout: 25000 })
    expect(await page.evaluate(() => [...(window as unknown as { seen: Set<number> }).seen].sort((a, b) => a - b)))
      .toEqual(Array.from({ length: 12 }, (_, i) => i + 1))
  })
}

for (const [name, lang, width, target, blocks, bottom] of [
  ['every block fails', 'en', 390, '#compare', /^\/api\/(products|instagram|categories)/, undefined],
  // A strip of the house cards and of the Discovery Set stays visible on either side.
  ['only the oils fail', 'ar', 390, '#compare', /category_slug=\w+-oils/, 814],
  ['there are no Instagram posts', 'en', 1440, '.home-more > section:last-child', /^\/api\/instagram/, undefined],
] as const) {
  test(`the screen does not stay blank when ${name}`, async ({ page, baseURL }) => {
    await storefront(page, baseURL)
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.overflowAnchor = 'none' }))
    const gate = Promise.withResolvers<void>()
    await page.route(url => blocks.test(url.pathname + url.search), async route => {
      await gate.promise
      await route.fulfill(width === 390 ? { status: 400, json: { ok: false } } : { json: { ok: true, data: [] } })
    })
    await page.setViewportSize({ width, height: 844 })
    await page.goto(`/?lang=${lang}`)
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    await page.locator(target).evaluate(async (el, bottom) => {
      await document.fonts.ready
      if (bottom) scrollBy({ top: el.getBoundingClientRect().bottom - bottom, behavior: 'instant' })
      else el.scrollIntoView({ block: 'center', behavior: 'instant' })
    }, bottom)
    // The tallest part of the screen without text, a picture or a control.
    const blank = () => page.evaluate(() => {
      const boxes = [...document.querySelectorAll('main :is(h2, h3, p, a, button, img), footer :is(h2, a, button, address, img)')]
        .filter(el => el.checkVisibility({ visibilityProperty: true })).map(el => el.getBoundingClientRect())
        .filter(box => box.height > 1 && box.bottom > 0 && box.top < innerHeight).sort((a, b) => a.top - b.top)
      let end = 0
      let tallest = 0
      for (const { top, bottom } of boxes) {
        tallest = Math.max(tallest, top - end)
        end = Math.max(end, bottom)
      }
      return Math.max(tallest, innerHeight - end)
    })
    gate.resolve()
    await expect(page.locator('main [aria-busy=true], main .animate-pulse')).toHaveCount(0)
    await expect.poll(blank).toBeLessThan(300)
    await page.evaluate(() => scrollBy({ top: 300, behavior: 'instant' }))
    await expect.poll(blank).toBeLessThan(300)
  })
}

test('the space of missing oils closes while the shopper keeps scrolling down', async ({ page, baseURL }) => {
  await storefront(page, baseURL)
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.overflowAnchor = 'none' }))
  const gate = Promise.withResolvers<void>()
  await page.route(url => /category_slug=\w+-oils/.test(url.search), async route => {
    await gate.promise
    await route.fulfill({ json: { ok: true, data: [] } })
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?lang=ar')
  await expect(page.locator('#discovery a[href="/products/signature-test"]')).toBeVisible()
  await page.locator('#compare').evaluate(async el => {
    await document.fonts.ready
    scrollBy({ top: el.getBoundingClientRect().top + 100, behavior: 'instant' })
  })
  // The steps are too close together to count as a pause.
  await page.evaluate(() => new Promise<void>(started => {
    const missing = () => !document.querySelector('#compare')
    const empty = () => Math.min(document.querySelector('#discovery')!.getBoundingClientRect().top, innerHeight) -
      Math.max(document.querySelector('.home-shelf')!.getBoundingClientRect().bottom, 0)
    const state = { tallest: 0, steps: 0, landed: NaN }
    Object.assign(window, { state })
    const next = () => document.querySelector('#discovery')!.getBoundingClientRect().top
    let last = next()
    // Where the next section is right after the space closes, before another step moves it.
    const land = () => {
      const top = next()
      if (Number.isNaN(state.landed) && last - top > 100) state.landed = top
      last = top
    }
    const look = () => {
      land()
      if (missing()) state.tallest = Math.max(state.tallest, empty())
      if (state.steps < 10) requestAnimationFrame(look)
    }
    look()
    let before = 0
    const timer = setInterval(() => {
      land()
      scrollBy({ top: 20, behavior: 'instant' })
      if (++before === 3) started()
      if (missing() && ++state.steps === 10) clearInterval(timer)
    }, 50)
  }))
  gate.resolve()
  const state = () => page.evaluate(() => (window as unknown as { state: { tallest: number; steps: number; landed: number } }).state)
  await expect.poll(async () => (await state()).steps).toBe(10)
  expect((await state()).tallest).toBeLessThan(844 / 2)
  expect((await state()).landed).toBeGreaterThanOrEqual(0)
})

test('a missing Discovery Set does not take the services link past a shopper who scrolls down', async ({ page, baseURL }) => {
  await storefront(page, baseURL)
  const gate = Promise.withResolvers<void>()
  await page.route(url => url.searchParams.get('sku') === 'PERF-DISCOVERY', async route => {
    await gate.promise
    await route.fulfill({ json: { ok: true, data: [] } })
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?lang=ar')
  await expect(page.locator('.home-shelf[aria-busy=false]')).toBeVisible()
  await expect(page.locator('#compare[aria-busy=false]')).toBeVisible()
  await page.locator('.home-more a[href="/services"]').evaluate(async link => {
    await document.fonts.ready
    scrollBy({ top: link.getBoundingClientRect().top - innerHeight - 90, behavior: 'instant' })
  })
  await page.evaluate(() => new Promise<void>(started => {
    const link = document.querySelector('.home-more a[href="/services"]')!
    const state = { waiting: 0, seen: false, steps: 0 }
    Object.assign(window, { state })
    const look = () => {
      const { top, bottom } = link.getBoundingClientRect()
      if (document.querySelector('#discovery')) state.waiting = top
      state.seen ||= top >= 0 && bottom <= innerHeight
      if (state.steps < 10) requestAnimationFrame(look)
    }
    look()
    let before = 0
    // The steps are too close together to count as a pause.
    const timer = setInterval(() => {
      scrollBy({ top: 5, behavior: 'instant' })
      if (++before === 3) started()
      if (!document.querySelector('#discovery') && ++state.steps === 10) clearInterval(timer)
    }, 50)
  }))
  gate.resolve()
  const state = () => page.evaluate(() => (window as unknown as { state: { waiting: number; seen: boolean; steps: number } }).state)
  await expect.poll(async () => (await state()).steps).toBe(10)
  expect((await state()).waiting).toBeGreaterThanOrEqual(844)
  expect((await state()).seen).toBe(true)
})

test('Back to top arrives while the footer gives back its spare rows on a busy phone', async ({ page, baseURL }) => {
  await storefront(page, baseURL)
  const gate = Promise.withResolvers<void>()
  await page.route('**/api/categories', async route => {
    await gate.promise
    await route.fulfill({ json: { ok: true, data: [] } })
  })
  await page.addInitScript(product => localStorage.setItem('cart', JSON.stringify([{ product, quantity: 1 }])), products[0])
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/cart?lang=en')
  await expect(page.locator('.shop-footer-departments nav')).toBeVisible()
  await page.evaluate(async () => {
    await document.fonts.ready
    scrollTo(0, document.documentElement.scrollHeight)
  })
  const top = page.getByRole('button', { name: 'Back to top' })
  await expect(top).toBeVisible()
  gate.resolve()
  await expect(page.locator('footer [data-held]')).toHaveCount(1)
  await top.evaluate((button: HTMLElement) => {
    button.click()
    // Each stall outlasts the pause that marks the end of scrolling.
    let stalls = 8
    const stall = () => {
      const start = performance.now()
      while (performance.now() - start < 200);
      if (--stalls) requestAnimationFrame(stall)
    }
    requestAnimationFrame(stall)
  })
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
})

for (const result of ['are missing', 'fail'] as const) {
  test(`the Discovery Set text stays in place when the full bottles ${result}`, async ({ page, baseURL }) => {
    await storefront(page, baseURL)
    const gate = Promise.withResolvers<void>()
    await page.route(url => url.searchParams.get('category_slug') === 'perfumes' && url.searchParams.get('limit') === '100', async route => {
      await gate.promise
      await route.fulfill(result === 'fail' ? { status: 400, json: { ok: false } } : { json: { ok: true, data: [], total: 0 } })
    })
    await page.setViewportSize({ width: 1440, height: 844 })
    await page.goto('/?lang=en')
    const set = page.locator('#discovery')
    const title = set.getByRole('heading')
    await expect(set.getByRole('link', { name: 'Inside the set' })).toBeVisible()
    await set.evaluate(async el => {
      await document.fonts.ready
      el.scrollIntoView({ block: 'center', behavior: 'instant' })
    })
    const before = (await title.boundingBox())!.y
    gate.resolve()
    await expect(set).toHaveAttribute('aria-busy', 'false')
    // Longer than the pause after which spare space off screen goes.
    await page.waitForTimeout(600)
    expect(Math.abs((await title.boundingBox())!.y - before)).toBeLessThan(2)
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }))
    await expect(set.locator('.home-bottles')).toBeHidden()
  })
}

test('focus on the late Retry button shows it while the shopper is still scrolling', async ({ page, baseURL }) => {
  await storefront(page, baseURL)
  const gate = Promise.withResolvers<void>()
  await page.route('**/api/products/featured', async route => {
    await gate.promise
    await route.fulfill({ status: 400, json: { ok: false } })
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?lang=en')
  await expect(page.locator('main [aria-busy=true]')).toHaveCount(1)
  await page.locator('#collection').evaluate(async el => {
    await document.fonts.ready
    scrollBy({ top: el.getBoundingClientRect().top - 400, behavior: 'instant' })
    const scrolling = () => { dispatchEvent(new Event('scroll')); requestAnimationFrame(scrolling) }
    scrolling()
  })
  gate.resolve()
  const retry = page.locator('.home-retry button')
  await expect(retry).toBeAttached()
  await expect(page.locator('main [style*="max-height"]')).toHaveCount(1)
  await retry.focus()
  await expect(page.locator('main [style*="max-height"]')).toHaveCount(0)
  await expect(retry).toBeFocused()
  await expect(retry).toBeInViewport({ ratio: 0.99 })
})

for (const [width, lang] of [[390, 'ar'], [1440, 'en']] as const) {
  test(`late departments keep the end of the homepage in place in ${lang} at ${width}px`, async ({ page, baseURL }) => {
    await storefront(page, baseURL)
    const gate = Promise.withResolvers<void>()
    await page.route('**/api/categories', async route => { await gate.promise; await route.fallback() })
    const footer = page.getByRole('contentinfo')
    await page.setViewportSize({ width, height: 844 })
    await page.goto(`/?lang=${lang}`)
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    await expect(page.locator('main [aria-busy=true], main .animate-pulse')).toHaveCount(0)
    await page.evaluate(async () => {
      await document.fonts.ready
      scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })
    })
    // Blocks above the screen give back their spare height once scrolling stops.
    await expect(page.locator('main [style*="min-height"]')).toHaveCount(0)
    const before = (await footer.boundingBox())!.y
    gate.resolve()
    await expect(footer.getByRole('link', { name: 'musk-oils' })).toBeAttached()
    // Longer than the pause after which the footer tries to give back its spare row.
    await page.waitForTimeout(600)
    expect(Math.abs((await footer.boundingBox())!.y - before)).toBeLessThan(2)
  })
}

for (const path of ['/', '/cart']) {
  test(`the footer gives back the rows of missing departments off screen on ${path}`, async ({ page, baseURL }) => {
    await storefront(page, baseURL)
    // The router would return each new visit to the scroll position of the last one.
    await page.addInitScript(() => sessionStorage.clear())
    let gate = Promise.withResolvers<void>()
    let answer: typeof categories | null = null
    await page.route('**/api/categories', async route => {
      await gate.promise
      await route.fulfill(answer ? { json: { ok: true, data: answer } } : { status: 400, json: { ok: false } })
    })
    const footer = page.getByRole('contentinfo')
    const all = footer.getByRole('link', { name: 'All products' })
    const title = footer.getByRole('heading', { name: 'Shop', exact: true })
    const list = async () => (await all.boundingBox())!.y - (await title.boundingBox())!.y
    await page.setViewportSize({ width: 390, height: 500 })
    for (answer of [null, [], categories.slice(0, 2)]) {
      gate = Promise.withResolvers<void>()
      await page.goto(`${path}?lang=en`)
      await expect(page.locator('main [aria-busy=true], main .animate-pulse')).toHaveCount(0)
      await page.evaluate(() => document.fonts.ready)
      // The list in the middle of the screen, away from the end of the page.
      await all.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
      await expect(page.locator('main [style*="min-height"]')).toHaveCount(0)
      const reserved = await list()
      const before = (await all.boundingBox())!.y
      const replied = page.waitForResponse('**/api/categories')
      gate.resolve()
      await replied
      await expect(footer.locator('nav').first().getByRole('link', { name: /oils|perfumes/ })).toHaveCount(answer?.length ?? 0)
      // Longer than the pause after which spare space off screen goes.
      await page.waitForTimeout(600)
      expect(Math.abs((await all.boundingBox())!.y - before)).toBeLessThan(2)
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }))
      await expect.poll(list).toBeLessThan(reserved - 40)
    }
  })
}

test('returning to a homepage that does not open with the hero keeps the page in place', async ({ page, baseURL }) => {
  await storefront(page, baseURL)
  let gate = Promise.resolve()
  await page.route('**/api/homepage', async route => {
    await gate
    await route.fulfill({ json: { ok: true, data: originalSections().slice(1) } })
  })
  const main = page.getByRole('main')
  const top = () => main.evaluate(el => el.getBoundingClientRect().top)
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/?lang=en')
    await expect(main.getByRole('heading', { name: 'FAQ' })).toBeVisible()
    await page.getByRole('banner').getByRole('link', { name: 'Cart' }).click()
    await expect(page.getByRole('heading', { name: 'Your Cart', exact: true })).toBeVisible()
    const { promise, resolve } = Promise.withResolvers<void>()
    gate = promise
    await page.goBack()
    await expect(main.locator('[aria-busy=true]')).toBeVisible()
    const before = await top()
    resolve()
    await expect(main.getByRole('heading', { name: 'FAQ' })).toBeVisible()
    expect(await top()).toBe(before)
    const header = (await page.getByRole('banner').boundingBox())!
    expect((await main.locator('.home-departments').boundingBox())!.y).toBeGreaterThanOrEqual(header.y + header.height)
  }
})

async function returnToHome(page: Page, baseURL: string | undefined) {
  await storefront(page, baseURL)
  let gate = Promise.resolve()
  const title = { ar: 'مختارات', en: 'Picks' }
  await page.route('**/api/homepage', route => route.fulfill({ json: { ok: true, data: [
    ...originalSections().slice(0, 1),
    { type: 'product-row', hidden: false, content: { title, place: 1, path: '/products', products: products.slice(0, 4) } },
    { type: 'reviews', hidden: false, content: { title: { ar: 'آراء', en: 'Opinions' }, place: 1, reviews: [
      { id: 1, rating: 5, comment: 'Lovely', name: { ar: null, en: null }, at: '2026-01-01', product: products[2] },
    ] } },
  ] } }))
  await page.route(url => /^\/api\/(products|instagram)/.test(url.pathname), async route => {
    await gate
    const [slug, list] = new URL(route.request().url()).pathname.split('/').slice(3)
    const product = !list && products.find(p => p.slug === slug)
    return product ? route.fulfill({ json: { ok: true, data: product } }) : route.fallback()
  })
  const loaded = () => expect(page.locator('main [aria-busy=true], main .home-more .animate-pulse')).toHaveCount(0)
  return {
    loaded,
    // Holds the catalogue back until the returned function runs.
    back: async (waiting = '.home-shelf[aria-busy=true]') => {
      // The address changes before the product is drawn. Until then the homepage is still open.
      await expect(page.locator('.home-page')).toHaveCount(0)
      const { promise, resolve } = Promise.withResolvers<void>()
      gate = promise
      await page.goBack()
      await expect(page.locator(waiting)).toBeAttached()
      return resolve
    },
    // The footer keeps a shopper at the end of the page when its links arrive, which would cancel the key (#197).
    pressHome: async () => {
      await expect(page.locator('.shop-footer-departments').getByRole('link', { name: 'flower-oils' })).toBeVisible()
      await page.keyboard.press('Home')
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
    },
  }
}

for (const [name, selector, lang, width, open] of [
  ['house card', '.home-shelf .g1-piece-link', 'ar', 390, 'click'],
  ['house card', '.home-shelf .g1-piece-link', 'en', 390, 'click'],
  ['house card', '.home-shelf .g1-piece-link', 'ar', 1440, 'click'],
  ['house card', '.home-shelf .g1-piece-link', 'en', 1440, 'click'],
  ['product row card', '.home-row .g1-piece-link', 'ar', 390, 'Enter'],
  ['review', '.home-reviews .home-review-by a', 'en', 1440, 'click'],
] as const) {
  test(`Back returns to the opened ${name} in ${lang} at ${width}px`, async ({ page, baseURL }) => {
    const { loaded, back } = await returnToHome(page, baseURL)
    await page.setViewportSize({ width, height: 844 })
    await page.goto(`/?lang=${lang}`)
    const link = page.getByRole('main').locator(selector).last()
    await loaded()
    await link.scrollIntoViewIfNeeded()
    if (open === 'click') await link.click()
    else await link.press(open)
    await expect(page.getByRole('main').getByRole('heading', { level: 1, name: /Sample|عينة/ })).toBeVisible()
    const answer = await back()
    answer()
    await loaded()
    await expect(link).toBeFocused()
    await expect(link).toBeInViewport({ ratio: 0.5 })
  })
}

for (const [name, act] of [
  ['scrolls', async (page: Page) => {
    const y = await page.evaluate(() => scrollY)
    await page.mouse.wheel(0, -200)
    await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(y)
  }],
  ['taps', (page: Page) => page.locator('.home-page').dispatchEvent('pointerdown')],
  ['types', (page: Page) => page.keyboard.press('Shift')],
  // A tap on the iPhone status bar sends no other event.
  ['only moves the page', (page: Page) => page.evaluate(() => scrollBy({ top: -200, behavior: 'instant' }))],
] as const) {
  test(`a shopper who ${name} after Back is not pulled to the opened card`, async ({ page, baseURL }) => {
    const { loaded, back } = await returnToHome(page, baseURL)
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.overflowAnchor = 'none' }))
    await page.goto('/?lang=en')
    const card = page.locator('.home-shelf .g1-piece-link').last()
    for (const moment of ['before', 'after']) {
      await loaded()
      await card.click()
      await expect(page).toHaveURL(/\/products\//)
      const answer = await back()
      await page.mouse.move(200, 300)
      if (moment === 'before') {
        await act(page)
        answer()
        await loaded()
        await expect(card).not.toBeFocused()
      } else {
        answer()
        await loaded()
        await expect(card).toBeFocused()
        await act(page)
      }
      // A late block that pushes the card off the screen must not bring the shopper back to it.
      await page.locator('.home-page > :first-child').evaluate(async (el: HTMLElement) => {
        const frames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        await frames()
        el.style.marginBottom = '1500px'
        await frames()
      })
      await expect(card).not.toBeInViewport()
      await page.locator('.home-page > :first-child').evaluate((el: HTMLElement) => { el.style.marginBottom = '' })
    }
  })
}

for (const [name, selector] of [
  ['house card', '.home-shelf .g1-piece-link'],
  ['product row card', '.home-row .g1-piece-link'],
  ['review', '.home-reviews .home-review-by a'],
] as const) {
  test(`Back waits for the homepage itself before it returns to the opened ${name}`, async ({ page, baseURL }) => {
    const { loaded, back, pressHome } = await returnToHome(page, baseURL)
    let gate = Promise.resolve()
    await page.route('**/api/homepage', async route => { await gate; await route.fallback() })
    await page.goto('/?lang=en')
    const link = page.getByRole('main').locator(selector).last()
    for (const leaves of [false, true]) {
      await loaded()
      await link.click()
      await expect(page).toHaveURL(/\/products\//)
      const { promise, resolve } = Promise.withResolvers<void>()
      gate = promise
      const answer = await back('.home-hero[aria-busy=true]')
      if (leaves) {
        await pressHome()
        // The key's own scroll must be over before the blocks appear.
        await page.waitForTimeout(200)
      }
      resolve()
      answer()
      await loaded()
      if (leaves) {
        await expect(link).not.toBeFocused()
        await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
      } else {
        await expect(link).toBeFocused()
        await expect(link).toBeInViewport({ ratio: 0.5 })
      }
    }
  })
}

test('Retry after Back does not move focus to the opened card', async ({ page, baseURL }) => {
  const { loaded, back } = await returnToHome(page, baseURL)
  let failing = false
  await page.route('**/api/products/featured', route => failing ? route.fulfill({ status: 400, json: { ok: false } }) : route.fallback())
  await page.goto('/?lang=en')
  await loaded()
  const card = page.locator('.home-shelf .g1-piece-link').last()
  await card.click()
  await expect(page).toHaveURL(/\/products\//)
  failing = true
  const answer = await back('.home-retry')
  answer()
  await loaded()
  failing = false
  // Screen readers can press a button with a click alone.
  await page.locator('.home-retry button').evaluate((button: HTMLElement) => button.click())
  await expect(card).toBeAttached()
  await loaded()
  await expect(card).not.toBeFocused()
})

for (const target of ['compare', 'discovery']) {
  test(`a shopper who leaves the opened card after Back is not sent to #${target}`, async ({ page, baseURL }) => {
    const { loaded, back, pressHome } = await returnToHome(page, baseURL)
    await page.goto(`/?lang=en#${target}`)
    await loaded()
    await expect(page.locator(`#${target}`)).toBeFocused()
    await page.locator('.home-shelf .g1-piece-link').last().click()
    await expect(page).toHaveURL(/\/products\//)
    const answer = await back()
    // The blocks that decide about the section arrive after the key's scroll. Safari stops that scroll if the page grows.
    await pressHome()
    answer()
    await loaded()
    await expect(page.locator(`#${target}`)).not.toBeFocused()
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
  })
}

test('a card opened without a key or tap keeps its return when the page moves before the product opens', async ({ page, baseURL }) => {
  const { loaded, back } = await returnToHome(page, baseURL)
  await page.goto('/?lang=en')
  const card = page.locator('.home-shelf .g1-piece-link').last()
  await loaded()
  await card.evaluate(link => link.scrollIntoView({ block: 'center', behavior: 'instant' }))
  // The first Back starts watching for the shopper's next action.
  for (let visit = 0; visit < 2; visit++) {
    await loaded()
    // Screen readers can open a link with a click alone.
    const moved = await card.evaluate((link: HTMLElement) => {
      const y = scrollY
      link.click()
      scrollBy({ top: -100, behavior: 'instant' })
      dispatchEvent(new Event('scroll'))
      return y - scrollY
    })
    expect(moved).toBe(100)
    await expect(page).toHaveURL(/\/products\//)
    const answer = await back()
    answer()
    await loaded()
    await expect(card).toBeFocused()
  }
})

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

test('the served featured products need no request on the first visit, and a return asks for the current ones', async ({ page, baseURL }) => {
  await storefront(page, baseURL)
  const snapshot = JSON.stringify({ sections: originalSections(), featured: [{ ...products[0], price: 8 }] })
  await page.route(url => url.pathname === '/', async route => {
    const response = await route.fetch()
    const body = (await response.text()).replace('<div id="root"></div>', () => `<div id="root"><script id="published-home" type="application/json">${snapshot}</script></div>`)
    return route.fulfill({ response, body })
  })
  const asked: string[] = []
  page.on('request', request => { if (request.url().endsWith('/api/products/featured')) asked.push(request.url()) })
  await page.goto('/?lang=en')
  const cards = page.locator('.home-shelf article')
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText('8.000')
  await page.waitForLoadState('networkidle')
  expect(asked).toEqual([])
  await page.getByRole('banner').getByRole('link', { name: 'Cart' }).click()
  await expect(page.getByRole('heading', { name: 'Your Cart', exact: true })).toBeVisible()
  await page.goBack()
  await expect(cards).toHaveCount(4)
  await expect(cards.first()).toContainText('17.321')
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
