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
    if (!localStorage.getItem('locale')) localStorage.setItem('locale', 'en')
    localStorage.setItem('cookie-consent:v1', 'rejected')
  })
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== baseURL) return route.abort()
    if (url.pathname.startsWith('/imgs/')) return route.fulfill({ status: 204 })
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const fixtures: Record<string, unknown> = {
      '/api/settings': { announcement: { enabled: false } },
      '/api/homepage': null,
      '/api/admin/stats': { online: { orders: 0, total: 0 }, cash: { orders: 0, total: 0 }, international: { orders: 0, total: 0 }, settlements: { orders: 0, total: 0 }, lowSizes: 0 },
      '/api/categories': [{ id: 17, slug: 'test-oils', name_en: 'Test oils', name_ar: 'زيوت الاختبار' }],
    }
    return route.fulfill({ json: { ok: true, data: url.pathname in fixtures ? fixtures[url.pathname] : [], total: 0 } })
  })
})

test('only the homepage starts under the masthead and its menu follows the live catalogue', async ({ page }) => {
  const store = new Storefront(page)
  await page.goto('/')
  const main = page.getByRole('main')
  await expect(main).toBeVisible()
  expect((await main.boundingBox())?.y).toBe(0)
  await store.menu.click()
  await expect(store.drawer.getByRole('link', { name: 'Log In' })).toHaveAttribute('href', '/login')
  await expect(store.drawer.getByRole('navigation').getByRole('link', { name: 'Favourites' })).toHaveAttribute('href', '/products?saved=1')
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
  await expect(store.drawer).toBeHidden()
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
  await expect(store.drawer.getByRole('link', { name: 'Log In' })).toBeVisible()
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
  await expect(store.drawer).toBeHidden()
  await expect(store.menu).toBeFocused()
  await store.menu.click()
  await expect(store.drawer.getByRole('link', { name: 'Our journal' })).toHaveAttribute('href', '/blog')
})

