import { expect, test, type Locator, type Page } from '@playwright/test'
import axe from 'axe-core'

const oud = { id: 1, sku: 'OUD-PRACHIN', slug: 'oud', name_en: 'Oud', name_ar: 'عود', price: 12, in_stock: true, images: '["product-prachin-thai-oud.webp"]', has_variants: false, category_id: 1, volume: '3ml', review_count: 2, rating_average: 4.5 }
const musk = { ...oud, id: 2, sku: 'MUSK-SAFFRON', slug: 'musk', name_en: 'Musk', name_ar: 'مسك', images: '["product-saffron-musk.webp"]', category_id: 2 }

async function expectTouchTarget(target: Locator) {
  await expect(target).toBeVisible()
  const box = (await target.boundingBox())!
  expect.soft(Math.min(box.width, box.height), await target.innerText()).toBeGreaterThanOrEqual(44)
}

async function scan(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  await page.addScriptTag({ content: axe.source })
  const { violations, incomplete } = await page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      resultTypes: ['violations', 'incomplete'],
    })
    return { violations: result.violations, incomplete: result.incomplete }
  })
  await test.info().attach('axe', { body: JSON.stringify({ url: page.url(), violations, incomplete }), contentType: 'application/json' })
  expect(violations.flatMap(rule => rule.nodes.map(node => `${rule.id}: ${node.target} ${node.failureSummary}`))).toEqual([])
}

declare global {
  interface Window { axe: typeof axe }
}

test.beforeEach(async ({ page, baseURL }) => {
  await page.addInitScript(product => {
    localStorage.setItem('cart', JSON.stringify([{ product, quantity: 2, variant: null }]))
    if (!location.search.includes('firstVisit')) localStorage.setItem('cookie-consent:v1', 'rejected')
  }, oud)
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== baseURL) return route.abort()
    if (url.pathname.startsWith('/imgs/')) return route.fulfill({ status: 204 })
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const responses: Record<string, unknown> = {
      '/api/settings': { deliveryEstimate: { en: 'Tomorrow', ar: 'غداً' }, deliveryFee: 3, cashOrderLimit: 100, whatsapp: '00000000', instagram: 'https://example.invalid/profile' },
      '/api/homepage': null,
      '/api/menu': null,
      '/api/categories': [{ id: 1, slug: 'oud-oils', name_en: 'Oud oils', name_ar: 'دهن العود' }],
      '/api/products': url.searchParams.has('sku') ? [oud, musk].filter(p => p.sku === url.searchParams.get('sku')) : [oud, musk],
      '/api/products/featured': [oud, musk],
      '/api/instagram/posts': ['Oud', 'Musk', null, 'Oud'].map((caption, id) => ({ id, caption, permalink: `https://example.invalid/post/${id}`, thumbnail_url: '/g1/peach.webp' })),
      '/api/products/oud': oud,
      '/api/reviews': [4, 5].map((rating, id) => ({ id, rating, comment: 'Warm scent', user_name_ar: 'مراجع', user_name_en: 'Reviewer', created_at: '2026-11-02' })),
      '/api/products/cart': { lines: [{ price: 12, list_price: null }] },
      '/api/places/search': Array.from({ length: 5 }, (_, i) => ({ place_id: String(i), description: `Area ${i + 1}, Kuwait`, address: { suburb: `Area ${i + 1}`, road: String(i + 1) } })),
    }
    const data = responses[url.pathname] ?? []
    return route.fulfill({ json: { ok: true, data, total: Array.isArray(data) ? data.length : 0 } })
  })
})

test('address suggestions follow keyboard focus and never cover the next field', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 495 })
  await page.goto('/checkout?lang=en&firstVisit')
  await expect(page.getByRole('button', { name: 'Reject' })).toBeVisible()
  await page.getByRole('button', { name: 'Add Address' }).press('Enter')
  const area = page.getByRole('combobox', { name: 'Area *' })
  await area.fill('Test')
  await area.press('Enter')
  await expect(page.getByText('Area 5', { exact: true })).toBeVisible()
  await area.press('Tab')
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Block *')).toBeFocused()
  await expect(page.getByText('Area 5', { exact: true })).toBeHidden()

  await area.press('Enter')
  const last = page.getByRole('option', { name: /Area 5/ })
  await expect(last).toBeAttached()
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowDown')
  await expect(area).toBeFocused()
  await expect(last).toBeInViewport({ ratio: 0.99 })
  await expect(last).toHaveAttribute('aria-selected', 'true')
  await expect(area).toHaveAttribute('aria-activedescendant', (await last.getAttribute('id'))!)
  await scan(page)
  await page.keyboard.press('Enter')
  await expect(area).toHaveValue('Area 5')
  await expect(area).toBeFocused()
  await expect(area).toBeInViewport({ ratio: 0.99 })
  const street = page.getByRole('combobox', { name: 'Street *' })
  await expect(street).toHaveValue('5')
  await street.press('Enter')
  await expect(street).toHaveAttribute('aria-expanded', 'true')
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowDown')
  await street.press('Escape')
  await expect(street).toHaveAttribute('aria-expanded', 'false')
  await expect(street).toBeFocused()
  await expect(street).toBeInViewport({ ratio: 0.99 })
})

