import { expect, test } from '@playwright/test'
import { answerOrders } from './orders'

test.beforeEach(async ({ page, baseURL }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'owner', name_en: 'Sam' })))
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== baseURL) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    return route.fulfill({ json: { ok: true, data: [], total: 0 } })
  })
})

test.describe('on an iPhone', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1' })

  test('staff read the install steps in Arabic and only the admin links the manifest', async ({ page }) => {
    await page.goto('/admin/orders?lang=ar')
    const href = await page.locator('link[rel=manifest]').getAttribute('href')
    const manifest = await (await page.request.get(href!)).json()
    expect(manifest).toMatchObject({ start_url: '/admin', scope: '/admin', display: 'standalone' })
    for (const icon of manifest.icons) expect((await page.request.get(icon.src)).headers()['content-type']).toBe('image/png')
    const open = page.getByRole('button', { name: 'تثبيت التطبيق' })
    await open.press('Enter')
    const steps = page.getByRole('dialog', { name: 'تثبيت تطبيق إدارة المتجر' })
    await expect(steps.getByRole('listitem').filter({ hasText: 'إضافة إلى الشاشة الرئيسية' })).toBeVisible()
    await expect(steps.getByRole('heading', { name: 'أندرويد' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(open).toBeFocused()
    await page.goto('/terms')
    await expect(page.getByRole('main')).toBeVisible()
    await expect(page.locator('link[rel=manifest]')).toHaveCount(0)
  })
})

test('an open admin offers the new version after a deploy', async ({ page }) => {
  await page.goto('/admin/orders?lang=en')
  await expect(page.getByRole('heading', { name: 'Orders' })).toBeVisible()
  await page.route('**/admin', route => route.fulfill({ contentType: 'text/html', body: '<script type="module" crossorigin src="/assets/index-next.js"></script>' }))
  await page.getByRole('link', { name: 'Reviews', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Update ready.' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeVisible()
})

test('a screen that fails to load never discards edits made on another screen', async ({ page }) => {
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: { deliveryFee: 3, deliveryEstimate: { ar: 'اليوم', en: 'Today' } } } }))
  let fail!: () => void
  const held = new Promise<void>(resolve => { fail = resolve })
  await page.route('**/AdminReviews.tsx*', async route => { await held; await route.fulfill({ status: 404 }) })
  await page.goto('/admin/settings?lang=en')
  const fee = page.getByLabel('Fallback delivery fee (KD)')
  await expect(fee).toHaveValue('3')
  // A reload would drop this. performance.timeOrigin can change without one in WebKit when the computer corrects its clock.
  await page.evaluate(() => { document.documentElement.dataset.opened = 'true' })
  await page.getByRole('link', { name: 'Reviews', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/reviews$/)
  await page.getByRole('link', { name: 'Store settings', exact: true }).click()
  await fee.fill('42')
  const failed = page.waitForEvent('console', message => message.text().includes('Admin screen failed to load'))
  fail()
  await failed
  await expect(fee).toHaveValue('42')
  await page.getByRole('link', { name: 'Reviews', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByRole('heading', { name: 'Could not load this page' })).toBeVisible()
  await expect(page.locator('html[data-opened]')).toBeAttached()
})

test('Refresh recovers a screen that failed to load', async ({ page }) => {
  test.slow() // The reload fetches the unbundled client again.
  await page.goto('/admin/orders?lang=en')
  await expect(page.getByRole('button', { name: 'Refresh orders' })).toBeVisible()
  const screen = (url: URL) => url.pathname.endsWith('/AdminReviews.tsx')
  // Only the screen itself fails. The app fetches its files again in the background.
  await page.route(screen, route => route.request().resourceType() === 'fetch' ? route.continue() : route.fulfill({ status: 503 }))
  // The built client preloads each screen like this. Safari then reuses the failure after a plain reload.
  await page.evaluate(() => new Promise(resolve => {
    const link = Object.assign(document.createElement('link'), { rel: 'modulepreload', as: 'script', crossOrigin: '', href: '/src/pages/admin/AdminReviews.tsx' })
    link.onload = link.onerror = resolve
    document.head.append(link)
  }))
  const fetched = page.waitForRequest(request => screen(new URL(request.url())) && request.resourceType() === 'fetch')
  await page.getByRole('link', { name: 'Reviews', exact: true }).click()
  const failed = page.getByRole('alert').filter({ hasText: 'Could not load this page' })
  await expect(failed).toBeVisible()
  await (await fetched).response()
  await page.unroute(screen)
  await failed.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.getByText('No reviews yet')).toBeVisible({ timeout: 20000 })
})

test('a pending Refresh blocks the page until the new one arrives', async ({ page }) => {
  test.slow() // The reload fetches the unbundled client again.
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: { deliveryFee: 3, deliveryEstimate: { ar: 'اليوم', en: 'Today' } } } }))
  await page.goto('/admin/orders?lang=en')
  await page.route('**/admin', route => route.fulfill({ contentType: 'text/html', body: '<script type="module" crossorigin src="/assets/index-next.js"></script>' }))
  await page.getByRole('link', { name: 'Store settings', exact: true }).click()
  const fee = page.getByLabel('Fallback delivery fee (KD)')
  await expect(fee).toHaveValue('3')
  const field = (await fee.boundingBox())!

  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/admin/settings', async route => { await held; await route.continue() })
  // Playwright cannot query a page while its reload is pending, so the page records what happened.
  await page.evaluate(() => {
    const log = (name: string) => sessionStorage.setItem(name, 'yes')
    document.addEventListener('input', () => log('edited'))
    window.addEventListener('pagehide', () => { if (document.querySelector('dialog#admin-refreshing[open]')) log('blocked to the end') })
  })
  const reload = page.waitForRequest(request => request.isNavigationRequest())
  await page.getByRole('button', { name: 'Refresh', exact: true }).click({ noWaitAfter: true })
  await reload
  for (let press = 0; press < 2; press++) await page.keyboard.press('Escape')
  await page.mouse.click(field.x + 20, field.y + field.height / 2)
  await page.keyboard.type('42')
  const loaded = page.waitForEvent('load')
  release()
  await loaded
  await expect(fee).toHaveValue('3', { timeout: 20000 })
  expect(await page.evaluate(() => ['edited', 'blocked to the end'].map(name => sessionStorage.getItem(name)))).toEqual([null, 'yes'])
})

