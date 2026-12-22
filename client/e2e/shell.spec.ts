import { expect, test, type Page } from '@playwright/test'

class Storefront {
  constructor(readonly page: Page) {}

  get header() { return this.page.getByRole('banner') }
  get menu() { return this.header.getByRole('button', { name: 'Menu', exact: true }) }
  get drawer() { return this.page.getByRole('dialog') }
  get search() { return this.header.getByRole('button', { name: /Search products|بحث عن منتجات/ }) }
  get query() { return this.drawer.getByRole('combobox') }
}

test.beforeEach(async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    localStorage.setItem('locale', 'en')
    localStorage.setItem('cookie-consent:v1', 'rejected')
  })
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== baseURL) return route.abort()
    if (url.pathname.startsWith('/imgs/')) return route.fulfill({ status: 204 })
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const fixtures: Record<string, unknown> = {
      '/api/settings': { announcement: { enabled: false } },
      '/api/categories': [{ id: 17, slug: 'test-oils', name_en: 'Test oils', name_ar: 'زيوت الاختبار' }],
    }
    return route.fulfill({ json: { ok: true, data: fixtures[url.pathname] ?? [], total: 0 } })
  })
})

test('only the homepage starts under the masthead and its menu follows the live catalogue', async ({ page }) => {
  const store = new Storefront(page)
  await page.goto('/')
  const main = page.getByRole('main')
  await expect(main).toBeVisible()
  expect((await main.boundingBox())?.y).toBe(0)
  await store.menu.click()
  await expect(store.drawer.getByRole('link', { name: 'Login' })).toHaveAttribute('href', '/login')
  await expect(store.drawer.getByRole('link', { name: 'Favourites' })).toHaveAttribute('href', '/products?saved=1')
  await store.drawer.getByRole('link', { name: 'Test oils' }).click()
  await expect(page).toHaveURL(/\/products\?category_slug=test-oils$/)
  await expect(store.drawer).toBeHidden()
  await expect.poll(() => page.evaluate(() => {
    const header = document.querySelector('header')
    const content = document.getElementById('main-content')
    return !!header && !!content && content.getBoundingClientRect().top >= header.getBoundingClientRect().bottom
  })).toBe(true)
  await store.menu.click()
  await expect(store.drawer.getByRole('link', { name: 'Test oils' })).toHaveAttribute('aria-current', 'page')
  await page.keyboard.press('Escape')
  await expect(store.menu).toBeFocused()
})

test('the drawer and footer share bilingual menu edits without replacing account or search actions', async ({ page }) => {
  const store = new Storefront(page)
  const link = { en: 'Our oils', ar: 'أدهاننا', url: '/products?category_slug=test-oils' }
  const group = { en: 'Explore', ar: 'اكتشف', items: [link] }
  const menu = {
    header: [{ ...group, items: [{ en: 'Our journal', ar: 'مجلتنا', url: '/blog' }] }],
    mega: [group], footer: [group],
  }
  await page.route('**/api/menu', route => route.fulfill({ json: { ok: true, data: menu } }))
  await page.goto('/services')
  const footer = page.getByRole('contentinfo')
  await expect(footer.getByRole('link', { name: 'Our oils' })).toHaveAttribute('href', link.url)
  await expect(footer.getByRole('button', { name: 'Find a fragrance' })).toBeVisible()
  await store.menu.click()
  await expect(store.drawer.getByRole('link', { name: 'Login' })).toBeVisible()
  await expect(store.drawer.getByRole('link', { name: 'Our journal' })).toHaveAttribute('href', '/blog')
  await store.drawer.getByRole('button', { name: /Switch to Arabic/ }).click()
  await expect(store.drawer.getByRole('link', { name: 'مجلتنا' })).toBeVisible()
  await store.drawer.getByRole('link', { name: 'أدهاننا' }).click()
  await expect(page).toHaveURL(/products\?category_slug=test-oils$/)
  await expect(footer.getByRole('link', { name: 'أدهاننا' })).toHaveAttribute('href', link.url)
})

test('a late menu response waits for the next drawer opening before changing a link under the pointer', async ({ page }) => {
  const store = new Storefront(page)
  const group = { ar: 'الأقسام', en: 'Departments', items: [{ ar: 'مجلتنا', en: 'Our journal', url: '/blog' }] }
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/menu', async route => {
    await held
    await route.fulfill({ json: { ok: true, data: { header: [group], mega: [], footer: [group] } } })
  })
  await page.goto('/terms')
  await store.menu.click()
  const products = store.drawer.getByRole('link', { name: 'All products' })
  await products.focus()
  release()
  await expect(page.locator('footer a[href="/blog"]')).toHaveText('Our journal')
  await expect(products).toBeFocused()
  await page.keyboard.press('Escape')
  await store.menu.click()
  await expect(store.drawer.getByRole('link', { name: 'Our journal' })).toHaveAttribute('href', '/blog')
})