test('saving a typed address works on the first click while suggestions are open', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/checkout?lang=en')
  await page.getByRole('button', { name: 'Add Address' }).click()
  await page.getByLabel('Block *').fill('7')
  await page.getByRole('combobox', { name: 'Street *' }).fill('3')
  const area = page.getByRole('combobox', { name: 'Area *' })
  await area.fill('Test')
  await area.press('Enter')
  await expect(page.getByRole('option')).toHaveCount(5)
  const save = page.getByRole('button', { name: 'Save Address' })
  await save.evaluate(e => e.scrollIntoView({ block: 'center' }))
  const box = (await save.boundingBox())!
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  // The pressed style scales the button. The original press point must still hit it.
  expect.soft(await save.evaluate((button, p) => button.contains(document.elementFromPoint(p.x, p.y)), point)).toBe(true)
  await page.mouse.up()
  await expect(page.getByRole('radio', { name: /Test/ })).toBeChecked()
})

for (const gesture of ['tap', 'scroll', 'repeat search']) test(`a delayed address lookup preserves the ${gesture} target`, async ({ page }) => {
  let requests = 0
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/places/search?*', async route => {
    requests++
    await held
    await route.fallback()
  })
  await page.goto('/checkout?lang=en&firstVisit')
  await page.getByRole('button', { name: 'Add Address' }).press('Enter')
  const area = page.getByRole('combobox', { name: 'Area *' })
  const street = page.getByRole('combobox', { name: 'Street *' })
  await street.fill('Main Road')
  await area.fill('Town')
  const requested = page.waitForRequest('**/api/places/search?*')
  await area.press('Enter')
  await requested
  const search = page.getByRole('button', { name: /Search.*Area/ })
  await expect(search).toBeDisabled()
  if (gesture === 'repeat search') {
    await area.press('Home')
    await search.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    const box = (await search.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
  } else {
    // Touch does not transfer focus until release. Deliver the response in between.
    await street.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true })
  }
  const response = page.waitForResponse('**/api/places/search?*')
  release()
  await (await response).finished()
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await expect(area).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('listbox')).toHaveCount(0)
  if (gesture === 'tap') {
    await street.click()
    await expect(street).toBeFocused()
    await expect(page.getByRole('listbox')).toHaveCount(0)
  } else {
    if (gesture === 'scroll') await street.dispatchEvent('pointercancel', { pointerType: 'touch', isPrimary: true })
    else {
      await page.mouse.up()
      await expect(area).toHaveJSProperty('selectionStart', 0)
    }
    await expect(area).toBeFocused()
    await expect(page.getByRole('option')).toHaveCount(5)
  }
  expect(requests).toBe(1)
  await expect(street).toHaveValue('Main Road')
  await expect(area).toHaveValue('Town')
})

for (const lang of ['ar', 'en']) {
  for (const path of ['/', '/products', '/products/oud', '/cart', '/checkout']) {
    test(`axe WCAG A and AA on ${lang} ${path}`, async ({ page }) => {
      await page.setViewportSize(lang === 'ar' ? { width: 390, height: 844 } : { width: 1440, height: 900 })
      if (path === '/products/oud') await page.addInitScript(() => localStorage.setItem('theme', 'dark'))
      await page.goto(`${path}?lang=${lang}`)
      await expect(page.locator('html')).toHaveAttribute('lang', lang)
      if (path === '/') await expect(page.locator('#collection article')).toHaveCount(2)
      if (path === '/products') {
        await expect(page.getByRole('main').getByRole('article')).toHaveCount(2)
        await page.getByRole('button', { name: /Filters|تصفية/ }).press('Enter')
      }
      if (path === '/products/oud') await expect(page.getByText('Warm scent')).toHaveCount(2)
      if (path === '/cart') await expect(page.getByRole('main').getByRole('link', { name: /Checkout|إتمام الشراء/ })).toBeVisible()
      if (path === '/checkout') await expect(page.getByRole('button', { name: /24\.000/ })).toBeEnabled()
      await scan(page)
      if (path === '/products/oud') {
        await expect(page.getByRole('img', { name: /5 (out of 5 stars|من 5 نجوم)/ })).toHaveCount(1)
        await expect(page.getByRole('img', { name: /4 (out of 5 stars|من 5 نجوم)/ })).toBeVisible()
        await expect(page.getByRole('img', { name: /Secure payments.*100%.*24\/7|دفع آمن.*١٠٠٪.*الساعة/ })).toBeVisible()
        await expectTouchTarget(page.getByRole('button', { name: /Share|مشاركة/ }))
        await expectTouchTarget(page.getByRole('link', { name: /2 reviews|تقييمان/ }))
      }
    })
  }
}