test('keyboard shoppers can browse every published group and switch to curated searches', async ({ page }) => {
  const store = new Storefront(page)
  const oils = { en: 'Oils', ar: 'أدهان', items: [{ en: 'Oud', ar: 'عود', url: '/products?category_slug=test-oils' }] }
  const gifts = { en: 'Gifts', ar: 'هدايا', items: [{ en: 'Discovery', ar: 'ديسكفري', url: '/products/discovery' }] }
  const menu = { header: [{ ...oils, items: [] }], mega: [oils, gifts], footer: [gifts] }
  const popularSearches = [{ ar: 'ورد ومسك', en: 'Rose & musk' }]
  await page.route('**/api/menu', route => route.fulfill({ json: { ok: true, data: menu } }))
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: { popularSearches } } }))
  await page.goto('/products')
  await expect(page.getByRole('contentinfo').getByText('Discovery')).toBeVisible()
  await page.keyboard.press('/')
  await expect(store.drawer).toBeHidden()
  await page.keyboard.press('Control+/')
  await expect(store.query).toBeFocused()
  await store.query.press('Escape')
  await expect(store.drawer).toBeHidden()
  await expect(store.search).toBeFocused()
  await store.menu.press('Enter')
  const first = store.drawer.getByRole('link', { name: 'Oud' })
  const second = store.drawer.getByRole('link', { name: 'Discovery' })
  await expect(first).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(store.drawer.getByRole('button', { name: 'Close' })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(store.drawer.getByRole('link', { name: 'Cart', exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(first).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(second).toBeFocused()
  expect((await second.boundingBox())!.x).toBeGreaterThan((await first.boundingBox())!.x)
  await page.setViewportSize({ width: 320, height: 568 })
  expect((await second.boundingBox())!.y).toBeGreaterThan((await first.boundingBox())!.y)
  await store.drawer.getByRole('button', { name: 'Search', exact: true }).press('Enter')
  await expect(store.query).toBeFocused()
  const term = store.drawer.getByRole('link', { name: 'Rose & musk' })
  await expect(term).toHaveAttribute('href', '/products?q=Rose%20%26%20musk')
  await store.query.fill('Rose')
  await expect(term).toHaveCount(0)
  await store.query.press('Escape')
  await expect(store.drawer).toBeHidden()
  await expect(store.menu).toBeFocused()
  await store.header.getByRole('button', { name: /Switch to Arabic/ }).click()
  await store.search.press('Enter')
  await page.keyboard.press('Tab')
  await expect(store.drawer.getByRole('link', { name: 'ورد ومسك' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(url => url.pathname === '/products' && url.searchParams.get('q') === 'ورد ومسك')
})

test('phone shoppers can enter the scrolling suggestions, return to search and leave for filters', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const categories = ['Perfume oils', 'Traditional musk oils', 'White musk and sandalwood'].map((name_en, i) => ({
    id: i + 1, parent_id: i || null, slug: `oil-${i}`, name_en, name_ar: 'المسك',
  }))
  await page.route('**/api/categories', route => route.fulfill({ json: { ok: true, data: categories } }))
  const data = Array.from({ length: 8 }, (_, i) => ({ slug: `oud-${i}`, name_en: `Oud ${i}`, price: 10, in_stock: true }))
  await page.route('**/api/search/suggest?*', route => route.fulfill({ json: { ok: true, data } }))
  await page.goto('/products?category_slug=oil-2&q=rose&in_stock=1')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('White musk and sandalwood')
  const field = page.getByRole('combobox', { name: 'Search...' })
  const list = page.getByRole('listbox', { name: 'Products' })
  await field.fill('Oud')
  await expect(list).toBeVisible()
  for (let i = 0; i < data.length; i++) await page.keyboard.press('ArrowDown')
  const last = list.getByRole('option').last()
  await expect(field).toBeFocused()
  await expect(field).toBeInViewport({ ratio: .99 })
  await expect(last).toHaveAttribute('aria-selected', 'true')
  await expect(last).toBeInViewport({ ratio: .99 })
  await field.press('Tab')
  await expect(list).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(list.getByRole('option').nth(6)).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Escape')
  await expect(field).toBeFocused()
  await expect(list).toBeHidden()
  await field.fill('Rose')
  await expect(list).toBeVisible()
  await field.press('Tab')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Filters' })).toBeFocused()
  await expect(list).toBeHidden()
})

test('listing and product breadcrumbs share the category path with structured data and keep filtered Back', async ({ page }) => {
  const categories = [
    { id: 3, parent_id: 2, name_en: 'White musk', name_ar: 'المسك الأبيض', slug: 'white-musk' },
    { id: 1, parent_id: null, name_en: 'Oils', name_ar: 'الأدهان', slug: 'oils' },
    { id: 2, parent_id: 1, name_en: 'Musk', name_ar: 'المسك', slug: 'musk' },
  ]
  const product = { id: 7, category_id: 3, name_en: 'Rose musk', name_ar: 'مسك الورد', slug: 'rose-musk', sku: 'MUSK', price: 10, in_stock: true, images: '[]' }
  await page.route('**/api/categories', route => route.fulfill({ json: { ok: true, data: categories } }))
  await page.route('**/api/products?*', route => route.fulfill({ json: { ok: true, data: [product], total: 1 } }))
  await page.route('**/api/products/rose-musk?full=1', route => route.fulfill({ json: { ok: true, data: product } }))
  const trail = page.getByRole('main').getByRole('navigation', { name: /Breadcrumb|مسار التصفح/ })
  const urls = ['/', '/products', '/products?category_slug=oils', '/products?category_slug=musk', '/products?category_slug=white-musk', '/products/rose-musk']
  async function verify(labels: string[]) {
    await expect(trail.getByRole('link')).toHaveText(labels.slice(0, -1))
    await expect(trail.locator('[aria-current=page]')).toHaveText(labels.at(-1)!)
    expect(await trail.getByRole('link').evaluateAll(links => links.map(link => link.getAttribute('href')))).toEqual(urls.slice(0, labels.length - 1))
    await expect.poll(() => page.locator('script[type="application/ld+json"]').evaluateAll(nodes => nodes.map(n => JSON.parse(n.textContent || '{}'))
      .filter(row => row['@type'] === 'BreadcrumbList').map(row => row.itemListElement)))
      .toEqual([labels.map((name, i) => ({ '@type': 'ListItem', position: i + 1, name, item: expect.stringMatching(new RegExp(`^https?://[^/]+${urls[i].replace('?', '\\?')}$`)) }))])
  }
  const listing = '/products?category=3&sort=price_desc&in_stock=1'
  await page.goto(listing)
  const labels = ['Home', 'All products', 'Oils', 'Musk', 'White musk']
  await verify(labels)
  const card = page.getByRole('article').first().getByRole('link').first()
  await card.press('Enter')
  await verify([...labels, 'Rose musk'])
  await page.getByRole('banner').getByRole('button', { name: /Switch to Arabic/ }).click()
  await verify(['الرئيسية', 'كل المنتجات', 'الأدهان', 'المسك', 'المسك الأبيض', 'مسك الورد'])
  await page.getByRole('button', { name: 'رجوع', exact: true }).press('Enter')
  await expect(page).toHaveURL(listing)
  await expect(card).toBeFocused()
  await trail.getByRole('link', { name: 'المسك', exact: true }).click()
  await expect(page).toHaveURL(urls[3])
  await verify(['الرئيسية', 'كل المنتجات', 'الأدهان', 'المسك'])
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
  await page.getByRole('link', { name: 'View shop' }).click({ timeout: 20000 })
  await expect(page).toHaveURL(/\/$/)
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
  const logout = page.getByRole('button', { name: 'Logout' }), dialog = page.getByRole('dialog')
  await logout.click()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(logout).toBeFocused()
  await logout.click()
  await dialog.getByRole('button', { name: 'Confirm' }).click()
  await expect(page).toHaveURL(/\/$/)
  await store.menu.click({ timeout: 20000 })
  await expect(store.drawer.getByRole('link', { name: 'Log In' })).toHaveAttribute('href', '/login')
  await page.reload()
  await store.menu.click()
  await expect(store.drawer.getByRole('link', { name: 'Log In' })).toHaveAttribute('href', '/login')
})

test('cancelling logout on a phone returns focus to the button that opened the menu', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 19, role: 'owner', name_en: 'Test owner' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  })
  await page.goto('/admin')
  const more = page.getByRole('button', { name: 'Other pages' }), dialog = page.getByRole('dialog')
  await more.click()
  await dialog.getByRole('button', { name: 'Logout' }).click()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(more).toBeFocused()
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
  await expect(other.drawer).toBeHidden()
  await page.bringToFront()
  await store.menu.click()
  await store.drawer.getByRole('button', { name: 'Log Out' }).click()
  await store.drawer.getByRole('button', { name: 'Confirm' }).click()
  await other.page.bringToFront()
  await other.menu.click()
  await expect(other.drawer.getByRole('link', { name: 'Log In' })).toHaveAttribute('href', '/login')
  await other.page.close()
})

test('sign-out still clears the open shop if the browser denies storage', async ({ page }) => {
  const store = new Storefront(page)
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 41, role: 'customer', name_en: 'Shopper' }))
  })
  await page.goto('/cart')
  await store.menu.click()
  await store.drawer.getByRole('button', { name: 'Log Out' }).click()
  await page.evaluate(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Storage disabled', 'SecurityError') } })
  })
  await store.drawer.getByRole('button', { name: 'Confirm' }).click()
  await expect(page).toHaveURL(/\/$/)
  await store.menu.click()
  await expect(store.drawer.getByRole('link', { name: 'Log In' })).toHaveAttribute('href', '/login')
})