test('a late menu keeps the focused footer link usable until navigation', async ({ page }) => {
  const group = { ar: 'المتجر', en: 'Collections', items: [{ ar: 'الكل', en: 'Shop all', url: '/products' }] }
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/menu', async route => {
    await held
    await route.fulfill({ json: { ok: true, data: { header: [group], mega: [], footer: [group] } } })
  })
  await page.goto('/terms')
  const footer = page.getByRole('contentinfo')
  await footer.getByRole('link', { name: 'All products' }).focus()
  const response = page.waitForResponse('**/api/menu')
  release()
  await response
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/products$/)
  await expect(footer.getByRole('link', { name: 'Shop all' })).toBeVisible()
})

test('a wrapped announcement keeps the menu and hero together on a phone', async ({ page }) => {
  const store = new Storefront(page)
  const en = 'A long store announcement with enough text to wrap to several lines on a narrow phone.'
  await page.setViewportSize({ width: 320, height: 568 })
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: {
    announcement: { enabled: true, en, ar: 'إعلان', link: '/contact' },
  } } }))
  await page.goto('/')
  const announcement = page.getByRole('link', { name: en })
  await expect(announcement).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const notice = (await announcement.boundingBox())!
  const header = (await store.header.boundingBox())!
  expect(header.y).toBeCloseTo(notice.y + notice.height)
  expect((await page.getByRole('main').boundingBox())?.y).toBe(header.y)
  await store.menu.click()
  await store.drawer.getByRole('button', { name: 'Dark Mode' }).click()
  await expect(store.drawer.getByRole('button', { name: 'Light Mode' })).toBeVisible()
  await expect(store.drawer.getByRole('button', { name: 'Switch to Arabic' })).toHaveAccessibleName(/العربية/)
  await store.drawer.getByRole('button', { name: 'Switch to Arabic' }).click()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(store.drawer.getByRole('button', { name: 'التبديل إلى الإنجليزية' })).toHaveAccessibleName(/English/)
})

test('Gifts opens the live Discovery Set when the shop has no gift category', async ({ page }) => {
  const store = new Storefront(page)
  await page.route(url => url.pathname === '/api/products' && url.searchParams.get('sku') === 'PERF-DISCOVERY', route =>
    route.fulfill({ json: { ok: true, data: [{ sku: 'PERF-DISCOVERY', slug: 'current-gift-set' }], total: 1 } }))
  await page.goto('/')
  await store.menu.click()
  await expect(store.drawer.getByRole('link', { name: 'Gifts' })).toHaveAttribute('href', '/products/current-gift-set')
})

test('staff enter and leave admin in separate documents', async ({ page }) => {
  test.slow() // Three full document loads with the unbundled client.
  const store = new Storefront(page)
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 19, role: 'owner', name_en: 'Test owner' })))
  await page.goto('/')
  const original = await page.evaluate(() => performance.timeOrigin)
  await store.menu.click()
  await store.drawer.getByRole('link', { name: 'Admin' }).click()
  await expect(page).toHaveURL(/\/admin$/)
  const admin = await page.evaluate(() => performance.timeOrigin)
  expect(admin).not.toBe(original)
  await store.header.getByRole('link', { name: 'Cart', exact: true }).click({ timeout: 20000 })
  await expect(page).toHaveURL(/\/cart$/)
  expect(await page.evaluate(() => performance.timeOrigin)).not.toBe(admin)
})