test('staff see an offline message when the phone still reports a connection', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 600 })
  await page.goto('/admin/orders?lang=en')
  const refresh = page.getByRole('button', { name: 'Refresh orders' })
  await expect(refresh).toBeVisible()
  const dead = (url: URL) => url.pathname === '/admin' || url.pathname.startsWith('/api/')
  await page.route(dead, route => route.abort())
  await refresh.click()
  await expect(page.getByRole('status').filter({ hasText: 'Offline.' })).toBeInViewport({ ratio: 1 })
  await page.unroute(dead)
  await expect(page.getByRole('status').filter({ hasText: 'Back online.' })).toBeVisible({ timeout: 15000 })
})

test('the next person can log in only after an offline logout completes', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  const sent: string[] = []
  let connected = false
  await page.route('**/api/auth/*', route => {
    const path = new URL(route.request().url()).pathname
    if (route.request().method() !== 'POST') return route.fallback()
    if (!connected) return route.abort()
    sent.push(path)
    return route.fulfill({ json: { ok: true, data: path.endsWith('login') ? { user: { id: 2, role: 'owner', name_en: 'Next' }, token: 'next' } : null } })
  })
  await page.goto('/admin/orders?lang=en')
  await page.getByRole('button', { name: 'Other pages' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Logout' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
  const warning = page.getByRole('status').filter({ hasText: 'The last logout will finish when this device reconnects' })
  await expect(warning).toBeVisible()
  const form = page.getByRole('main')
  await form.getByLabel('Email').fill('next@test.com')
  await form.getByLabel('Password', { exact: true }).fill('password123')
  await form.getByRole('button', { name: 'Login', exact: true }).click()
  await expect(form.getByText('Login failed. The previous logout on this device must finish first.')).toBeVisible()
  connected = true
  await form.getByRole('button', { name: 'Login', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Orders' })).toBeVisible()
  await expect(warning).toHaveCount(0)
  expect(sent).toEqual(['/api/auth/logout', '/api/auth/login'])
})

test('an offline logout keeps both admin tabs open and discards a login that was already on its way', async ({ page, context }) => {
  test.slow() // Four tabs load the unbundled client.
  const logout = Promise.withResolvers<void>(), login = Promise.withResolvers<void>()
  let connected = false, logins = 0
  await context.route(url => url.pathname.startsWith('/api/'), async route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/auth/logout') {
      if (connected) return route.fulfill({ json: { ok: true, data: null } })
      await logout.promise
      return route.abort()
    }
    if (path === '/api/auth/login') {
      logins++
      await login.promise
      return route.fulfill({ json: { ok: true, data: { user: { id: 2, role: 'owner', name_en: 'Next' }, token: 'late' } } })
    }
    return route.fulfill({ json: { ok: true, data: [], total: 0 } })
  })
  await page.unroute('**/*')
  await page.goto('/admin/orders?lang=en')
  const other = await context.newPage(), shop = await context.newPage(), queued = await context.newPage()
  await other.goto('/admin/orders?lang=en')
  await expect(other.getByRole('heading', { name: 'Orders' })).toBeVisible()
  // The first login waits for the server. The second waits for the first.
  for (const tab of [shop, queued]) {
    await tab.goto('/login?lang=en')
    const form = tab.getByRole('main')
    await form.getByLabel('Email').fill('next@test.com')
    await form.getByLabel('Password', { exact: true }).fill('password123')
    await form.getByRole('button', { name: 'Log In', exact: true }).click()
    await expect.poll(() => logins).toBe(1)
  }

  await page.bringToFront()
  await page.getByRole('button', { name: 'Logout' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
  await expect(other.getByRole('heading', { name: 'Orders' })).toBeHidden()
  for (const tab of [shop, queued]) await expect(tab.getByRole('main').getByText('Login failed.')).toBeVisible()
  logout.resolve()
  for (const tab of [page, other]) {
    await expect(tab.getByRole('status').filter({ hasText: 'Keep this page open.' })).toBeVisible({ timeout: 20000 })
    expect(new URL(tab.url()).pathname).toBe('/admin/orders')
  }
  connected = true
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(() => page.evaluate(() => localStorage.getItem('logout-unfinished')), { timeout: 20000 }).toBeNull()
  login.resolve() // Until now the server had not answered the first login.
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('token') ?? 'null'))).toBeNull()
  expect(logins).toBe(1)
})