test('the homepage editor owns its navigation but retains the skip link', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 19, role: 'owner', name_en: 'Test owner' })))
  await page.goto('/ADMIN/HomePage/?preview=phone#caption')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#main-content')
  await expect(page.locator('#main-content')).toBeVisible()
  await expect(page.locator('header a[href="/cart"]')).toHaveCount(0)
  await expect(page.locator('footer a[href="/terms#privacy"]')).toHaveCount(0)
})

test('settings staff save only the bilingual search list, including an intentional empty list', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 7, role: 'staff', permissions: ['edit_store_settings'] })))
  const settings = { deliveryEstimate: { ar: 'اليوم', en: 'Today' }, deliveryFee: 2, popularSearches: [{ ar: 'عود', en: 'Oud' }] }
  const patches: unknown[] = []
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: settings } }))
  await page.route('**/api/admin/settings', route => {
    const changes = route.request().postDataJSON() as { popularSearches: { to: typeof settings.popularSearches } }
    patches.push(changes)
    settings.popularSearches = changes.popularSearches.to
    return route.fulfill({ json: { ok: true, data: settings } })
  })
  await page.goto('/admin/settings')
  await page.getByRole('button', { name: 'Popular searches' }).click()
  await page.getByRole('button', { name: 'Add term' }).click()
  await expect(page.getByLabel('Arabic 2')).toBeFocused()
  await page.getByLabel('Arabic 2').fill(' مسك ')
  await page.getByLabel('English 2').fill('Musk')
  const save = page.getByRole('button', { name: 'Save section' })
  await save.click()
  await expect(page.getByText('Settings saved')).toBeVisible()
  await page.getByRole('button', { name: 'Remove term 2' }).click()
  await page.getByRole('button', { name: 'Remove term 1' }).press('Enter')
  await expect(page.getByRole('button', { name: 'Add term' })).toBeFocused()
  await save.click()
  await expect(page.getByText('Settings saved')).toBeVisible()
  const both = [{ ar: 'عود', en: 'Oud' }, { ar: 'مسك', en: 'Musk' }]
  expect(patches).toEqual([{ popularSearches: { from: [both[0]], to: both } }, { popularSearches: { from: both, to: [] } }])
})