test('cancelling logout keeps staff signed in and confirming it clears the session before the shop loads', async ({ page }) => {
  test.slow() // Sign-out and reload both fetch a new document.
  const store = new Storefront(page)
  await page.addInitScript(() => {
    if (location.pathname !== '/admin') return
    localStorage.setItem('user', JSON.stringify({ id: 19, role: 'owner', name_en: 'Test owner' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  })
  await page.goto('/admin')
  await store.menu.click()
  await store.drawer.getByRole('button', { name: 'Logout' }).click()
  await store.drawer.getByRole('button', { name: 'Cancel' }).click()
  await store.menu.click()
  await store.drawer.getByRole('button', { name: 'Logout' }).click()
  await store.drawer.getByRole('button', { name: 'Confirm' }).click()
  await expect(page).toHaveURL(/\/$/)
  await store.menu.click({ timeout: 20000 })
  await expect(store.drawer.getByRole('link', { name: 'Login' })).toHaveAttribute('href', '/login')
  await page.reload()
  await store.menu.click()
  await expect(store.drawer.getByRole('link', { name: 'Login' })).toHaveAttribute('href', '/login')
})

test('signing out also signs out a second open shop tab', async ({ page, context }) => {
  test.slow()
  const store = new Storefront(page)
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 41, role: 'customer', name_en: 'Shopper' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  })
  await page.goto('/')
  const other = new Storefront(await context.newPage())
  await other.page.goto('/')
  await other.menu.click()
  await expect(other.drawer.getByRole('link', { name: 'Shopper' })).toHaveAttribute('href', '/profile')
  await other.page.keyboard.press('Escape')
  await page.bringToFront()
  await store.menu.click()
  await store.drawer.getByRole('button', { name: 'Logout' }).click()
  await store.drawer.getByRole('button', { name: 'Confirm' }).click()
  await other.page.bringToFront()
  await other.menu.click()
  await expect(other.drawer.getByRole('link', { name: 'Login' })).toHaveAttribute('href', '/login')
  await other.page.close()
})

test('sign-out still clears the open shop if the browser denies storage', async ({ page }) => {
  const store = new Storefront(page)
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 41, role: 'customer', name_en: 'Shopper' }))
  })
  await page.goto('/cart')
  await store.menu.click()
  await store.drawer.getByRole('button', { name: 'Logout' }).click()
  await page.evaluate(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Storage disabled', 'SecurityError') } })
  })
  await store.drawer.getByRole('button', { name: 'Confirm' }).click()
  await expect(page).toHaveURL(/\/$/)
  await store.menu.click()
  await expect(store.drawer.getByRole('link', { name: 'Login' })).toHaveAttribute('href', '/login')
})

test('the homepage editor owns its navigation but retains the skip link', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 19, role: 'owner', name_en: 'Test owner' })))
  await page.goto('/ADMIN/HomePage/?preview=phone#caption')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#main-content')
  await expect(page.locator('#main-content')).toBeVisible()
  await expect(page.locator('header a[href="/cart"]')).toHaveCount(0)
  await expect(page.locator('footer a[href="/terms#privacy"]')).toHaveCount(0)
})

test('staff can move a bilingual link and correct its destination before saving the menu', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 7, role: 'staff', permissions: ['manage_pages_and_content'] })))
  const pageLink = { ar: 'الرئيسية', en: 'Home', url: '/' }
  const group = { ar: 'التسوق', en: 'Shop', items: [pageLink] }
  const menu = { header: [group], mega: [group, { ar: 'الدعم', en: 'Support', items: [] }], footer: [group] }
  const edited = { ar: 'اتصل', en: 'Call us', url: '/contact' }
  let saved: unknown
  await page.route('**/api/admin/menu', route => {
    if (route.request().method() === 'PUT') saved = route.request().postDataJSON().menu
    return route.fulfill({ json: { ok: true, data: { revision: saved ? 1 : 0, menu: saved ?? menu, pages: [pageLink, edited] } } })
  })
  await page.goto('/admin/instagram')
  await page.getByRole('link', { name: 'Menu editor' }).click()
  await page.getByLabel('English label').fill(edited.en)
  await page.getByLabel('Arabic label').fill(edited.ar)
  await page.goBack()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByLabel('English label')).toHaveValue(edited.en)
  await page.getByRole('button', { name: /Shop/ }).click()
  const up = page.getByRole('button', { name: 'Move up' })
  await page.getByRole('button', { name: 'Move down' }).press('Enter')
  await expect(up).toBeFocused()
  await up.press('Enter')
  await page.getByRole('button', { name: /Call us/ }).click()
  await page.getByLabel('Group', { exact: true }).selectOption({ label: 'Support' })
  await expect(page.getByRole('button', { name: /Call us/, pressed: true })).toBeVisible()
  const path = page.getByLabel('Internal destination', { exact: true })
  await path.fill('/oud')
  const save = page.getByRole('button', { name: 'Save menu', exact: true })
  await save.click()
  await expect(path).toBeFocused()
  expect(saved).toBeUndefined()
  await page.getByLabel('Known store pages').selectOption(edited.url)
  await save.click()
  await expect(save).toBeDisabled()
  await expect(page.getByText('Menu saved.', { exact: true })).toBeVisible()
  expect(saved).toEqual({ ...menu, mega: [{ ...group, items: [] }, { ...menu.mega[1], items: [edited] }] })
})

test('footer search returns keyboard focus to its trigger and keeps the shopper in place', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const store = new Storefront(page)
  await page.goto('/')
  const footer = page.getByRole('contentinfo')
  const trigger = footer.getByRole('button', { name: 'Find a fragrance' })
  await expect(footer.getByRole('link', { name: 'Test oils' })).toHaveAttribute('href', '/products?category_slug=test-oils')
  await trigger.scrollIntoViewIfNeeded()
  await trigger.focus()
  await expect(trigger).toBeInViewport()
  await trigger.press('Enter')
  await expect(store.query).toBeFocused()
  await store.query.fill('عود')
  await store.query.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(trigger).toBeInViewport()
  const top = footer.getByRole('link', { name: 'Back to top' })
  await top.click()
  await expect(store.menu).toBeInViewport()
  await expect(store.menu).toBeFocused()
})