test('staff can reach the settlement date by keyboard below the offline message, with the cookie prompt still open', async ({ page, context, browserName }) => {
  await page.setViewportSize({ width: 320, height: 533 })
  await page.route('**/api/admin/orders?*', route => answerOrders(route, [21, 22].map(id => ({ id, items: [], status: 'delivered', history: [], total: 12,
    created_at: '2026-01-01 22:00:00', payment_method: 'cash_on_delivery', payment_status: 'paid', settlement_status: 'pending' }))))
  await page.goto('/admin/orders?lang=en')
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' })
  await page.getByRole('button', { name: 'Record several' }).press('Enter')
  const sheet = page.getByRole('dialog', { name: 'Pending settlements' })
  const order = sheet.getByRole('checkbox', { name: /22/ })
  await order.check()
  await context.setOffline(true)
  const notice = sheet.getByRole('status').filter({ hasText: 'Offline.' })
  await expect(notice).toBeVisible()
  await order.focus()
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab'
  const submit = sheet.getByRole('button', { name: 'Mark received' }), date = page.getByLabel('Received date')
  async function reach(control: typeof submit, key: string) {
    await expect(async () => {
      if (!await control.evaluate(el => el === document.activeElement)) await page.keyboard.press(key)
      await expect(control).toBeFocused({ timeout: 100 })
    }).toPass()
    // Nothing may cover any part of the control.
    await expect.poll(() => control.evaluate(el => {
      const { left, right, top, bottom } = el.getBoundingClientRect()
      return [[left + 3, top + 3], [right - 3, top + 3], [left + 3, bottom - 3], [right - 3, bottom - 3]].every(([x, y]) => el.contains(document.elementFromPoint(x, y)))
    })).toBe(true)
  }
  await reach(date, tab)
  await reach(submit, tab)
  await reach(date, `Shift+${tab}`)
  await sheet.getByRole('button', { name: 'Close' }).press('Enter')
  await expect(page.getByRole('button', { name: 'Record several' })).toBeFocused()
  await page.getByRole('button', { name: 'Reject' }).click()
})

