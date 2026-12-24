import { expect, test, type Request } from '@playwright/test'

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
    const steps = page.getByRole('dialog', { name: 'ثبّت لوحة الإدارة على هاتفك' })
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
  await expect(page.getByRole('status').filter({ hasText: 'New version ready.' })).toBeVisible()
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
  await expect(page.getByRole('heading', { name: 'This screen could not load' })).toBeVisible()
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(opened)
})

test('Refresh recovers a screen that failed to load', async ({ page }) => {
  test.slow() // The reload fetches the unbundled client again.
  await page.goto('/admin/orders?lang=en')
  await expect(page.getByRole('button', { name: 'Refresh orders' })).toBeVisible()
  const screen = (url: URL) => url.pathname.endsWith('/AdminReviews.tsx')
  await page.route(screen, route => route.fulfill({ status: 503 }))
  // The built client preloads each screen like this. Safari then reuses the failure after a plain reload.
  await page.evaluate(() => new Promise(resolve => {
    const link = Object.assign(document.createElement('link'), { rel: 'modulepreload', as: 'script', crossOrigin: '', href: '/src/pages/admin/AdminReviews.tsx' })
    link.onload = link.onerror = resolve
    document.head.append(link)
  }))
  await page.getByRole('link', { name: 'Reviews', exact: true }).click()
  const failed = page.getByRole('alert').filter({ hasText: 'This screen could not load' })
  await expect(failed).toBeVisible()
  await page.unroute(screen)
  const fetched = page.waitForRequest(request => screen(new URL(request.url())) && request.resourceType() === 'fetch')
  await failed.getByRole('button', { name: 'Refresh' }).click()
  await fetched
  await expect(page.getByText('No reviews yet')).toBeVisible({ timeout: 20000 })
})

test('staff cannot make edits that a pending Refresh would discard', async ({ page }) => {
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: { deliveryFee: 3, deliveryEstimate: { ar: 'اليوم', en: 'Today' } } } }))
  await page.goto('/admin/orders?lang=en')
  await page.route('**/admin', route => route.fulfill({ contentType: 'text/html', body: '<script type="module" crossorigin src="/assets/index-next.js"></script>' }))
  await page.getByRole('link', { name: 'Store settings', exact: true }).click()
  const fee = page.getByLabel('Fallback delivery fee (KD)')
  await expect(fee).toHaveValue('3')
  const opened = await page.evaluate(() => performance.timeOrigin)
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/held.css', async route => { await held; await route.fulfill({ contentType: 'text/css', body: '' }) })
  await page.evaluate(() => document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', media: 'print', href: '/held.css' })))

  const field = (await fee.boundingBox())!
  // The request can also end at the app's own five-second limit.
  const retry = (request: Request) => request.url().endsWith('/held.css') && request.resourceType() === 'fetch'
  const settled = Promise.race([page.waitForEvent('requestfinished', { predicate: retry, timeout: 25000 }), page.waitForEvent('requestfailed', { predicate: retry, timeout: 25000 })])
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Refreshing...' })).toBeFocused()
  await page.mouse.click(field.x + 20, field.y + field.height / 2)
  await page.keyboard.type('42')
  await expect(fee).toHaveValue('3')

  await page.evaluate(() => history.back())
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('link', { name: 'Store settings', exact: true }).click()
  await fee.fill('42')
  release()
  await settled
  await page.getByRole('link', { name: 'Orders', exact: true }).focus()
  await expect(fee).toHaveValue('42')
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(opened)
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
