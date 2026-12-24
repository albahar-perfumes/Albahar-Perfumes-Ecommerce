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
  await expect(page.getByRole('status').filter({ hasText: 'A new version of the admin is ready.' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeVisible()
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
  await expect(page.getByRole('status').filter({ hasText: 'You are offline.' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'No internet connection' })).toBeVisible()
  await context.setOffline(false)
  // The page asks the server every three seconds, then loads the admin again.
  await expect(page.getByRole('heading', { name: 'Orders' })).toBeVisible({ timeout: 15000 })
  expect(await page.evaluate(() => caches.keys())).toEqual([])
  await page.goto('/terms')
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull()
})