test('phone shoppers can distinguish posts and reach consent and social links at 44 pixels', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?lang=en')
  const skip = page.getByRole('link', { name: 'Skip to content' })
  await expect(skip).toBeAttached()
  await page.keyboard.press('Tab')
  await expect(skip).toBeFocused()
  await expectTouchTarget(skip)
  await page.getByRole('button', { name: 'Cookie settings' }).press('Enter')
  const consent = page.getByRole('region', { name: 'Cookie settings' })
  await expectTouchTarget(consent.getByRole('link'))
  await consent.getByRole('button', { name: 'Reject' }).press('Enter')
  await expectTouchTarget(page.getByRole('link', { name: 'Follow Us on Instagram' }))
  await expectTouchTarget(page.getByRole('link', { name: 'View all on Instagram' }))
  const posts = page.getByRole('link', { name: /View on Instagram/ })
  await expect(posts).toHaveCount(4)
  await expect(posts.nth(0)).toHaveAccessibleName(/Oud/)
  await expect(posts.nth(1)).toHaveAccessibleName(/Musk/)
  await expect(posts.nth(2)).toHaveAccessibleName(/3/)
  await expect(posts.nth(3)).toHaveAccessibleName(/Oud.*4/)
})

test.describe('signed-in product review', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })

  for (const theme of ['light', 'dark']) test(`touch and keyboard ratings agree after a failed review in ${theme} mode`, async ({ page }) => {
    await page.addInitScript(value => {
      localStorage.setItem('theme', value)
      localStorage.setItem('user', JSON.stringify({ id: 7, role: 'customer' }))
      localStorage.setItem('token', JSON.stringify('fixture'))
    }, theme)
    await page.route('**/api/reviews/mine?*', route => route.fulfill({ json: { ok: true, data: null } }))
    await page.route('**/api/reviews', route => route.fulfill({ status: 503, json: { ok: false } }))
    await page.goto('/products/oud?lang=en')
    const stars = page.getByRole('group', { name: 'Your Rating' }).getByRole('button')
    await stars.last().tap()
    await stars.nth(1).press('Space')
    await expect(stars.nth(1)).toHaveAttribute('aria-pressed', 'true')
    expect.soft(await stars.evaluateAll(buttons => buttons.map(b => getComputedStyle(b.querySelector('svg')!).fill !== 'none'))).toEqual([true, true, false, false, false])
    const submit = page.getByRole('button', { name: 'Submit Review' })
    await submit.press('Enter')
    await expect(page.getByRole('alert')).toHaveText('Failed to submit review')
    await expect(submit).toBeFocused()
    await scan(page)
  })
})

test('address errors identify missing inputs and focus the first one on every save', async ({ page }) => {
  await page.goto('/checkout?lang=en')
  await page.getByRole('button', { name: 'Add Address' }).press('Enter')
  const save = page.getByRole('button', { name: 'Save Address' })
  await save.press('Enter')
  const area = page.getByRole('combobox', { name: 'Area *' })
  await expect(area).toBeFocused()
  await expect(area).toHaveAccessibleDescription('Area, street and block are required')
  await area.fill('Town')
  await save.press('Enter')
  await expect(page.getByLabel('Block *')).toBeFocused()
  await expect(area).not.toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByText('Building', { exact: true })).toBeVisible()
})

for (const size of [16, 24]) test(`a late Discovery Set keeps footer links and focused search in place at ${size}px`, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/products?sku=PERF-DISCOVERY*', async route => {
    await held
    await route.fulfill({ json: { ok: true, data: [{ ...musk, sku: 'PERF-DISCOVERY', slug: 'discovery' }], total: 1 } })
  })
  await page.goto('/cart?lang=en')
  await page.addStyleTag({ content: `html { font-size: ${size}px }` })
  const footer = page.getByRole('contentinfo')
  const search = footer.getByRole('button', { name: 'Find a fragrance' })
  const all = footer.getByRole('link', { name: 'All products' })
  await expect(footer.getByRole('link', { name: 'Oud oils' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await search.focus()
  await search.evaluate(el => el.scrollIntoView({ block: 'end', behavior: 'instant' }))
  const positions = () => Promise.all([all, search].map(target => target.evaluate(el => {
    const top = el.getBoundingClientRect().top
    return { documentTop: top + scrollY, top }
  })))
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  const before = await positions()
  release()
  await expect(footer.getByRole('link', { name: 'Gifts' })).toHaveAttribute('href', '/products/discovery')
  await expect(search).toBeFocused()
  const after = await positions()
  for (const [i, position] of after.entries()) {
    // Firefox can round the final scroll position by one pixel. The links themselves must not move.
    expect(position.documentTop).toBeCloseTo(before[i].documentTop, 2)
    expect(Math.abs(position.top - before[i].top)).toBeLessThanOrEqual(1)
  }
  await expect(search).toBeInViewport({ ratio: 0.99 })
})