for (const lang of ['en', 'ar']) for (const [width, height] of [[320, 590], [320, 720], [820, 720]]) test(`long settings fields stay between the notice and the cookie prompt in ${lang} at ${width} x ${height}`, async ({ page, context, browserName }) => {
  await page.setViewportSize({ width, height })
  const text = { ar: 'نص الشحن '.repeat(30), en: 'Shipping text '.repeat(30) }
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: { deliveryFee: 3, freeDeliveryThreshold: 20, cashOrderLimit: 100, returnDays: 7,
    deliveryEstimate: { ar: 'اليوم', en: 'Today' }, shipping: text, returns: text, popularSearches: [], announcement: { enabled: false, ar: '', en: '', link: '' },
    whatsapp: '+96512345678', phone: '+96512345678', homepageVideoEnabled: true } } }))
  await page.goto(`/admin/settings?lang=${lang}`)
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' })
  const estimate = page.locator('input[name=en]')
  await expect(estimate).toBeVisible()
  await context.setOffline(true)
  const notice = page.locator('.sticky:has([role=status])').first()
  await expect(notice).toBeVisible()
  await estimate.focus()
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab'
  for (const [name, key] of [['shipping_ar', tab], ['shipping_en', tab], ['returns_ar', tab], ['returns_en', tab], ['returns_ar', `Shift+${tab}`], ['shipping_en', `Shift+${tab}`]]) {
    await page.keyboard.press(key)
    const field = page.locator(`textarea[name=${name}]`)
    await expect(field).toBeFocused()
    await expect.poll(async () => {
      const [bar, box, prompt] = await Promise.all([notice.boundingBox(), field.boundingBox(), page.locator('.cookie-strip').boundingBox()])
      const start = bar!.y + bar!.height
      // A field taller than the space between them starts at the top of it.
      return box!.y >= start - 1 && (box!.y + box!.height <= prompt!.y + 1 || (box!.height > prompt!.y - start && box!.y <= start + 1))
    }).toBe(true)
  }
})

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true })

  for (const where of ['field', 'label']) for (const [width, scale] of [[320, 200], [1024, 100]]) test(`pressing the ${where} of a long settings field never scrolls to it at ${width} px`, async ({ page, context }) => {
    await page.addInitScript(() => {
      const scroll = window.scrollBy.bind(window) as (options: ScrollToOptions) => void
      window.scrollBy = ((options: ScrollToOptions) => { document.documentElement.dataset.scrolled = 'true'; scroll(options) }) as typeof window.scrollBy
    })
    await page.setViewportSize({ width, height: 720 })
    const lines = ['Shipping', 'Second', 'Third', 'Fourth', 'Fifth'].join(String.fromCharCode(10)), text = { ar: lines, en: lines }
    await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: { deliveryFee: 3, freeDeliveryThreshold: 20, cashOrderLimit: 100, returnDays: 7,
      deliveryEstimate: { ar: 'اليوم', en: 'Today' }, shipping: text, returns: text, popularSearches: [], announcement: { enabled: false, ar: '', en: '', link: '' },
      whatsapp: '+96512345678', phone: '+96512345678', homepageVideoEnabled: true } } }))
    await page.goto('/admin/settings?lang=en')
    await page.addStyleTag({ content: `html { font-size: ${scale}% !important }` })
    const field = page.locator('textarea[name=shipping_en]')
    await expect(field).toBeVisible()
    await context.setOffline(true)
    await expect(page.locator('.sticky:has([role=status])').first()).toBeVisible()
    for (const press of ['double-click', 'click', 'tap']) {
      await field.fill(lines)
      await page.locator('input[name=en]').focus()
      const prompt = (await page.locator('.cookie-strip').boundingBox())!.y
      // The prompt covers all but the first line.
      await field.evaluate((element, top) => { element.scrollTop = 0; scrollTo({ top: scrollY + element.getBoundingClientRect().top - top, behavior: 'instant' }) }, prompt - 25 * scale / 100)
      const before = (await field.boundingBox())!, x = before.x + 60 * scale / 100, y = before.y + (where === 'field' ? 18 : -10) * scale / 100
      if (press === 'tap') await page.touchscreen.tap(x, y)
      else if (press === 'click') await page.mouse.click(x, y, { delay: 80 })
      else await page.mouse.dblclick(x, y, { delay: 80 })
      await page.evaluate(() => new Promise(done => setTimeout(done, 200)))
      if (where === 'field') {
        await expect(field, press).toBeFocused()
        const after = (await field.boundingBox())!.y
        if (press === 'double-click') {
          await page.keyboard.type('X')
          await expect(field).toHaveValue(lines.replace('Shipping', 'X'))
        }
        expect(after, press).toBeCloseTo(before.y, 0)
      }
      // After a press on the label, the browser itself scrolls to the field. The page must not scroll as well.
      await expect(page.locator('html'), press).not.toHaveAttribute('data-scrolled')
    }
  })
})