async function openFooterSearchBeforeDepartments(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 })
  const store = new Storefront(page)
  const departments = Array.from({ length: 30 }, (_, id) => ({
    id: id + 1, slug: `oils-${id}`, name_en: `Oils ${id}`, name_ar: `زيوت ${id}`,
  }))
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/categories', async route => {
    await held
    await route.fulfill({ json: { ok: true, data: departments } })
  })
  const footer = page.getByRole('contentinfo')
  const search = footer.getByRole('button', { name: 'Find a fragrance' })
  const last = footer.getByRole('link', { name: 'Back to top' })
  await page.goto('/')
  await expect(page.locator('.home-shelf')).toHaveAttribute('aria-busy', 'false')
  await expect(page.locator('.home-more .animate-pulse')).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
  await page.keyboard.press('End')
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - innerHeight - scrollY)).toBeLessThanOrEqual(1)
  await expect(last).toBeInViewport({ ratio: 1 })
  await search.press('Enter')
  await expect(store.query).toBeFocused()
  return { store, footer, search, last, release }
}

test('late departments keep footer search and the last links in view after Escape', async ({ page }) => {
  const { store, search, last, release } = await openFooterSearchBeforeDepartments(page)
  release()
  await expect(store.drawer.getByRole('link', { name: 'Oils 29' })).toBeVisible()
  await store.query.press('Escape')
  await expect(search).toBeFocused()
  // WebKit rounds fractional intersections. Check both vertical edges directly.
  await expect(search).toBeInViewport()
  const box = (await search.boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.y + box.height).toBeLessThanOrEqual(844)
  await expect(last).toBeInViewport({ ratio: 1 })
})

test('late departments respect scrolling away after closing footer search', async ({ page }) => {
  const { store, footer, search, release } = await openFooterSearchBeforeDepartments(page)
  await store.query.press('Escape')
  await expect(search).toBeFocused()
  const position = await page.evaluate(() => {
    window.scrollBy(0, -180)
    return window.scrollY
  })
  await expect(search).toBeInViewport()
  release()
  await expect(footer.getByRole('link', { name: 'Oils 29' })).toBeVisible()
  await expect(search).toBeFocused()
  expect(await page.evaluate(() => window.scrollY)).toBe(position)
})

for (const language of ['en', 'ar']) {
  test(`a mixed-script ${language} search opens the matched size at its sale price`, async ({ page }) => {
    const store = new Storefront(page)
    const query = language === 'ar' ? 'خشب الورد 30ml' : 'Rosewood ٣٠ مل'
    const item = {
      id: 12, slug: 'test-rosewood', name_en: 'Rosewood oil', name_ar: 'زيت خشب الورد',
      price: 9.5, list_price: 12, volume: '15ml', in_stock: false, image: null,
      variant_id: 42, variant_name_en: '30 ml', variant_name_ar: '٣٠ مل',
    }
    await page.route('**/api/search/suggest?*', route => {
      const exact = new URL(route.request().url()).searchParams.get('q') === query
      return route.fulfill({ json: { ok: true, data: exact ? [item] : [] } })
    })
    await page.route('**/api/products/test-rosewood', route => route.fulfill({ json: { ok: true, data: { ...item, images: '[]' } } }))
    await page.goto('/')
    if (language === 'ar') await store.header.getByRole('button', { name: 'Switch to Arabic' }).click()
    await store.search.click()
    await expect(store.query).toBeFocused()
    await expect(store.query).toHaveAttribute('aria-expanded', 'false')
    await store.query.fill(query)
    const result = store.drawer.getByRole('option', { name: language === 'ar' ? /زيت خشب الورد/ : /Rosewood oil/ })
    await expect(result).toContainText(language === 'ar' ? '٣٠ مل' : '30 ml')
    await expect(store.query).toHaveAttribute('aria-expanded', 'true')
    await expect(result).toContainText('9.500 KWD')
    await expect(result.locator('del')).toHaveText('12.000 KWD')
    if (language === 'en') {
      await expect(result).toContainText('Sold Out')
      await store.query.press('ArrowDown')
      await expect(result).toHaveAttribute('aria-selected', 'true')
      await store.query.press('Enter')
    } else {
      await result.getByRole('link').click()
    }
    await expect(page).toHaveURL(/\/products\/test-rosewood\?variant=42$/)
    await expect(store.drawer).toBeHidden()
  })
}