for (const late of [false, true]) test(`popular searches from ${late ? 'a late answer to an earlier save' : 'an old form'} never replace a colleague's change`, async ({ context }) => {
  await context.addInitScript(() => {
    localStorage.setItem('locale', 'en')
    localStorage.setItem('user', JSON.stringify({ id: 7, role: 'staff', permissions: ['edit_store_settings'] }))
  })
  type Terms = { ar: string; en: string }[]
  const settings = { deliveryEstimate: { ar: 'اليوم', en: 'Today' }, deliveryFee: 2, popularSearches: Array.from({ length: 10 }, (_, i) => ({ ar: `عود ${i}`, en: `Oud ${i}` })) as Terms }
  let saving: Promise<void> | undefined, refresh: Promise<void> | undefined, down = false
  await context.route('**/api/settings', async route => {
    await refresh
    await route.fulfill(down ? { status: 503, json: { ok: false } } : { json: { ok: true, data: settings } })
  })
  await context.route('**/api/admin/settings', async route => {
    const { from, to } = (route.request().postDataJSON() as { popularSearches: { from: Terms; to: Terms } }).popularSearches
    if (JSON.stringify(from) !== JSON.stringify(settings.popularSearches)) return route.fulfill({ status: 409, json: { ok: false } })
    settings.popularSearches = to
    const json = { ok: true, data: { ...settings } }
    await saving
    await route.fulfill({ json })
  })
  const open = async () => {
    const page = await context.newPage()
    await page.goto('/admin/settings')
    await page.getByRole('button', { name: 'Popular searches' }).click()
    return { page, first: page.getByLabel('English 1', { exact: true }), last: page.getByLabel('English 10'), save: page.getByRole('button', { name: 'Save section' }), saved: page.getByText('Settings saved') }
  }
  const mine = await open(), answer = Promise.withResolvers<void>(), read = Promise.withResolvers<void>()
  const refreshed = () => mine.page.waitForResponse('**/api/settings')
  if (late) {
    saving = answer.promise
    await mine.last.fill('Rose')
    await mine.save.click()
    await expect.poll(() => settings.popularSearches[9].en).toBe('Rose')
    saving = undefined
  }
  const colleague = await open()
  await colleague.first.fill('Musk')
  await colleague.save.click()
  await expect(colleague.saved).toBeVisible()
  const newer = settings.popularSearches
  if (late) {
    // This refresh overlaps the save, so the form reads the settings again after the late answer.
    const overlapping = refreshed()
    await mine.page.evaluate(() => { window.dispatchEvent(new Event('focus')) })
    await overlapping
    refresh = read.promise
    answer.resolve()
    await expect(mine.saved).toBeVisible()
  }
  await mine.last.fill('Amber')
  if (late) {
    const latest = refreshed()
    read.resolve()
    await latest
    await expect(mine.last).toBeFocused()
  }
  const alert = mine.page.getByRole('alert'), reload = mine.page.getByRole('button', { name: 'Reload' })
  const kept = async (text = 'Amber') => {
    await expect(alert).toContainText('Another editor saved changes.')
    await expect(mine.last).toHaveValue(text)
    await expect(mine.save).toBeDisabled()
  }
  down = true
  let failed = refreshed()
  await mine.last.press('Enter')
  await failed
  await kept()
  // The list is longer than the screen, and staff saved from its last field.
  await expect(alert).toBeFocused()
  await expect(alert).toBeInViewport({ ratio: 1 })
  expect(settings.popularSearches).toEqual(newer)

  // The warning and the typed text stay until the latest list arrives.
  failed = refreshed()
  await reload.click()
  await failed
  await kept()
  down = false
  const latest = Promise.withResolvers<void>()
  refresh = latest.promise
  await reload.click()
  await kept()
  if (!late) {
    // Text typed after Reload was pressed also stays until staff press it again.
    await mine.last.fill('Amber oil')
    const answered = refreshed()
    latest.resolve()
    await (await answered).finished()
    await mine.page.evaluate(() => new Promise(resolve => { setTimeout(resolve, 100) }))
    await kept('Amber oil')
    await reload.click()
  }
  latest.resolve()
  await expect(mine.first).toHaveValue('Musk')
  await expect(alert).toHaveCount(0)
  await mine.last.fill('Amber')
  await mine.save.click()
  await expect(mine.saved).toBeVisible()
  expect(settings.popularSearches).toEqual(newer.with(9, { ...newer[9], en: 'Amber' }))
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
    await page.route('**/api/products/test-rosewood?full=1', route => route.fulfill({ json: { ok: true, data: { ...item, images: '[]' } } }))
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
      await expect(result).toHaveAttribute('href', '/products/test-rosewood?variant=42')
      await result.click()
    }
    await expect(page).toHaveURL(/\/products\/test-rosewood\?variant=42$/)
    await expect(store.drawer).toBeHidden()
  })
}

