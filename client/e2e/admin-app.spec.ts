import { expect, test } from '@playwright/test'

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
  const opened = await page.evaluate(() => performance.timeOrigin)
  await page.getByRole('link', { name: 'Reviews', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/reviews$/)
  await page.getByRole('link', { name: 'Store settings', exact: true }).click()
  await fee.fill('42')
  const failed = page.waitForEvent('console', message => message.text().includes('Admin screen failed to load'))
  fail()
  await failed
  await expect(fee).toHaveValue('42')
  await page.getByRole('link', { name: 'Reviews', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Could not load this page' })).toBeVisible()
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(opened)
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
  await page.getByRole('banner').getByRole('button', { name: 'Menu', exact: true }).click()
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
    await form.getByRole('button', { name: 'Login', exact: true }).click()
    await expect.poll(() => logins).toBe(1)
  }

  await page.bringToFront()
  await page.getByRole('banner').getByRole('button', { name: 'Menu', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Logout' }).click()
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

test('staff can reach the settlement date by keyboard between the offline message and the cookie prompt', async ({ page, context, browserName }) => {
  await page.setViewportSize({ width: 320, height: 533 })
  await page.route('**/api/admin/orders?*', route => route.fulfill({ json: { ok: true, total: 1, data: [{ id: 21, items: [], status: 'delivered', history: [], total: 12,
    created_at: '2026-01-01 22:00:00', payment_method: 'cash_on_delivery', payment_status: 'paid', settlement_status: 'pending' }] } }))
  await page.goto('/admin/orders?lang=en')
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' })
  const order = page.getByRole('checkbox')
  await order.check()
  await context.setOffline(true)
  const notice = page.getByRole('status').filter({ hasText: 'Offline.' })
  await expect(notice).toBeVisible()
  await order.focus()
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab'
  const submit = page.getByRole('button', { name: 'Mark received' }), date = page.getByLabel('Received date')
  async function reach(control: typeof submit, key: string) {
    await expect(async () => {
      if (!await control.evaluate(el => el === document.activeElement)) await page.keyboard.press(key)
      await expect(control).toBeFocused({ timeout: 100 })
    }).toPass()
    await expect.poll(async () => {
      const [bar, box] = await Promise.all([notice.boundingBox(), control.boundingBox()])
      const prompt = await page.locator('.cookie-strip').count() ? await page.locator('.cookie-strip').boundingBox() : null
      return box!.y >= bar!.y + bar!.height && box!.y + box!.height <= (prompt?.y ?? 533)
    }).toBe(true)
  }
  await reach(submit, `Shift+${tab}`)
  await reach(date, `Shift+${tab}`)
  await page.getByRole('button', { name: 'Reject' }).click()
  await order.focus()
  await reach(date, `Shift+${tab}`)
  await reach(submit, tab)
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