test('staff see "Offline" when an invoice download fails or "Mark Paid" stalls, and the app sends "Mark Paid" only once', async ({ page }) => {
  test.slow() // The connection check can take up to eight seconds.
  const order = { id: 21, items: [], status: 'confirmed', history: [], total: 12, created_at: '2026-01-01 22:00:00', payment_method: 'online', payment_status: 'pending' }
  await page.route('**/api/admin/orders?*', route => answerOrders(route, [order]))
  await page.goto('/admin/orders?lang=en')
  await page.getByRole('button', { name: /^#21/ }).click()
  const sheet = page.getByRole('dialog')
  await expect(page.getByRole('button', { name: 'Download invoice' })).toBeVisible()
  await page.waitForLoadState('networkidle') // The page checks the connection when it opens.
  const offline = sheet.getByRole('status').filter({ hasText: 'Offline.' }), back = page.getByRole('status').filter({ hasText: 'Back online.' })
  const server = (url: URL) => url.pathname === '/admin'
  await page.route(server, route => route.abort())
  await page.route('**/api/admin/orders/21/invoice?*', route => route.abort())
  await page.getByRole('button', { name: 'Download invoice' }).click()
  await expect(offline).toBeVisible()
  await page.unroute(server)
  await expect(back).toBeVisible({ timeout: 15000 })
  await expect(offline).toHaveCount(0)

  let saves = 0
  await page.route(server, () => { /* Leave the connection check unanswered. */ })
  await page.route('**/api/admin/orders/21/pay', () => { saves++ })
  await sheet.getByRole('button', { name: 'Mark Paid' }).click()
  await sheet.locator('form').getByRole('button', { name: 'Mark Paid' }).click()
  await expect(offline).toBeVisible({ timeout: 15000 })
  expect(saves).toBe(1)
})

test('staff see neither "Offline" nor "Back online" when they log in after reconnecting', async ({ page }) => {
  // The installed app has its own login page.
  await page.addInitScript(() => {
    localStorage.setItem('user', 'null')
    Object.defineProperty(navigator, 'standalone', { value: true })
  })
  await page.goto('/admin/orders?lang=en')
  await page.route('**/api/auth/login', route => route.abort())
  const server = (url: URL) => url.pathname === '/admin'
  await page.route(server, route => route.abort())
  const form = page.getByRole('main')
  await form.getByLabel('Email').fill('sam@test.com')
  await form.getByLabel('Password', { exact: true }).fill('password123')
  const login = form.getByRole('button', { name: 'Login', exact: true })
  // The message can appear before this login fails. The next login needs its own answer.
  const failed = page.waitForEvent('requestfailed', request => new URL(request.url()).pathname === '/api/auth/login')
  await login.click()
  await failed
  await expect(page.getByRole('status').filter({ hasText: 'No internet connection' })).toBeVisible()
  // A message can disappear again before an assertion looks for it.
  const messages = page.evaluate(() => new Promise<string[]>(resolve => {
    const seen: string[] = []
    new MutationObserver(() => {
      const text = [...document.querySelectorAll('[role=status]')].map(el => el.textContent).join()
      if (/Offline\.|Back online\./.test(text)) seen.push(text)
    }).observe(document.body, { subtree: true, childList: true, characterData: true })
    window.addEventListener('connection-checked', () => resolve(seen))
  }))
  await page.unroute(server)
  await page.route('**/api/auth/login', route => route.fulfill({ json: { ok: true, data: { user: { id: 1, role: 'owner', name_en: 'Sam' }, token: 'fresh' } } }))
  const checked = page.waitForResponse(response => server(new URL(response.url())))
  await login.click()
  await expect(page.getByRole('button', { name: 'Refresh orders' })).toBeVisible()
  await (await checked).finished()
  await page.evaluate(() => window.dispatchEvent(new Event('connection-checked')))
  expect(await messages).toEqual([])
})

test('staff can retry a refresh after 15 seconds while the old page stays blocked', async ({ page }) => {
  test.slow() // The reload fetches the unbundled client again.
  await page.setViewportSize({ width: 320, height: 590 })
  await page.goto('/admin/orders?lang=en')
  await expect(page.getByRole('button', { name: 'Refresh orders' })).toBeVisible()
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' })
  await page.route('**/admin', route => route.fulfill({ contentType: 'text/html', body: '<script type="module" crossorigin src="/assets/index-next.js"></script>' }))
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  const stuck = (url: URL) => url.pathname === '/admin/orders'
  await page.route(stuck, route => route.fulfill({ status: 204 }))
  await page.clock.install()
  await page.getByRole('button', { name: 'Refresh', exact: true }).click({ noWaitAfter: true })
  const box = page.locator('dialog#admin-refreshing')
  await expect(box).toHaveAccessibleName('Refreshing the page...')
  const retry = box.getByRole('button', { name: 'Refresh Page' })
  await expect(retry).toBeHidden()
  const overflow = () => box.evaluate(el => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const { paddingLeft } = getComputedStyle(el)
    return Math.round(el.getBoundingClientRect().left + parseFloat(paddingLeft) - range.getBoundingClientRect().left)
  })
  expect(await overflow()).toBeLessThanOrEqual(0)
  await page.clock.runFor(15000)
  await expect(retry).toBeFocused()
  expect(await overflow()).toBeLessThanOrEqual(0)
  await page.keyboard.press('Escape')
  await expect(box).toBeVisible()
  await page.unroute(stuck)
  await page.keyboard.press('Enter')
  await expect(box).toHaveCount(0, { timeout: 20000 })
  await expect(page.getByRole('button', { name: 'Refresh orders' })).toBeVisible({ timeout: 20000 })
})

test('a courier booking that was answered is not followed by an offline message from an older check', async ({ page }) => {
  const order = { id: 21, items: [], status: 'confirmed', history: [], total: 12, created_at: '2026-01-01 22:00:00', payment_method: 'online', payment_status: 'paid' }
  await page.route('**/api/admin/orders?*', route => answerOrders(route, [order]))
  await page.goto('/admin/orders?lang=en')
  await page.getByRole('button', { name: 'Book courier, order 21' }).click()
  await page.getByRole('radio', { name: 'Fahad Al Ahmad' }).check()
  await page.waitForLoadState('networkidle') // The page checks the connection when it opens.
  const check = Promise.withResolvers<void>(), booking = Promise.withResolvers<void>()
  let bookings = 0
  await page.route(url => url.pathname === '/admin', async route => { await check.promise; await route.abort() })
  await page.route('**/api/delivery/dispatch', async route => {
    bookings++
    await booking.promise
    await route.fulfill({ json: { ok: true, data: {} } })
  })
  const slow = page.waitForRequest(request => new URL(request.url()).pathname === '/admin')
  await page.getByRole('dialog').getByRole('button', { name: 'Book courier' }).click()
  const failed = page.waitForEvent('requestfailed', request => new URL(request.url()).pathname === '/admin')
  await slow
  // The order list that loads next stays unanswered, so only the booking shows that the connection works.
  await page.route('**/api/admin/orders?*', () => {})
  const list = page.waitForRequest('**/api/admin/orders?*')
  booking.resolve()
  await list
  check.resolve()
  await failed
  await page.evaluate(() => new Promise(requestAnimationFrame))
  await expect(page.getByRole('status').filter({ hasText: 'Offline.' })).toHaveCount(0)
  expect(bookings).toBe(1)
})

for (const [editor, path] of [['Menu editor', '/admin/menu'], ['Homepage editor', '/admin/homepage']]) test(`Back during a stuck refresh keeps the retry within reach in the ${editor} with unsaved changes`, async ({ page }) => {
  const link = { ar: 'الكل', en: 'Shop all', url: '/products' }
  const group = { ar: 'المتجر', en: 'Collections', items: [link] }
  await page.route('**/api/admin/menu', route => route.fulfill({ json: { ok: true, data: { revision: 1, menu: { header: [group], mega: [group], footer: [group] }, pages: [link] } } }))
  const reviews = { type: 'reviews', hidden: false, content: { title: { ar: 'آراء', en: 'Opinions' }, count: 3 } }
  await page.route('**/api/admin/homepage', route => route.fulfill({ json: { ok: true, data: { revision: 1, draft: null, published: [reviews], updated: null, publishedBy: null, canRestore: false } } }))
  await page.route('**/api/admin/homepage/items', route => route.fulfill({ json: { ok: true, data: { rows: [], reviews: [], reviewCount: 2 } } }))
  await page.goto('/admin/orders?lang=en')
  await page.getByRole('link', { name: editor }).click()
  if (path === '/admin/homepage') await page.getByRole('button', { name: /Opinions/ }).click()
  await page.getByLabel(path === '/admin/homepage' ? 'Title · English' : 'English label').fill('Changed')
  await page.route('**/admin', route => route.fulfill({ contentType: 'text/html', body: '<script type="module" crossorigin src="/assets/index-next.js"></script>' }))
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  const asked: string[] = []
  await page.route(url => url.pathname.startsWith('/admin/'), route => {
    if (!route.request().isNavigationRequest()) return route.fallback()
    asked.push(new URL(route.request().url()).pathname)
    return route.fulfill({ status: 204 })
  })
  await page.clock.install()
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Refresh', exact: true }).click({ noWaitAfter: true })
  await expect.poll(() => asked).toEqual([path])
  await page.evaluate(() => history.back())
  await expect.poll(() => asked).toEqual([path, '/admin/orders'])
  await page.clock.runFor(15000)
  await expect(page.locator('dialog[open]')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Refresh Page' })).toBeFocused()
})

test('staff without a connection see the offline page and nothing is cached', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Playwright supports service workers in Chromium only.')
  await page.goto('/admin/orders?lang=en')
  await expect(page.getByRole('heading', { name: 'Orders' })).toBeVisible()
  // The development client does not register the worker itself.
  await page.evaluate(async () => {
    const controlled = new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve))
    await navigator.serviceWorker.register('/admin-sw.js', { scope: '/admin' })
    await controlled
  })
  await context.setOffline(true)
  await expect(page.getByRole('status').filter({ hasText: 'Offline.' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'No internet connection' })).toBeVisible()
  await context.setOffline(false)
  // The page asks the server every three seconds, then loads the admin again.
  await expect(page.getByRole('heading', { name: 'Orders' })).toBeVisible({ timeout: 15000 })
  expect(await page.evaluate(() => caches.keys())).toEqual([])
  await page.goto('/terms')
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull()
})