test('the header leaves on the way down and returns on the way up', async ({ page }) => {
  const store = new Storefront(page)
  await page.goto('/terms')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(store.header.getByRole('link', { name: 'Calculator', exact: true })).toHaveAttribute('href', '/calculator')
  await page.mouse.move(400, 400)
  await page.mouse.wheel(0, 700)
  await expect(store.menu).not.toBeInViewport()
  // Keyboard focus never lands on a header that is out of sight.
  await page.keyboard.press('Control+/')
  await expect(store.query).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(store.search).toBeFocused()
  await expect(store.search).toBeInViewport({ ratio: 1 })
  await store.search.evaluate(button => button.blur())
  await expect(store.menu).not.toBeInViewport()
  await page.mouse.wheel(0, -120)
  await expect(store.menu).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(200)
  await page.mouse.wheel(0, 300)
  await expect(store.menu).not.toBeInViewport()
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  test('the menu offers the calculator when a menu published by staff leaves it out', async ({ page }) => {
    const store = new Storefront(page)
    const group = { en: 'Explore', ar: 'اكتشف', items: [{ en: 'Our journal', ar: 'مجلتنا', url: '/blog' }] }
    await page.route('**/api/menu', route => route.fulfill({ json: { ok: true, data: { header: [group], mega: [], footer: [group] } } }))
    await page.goto('/services')
    await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Our journal' })).toBeVisible()
    await store.menu.click()
    await store.drawer.getByRole('link', { name: 'Perfume calculator' }).click()
    await expect(page).toHaveURL(/\/calculator$/)
  })
})

test('the language changes only when its texts have arrived', async ({ page }) => {
  let release = () => {}
  const waiting = new Promise<void>(resolve => { release = resolve })
  await page.route('**/i18n/ar/messages*', async route => { await waiting; await route.fallback() })
  await page.goto('/cart')
  const html = page.locator('html'), toggle = page.getByRole('banner').locator('.shop-language')
  const asked = page.waitForRequest('**/i18n/ar/messages*')
  await toggle.click()
  await asked
  await expect(html).toHaveAttribute('lang', 'en')
  await expect(html).toHaveAttribute('dir', 'ltr')
  release()
  await expect(html).toHaveAttribute('lang', 'ar')
  await expect(html).toHaveAttribute('dir', 'rtl')
  await expect(page.getByRole('heading', { name: 'سلة التسوق فارغة' })).toBeVisible()
  await expect(toggle).toHaveAccessibleName('English, التبديل إلى الإنجليزية')
})

test('a language that cannot be downloaded offers no refresh while an order waits for its answer', async ({ page }) => {
  await page.route('**/i18n/ar/messages*', route => route.abort())
  let answer = () => {}
  const waiting = new Promise<void>(resolve => { answer = resolve })
  await page.route('**/api/checkout', async route => { await waiting; await route.fulfill({ json: { ok: true, data: { order_id: 7, sig: 'fixture' } } }) })
  await page.goto('/cart')
  let questions = 0
  page.on('dialog', async dialog => { questions++; await dialog.dismiss() })
  const toggle = page.getByRole('banner').locator('.shop-language'), sent = page.waitForRequest('**/api/checkout')
  const order = page.evaluate(async path => { await (await import(path)).initiatePayment({}) }, '/src/lib/api/checkout.ts')
  await sent
  const failed = page.waitForEvent('requestfailed', request => request.url().includes('/i18n/ar/'))
  await toggle.click()
  await failed
  await page.waitForTimeout(200)
  expect(questions).toBe(0)
  answer()
  await order
  await toggle.click()
  await expect.poll(() => questions).toBe(1)

  // The checkout page can be on its way to the payment page after the answer. Its address also works with a capital.
  await page.goto('/Checkout')
  const failedAgain = page.waitForEvent('requestfailed', request => request.url().includes('/i18n/ar/'))
  await toggle.click()
  await failedAgain
  await page.waitForTimeout(200)
  expect(questions).toBe(1)
})

test('a language that cannot be downloaded leaves the page as it is and offers a refresh', async ({ page }) => {
  let blocked = true
  await page.route('**/i18n/ar/messages*', route => blocked ? route.abort() : route.fallback())
  await page.goto('/cart')
  const html = page.locator('html'), toggle = page.getByRole('banner').locator('.shop-language')
  const answers = [false, true], questions: string[] = []
  page.on('dialog', async dialog => {
    questions.push(dialog.message())
    if (answers.shift()) { blocked = false; await dialog.accept() } else await dialog.dismiss()
  })
  await toggle.click()
  await expect.poll(() => questions).toEqual(['Could not change the language. Refresh the page?'])
  await expect(html).toHaveAttribute('lang', 'en')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('locale'))).toBe('"en"')
  await toggle.click()
  await expect(html).toHaveAttribute('lang', 'ar')
  expect(questions).toHaveLength(2)
})
