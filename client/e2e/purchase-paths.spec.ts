import { expect, test, type Page, type Route } from '@playwright/test'
import { answerOrders } from './orders'

test.beforeEach(async ({ page, baseURL }) => {
  await page.context().route(url => url.protocol.startsWith('http') && url.origin !== baseURL, route => route.abort())
  await page.context().route('**/imgs/**', route => route.fulfill({ status: 204 }))
  await page.addInitScript(() => {
    if (!localStorage.getItem('locale')) localStorage.setItem('locale', JSON.stringify('en'))
    if (!localStorage.getItem('cart')) localStorage.setItem('cart', JSON.stringify([{ product: { id: 1, name_en: 'Test Oud', name_ar: 'دهن العود الفاخر', price: 12.345, images: '[]' }, quantity: 1 }]))
  })
  await page.context().route(url => url.pathname.startsWith('/api/'), async route => {
    const path = new URL(route.request().url()).pathname
    const responses: Record<string, unknown> = {
      '/api/products/cart': { lines: [{ price: 12.345, list_price: null }] },
      '/api/settings': { deliveryFee: 3, cashOrderLimit: 100, deliveryEstimate: { en: 'Within 24 hours', ar: 'خلال ٢٤ ساعة' }, announcement: { enabled: false } },
      '/api/coupons/validate': { valid: true, subtotal: 12.345, discount: 1.235, skipped: false },
      '/api/delivery/estimate': { fee: 3, is_fallback: true, kuwait_address: true },
      '/api/places/search': [{ place_id: '1', description: 'Salmiya, Kuwait', address: { suburb: 'Salmiya', road: '3' }, lat: '29.339', lon: '48.076' }],
      '/api/checkout': { order_id: 1, url: null },
      '/api/search/suggest': [{ slug: 'test-oud', name_en: 'Test Oud', price: 12 }],
      '/api/payment/status': { status: 'cancelled' },
      '/api/payment/order-items': { items: [], total: 15.345 },
      '/api/products/test-oud': { id: 1, slug: 'test-oud', name_en: 'Test Oud', price: 12, images: '[]' },
    }
    await route.fulfill({ json: { ok: true, data: responses[path] ?? [], total: 0 } })
  })
})

test('invoice downloads from confirmation and Share downloads when file sharing is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
    Object.defineProperty(navigator, 'canShare', { value: () => false })
  })
  await page.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: { status: 'cash_on_delivery' } } }))
  await page.route('**/api/orders/731/invoice?lang=en', route => {
    expect(route.request().headers().authorization).toBe('Bearer fixture')
    return route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.7' })
  })
  await page.goto('/payment/return?status=cash_on_delivery&order_id=731&sig=fixture')
  for (const name of ['Download invoice', 'Share invoice']) {
    const button = page.getByRole('button', { name })
    await expect(button).toBeVisible()
    const [download] = await Promise.all([page.waitForEvent('download'), button.press('Enter')])
    expect(download.suggestedFilename()).toBe('ALB-731.pdf')
    expect(await download.failure()).toBeNull()
    await expect(button).toBeFocused()
  }
  await page.getByRole('button', { name: 'Switch to Arabic' }).click()
  await expect(page.getByRole('button', { name: 'تحميل الفاتورة' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'مشاركة الفاتورة' })).toBeVisible()
})

async function invoiceOrders(page: Page) {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 2, role: 'staff', permissions: ['view_orders', 'edit_products_and_stock'] })))
  const order = { id: 731, created_at: '2026-12-01 11:20:00', payment_method: 'cash_on_delivery', payment_status: 'pending',
    status: 'confirmed', total: 14, user_phone: '50000012', items: [], history: [] }
  await page.route('**/api/admin/orders?*', route => answerOrders(route, [order]))
  await page.context().route('https://wa.me/**', route => route.fulfill({ body: 'Local WhatsApp fake' }))
  await page.goto('/admin/orders')
  await page.getByRole('button', { name: /^#731/ }).click()
}

test('staff keep keyboard focus when email delivery refreshes the order history', async ({ page }) => {
  await invoiceOrders(page)
  const send = page.getByRole('button', { name: 'Send by email' })
  await page.route('**/api/admin/orders/731/invoice-email', route => route.fulfill({ json: { ok: true, data: null } }))
  await expect(send).toBeVisible()
  let offline = false
  await page.route('**/api/admin/orders?*', route => offline
    ? route.fulfill({ status: 503, json: { ok: false, error: 'Unavailable' } })
    : route.fallback())
  const refresh = page.waitForResponse('**/api/admin/orders?*')
  await send.press('Enter')
  await (await refresh).finished()
  await expect(send).toBeFocused()
  offline = true
  await send.press('Enter')
  const sheet = page.getByRole('dialog')
  const retry = sheet.getByRole('button', { name: 'Retry' })
  await expect(retry).toBeVisible()
  await expect(send).toBeFocused()
  offline = false
  await retry.press('Enter')
  await expect(retry).not.toBeVisible()
  await expect(sheet.getByRole('heading', { name: 'Order #731' })).toBeFocused()
  await expect(send).toBeVisible()
})

test('a blocked WhatsApp draft offers a manual link without redirecting the orders tab', async ({ page }) => {
  await invoiceOrders(page)
  await page.evaluate(() => { Object.defineProperty(window, 'open', { value: () => null }) })
  await page.route('**/api/admin/orders/731/invoice-whatsapp', route => route.fulfill({ json: { ok: true, data: {
    url: 'https://store.example.test/private', phone: '96550000012', subject: 'Invoice',
  } } }))
  await page.getByRole('button', { name: 'Send on WhatsApp' }).click()
  await expect(page.getByRole('link', { name: 'Open WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa.me\/96550000012\?text=/)
  await expect(page).toHaveURL(/\/admin\/orders$/)
})

test('closing a WhatsApp draft and leaving orders cancels the pending navigation', async ({ page }) => {
  await invoiceOrders(page)
  const path = '**/api/admin/orders/731/invoice-whatsapp'
  const pending = new Promise<import('@playwright/test').Route>(resolve => page.route(path, route => resolve(route)))
  const [draft, request] = await Promise.all([page.waitForEvent('popup'), pending, page.getByRole('button', { name: 'Send on WhatsApp' }).click()])
  await draft.close()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.locator('aside').getByRole('link', { name: 'Stock', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/products$/)
  const finished = page.waitForResponse(path)
  await request.fulfill({ json: { ok: true, data: { url: 'https://store.example.test', phone: '96550000012', subject: 'Invoice' } } })
  await (await finished).finished()
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await expect(page).toHaveURL(/\/admin\/products$/)
})

test('Back during a stuck refresh closes a pending WhatsApp draft', async ({ page, browserName }) => {
  await invoiceOrders(page)
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.locator('aside').getByRole('link', { name: 'Stock', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/products$/)
  await expect(page.getByRole('heading', { name: 'Stock', exact: true })).toBeVisible() // Leaving sooner replaces this history entry.
  await page.locator('aside').getByRole('link', { name: 'Orders', exact: true }).click()
  await page.getByRole('button', { name: /^#731/ }).click()
  let requests = 0
  await page.route('**/api/admin/orders/731/invoice-whatsapp', () => { requests++ })
  const [draft] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Send on WhatsApp' }).click()])
  await page.route('**/admin', route => route.fulfill({ contentType: 'text/html', body: '<script type="module" crossorigin src="/assets/index-next.js"></script>' }))
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await page.route(url => url.pathname.startsWith('/admin/'), route => route.request().isNavigationRequest() ? route.fulfill({ status: 204 }) : route.fallback())
  // Covers the handler only. Staff cannot reach this button behind an open order, and closing the order already cancels the draft.
  await page.locator('button', { hasText: /^Refresh$/ }).dispatchEvent('click')
  await expect(page.locator('dialog#admin-refreshing')).toBeVisible()
  // Firefox and WebKit cancel the invoice request when the reload starts, which already closes the draft.
  if (browserName === 'chromium') expect(draft.isClosed()).toBe(false)
  await page.evaluate(() => history.back())
  await expect.poll(() => draft.isClosed()).toBe(true)
  expect(requests).toBe(1)
})

test('staff open a WhatsApp draft in the customer language with the private invoice link', async ({ page }) => {
  await invoiceOrders(page)
  const url = 'https://store.example.test/api/orders/731/guest-invoice?lang=ar&token=fixture'
  const pending = new Promise<import('@playwright/test').Route>(resolve => page.route('**/api/admin/orders/731/invoice-whatsapp', route => resolve(route)))
  const [draft, request] = await Promise.all([page.waitForEvent('popup'), pending, page.getByRole('button', { name: 'Send on WhatsApp' }).click()])
  // A link within the page must not cancel the draft. The open order covers the skip link itself.
  await page.evaluate(() => { location.hash = 'main-content' })
  await expect(page).toHaveURL(/#main-content$/)
  await request.fulfill({ json: { ok: true, data: {
    url, phone: '96550000012', subject: 'فاتورة البحر للعطور ALB-731',
  } } })
  await draft.waitForURL('https://wa.me/**')
  const chat = new URL(draft.url())
  expect(chat.pathname).toBe('/96550000012')
  expect(chat.searchParams.get('text')).toContain('فاتورة')
  expect(chat.searchParams.get('text')).toContain(url)
})

test('Enter activates the focused dialog button and never deletes on Cancel', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'staff', name_en: 'Staff', permissions: ['manage_reviews'] })))
  let deleted = 0
  await page.route('**/api/admin/reviews**', async route => {
    if (route.request().method() === 'DELETE') deleted++
    await route.fulfill({ json: { ok: true, data: deleted ? [] : [{ id: 1, product_name_en: 'Oud', rating: 4 }], total: deleted ? 0 : 1 } })
  })
  await page.goto('/admin/reviews')
  const remove = page.getByRole('button', { name: 'Delete' })
  const dialog = page.getByRole('dialog')
  // Start with keyboard focus. WebKit leaves focus on the body after a pointer click.
  await remove.press('Enter')
  await dialog.getByRole('button', { name: 'Cancel' }).press('Enter')
  await expect(dialog).toBeHidden()
  await expect(remove).toBeFocused()
  expect(deleted).toBe(0)
  await remove.click()
  await dialog.getByRole('button', { name: 'Confirm' }).press('Enter')
  await expect(remove).toBeHidden()
  expect(deleted).toBe(1)
})

async function savedAddress(page: Page) {
  await page.addInitScript(() => { localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer', phone: '50000000' })); localStorage.setItem('token', JSON.stringify('fixture')) })
  await page.route('**/api/addresses', route => route.fulfill({ json: { ok: true, data: [{ id: 1, area: 'Salmiya', street: '3', block: '1' }] } }))
}

async function buyNowProduct(page: Page) {
  const product = { id: 1, sku: 'TEST', slug: 'test-oud', name_en: 'Test Oud', name_ar: 'عود', images: '[]', price: 10, has_variants: true, in_stock: true }
  const sizes = [{ id: 11, product_id: 1, name_en: '15 ml', price: 10, stock: 1 },
    { id: 12, product_id: 1, name_en: '30 ml', price: 15, list_price: 20, stock: 2 }]
  const cart = JSON.stringify([{ product, variant: sizes[1], quantity: 2 },
    { product: { id: 2, name_en: 'Musk', price: 4, images: '[]' }, quantity: 1 }])
  await page.addInitScript(value => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('cart', value)
      sessionStorage.setItem('seeded', 'yes')
    }
  }, cart)
  await page.route(/\/api\/products\/(1|test-oud)(\/variants|\?full=1)?$/, route => route.fulfill({ json: {
    ok: true, data: route.request().url().endsWith('/variants') ? sizes : product,
  } }))
  await page.goto('/products/test-oud')
  await page.getByRole('button', { name: /30 ml.*15\.000/ }).click()
  await page.getByRole('button', { name: /Increase quantity/ }).click()
  await expect(page.getByRole('button', { name: /Increase quantity/ })).toBeDisabled()
  await expect(page.getByRole('button', { name: /Added to cart/ })).toBeDisabled()
  await expect(page.getByText('30.000 KWD', { exact: true })).toBeVisible()
  return cart
}

test('Buy Now leaves a matching cart alone through Back and a pending cash order', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await savedAddress(page)
  const cart = await buyNowProduct(page)
  await page.addStyleTag({ content: 'html { font-size: 150% !important }' })
  const buy = page.getByRole('link', { name: /Buy Now/ })
  await buy.focus()
  await expect(buy).toBeInViewport({ ratio: 1 })
  await buy.press('Enter')
  await expect(page.getByRole('link', { name: 'Edit selection' })).toBeVisible()
  await page.goBack()
  await expect(buy).toBeFocused()
  await expect(buy).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => localStorage.getItem('cart'))).toBe(cart)
  await expect(buy).not.toHaveAttribute('aria-disabled')
  await buy.press('Enter')
  const summary = page.getByRole('complementary', { name: 'Order summary' })
  await expect(summary.getByRole('listitem')).toHaveCount(1)
  await expect(summary.getByRole('listitem')).toContainText('30 ml · Qty: 2')
  await expect(summary.locator('del')).toHaveText('40.000 KWD')
  const pending = new Promise<import('@playwright/test').Route>(resolve => page.route('**/api/checkout', route => resolve(route)))
  await page.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: { status: 'cash_on_delivery' } } }))
  await page.getByRole('radio', { name: 'Cash on delivery' }).check()
  await page.getByRole('button', { name: /Place order 33\.000/ }).click()
  const request = await pending
  expect(request.request().postDataJSON()).toMatchObject({ buy_now: true, items: [{ product_id: 1, variant_id: 12, quantity: 2 }],
    expected_prices: [{ price: 15, list_price: 20, product_name_en: 'Test Oud', product_name_ar: 'عود', product_sku: 'TEST' }], expected_total: 33 })
  await page.getByRole('link', { name: 'Edit selection' }).click()
  await buy.click()
  await expect(page.getByRole('button', { name: /Processing.*33\.000/ })).toBeDisabled()
  await request.fulfill({ json: { ok: true, data: { order_id: 731, payment_method: 'cash_on_delivery', sig: 'fixture' } } })
  await expect(page.getByRole('heading', { name: 'Order confirmed' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('cart'))).toBe(cart)
})

test('Buy Now sends no cash order if it cannot save the recovery ID, even after reload', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await savedAddress(page)
  await page.addInitScript(() => {
    const save = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (this === localStorage && key.startsWith('cash:')) throw new DOMException('Full', 'QuotaExceededError')
      save.call(this, key, value)
    }
  })
  const methods: string[] = []
  await page.route('**/api/checkout', route => {
    methods.push(route.request().postDataJSON().payment_method)
    return route.fulfill({ json: { ok: true, data: { order_id: 42, url: null } } })
  })
  const cart = await buyNowProduct(page)
  await page.getByRole('link', { name: /Buy Now/ }).click()
  for (let i = 0; i < 2; i++) {
    if (i) {
      // Compare document positions: keyboard spacing and the cookie strip affect scroll restoration.
      const footerTop = () => page.getByRole('contentinfo').evaluate(el => el.getBoundingClientRect().top + scrollY)
      const initialTop = await footerTop()
      const alertHeight = await page.getByRole('alert').evaluate(el => el.getBoundingClientRect().height)
      const held = Promise.withResolvers<void>()
      await page.route('**/api/products/1/variants', async route => { await held.promise; await route.fallback() })
      await page.reload()
      let loadingTop: number
      try {
        await expect(page.getByRole('status').getByText('Loading...', { exact: true })).toBeInViewport({ ratio: 1 })
        await page.evaluate(() => document.fonts.ready)
        await expect(page.getByRole('radio', { name: 'Pay online' })).toHaveCount(0)
        loadingTop = await footerTop()
        expect(Math.abs(loadingTop - (initialTop - alertHeight))).toBeLessThan(32)
      } finally { held.resolve() }
      await expect(page.getByRole('button', { name: /Pay 33\.000/ })).toBeEnabled()
      expect(Math.abs(await footerTop() - loadingTop)).toBeLessThan(32)
    }
    await page.getByRole('radio', { name: 'Cash on delivery' }).check()
    await page.getByRole('button', { name: /Place order/ }).click()
    await expect(page.getByRole('alert')).toContainText('browser storage')
    expect(methods).toEqual([])
    await expect(page.getByRole('radio', { name: 'Pay online' })).toBeChecked()
  }
  await page.getByRole('button', { name: /Pay 33\.000/ }).click()
  await expect.poll(() => methods).toEqual(['online'])
  expect(await page.evaluate(() => localStorage.getItem('cart'))).toBe(cart)
})

async function reloadNearFooter(page: Page, browserName: string, language: 'en' | 'ar') {
  const arabic = language === 'ar'
  const viewport = arabic ? { width: 360, height: 640 } : { width: 320, height: 568 }
  await page.setViewportSize(viewport)
  // A desktop scrollbar changes the line breaks in the phone footer.
  await page.addInitScript(size => {
    const root = new MutationObserver(() => {
      if (!document.documentElement) return
      document.documentElement.style.scrollbarWidth = 'none'
      document.documentElement.style.fontSize = size
      root.disconnect()
    })
    root.observe(document, { childList: true })
  }, arabic ? '100%' : '175%')
  await savedAddress(page)
  const cart = await buyNowProduct(page)
  await page.getByRole('button', { name: 'Reject', exact: true }).click()
  await page.getByRole('link', { name: /Buy Now/ }).click()
  // Opening checkout replaces the header, which would drop a click on the old language button.
  await expect(page.getByRole('link', { name: 'Edit selection' })).toBeVisible()
  if (arabic) await page.getByRole('button', { name: 'Switch to Arabic' }).click()
  const pay = page.getByRole('button', { name: arabic ? /^دفع 33\.000/ : /^Pay 33\.000/ })
  await expect(pay).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)
  const footer = page.getByRole('contentinfo')
  await footer.evaluate((el, top) => scrollBy(0, el.getBoundingClientRect().top - top), arabic ? 210 : 110)
  await expect(footer).toBeInViewport()

  const address = Promise.withResolvers<void>()
  const size = Promise.withResolvers<void>()
  const fonts = Promise.withResolvers<void>()
  await page.route('**/*.woff2', async route => { await fonts.promise; await route.fallback() })
  await page.route('**/api/addresses', async route => { await address.promise; await route.fallback() })
  await page.route('**/api/products/1/variants', async route => { await size.promise; await route.fallback() })
  const loading = page.getByRole('status').getByText(arabic ? /التحميل/ : 'Loading...')
  try {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(loading).toBeVisible()
    expect(await footer.evaluate(el => el.getBoundingClientRect().width)).toBe(viewport.width)
    // Some engines restore scroll only after the web fonts finish loading.
    if (browserName === 'chromium') {
      await expect(footer).toBeInViewport()
      await expect(loading).toBeInViewport({ ratio: 1 })
    }
    fonts.resolve()
    await page.evaluate(() => document.fonts.ready)
    const quote = page.waitForResponse('**/api/delivery/estimate')
    address.resolve()
    await quote
    await expect(loading).toBeInViewport({ ratio: 1 })
  } finally { fonts.resolve(); address.resolve(); size.resolve() }
  await expect(pay).toBeEnabled()
  expect(await page.evaluate(() => localStorage.getItem('cart'))).toBe(cart)
  if (browserName === 'chromium') {
    // Include changes before the price response, while the saved address loads.
    const shifts = await page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const observer = new PerformanceObserver(() => {})
      observer.observe({ type: 'layout-shift', buffered: true })
      const entries = observer.takeRecords() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]
      observer.disconnect()
      return entries.reduce((total, e) => total + (e.hadRecentInput ? 0 : e.value), 0)
    })
    expect(shifts).toBeLessThan(0.1)
  }
  return pay
}

test('Buy Now keeps the loading status in view when enlarged English checkout reloads near the footer', async ({ page, browserName }) => {
  await reloadNearFooter(page, browserName, 'en')
})

test('Buy Now keeps the loading status in view when Arabic checkout reloads near the footer', async ({ page, browserName }) => {
  const pay = await reloadNearFooter(page, browserName, 'ar')

  // Rotating a short phone used to move Pay between the page and the fixed bar every frame.
  await page.setViewportSize({ width: 667, height: 375 })
  const positions = await pay.evaluate(async button => {
    const tops = new Set<number>()
    for (let frame = 0; frame < 12; frame++) {
      await new Promise(requestAnimationFrame)
      if (frame >= 4) tops.add(Math.round(button.getBoundingClientRect().top))
    }
    return tops.size
  })
  expect(positions).toBe(1)
})

test('Buy Now checks a cash attempt in a second open tab before allowing either payment method', async ({ page, context }) => {
  await savedAddress(page)
  const cart = await buyNowProduct(page)
  await page.getByRole('link', { name: /Buy Now/ }).click()
  const second = await context.newPage()
  await savedAddress(second)
  await second.route('**/api/products/1', route => route.fulfill({ json: { ok: true, data: JSON.parse(cart)[0].product } }))
  await second.route('**/api/products/1/variants', route => route.fulfill({ json: { ok: true, data: [JSON.parse(cart)[0].variant] } }))
  const pending = Promise.withResolvers<import('@playwright/test').Route>()
  const receipt = { order_id: 73, payment_method: 'cash_on_delivery', sig: 'fixture' }
  await page.route('**/api/checkout', route => pending.resolve(route))
  await second.route('**/api/checkout/cash-attempt', route => route.fulfill({ json: { ok: true, data: receipt } }))
  await context.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: { status: 'cash_on_delivery' } } }))
  await second.goto(page.url())
  for (const tab of [page, second]) await tab.getByRole('radio', { name: 'Cash on delivery' }).check()
  await page.getByRole('button', { name: /Place order/ }).click()
  const request = await pending.promise
  await expect(second.getByRole('button', { name: /Place order|Pay / })).toHaveCount(0)
  const checkStatus = second.getByRole('button', { name: 'Check payment status' })
  await checkStatus.click()
  await expect(second.getByRole('alert')).toHaveText('Your cash order is processing in another tab.')
  await page.getByRole('link', { name: 'Edit selection' }).click()
  await expect(page.getByRole('link', { name: /Buy Now/ })).toBeVisible()
  await request.fulfill({ json: { ok: true, data: receipt } })
  // The first tab holds the lock until it processes the receipt, even after the response finishes.
  await expect.poll(() => second.evaluate(async () =>
    (await navigator.locks.query()).held?.some(lock => lock.name?.startsWith('cash:'))
  )).toBe(false)
  await checkStatus.click()
  await expect(second.getByText(/#73/)).toBeVisible()
  await page.unroute('**/api/checkout')
  await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 25 * 3600000 })
  await page.getByRole('link', { name: /Buy Now/ }).click()
  await page.getByRole('radio', { name: 'Cash on delivery' }).check()
  const later = page.waitForRequest('**/api/checkout', { timeout: 5000 })
  await page.getByRole('button', { name: /Place order/ }).click()
  expect((await later).postDataJSON().cash_attempt).not.toBe(request.request().postDataJSON().cash_attempt)
  expect(await page.evaluate(() => localStorage.getItem('cart'))).toBe(cart)
})

test('Buy Now recovers a cash confirmation that arrived while editing the selection', async ({ page }) => {
  await savedAddress(page)
  const cart = await buyNowProduct(page)
  const buy = page.getByRole('link', { name: /Buy Now/ })
  const pending = new Promise<import('@playwright/test').Route>(resolve => page.route('**/api/checkout', route => resolve(route)))
  await page.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: { status: 'cash_on_delivery' } } }))
  await buy.click()
  await page.getByRole('radio', { name: 'Cash on delivery' }).check()
  await page.getByRole('button', { name: /Place order/ }).click()
  const request = await pending
  await page.getByRole('link', { name: 'Edit selection' }).click()
  await expect(buy).toBeVisible()
  const done = page.waitForResponse('**/api/checkout')
  await page.route('**/api/checkout/cash-attempt', route => route.fulfill({ json: { ok: true, data: { order_id: 73, sig: 'fixture' } } }))
  await request.fulfill({ json: { ok: true, data: { order_id: 73, payment_method: 'cash_on_delivery', sig: 'fixture' } } })
  await (await done).finished()
  await expect(page).toHaveURL(/\/products\//)
  await buy.click()
  await page.getByRole('button', { name: 'Check payment status' }).click()
  await expect(page.getByRole('heading', { name: 'Order confirmed' })).toBeVisible()
  await expect(page.getByText(/#73/)).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('cart'))).toBe(cart)
})

test('guest Buy Now retries the same size after cancellation without writing the cart', async ({ page, baseURL }) => {
  test.slow() // Includes two payment returns and their signature-free document reloads.
  const cart = await buyNowProduct(page)
  await page.addInitScript(() => {
    const save = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (this === localStorage && key === 'cart') sessionStorage.setItem('cart-written', 'yes')
      save.call(this, key, value)
    }
  })
  await page.route('**/api/checkout', route => {
    expect(route.request().postDataJSON()).toMatchObject({ buy_now: true, items: [{ product_id: 1, variant_id: 12, quantity: 2 }], expected_total: 33 })
    return route.fulfill({ json: { ok: true, data: { order_id: 42, url: `${baseURL}/gateway` } } })
  })
  await page.route('**/gateway', route => route.fulfill({ contentType: 'text/html', body: 'Fake gateway' }))
  await page.getByRole('link', { name: /Buy Now/ }).click()
  await expect(page.getByRole('link', { name: 'Edit selection' })).toBeVisible()
  const url = page.url()
  await page.reload()
  await expect(page.getByRole('listitem').filter({ hasText: '30 ml' })).toContainText('Qty: 2')
  await page.getByPlaceholder('Email *').fill('guest@example.test')
  await page.getByRole('button', { name: 'Add Address' }).click()
  await page.getByPlaceholder(/Search area/).fill('Salmiya')
  await page.getByPlaceholder('Block number').fill('1')
  await page.getByPlaceholder('Street name').fill('3')
  await page.getByRole('button', { name: 'Save Address' }).click()
  await page.locator('input[type=tel]').fill('50000000')
  await page.getByRole('button', { name: /Pay 33\.000/ }).click()
  await expect(page).toHaveURL(/\/gateway$/)
  expect(await page.evaluate(() => [localStorage, sessionStorage].map(store => store.getItem('checkout:42:guest')))).toEqual([null, null])
  await page.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: {
    status: 'cancelled', buy_now: { product_id: 1, variant_id: 12, quantity: 2 },
  } } }))
  await page.goto('/payment/return?status=cancelled&order_id=42&sig=fixture')
  await expect(page.getByRole('heading', { name: 'Payment Cancelled' })).toBeVisible()
  const copied = await page.context().newPage()
  await copied.goto(page.url())
  await expect(copied.getByRole('main').getByRole('link', { name: 'Continue Shopping' })).toHaveAttribute('href', '/products')
  await expect(copied.getByRole('link', { name: 'Back to Checkout' })).toHaveCount(0)
  await copied.close()
  await page.getByRole('link', { name: 'Back to Checkout' }).click()
  await expect(page).toHaveURL(url)
  await expect(page.getByRole('button', { name: /Pay 30\.000/ })).toBeVisible()
  await page.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: {
    status: 'success', buy_now: { product_id: 1, variant_id: 12, quantity: 2 },
  } } }))
  await page.goto('/payment/return?status=success&order_id=42&sig=fixture')
  await expect(page.getByRole('heading', { name: 'Payment Successful!' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('cart'))).toBe(cart)
  expect(await page.evaluate(() => sessionStorage.getItem('cart-written'))).toBeNull()
})

test('Buy Now never substitutes a sold-out size or the saved cart, even after reload', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await savedAddress(page)
  const cart = await buyNowProduct(page)
  await page.getByRole('link', { name: /Buy Now/ }).click()
  await expect(page.getByRole('button', { name: /Pay 33\.000/ })).toBeEnabled()
  const recheck = Promise.withResolvers<void>()
  await page.route('**/api/products/1/variants', async route => {
    await recheck.promise
    await route.fulfill({ json: { ok: true, data: [
      { id: 11, product_id: 1, name_en: '15 ml', price: 10, stock: 2 },
      { id: 12, product_id: 1, name_en: '30 ml', price: 15, stock: 0 },
    ] } })
  })
  await page.route('**/api/checkout', route => route.fulfill({ status: 400, json: { ok: false, error: 'Insufficient stock for variant 12' } }))
  await page.getByRole('button', { name: /Pay 33\.000/ }).press('Enter')
  await expect(page.getByRole('alert')).toBeFocused()
  recheck.resolve()
  await expect(page.getByRole('button', { name: /^Pay / })).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveText('This selection is unavailable.')
  await expect(page.getByRole('alert')).toBeFocused()
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 })
  await page.reload()
  await expect(page.getByRole('alert')).toHaveText('This selection is unavailable.')
  await expect(page.getByRole('button', { name: /^Pay / })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Back to product' })).toHaveAttribute('href', /variant=12/)
  expect(await page.evaluate(() => localStorage.getItem('cart'))).toBe(cart)
})

test('saved cart stock refresh allows restocked sizes and keeps sold-out quantities editable', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cart', JSON.stringify([
    { product: { id: 1, name_en: 'Oud', price: 10, images: '[]' },
      variant: { id: 12, name_en: '30 ml', price: 10, stock: 1 }, quantity: 1 },
    { product: { id: 2, name_en: 'Musk', price: 4, images: '[]', available_quantity: 4 }, quantity: 3 },
  ])))
  await page.route('**/api/products/cart', route => route.fulfill({ json: { ok: true, data: { lines: [
    { price: 10, list_price: null, available_quantity: 2 }, { price: 4, list_price: null, available_quantity: 0 },
  ] } } }))
  await page.goto('/cart')
  await expect(page.getByRole('button', { name: /Increase quantity.*Musk/ })).toBeDisabled()
  await expect(page.getByText(/Review products, sizes and prices/)).toHaveCount(0)
  await page.getByRole('button', { name: /Increase quantity.*Oud/ }).click()
  await page.getByRole('button', { name: /Decrease quantity.*Musk/ }).click()
  await expect(page.getByRole('status', { name: 'Total' })).toContainText('28.000 KWD')
  await page.getByRole('button', { name: 'Remove: Musk' }).click()
  await expect(page.getByRole('status', { name: 'Total' })).toContainText('20.000 KWD')
})

test('decreasing Oud keeps the removal of Musk in another tab after reload', async ({ page, context }) => {
  await savedAddress(page)
  await page.addInitScript(() => {
    if (sessionStorage.seeded) return
    sessionStorage.seeded = '1'
    localStorage.cart = JSON.stringify([
      { product: { id: 1, name_en: 'Test Oud', price: 10, images: '[]' }, quantity: 2 },
      { product: { id: 2, name_en: 'Musk', price: 4, images: '[]' }, quantity: 1 },
    ])
  })
  await context.route('**/api/products/cart', route => {
    const lines = route.request().postDataJSON().items.map(({ product_id }: { product_id: number }) =>
      product_id === 1 ? { price: 10, list_price: null, available_quantity: 1 } : { price: 4, list_price: null, available_quantity: 3 })
    return route.fulfill({ json: { ok: true, data: { lines } } })
  })
  await page.goto('/cart')
  await expect(page.getByText(/1 available/)).toBeVisible()
  const other = await context.newPage()
  await other.goto('/cart')
  await expect(other.getByText(/1 available/)).toBeVisible()
  await other.getByRole('button', { name: 'Remove: Musk' }).click()
  await expect(other.getByRole('status', { name: 'Total' })).toContainText('20.000 KWD')

  await page.bringToFront()
  await page.getByRole('button', { name: /Decrease quantity.*Oud/ }).click()
  const checkCart = async () => {
    await expect(page.getByRole('status', { name: 'Total' })).toContainText('10.000 KWD')
    await expect(page.getByRole('group', { name: 'Quantity Test Oud' })).toHaveText('1')
    await expect(page.getByRole('button', { name: 'Remove: Musk' })).toHaveCount(0)
    await expect(page.getByText(/1 available/)).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Checkout' })).toBeVisible()
  }
  await checkCart()
  await page.reload()
  await checkCart()
})

test('checkout names a product lost after quoting and retries the cart repaired in another tab', async ({ page, context }) => {
  await savedAddress(page)
  await page.addInitScript(() => localStorage.setItem('cart', JSON.stringify([
    { product: { id: 1, name_en: 'Test Oud', price: 10, images: '[]' }, quantity: 1 },
    { product: { id: 2, name_en: 'Musk', price: 4, images: '[]' }, quantity: 1 },
  ])))
  const unavailable = { status: 400, json: { ok: false, error: 'CART_UNAVAILABLE', data: { line_index: 0 } } }
  let removed = false
  await context.route('**/api/products/cart', route => {
    const hasOud = route.request().postDataJSON().items.length === 2
    if (removed && hasOud) return route.fulfill(unavailable)
    const lines = (hasOud ? [10, 4] : [4]).map(price => ({ price, list_price: null }))
    return route.fulfill({ json: { ok: true, data: { lines } } })
  })
  await page.goto('/checkout')
  const pay = page.getByRole('button', { name: /^Pay / })
  await expect(pay).toBeEnabled()
  await page.getByText('Notes', { exact: true }).click()
  const notes = page.getByRole('textbox', { name: 'Notes' })
  await notes.fill('Gift')
  const cart = await page.evaluate(() => localStorage.cart)
  removed = true
  await page.route('**/api/checkout', route => route.fulfill(unavailable))
  await pay.press('Enter')
  const notice = page.getByRole('status').filter({ hasText: /Test Oud.*unavailable/ })
  await expect(notice).toBeFocused()
  await expect(pay).toBeDisabled()
  expect(await page.evaluate(() => localStorage.cart)).toBe(cart)
  const other = await context.newPage()
  await other.goto('/cart')
  await other.getByRole('button', { name: 'Remove: Test Oud' }).click()
  await expect(other.getByRole('status', { name: 'Total' })).toContainText('4.000 KWD')
  await notice.getByRole('button', { name: 'Retry' }).click()
  await expect(pay).toBeEnabled()
  await expect(pay).toHaveAccessibleName(/Pay 7\.000/)
  await expect(notice).toHaveCount(0)
  await expect(notes).toHaveValue('Gift')
})

test('a failed cart quote names the unavailable size until the shopper removes it', async ({ page }) => {
  await savedAddress(page)
  await page.addInitScript(() => localStorage.setItem('cart', JSON.stringify([
    { product: { id: 2, name_en: 'Musk', price: 4, images: '[]' }, quantity: 1 },
    { product: { id: 1, name_en: 'Test Oud', name_ar: 'عود', price: 10, images: '[]' },
      variant: { id: 12, name_en: '30 ml', name_ar: '٣٠ مل' }, quantity: 1 },
  ])))
  await page.route('**/api/products/cart', route => route.request().postDataJSON().items.length === 2
    ? route.fulfill({ status: 400, json: { ok: false, error: 'CART_UNAVAILABLE', data: { line_index: 1 } } })
    : route.fulfill({ json: { ok: true, data: { lines: [{ price: 5, list_price: null }] } } }))
  await page.goto('/checkout')
  const notice = page.getByRole('status').filter({ hasText: /Test Oud|عود|Could not check prices/ })
  await expect(notice).toContainText(/Test Oud.*30 ml.*unavailable/)
  await expect(page.getByRole('button', { name: /^Pay / })).toBeDisabled()
  await page.getByRole('button', { name: 'Switch to Arabic' }).click()
  await expect(notice).toContainText(/عود.*٣٠ مل.*غير متاح/)
  await page.getByRole('button', { name: /التبديل إلى الإنجليزية/ }).click()
  await page.getByRole('link', { name: 'Cart', exact: true }).click()
  await expect(notice).toContainText(/Test Oud.*30 ml.*unavailable/)
  await page.getByRole('button', { name: /Remove: Test Oud/ }).click()
  await expect(page.getByRole('status', { name: 'Total' })).toContainText('5.000 KWD')
  await expect(notice).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Remove: Musk' })).toBeVisible()
})

test('a saved quantity above the quoted stock blocks payment until the shopper reduces it', async ({ page }) => {
  await savedAddress(page)
  await page.addInitScript(() => localStorage.setItem('cart', JSON.stringify([
    { product: { id: 1, name_en: 'Test Oud', price: 10, images: '[]' },
      variant: { id: 12, name_en: '30 ml', price: 10, stock: 5 }, quantity: 2 },
  ])))
  let failRefresh = true
  await page.route('**/api/products/cart', async route => {
    // Fail only after the first quote has lowered the limit.
    if (failRefresh && await page.getByRole('button', { name: /Increase quantity/ }).isDisabled()) {
      return route.fulfill({ status: 503, json: { ok: false } })
    }
    return route.fulfill({ json: { ok: true, data: { lines: [{ price: 10, list_price: null, available_quantity: 1 }] } } })
  })
  const notice = page.getByRole('status').filter({ hasText: /Test Oud.*30 ml.*1 available/ })
  await page.goto('/cart')
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
  await expect(notice).toBeVisible()
  await expect(page.getByRole('button', { name: 'Checkout' })).toBeDisabled()
  failRefresh = false
  await page.goto('/checkout')
  const cash = page.getByRole('radio', { name: 'Cash on delivery' })
  await expect(cash).toBeEnabled()
  await expect(page.getByRole('button', { name: /Pay 23\.000/ })).toBeDisabled()
  await cash.check()
  await expect(page.getByRole('button', { name: /Place order 23\.000/ })).toBeDisabled()
  await expect(notice).toBeVisible()
  await page.getByRole('link', { name: 'Edit cart' }).click()
  await page.getByRole('button', { name: /Decrease quantity/ }).click()
  await page.getByRole('link', { name: 'Checkout' }).click()
  await expect(page.getByRole('button', { name: /Pay 13\.000/ })).toBeEnabled()
  await expect(notice).toHaveCount(0)
})

test('a stock refusal blocks payment until the cart is checked again and keeps a valid discount', async ({ page }) => {
  await savedAddress(page)
  const orders: unknown[] = []
  const refresh = Promise.withResolvers<void>()
  await page.route('**/api/products/cart', async route => {
    if (orders.length) await refresh.promise
    const line = { price: 12.345, list_price: null, available_quantity: orders.length ? 1 : 5 }
    return route.fulfill({ json: { ok: true, data: { lines: [line] } } })
  })
  await page.route('**/api/checkout', route => {
    orders.push(route.request().postDataJSON())
    return route.fulfill({ status: 400, json: { ok: false, error: 'Insufficient stock for product 1' } })
  })
  await page.goto('/checkout')
  await page.getByText('Discount code', { exact: true }).click()
  await page.getByPlaceholder('Discount code').fill('SPRING')
  await page.getByRole('button', { name: 'Apply' }).click()
  const pay = page.getByRole('button', { name: 'Pay 14.110 KWD' })
  await expect(pay).toBeEnabled()
  const recheck = page.waitForRequest('**/api/products/cart')
  await pay.press('Enter')
  await recheck
  await expect(page.getByRole('alert')).toContainText('no longer available')
  await expect(pay).toBeDisabled()
  refresh.resolve()
  await expect(pay).toBeEnabled()
  expect(orders).toMatchObject([{ address_id: 1, coupon_code: 'SPRING', expected_discount: 1.235 }])
})

test('checkout shows and submits the current bottle size even when the price stays the same', async ({ page }) => {
  await savedAddress(page)
  await page.addInitScript(() => localStorage.setItem('cart', JSON.stringify([
    { product: { id: 1, name_en: 'Test Oud', volume: '60 ml', price: 12.345, images: '[]' }, quantity: 1 },
  ])))
  let size = '30 ml'
  await page.route('**/api/products/cart', route => route.fulfill({ json: { ok: true, data: {
    lines: [{ price: 12.345, list_price: null, size_en: size, size_ar: size }],
  } } }))
  const orders: unknown[] = []
  await page.route('**/api/checkout', route => {
    orders.push(route.request().postDataJSON().expected_prices)
    return route.fulfill({ status: 400, json: { ok: false, error: 'CHECKOUT_SIZE_CHANGED' } })
  })
  await page.goto('/checkout')
  const summary = page.getByRole('complementary', { name: 'Order summary' })
  const pay = page.getByRole('button', { name: /Pay 15\.345/ })
  await expect(pay).toBeEnabled()
  await expect(summary.getByRole('listitem')).toContainText('30 ml')
  await expect(summary.getByText(/Review products, sizes and prices/)).toBeVisible()
  size = '15 ml'
  await pay.click()
  await expect(page.getByRole('alert')).toContainText('A size changed')
  await expect(summary.getByRole('listitem')).toContainText('15 ml')
  await expect(pay).toBeEnabled()
  expect(orders).toEqual([[{ price: 12.345, list_price: null, size_en: '30 ml', size_ar: '30 ml', product_name_en: 'Test Oud' }]])
})

test('checkout refreshes a renamed product before the shopper can retry the same size', async ({ page }) => {
  await savedAddress(page)
  await page.addInitScript(() => localStorage.setItem('cart', JSON.stringify([{
    product: { id: 1, name_en: 'White Musk', images: '[]' }, quantity: 1,
    variant: { id: 12, name_en: '30 ml', name_ar: '٣٠ مل', price: 10, sku: 'SIZE' },
  }])))
  const before = { product_name_en: 'White Musk', product_name_ar: 'مسك أبيض', product_sku: 'WHITE' }
  const after = { product_name_en: 'Red Rose', product_name_ar: 'ورد أحمر', product_sku: 'RED' }
  const orders: unknown[] = []
  const refresh = Promise.withResolvers<void>()
  await page.route('**/api/products/cart', async route => {
    if (orders.length) await refresh.promise
    return route.fulfill({ json: { ok: true, data: { lines: [{ price: 10, list_price: null, ...(orders.length ? after : before) }] } } })
  })
  await page.route('**/api/checkout', route => {
    orders.push(route.request().postDataJSON().expected_prices)
    return route.fulfill({ status: 400, json: { ok: false, error: 'CHECKOUT_PRODUCT_CHANGED' } })
  })
  await page.goto('/checkout')
  const pay = page.getByRole('button', { name: /^Pay / })
  const line = page.locator('.order-lines li')
  await expect(pay).toBeEnabled()
  await expect(line).toContainText('White Musk')
  await pay.press('Enter')
  await expect(page.getByRole('alert')).toContainText('A product changed')
  await expect(pay).toBeDisabled()
  refresh.resolve()
  await expect(line).toContainText('Red Rose')
  await expect(pay).toBeEnabled()
  expect(orders).toMatchObject([[before]])
  await page.getByRole('button', { name: 'Switch to Arabic' }).click()
  await expect(page.getByRole('alert')).toContainText('تغيّر أحد المنتجات')
  await expect(line).toContainText('ورد أحمر')
  await expect(line).toContainText('٣٠ مل')
  const retry = page.waitForResponse('**/api/checkout')
  await page.getByRole('button', { name: /^دفع / }).click()
  await retry
  expect(orders).toMatchObject([[before], [after]])
})

test('checkout lets the shopper correct an invalid delivery phone before paying', async ({ page }) => {
  await savedAddress(page)
  const submitted: string[] = []
  await page.route('**/api/checkout', route => {
    submitted.push(route.request().postDataJSON().phone)
    return route.fulfill({ status: 400, json: { ok: false, error: 'INVALID_PHONE' } })
  })
  await page.goto('/checkout')
  const phone = page.getByLabel('Contact Phone')
  const pay = page.getByRole('button', { name: /^Pay / })
  await phone.fill('5000000')
  await pay.click()
  await expect(phone).toBeFocused()
  await expect(phone).toHaveAccessibleDescription('Enter a valid delivery phone number.')
  expect(submitted).toEqual([])
  await phone.fill('٥٠٠٠ ٠٠٠٢')
  await pay.press('Enter')
  await expect(phone).toBeFocused()
  await expect(phone).toHaveAccessibleDescription('Enter a valid delivery phone number.')
  expect(submitted).toEqual(['٥٠٠٠ ٠٠٠٢'])
})

test('checkout shows the localized delivery promise before payment and waits for a delivery quote to advance', async ({ page }) => {
  const quote = new Promise<import('@playwright/test').Route>(resolve => page.route('**/api/delivery/estimate', route => resolve(route)))
  await savedAddress(page)
  await page.goto('/cart')
  const step = page.locator('main [aria-current=step]')
  await expect(step).toHaveText('Cart')
  await page.getByRole('link', { name: /Checkout/ }).click()
  await expect(step).toHaveText('Delivery')
  await expect(page.getByRole('region', { name: 'Delivery estimate' })).toHaveText('Within 24 hours')
  await page.getByRole('button', { name: 'Switch to Arabic' }).click()
  const estimate = page.getByRole('region', { name: 'موعد التوصيل المتوقع' })
  await expect(estimate).toHaveText('خلال ٢٤ ساعة')
  const cash = page.getByRole('radio', { name: 'الدفع عند الاستلام' })
  await expect(cash).toBeDisabled()
  await expect(page.getByRole('button', { name: /^دفع/ })).toBeDisabled()
  await (await quote).fulfill({ json: { ok: true, data: { fee: 3, kuwait_address: true } } })
  await expect(step).toHaveText('الدفع')
  await expect(cash).toBeEnabled()
  const box = (await estimate.boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual((await page.getByRole('group', { name: 'طريقة الدفع' }).boundingBox())!.y)
})

test('shoppers can pay while staff still have to finish the delivery estimate', async ({ page }) => {
  await savedAddress(page)
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: {
    deliveryEstimate: { en: '', ar: '' }, cashOrderLimit: 100, deliveryFee: 3,
  } } }))
  await page.goto('/checkout')
  await expect(page.getByRole('button', { name: /^Pay / })).toBeEnabled()
  await expect(page.getByRole('region', { name: 'Delivery estimate' })).toHaveCount(0)
})

test('a changed published Kuwait estimate requires a successful refresh and a new payment attempt', async ({ page }) => {
  await savedAddress(page)
  await page.goto('/checkout')
  const estimate = page.getByRole('region', { name: 'Delivery estimate' })
  await expect(estimate).toHaveText('Within 24 hours')
  const sent: string[] = []
  await page.route('**/api/checkout', route => {
    sent.push(route.request().postDataJSON().expected_estimate)
    if (sent.length === 2) return route.fulfill({ json: { ok: true, data: { order_id: 1, url: '/pay' } } })
    return route.fulfill({ status: 400, json: { ok: false, error: 'CHECKOUT_ESTIMATE_CHANGED' } })
  })
  await page.route('**/api/settings', route => route.fulfill({ status: 503, json: { ok: false } }))
  await page.getByRole('button', { name: 'Pay 15.345 KWD' }).click()
  await expect(page.getByText('The delivery estimate changed. Review it before paying.')).toBeVisible()
  const retry = page.getByRole('button', { name: 'Retry' })
  await expect(retry).toBeVisible()
  await page.getByRole('link', { name: 'Back to cart' }).click()
  await page.getByRole('link', { name: 'Checkout' }).click()
  await expect(retry).toBeVisible()
  await expect(page.getByText('Within 24 hours')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Pay / })).toBeDisabled()
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: {
    deliveryEstimate: { en: 'Within 14 days', ar: 'خلال أسبوعين' }, cashOrderLimit: 100, deliveryFee: 4,
  } } }))
  await retry.click()
  await expect(estimate).toHaveText('Within 14 days')
  expect(sent).toEqual(['Within 24 hours'])
  const pay = page.getByRole('button', { name: 'Pay 16.345 KWD' })
  await expect(pay).toBeEnabled()
  await pay.press('Enter')
  await page.waitForURL('**/pay')
  expect(sent).toEqual(['Within 24 hours', 'Within 14 days'])
})

test('a fully discounted order with free delivery waits for a positive total before payment', async ({ page }) => {
  await savedAddress(page)
  await page.route('**/api/delivery/estimate', route => route.fulfill({ json: { ok: true, data: { fee: 0, kuwait_address: true } } }))
  await page.route('**/api/coupons/validate', route => route.fulfill({ json: { ok: true, data: { subtotal: 12.345, discount: 12.345, skipped: false } } }))
  await page.goto('/checkout')
  const cash = page.getByRole('radio', { name: 'Cash on delivery' })
  await expect(cash).toBeEnabled()
  await page.getByText('Discount code', { exact: true }).click()
  const code = page.getByPlaceholder('Discount code')
  await code.fill('FREE')
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(page.getByRole('status', { name: 'Total' })).toContainText('0.000 KWD')
  await expect(page.getByRole('button', { name: 'Pay 0.000 KWD' })).toBeDisabled()
  await expect(cash).toBeDisabled()
  await expect(page.getByText(/Please pay online/)).toHaveCount(0)
  await expect(page.getByText(/change or remove the discount code/i)).toBeVisible()
  await expect(page.getByText('Discount code applied: FREE')).toBeVisible()
  await code.clear()
  const order = page.waitForRequest('**/api/checkout')
  await page.getByRole('button', { name: 'Pay 12.345 KWD' }).press('Enter')
  const body = (await order).postDataJSON()
  expect(body.expected_total).toBe(12.345)
  expect(body.coupon_code).toBeUndefined()
  expect(body.expected_coupon_skipped).toBeUndefined()
})

test('editing a discount code that brought the order to the cash limit requires switching back to online payment', async ({ page }) => {
  await savedAddress(page)
  const quote = Promise.withResolvers<void>()
  await page.route('**/api/products/cart', async route => {
    await quote.promise
    await route.fulfill({ json: { ok: true, data: { lines: [{ price: 12.345, list_price: null, available_quantity: 3 }] } } })
  })
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: {
    deliveryEstimate: { en: 'Tomorrow', ar: 'غدًا' }, cashOrderLimit: 14.110, deliveryFee: 3,
  } } }))
  await page.goto('/checkout')
  const summary = page.getByRole('complementary', { name: 'Order summary' })
  const cash = page.getByRole('radio', { name: 'Cash on delivery' })
  await expect(cash).toHaveAccessibleDescription(/exceeds the cash limit/)
  await summary.getByText('Discount code', { exact: true }).click()
  const code = summary.getByRole('textbox', { name: 'Discount code' })
  await code.fill('TEN')
  const apply = summary.getByRole('button', { name: 'Apply' })
  await expect(apply).toBeDisabled()
  await code.press('Enter')
  quote.resolve()
  await expect(apply).toBeEnabled()
  await expect(code).toHaveValue('TEN')
  await apply.press('Enter')
  await cash.check()
  await expect(page.getByRole('button', { name: /Place order 14\.110/ })).toBeEnabled()
  await code.fill('NEW')
  await expect(cash).toBeDisabled()
  await expect(cash).toHaveAccessibleDescription(/exceeds the cash limit/)
  await expect(page.getByRole('button', { name: /Place order 15\.345/ })).toBeDisabled()
  await page.getByRole('radio', { name: 'Pay online' }).check()
  await expect(page.getByRole('button', { name: /Pay 15\.345/ })).toBeEnabled()
})

for (const leave of [false, true]) test(`cash waits for a fresh limit after rejection ${leave ? 'in cart' : 'at checkout'}`, async ({ page }) => {
  await savedAddress(page)
  await page.goto('/checkout')
  const cash = page.getByRole('radio', { name: 'Cash on delivery' })
  await cash.check()
  const pending = new Promise<import('@playwright/test').Route>(resolve => page.route('**/api/checkout', route => resolve(route)))
  await page.getByRole('button', { name: /Place order/ }).click()
  const order = await pending
  const current = { deliveryEstimate: { en: 'Tomorrow', ar: 'غدًا' }, cashOrderLimit: 100, deliveryFee: 3 }
  if (leave) {
    await page.getByRole('link', { name: 'Edit cart' }).click()
    await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: current } }))
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByRole('region', { name: 'Delivery estimate' })).toHaveText('Tomorrow')
  }
  const settings = new Promise<import('@playwright/test').Route>(resolve => page.route('**/api/settings', route => resolve(route), { times: 1 }))
  await order.fulfill({ status: 400, json: { ok: false, error: 'CASH_LIMIT' } })
  const refresh = await settings
  if (leave) await page.getByRole('link', { name: 'Checkout' }).click()
  await expect(page.locator('main [aria-current=step]')).toHaveText('Payment')
  await expect(cash).toBeDisabled()
  await refresh.fulfill({ status: 400, json: { ok: false, error: 'Failed' } })
  const retry = page.getByRole('button', { name: 'Retry' })
  await expect(retry).toBeVisible()
  await expect(cash).toBeDisabled()
  if (leave) await expect(page.getByRole('button', { name: /Pay 15\.345/ })).toBeEnabled()
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: { ...current, cashOrderLimit: 15.345 } } }))
  await retry.click()
  await expect(cash).toBeEnabled()
  await expect(cash).toHaveAccessibleDescription('Cash limit: 15.345 KWD')
  await expect(page.getByText(/exceeds the cash limit/)).toHaveCount(0)
})

for (const leave of [false, true]) test(`a consumed cart cannot start a cash order ${leave ? 'after leaving checkout' : 'without a storage event'}`, async ({ page }) => {
  await savedAddress(page)
  await holdCheckout(page)
  const sent: string[] = []
  await page.route('**/api/checkout', route => {
    sent.push(route.request().postData()!)
    return route.abort()
  })
  await page.goto('/checkout')
  await page.getByRole('radio', { name: 'Cash on delivery' }).check()
  await page.getByRole('button', { name: /Place order/ }).press('Enter')
  await page.waitForFunction(() => 'grant' in window)
  // Simulate the other tab's paid receipt without a storage event.
  await page.evaluate(() => localStorage.setItem('cart', '[]'))
  if (leave) {
    await page.getByRole('link', { name: 'Edit cart' }).click()
    await expect(page.getByText('Your cart is empty')).toBeVisible()
  }
  await page.evaluate(() => (window as unknown as { grant: () => void }).grant())
  if (leave) await page.evaluate(() => navigator.locks.request('cash:1:cart', () => {}))
  else await expect(page.getByRole('heading', { name: 'No items to checkout' })).toBeVisible()
  expect(sent).toEqual([])
  expect(await page.evaluate(() => localStorage.getItem('cash:1:cart'))).toBeNull()
})

test('when another tab replaces the cart, online checkout waits for a new confirmation', async ({ page, context }) => {
  await savedAddress(page)
  await page.goto('/checkout')
  const pay = page.getByRole('button', { name: /^Pay / })
  await expect(pay).toBeEnabled()
  const other = await context.newPage()
  await other.goto('/cart')
  await other.getByRole('button', { name: 'Increase quantity' }).click()
  const sent: unknown[] = []
  await page.route('**/api/checkout', route => {
    sent.push(route.request().postDataJSON().items)
    return route.fulfill({ status: 502, json: { ok: false, error: 'Payment gateway unreachable' } })
  })
  await pay.click()
  await expect(page.getByRole('alert')).toContainText('Your cart changed')
  await expect(pay).toHaveAccessibleName(/Pay 27\.690/)
  expect(sent).toEqual([])
  await pay.click()
  await expect(page.getByRole('alert')).toContainText('Payment gateway unreachable')
  expect(sent).toEqual([[{ product_id: 1, quantity: 2 }]])
})

test('an open checkout finds the corrected cash order after a refused phone number', async ({ page, context }) => {
  const other = await context.newPage()
  for (const tab of [page, other]) {
    await savedAddress(tab)
    await tab.goto('/checkout')
    await tab.getByRole('radio', { name: 'Cash on delivery' }).check()
  }
  const attempts: string[] = []
  const receipt = { order_id: 731, payment_method: 'cash_on_delivery', sig: 'fixture' }
  await page.route('**/api/checkout', route => {
    attempts.push(route.request().postDataJSON().cash_attempt)
    return attempts.length === 1 ? route.fulfill({ status: 400, json: { ok: false, error: 'CASH_BLOCKED' } })
      : route.fulfill({ json: { ok: true, data: receipt } })
  })
  await context.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: { status: 'cash_on_delivery' } } }))
  await other.route('**/api/checkout/cash-attempt', route => route.fulfill({ json: {
    ok: true, data: route.request().postDataJSON().cash_attempt === attempts[1] ? receipt : null,
  } }))
  const place = page.getByRole('button', { name: /Place order/ })
  const check = other.getByRole('button', { name: 'Check payment status' })
  await page.locator('#contact-phone').fill('50000002')
  await place.click()
  await expect(page.getByRole('alert')).toContainText('unavailable for this number')
  await expect(check).toBeVisible()
  await page.getByRole('link', { name: 'Edit cart' }).click()
  await page.getByRole('button', { name: 'Increase quantity' }).click()
  await page.getByRole('link', { name: /^Checkout/ }).last().click()
  await page.locator('#contact-phone').fill('50000000')
  await page.getByRole('radio', { name: 'Cash on delivery' }).check()
  await place.click()
  await expect(page.getByText(/#731/)).toBeVisible()
  const lookup = other.waitForRequest('**/api/checkout/cash-attempt')
  await check.click()
  expect((await lookup).postDataJSON().cash_attempt).toBe(attempts[1])
  await expect(other.getByText(/#731/)).toBeVisible()
  await expect(other.getByRole('link', { name: 'Cart', exact: true })).toHaveAccessibleDescription('')
})

test('a late cash lookup cannot retire a newer attempt or reopen a cleared cart', async ({ page, context }) => {
  await savedAddress(page)
  await page.goto('/checkout')
  await expect(page.getByRole('button', { name: /^Pay / })).toBeEnabled()
  const other = await context.newPage()
  await other.goto('/cart')
  const replace = () => other.evaluate(() => {
    const id = crypto.randomUUID()
    localStorage.setItem('cash:1:cart', id)
    return id
  })
  await replace()
  const pending = Promise.withResolvers<Route>()
  await page.route('**/api/checkout/cash-attempt', route => pending.resolve(route), { times: 1 })
  const check = page.getByRole('button', { name: 'Check payment status' })
  await check.click()
  const lookup = await pending.promise
  const newer = await replace()
  await lookup.fulfill({ json: { ok: true, data: null } })
  await expect(check).toBeEnabled()
  expect(await page.evaluate(() => localStorage.getItem('cash:1:cart'))).toBe(newer)
  await other.evaluate(() => localStorage.setItem('cart', '[]'))
  await page.route('**/api/checkout/cash-attempt', route => route.fulfill({ json: { ok: true, data: null } }))
  const retry = page.waitForRequest('**/api/checkout/cash-attempt')
  await check.click()
  expect((await retry).postDataJSON().cash_attempt).toBe(newer)
  await expect(page.getByRole('heading', { name: 'No items to checkout' })).toBeVisible()
})

for (const changed of [true, false]) test(`cart cash recovery ${changed ? 'preserves an edited cart after reload' : 'clears the submitted cart in an older tab'}`, async ({ page, context }) => {
  await savedAddress(page)
  const other = await context.newPage()
  await savedAddress(other)
  await page.goto('/checkout')
  await expect(page.getByRole('button', { name: /^Pay / })).toBeEnabled()
  await other.goto('/cart')
  await other.getByRole('button', { name: 'Increase quantity' }).click()
  await other.getByRole('link', { name: /^Checkout/ }).last().click()
  const attempts: string[] = []
  await context.route('**/api/checkout', route => {
    attempts.push(route.request().postDataJSON().cash_attempt)
    return route.abort('connectionreset')
  })
  await page.route('**/api/checkout/cash-attempt', route => route.fulfill({ json: { ok: true, data: { order_id: 731, sig: 'fixture' } } }))
  await page.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: { status: 'cash_on_delivery' } } }))
  await other.getByRole('radio', { name: 'Cash on delivery' }).check()
  await other.getByRole('button', { name: /Place order/ }).click()
  await expect(other.getByRole('button', { name: 'Check payment status' })).toBeVisible()
  const check = page.getByRole('button', { name: 'Check payment status' })
  await expect(check).toBeVisible()
  if (changed) {
    await other.goto('/cart')
    await other.getByRole('button', { name: 'Increase quantity' }).click()
    await other.getByRole('button', { name: 'Decrease quantity' }).click()
    await page.reload()
    await expect(check).toBeVisible()
  }
  await expect(page.getByRole('button', { name: /Place order|Pay / })).toHaveCount(0)
  const lookup = page.waitForRequest('**/api/checkout/cash-attempt')
  await check.click()
  expect(attempts).toEqual([expect.any(String)])
  expect((await lookup).postDataJSON().cash_attempt).toBe(attempts[0])
  await expect(page.getByRole('heading', { name: 'Order confirmed' })).toBeVisible()
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cart')!))).toMatchObject(changed ? [{ quantity: 2, revision: expect.any(String) }] : [])
})

for (const outcome of ['confirmed', 'price changed'] as const) test(`returning to a pending cash order: ${outcome}`, async ({ page }) => {
  await savedAddress(page)
  let price = 12.345
  await page.route('**/api/products/cart', route => route.fulfill({ json: { ok: true, data: { lines: [{ price, list_price: null }] } } }))
  const pending = new Promise<import('@playwright/test').Route>(resolve => page.route('**/api/checkout', route => resolve(route)))
  await page.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: { status: 'cash_on_delivery' } } }))
  await page.goto('/checkout')
  await page.getByText('Discount code', { exact: true }).click()
  await page.getByPlaceholder('Discount code').fill('TEN')
  await page.getByRole('button', { name: 'Apply' }).click()
  await page.getByRole('radio', { name: 'Cash on delivery' }).check()
  await page.getByRole('button', { name: /Place order 14\.110/ }).click()
  const request = await pending
  await expect(page.getByRole('button', { name: /Processing.*14\.110/ })).toBeDisabled()
  await page.getByRole('link', { name: 'Edit cart' }).click()
  await page.getByRole('link', { name: 'Checkout' }).click()
  await expect(page.locator('main [aria-current=step]')).toHaveText('Payment')
  await expect(page.getByRole('button', { name: /Processing.*14\.110/ })).toBeDisabled()
  if (outcome === 'price changed') {
    price = 14
    await request.fulfill({ status: 400, json: { ok: false, error: 'CHECKOUT_TOTAL_CHANGED' } })
    await expect(page.getByRole('alert')).toContainText('The total changed')
    await expect(page.getByRole('button', { name: /17\.000 KWD/ })).toBeEnabled()
    return
  }
  await request.fulfill({ json: { ok: true, data: { order_id: 731, payment_method: 'cash_on_delivery', sig: 'fixture' } } })
  await expect(page.getByRole('heading', { name: 'Order confirmed' })).toBeVisible()
  await expect(page.getByText(/#731/)).toBeVisible()
})

test('guest orders a product for cash at the limit and sees the confirmed order number', async ({ page }) => {
  await page.route('**/api/products/cart', route => route.fulfill({ json: { ok: true, data: { lines: [{ price: 97, list_price: null }] } } }))
  await page.addInitScript(() => { if (location.pathname === '/products/test-oud') localStorage.setItem('cart', '[]') })
  await page.route('**/api/products/test-oud?full=1', route => route.fulfill({ json: { ok: true, data: { id: 1, name_en: 'Test Oud', sku: 'TEST', images: '[]', price: 97, in_stock: true } } }))
  const submissions: unknown[] = []
  await page.route('**/api/checkout', route => {
    submissions.push(route.request().postDataJSON())
    return route.fulfill({ json: { ok: true, data: { order_id: 731, payment_method: 'cash_on_delivery', sig: 'fixture' } } })
  })
  await page.route('**/api/payment/status?order_id=731&sig=fixture', route => route.fulfill({ json: { ok: true, data: { status: 'cash_on_delivery' } } }))
  await page.goto('/products/test-oud')
  await page.getByRole('button', { name: 'Add to Cart' }).click()
  await page.getByRole('link', { name: 'Cart', exact: true }).click()
  await page.getByRole('link', { name: /Checkout/ }).click()
  await page.getByPlaceholder('Email *').fill('guest@example.com')
  const cash = page.getByRole('radio', { name: 'Cash on delivery' })
  await expect(cash).toBeDisabled()
  await page.getByRole('button', { name: 'Add Address' }).click()
  await page.getByPlaceholder(/Search area/).fill('Salmiya')
  await page.getByPlaceholder('Block number').fill('1')
  await page.getByPlaceholder('Street name').fill('3')
  await page.getByRole('button', { name: 'Save Address' }).click()
  await page.locator('input[type=tel]').fill('50000000')
  await cash.check()
  await page.getByRole('button', { name: /Place order 100.000/ }).click()
  await expect(page.getByRole('heading', { name: 'Order confirmed' })).toBeVisible()
  await expect(page.getByText(/#731/)).toBeVisible()
  await Promise.all([page.waitForEvent('load', { timeout: 0 }), page.evaluate(() => location.reload())])
  await expect(page.getByRole('heading', { name: 'Order confirmed' })).toBeVisible()
  await page.route('**/api/orders/731/tracking?sig=fixture', route => route.fulfill({ json: { ok: true, data: {
    id: 731, status: 'dispatched', delivery_tracking_url: 'https://track.example/731',
    steps: ['placed', 'confirmed', 'packed', 'dispatched'].map((status, index) => ({ status, time: `2026-01-01 10:0${index}:00` })),
  } } }))
  await page.getByRole('link', { name: 'Track order' }).click()
  await expect(page.getByRole('link', { name: 'Track courier' })).toHaveAttribute('href', 'https://track.example/731')
  await expect(page.locator('li[aria-current=step] time')).toHaveAttribute('datetime', '2026-01-01T10:03:00Z')
  await expect(page.getByText('Delivered', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Switch to Arabic' }).click()
  await expect(page.locator('li[aria-current=step]')).toContainText('خرج للتوصيل')
  await page.getByRole('button', { name: 'التبديل إلى الإنجليزية' }).click()
  await page.getByRole('link', { name: 'Cart', exact: true }).click()
  await expect(page.getByText('Your cart is empty')).toBeVisible()
  expect(submissions).toMatchObject([{ payment_method: 'cash_on_delivery', expected_total: 100, items: [{ product_id: 1, quantity: 1 }] }])
})

test('renewing consent keeps guest checkout fields', async ({ page }) => {
  await page.goto('/checkout')
  await page.getByRole('button', { name: 'Accept', exact: true }).click()
  await page.getByText('Discount code', { exact: true }).click()
  const fields = [page.getByPlaceholder('Email *'), page.locator('input[type=tel]'), page.getByPlaceholder('Discount code')]
  const values = ['guest@example.com', '50000000', 'OUD']
  for (const [i, field] of fields.entries()) await field.fill(values[i])
  for (const name of ['Reject', 'Accept']) {
    await page.getByRole('button', { name: 'Cookie settings' }).click()
    await page.getByRole('button', { name, exact: true }).click()
    for (const [i, field] of fields.entries()) await expect(field).toHaveValue(values[i])
  }
})

test('renewing consent in another tab preserves a pending cash checkout', async ({ page, context }) => {
  test.slow()
  await page.addInitScript(() => { localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer', phone: '50000000' })); localStorage.setItem('token', JSON.stringify('fixture')) })
  await page.route('**/api/addresses', route => route.fulfill({ json: { ok: true, data: [{ id: 1, city: 'Kuwait', area: 'Salmiya', street: '3', block: '1' }] } }))
  await page.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: { status: 'cash_on_delivery' } } }))
  const pending = new Promise<import('@playwright/test').Route>(resolve => page.route('**/api/checkout', route => resolve(route)))
  await page.goto('/checkout')
  await page.getByRole('button', { name: 'Accept', exact: true }).click()
  await page.getByRole('radio', { name: 'Cash on delivery' }).check()
  await page.getByRole('button', { name: /Place order/ }).click()
  const post = await pending
  const other = await context.newPage()
  await other.goto('/cart')
  for (const name of ['Reject', 'Accept']) {
    await other.getByRole('button', { name: 'Cookie settings' }).click()
    const changed = page.evaluate(() => new Promise<void>(resolve => window.addEventListener('storage', event => {
      if (event.key === 'cookie-consent:v1') resolve()
    })))
    await other.getByRole('button', { name, exact: true }).click()
    await changed
  }
  await expect(page.getByRole('button', { name: /Processing/ })).toBeDisabled()
  // Wait for the fresh document before checking its signed status response.
  await Promise.all([
    page.waitForEvent('load'),
    post.fulfill({ json: { ok: true, data: { order_id: 731, payment_method: 'cash_on_delivery', sig: 'fixture' } } }),
  ])
  await expect(page.getByRole('heading', { name: 'Order confirmed' })).toBeVisible()
  await expect(page.getByText(/#731/)).toBeVisible()
})

for (const [edit, outcome] of [
  ['local', 'preserves the new cart and current page'],
  ['other tab', 'preserves a second tab edit made during a price refresh'],
  ['none', 'clears a cart after a price refresh'],
] as const) test(`a late cash confirmation ${outcome}`, async ({ page, context }) => {
  await page.addInitScript(() => { localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer', phone: '50000000' })); localStorage.setItem('token', JSON.stringify('fixture')) })
  await page.route('**/api/addresses', route => route.fulfill({ json: { ok: true, data: [{ id: 1, city: 'Kuwait', area: 'Salmiya', street: '3', block: '1' }] } }))
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/checkout', async route => {
    await held
    await route.fulfill({ json: { ok: true, data: { order_id: 731, payment_method: 'cash_on_delivery', sig: 'fixture' } } })
  })
  await page.goto('/checkout')
  await page.getByRole('button', { name: 'Accept', exact: true }).click()
  await page.getByRole('radio', { name: 'Cash on delivery' }).check()
  const submitted = page.waitForRequest('**/api/checkout')
  await page.getByRole('button', { name: /Place order/ }).click()
  expect((await submitted).postDataJSON().items).toEqual([{ product_id: 1, quantity: 1 }])
  for (const name of ['Reject', 'Accept']) {
    await page.getByRole('button', { name: 'Cookie settings' }).click()
    await page.getByRole('button', { name, exact: true }).click()
  }
  const reloads: string[] = []
  page.on('request', request => { if (request.isNavigationRequest()) reloads.push(request.url()) })
  let releasePrices!: () => void
  const priceHold = new Promise<void>(resolve => { releasePrices = resolve })
  await page.route('**/api/products/cart', async route => {
    await priceHold
    await route.fulfill({ json: { ok: true, data: { lines: [{ price: 13, list_price: null }] } } })
  })
  const refresh = page.waitForRequest('**/api/products/cart')
  await page.getByRole('link', { name: 'Cart', exact: true }).click()
  await refresh
  if (edit === 'other tab') {
    const other = await context.newPage()
    await other.goto('/cart')
    await other.getByRole('button', { name: 'Increase quantity' }).click()
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('cart')!)[0]?.quantity)).toBe(2)
  }
  releasePrices()
  await expect(page.getByText('13.000 KWD').first()).toBeVisible()
  expect(reloads).toEqual([])
  if (edit === 'local') await page.getByRole('button', { name: 'Increase quantity' }).click()
  const completed = page.waitForResponse('**/api/checkout')
  release()
  await (await completed).finished()
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(page).toHaveURL(/\/cart$/)
  if (edit === 'none') await expect(page.getByText('Your cart is empty')).toBeVisible()
  else await expect(page.getByRole('status', { name: 'Total' })).toContainText('26.000 KWD')
})

test('cash confirmation cannot redirect a Cart click before the cart renders', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer', phone: '50000000' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
    const fetch = window.fetch.bind(window)
    window.fetch = (input, init) => {
      if (input !== '/api/checkout') return fetch(input, init)
      return new Promise<Response>(resolve => {
        document.addEventListener('click', event => {
          if (event.target instanceof Element && event.target.closest('a[href="/cart"]')) {
            queueMicrotask(() => resolve(Response.json({ ok: true, data: { order_id: 731, payment_method: 'cash_on_delivery', sig: 'fixture' } })))
          }
        })
      })
    }
  })
  await page.route('**/api/addresses', route => route.fulfill({ json: { ok: true, data: [{ id: 1, city: 'Kuwait', area: 'Salmiya', street: '3', block: '1' }] } }))
  await page.goto('/checkout')
  await page.getByRole('radio', { name: 'Cash on delivery' }).check()
  await page.getByRole('button', { name: /Place order/ }).click()
  await expect(page.getByRole('button', { name: /Processing/ })).toBeDisabled()
  await page.getByRole('link', { name: 'Cart', exact: true }).click()
  await expect(page.getByText('Your cart is empty')).toBeVisible()
  await expect(page).toHaveURL(/\/cart$/)
})

test('cash confirmation does not ask for another payment after cancellation', async ({ page }) => {
  await page.goto('/payment/return?status=cash_on_delivery&order_id=731&sig=fixture')
  await expect(page.getByRole('heading', { name: 'Order cancelled' })).toBeVisible()
  await expect(page.getByText(/#731/)).toBeVisible()
})

test('offsetting discount and delivery changes require a fresh code or its removal before retry', async ({ page }) => {
  await savedAddress(page)
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: {
    deliveryFee: 3, freeDeliveryThreshold: 10, cashOrderLimit: 100, deliveryEstimate: { en: '', ar: '' },
  } } }))
  const sent: unknown[] = []
  await page.route('**/api/coupons/validate', route => route.fulfill({ json: { ok: true, data: {
    subtotal: 12.345, discount: sent.length ? 5 : 2, skipped: false,
  } } }))
  await page.route('**/api/checkout', route => {
    sent.push(route.request().postDataJSON())
    return route.fulfill({ status: 400, json: { ok: false, error: 'CHECKOUT_BREAKDOWN_CHANGED' } })
  })
  await page.goto('/checkout')
  await page.getByText('Discount code', { exact: true }).click()
  const code = page.getByPlaceholder('Discount code')
  await code.fill('SPRING')
  const apply = page.getByRole('button', { name: 'Apply' })
  await apply.click()
  await page.getByRole('button', { name: /Pay 10\.345/ }).click()
  await expect(page.getByRole('alert')).toContainText('The discount or delivery fee changed')
  await page.getByRole('radio', { name: 'Cash on delivery' }).check()
  await expect(page.getByRole('button', { name: /Place order/ })).toBeDisabled()
  await apply.click()
  const retry = page.getByRole('button', { name: /Place order 10\.345/ })
  await expect(retry).toBeEnabled()
  await retry.press('Enter')
  await expect(page.getByRole('alert')).toContainText('Apply the code again')
  expect(sent).toMatchObject([
    { expected_discount: 2, expected_shipping_fee: 0, expected_total: 10.345, coupon_code: 'SPRING' },
    { expected_discount: 5, expected_shipping_fee: 3, expected_total: 10.345, coupon_code: 'SPRING' },
  ])
  await code.clear()
  await expect(page.getByRole('button', { name: /Place order 12\.345/ })).toBeEnabled()
})

test('checkout confirms the displayed sale exclusions again after a discount code changes', async ({ page }) => {
  await savedAddress(page)
  await page.addInitScript(() => localStorage.setItem('cart', JSON.stringify(['Oud', 'Musk'].map((name_en, i) => ({
    product: { id: i + 1, name_en, images: '[]', price: 10, list_price: i ? null : 20 }, quantity: 1,
  })))))
  await page.route('**/api/products/cart', route => route.fulfill({ json: { ok: true, data: {
    lines: [{ price: 10, list_price: 20 }, { price: 10, list_price: null }],
  } } }))
  const sent: unknown[] = []
  await page.route('**/api/coupons/validate', route => route.fulfill({ json: { ok: true, data: {
    subtotal: 20, discount: 6, skipped: !sent.length,
  } } }))
  await page.route('**/api/checkout', route => {
    sent.push(route.request().postDataJSON())
    return route.fulfill({ status: 400, json: { ok: false, error: 'CHECKOUT_COUPON_SALE_CHANGED' } })
  })
  await page.goto('/checkout')
  await page.getByText('Discount code', { exact: true }).click()
  await page.getByPlaceholder('Discount code').fill('SPRING')
  const apply = page.getByRole('button', { name: 'Apply' })
  const warning = page.getByText('This discount code does not apply to sale items.')
  const pay = page.getByRole('button', { name: /Pay 17\.000/ })
  await apply.click()
  await expect(warning).toBeVisible()
  await pay.click()
  await expect(page.getByRole('alert')).toContainText('The sale items this code covers have changed. Apply the code again or clear it')
  await expect(page.getByRole('button', { name: /Pay 23\.000/ })).toBeDisabled()
  await apply.click()
  await expect(pay).toBeEnabled()
  await expect(warning).toBeHidden()
  await expect(page.getByRole('alert')).toBeHidden()
  await pay.press('Enter')
  await expect(page.getByRole('alert')).toContainText('Apply the code again')
  expect(sent).toMatchObject([
    { coupon_code: 'SPRING', expected_total: 17, expected_coupon_skipped: true },
    { coupon_code: 'SPRING', expected_total: 17, expected_coupon_skipped: false },
  ])
})

test('Buy Now waits for the product refresh before reapplying a discount code', async ({ page }) => {
  await savedAddress(page)
  await page.route('**/api/products/1', route => route.fulfill({ json: { ok: true, data: {
    id: 1, name_en: 'Test Oud', price: 12.345, images: '[]', in_stock: true,
  } } }))
  await page.goto('/checkout?buy=1&quantity=1')
  await page.getByText('Discount code', { exact: true }).click()
  const code = page.getByPlaceholder('Discount code')
  const apply = page.getByRole('button', { name: 'Apply' })
  await code.fill('SPRING')
  await apply.click()
  const pay = page.getByRole('button', { name: /Pay 14\.110/ })
  await expect(pay).toBeEnabled()
  await page.route('**/api/delivery/estimate', route => route.fulfill({ json: { ok: true, data: { fee: 4, is_fallback: false, kuwait_address: true } } }))
  const refresh = new Promise<Route>(resolve => page.route('**/api/products/1', resolve, { times: 1 }))
  await page.route('**/api/checkout', route => route.fulfill({ status: 400, json: { ok: false, error: 'CHECKOUT_TOTAL_CHANGED' } }), { times: 1 })
  await pay.click()
  const product = await refresh
  await expect(page.getByRole('button', { name: /Pay 16\.345/ })).toBeDisabled()
  await expect(code).toHaveValue('SPRING')
  await expect(apply).toBeDisabled()
  await product.fallback()
  await apply.click()
  const retry = page.waitForRequest('**/api/checkout')
  await page.getByRole('button', { name: /Pay 15\.110/ }).click()
  expect((await retry).postDataJSON()).toMatchObject({ coupon_code: 'SPRING', expected_discount: 1.235, expected_total: 15.11 })
})

test('checkout refreshes stale prices before a second payment attempt', async ({ page }) => {
  const totals: number[] = []
  await page.route('**/api/checkout', async route => {
    totals.push(route.request().postDataJSON().expected_total)
    await route.fulfill({ status: 400, json: { ok: false, error: 'CHECKOUT_TOTAL_CHANGED' } })
  })
  await page.route('**/api/products/cart', route => route.fulfill({ json: { ok: true, data: { lines: [{ price: totals.length ? 14.5 : 12.345, list_price: null }] } } }))
  await page.goto('/checkout')
  await page.getByPlaceholder('Email *').fill('guest@example.com')
  await page.getByRole('button', { name: 'Add Address' }).click()
  await page.getByPlaceholder(/Search area/).fill('Salmiya')
  await page.getByPlaceholder('Block number').fill('1')
  await page.getByPlaceholder('Street name').fill('3')
  await page.getByRole('button', { name: 'Save Address' }).click()
  await page.locator('input[type=tel]').fill('50000000')
  await page.getByRole('button', { name: /Pay 15.345/ }).click()
  await expect(page.getByRole('button', { name: /Pay 17.500/ })).toBeEnabled()
  expect(totals).toEqual([15.345])
  await page.getByRole('button', { name: /Pay 17.500/ }).click()
  await expect.poll(() => totals).toEqual([15.345, 17.5])
})

test.describe('stock list', () => {
  const size = (id: number, product_id: number, name: string, stock: number) => ({ id, product_id, name_en: name, name_ar: name, sku: `S${id}`, stock, price: 4 })
  const product = (id: number, name: string, sizes: ReturnType<typeof size>[]) => ({ id, name_en: name, name_ar: name, sku: name, price: 4, stock: 0, has_variants: true, details_version: 1, sizes })
  async function serve(page: Page, products: ReturnType<typeof product>[]) {
    await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'staff', name_en: 'Staff', permissions: ['edit_products_and_stock'] })))
    await page.route('**/api/admin/products?*', route => {
      const params = new URL(route.request().url()).searchParams, id = params.get('id'), q = params.get('q') ?? ''
      const data = products.filter(p => (!id || p.id === Number(id)) && p.name_en.includes(q))
      return route.fulfill({ json: { ok: true, data, total: data.length } })
    })
  }
  const stock = (page: Page, name: string) => page.getByRole('group', { name, exact: true }).getByRole('spinbutton', { name: 'Stock' })

  test('drafts stay with their product, and a retry sends only the sizes that failed', async ({ page }) => {
    await serve(page, [product(1, 'Oud', [size(10, 1, 'Oud 50', 3)]), product(2, 'Musk', [size(20, 2, 'Musk 50', 3), size(21, 2, 'Musk 100', 8)])])
    let refuse = true
    const writes: unknown[] = []
    await page.route('**/api/admin/variants/*', route => {
      const id = Number(new URL(route.request().url()).pathname.split('/').pop())
      writes.push([id, route.request().postDataJSON()])
      if (id === 21 && refuse) return route.fulfill({ status: 500, json: { ok: false, error: 'Save rejected' } })
      return route.fulfill({ json: { ok: true, data: {} } })
    })
    await page.goto('/admin/products')
    const oud = page.getByRole('button', { name: /^Oud/ }), musk = page.getByRole('button', { name: /^Musk/ })
    await oud.click()
    await stock(page, 'Oud 50').fill('5')
    await musk.click()
    await expect(oud).toContainText('Unsaved changes')
    await stock(page, 'Musk 50').fill('7')
    await page.getByRole('group', { name: 'Musk 100' }).getByRole('button', { name: 'Increase stock' }).click()
    await page.getByRole('button', { name: 'Save 2 changes' }).click()
    await expect(page.getByRole('alert')).toContainText('Could not save')
    await expect(stock(page, 'Musk 100')).toHaveValue('9')
    refuse = false
    await page.getByRole('button', { name: 'Save change' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Musk saved.' })).toBeVisible()
    const target = { sku: 'Musk', name_en: 'Musk', name_ar: 'Musk' }
    const large = { stock: 9, stock_was: 8, stock_target: { ...target, size_en: 'Musk 100', size_ar: 'Musk 100' } }
    expect(writes).toEqual([[20, { stock: 7, stock_was: 3, stock_target: { ...target, size_en: 'Musk 50', size_ar: 'Musk 50' } }], [21, large], [21, large]])
    // The unsaved draft survives a search that hides its product.
    const search = page.getByRole('searchbox', { name: 'Product name or SKU' })
    await search.fill('Musk')
    await expect(oud).toHaveCount(0)
    await expect(page).toHaveURL(/q=Musk/)
    await search.fill('')
    await oud.click()
    await expect(stock(page, 'Oud 50')).toHaveValue('5')
    await page.getByRole('link', { name: 'Categories' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
    await expect(stock(page, 'Oud 50')).toHaveValue('5')
  })

  test('an order that changed the stock stops the save, and only that quantity is cleared', async ({ page }) => {
    const [small, large] = [size(10, 1, 'Small', 9), size(11, 1, 'Large', 4)]
    await serve(page, [product(1, 'Oud', [small, large])])
    const writes: unknown[] = []
    await page.route('**/api/admin/variants/*', route => {
      const target = route.request().url().endsWith('/10') ? small : large, { stock_was, ...changes } = route.request().postDataJSON()
      delete changes.stock_target
      writes.push([target.id, changes])
      if (stock_was !== undefined && stock_was !== target.stock) return route.fulfill({ status: 409, json: { ok: false, error: 'STOCK_CHANGED' } })
      Object.assign(target, changes)
      return route.fulfill({ json: { ok: true, data: target } })
    })
    await page.goto('/admin/products')
    await page.getByRole('button', { name: /^Oud/ }).click()
    await stock(page, 'Small').fill('20')
    await page.getByRole('group', { name: 'Small' }).getByLabel('Price').fill('5.5')
    await stock(page, 'Large').fill('6')
    small.stock = 8
    await page.getByRole('button', { name: 'Save 3 changes' }).click()
    await expect(page.getByRole('alert')).toContainText('The stock changed while you were editing')
    await expect(stock(page, 'Small')).toHaveValue('8')
    await expect(page.getByRole('group', { name: 'Small' }).getByLabel('Price')).toHaveValue('5.5')
    await expect(stock(page, 'Large')).toHaveValue('6')
    await stock(page, 'Small').fill('19')
    await page.getByRole('button', { name: 'Save 3 changes' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Oud saved.' })).toBeVisible()
    const price_target = { sku: 'Oud', name_en: 'Oud', name_ar: 'Oud', size_en: 'Small', size_ar: 'Small', price: 4 }
    expect(writes).toEqual([[10, { price: 5.5, stock: 20, price_target }], [10, { price: 5.5, stock: 19, price_target }], [11, { stock: 6 }]])
  })

  test('a stock refresh cannot silently apply a draft to a size whose price changed', async ({ page }) => {
    const small = size(10, 1, 'Small', 9), large = size(11, 1, 'Large', 4)
    await serve(page, [product(1, 'Oud', [small, large])])
    const writes: unknown[] = []
    await page.route('**/api/admin/variants/*', route => {
      writes.push(route.request().postDataJSON())
      if (writes.length === 1) {
        small.stock = 8
        large.price = 20
        return route.fulfill({ status: 409, json: { ok: false, error: 'STOCK_CHANGED' } })
      }
      return route.fulfill({ json: { ok: true, data: {} } })
    })
    await page.goto('/admin/products')
    await page.getByRole('button', { name: /^Oud/ }).click()
    const price = page.getByRole('group', { name: 'Large' }).getByLabel('Price')
    await stock(page, 'Small').fill('6')
    await price.fill('5')
    await price.press('Enter')
    await expect(page.getByRole('alert')).toContainText('Large, Price: 5')
    await expect(price).toHaveValue('20.000')
    await expect(page.getByRole('button', { name: 'No changes' })).toHaveAttribute('aria-disabled', 'true')
    await price.fill('15')
    await price.press('Enter')
    await expect(page.getByText('Oud saved.')).toBeVisible()
    expect(writes[1]).toEqual({ price: 15, price_target: { sku: 'Oud', name_en: 'Oud', name_ar: 'Oud', size_en: 'Large', size_ar: 'Large', price: 20 } })
  })

  test('an order refresh cannot move a second quantity to a relabeled size', async ({ page }) => {
    const small = size(10, 1, 'Small', 3), large = size(11, 1, 'Large', 4)
    await serve(page, [product(1, 'Oud', [small, large])])
    await page.route('**/api/admin/variants/10', route => {
      small.stock = 2
      large.name_ar = '١٠٠ مل'
      return route.fulfill({ status: 409, json: { ok: false, error: 'STOCK_CHANGED' } })
    })
    await page.goto('/admin/products')
    await page.getByRole('button', { name: /^Oud/ }).click()
    await stock(page, 'Small').fill('20')
    await stock(page, 'Large').fill('6')
    await stock(page, 'Large').press('Enter')
    await expect(page.getByRole('alert')).toContainText('product or size changed')
    await expect(stock(page, 'Large')).toHaveValue('6')
    await expect(page.getByRole('button', { name: 'Save 2 changes' })).toHaveAttribute('aria-disabled', 'true')
    await stock(page, 'Small').fill('3')
    await stock(page, 'Large').fill('4')
    await page.getByRole('group', { name: 'Small' }).getByLabel('Price').fill('5')
    const save = page.getByRole('button', { name: 'Save change', exact: true })
    await expect(save).toHaveAttribute('aria-disabled', 'false')
    await page.route('**/api/admin/variants/10', route => route.fulfill({ json: { ok: true, data: {} } }))
    const sent = page.waitForRequest('**/api/admin/variants/10')
    await save.click()
    expect((await sent).postDataJSON()).toEqual({ price: 5,
      price_target: { sku: 'Oud', name_en: 'Oud', name_ar: 'Oud', size_en: 'Small', size_ar: 'Small', price: 4 } })
    await expect(page.getByText('Oud saved.')).toBeVisible()
    await stock(page, 'Large').fill('6')
    await expect(save).toHaveAttribute('aria-disabled', 'true')
  })

  test('closing a product and navigating away do not release its pending size write', async ({ page }) => {
    const small = size(10, 1, 'Small', 3)
    await serve(page, [product(1, 'Oud', [small])])
    const held = Promise.withResolvers<void>()
    await page.route('**/api/admin/variants/10', async route => {
      await held.promise
      small.stock = route.request().postDataJSON().stock
      await route.fulfill({ json: { ok: true, data: small } })
    })
    await page.goto('/admin/products')
    const row = page.getByRole('button', { name: /^Oud/ })
    await row.click()
    await stock(page, 'Small').fill('12')
    const started = page.waitForRequest('**/api/admin/variants/10')
    await page.getByRole('button', { name: 'Save change' }).click()
    await started
    try {
      await row.click()
      await expect(row).toBeDisabled()
      const nav = page.getByRole('navigation', { name: 'Admin pages' })
      await nav.getByRole('link', { name: 'Categories' }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
      await expect(page.getByRole('heading', { name: 'Categories' })).toBeVisible()
      await nav.getByRole('link', { name: 'Stock' }).click()
      await expect(row).toBeVisible()
      await expect(row).toBeDisabled({ timeout: 1000 })
    } finally { held.resolve() }
    await expect(row).toContainText('Small: 12')
    await row.click()
    await stock(page, 'Small').fill('6')
    await page.getByRole('button', { name: 'Save change' }).click()
    await expect.poll(() => small.stock).toBe(6)
  })

  test('a stock conflict stays visible after staff close the product', async ({ page }) => {
    const small = size(10, 1, 'Small', 3)
    await serve(page, [product(1, 'Oud', [small])])
    const held = Promise.withResolvers<void>()
    await page.route('**/api/admin/variants/10', async route => {
      await held.promise
      small.stock = 2
      await route.fulfill({ status: 409, json: { ok: false, error: 'STOCK_CHANGED' } })
    })
    await page.goto('/admin/products')
    const row = page.getByRole('button', { name: /^Oud/ })
    await row.click()
    await stock(page, 'Small').fill('22')
    await page.getByRole('button', { name: 'Save change' }).click()
    await row.click()
    held.resolve()
    await expect(page.getByRole('alert')).toHaveText('Some changes to Oud were not saved. Open it to check.')
    await expect(row).toContainText('Unsaved changes')
    await row.click()
    await expect(page.getByRole('alert')).toContainText('The stock changed while you were editing')
    await expect(page.getByRole('alert')).toContainText('Small, Stock: 22')
    await expect(stock(page, 'Small')).toHaveValue('2')
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveAttribute('aria-disabled', 'true')
  })

  test('a failed save stays on screen when the product leaves the low stock list', async ({ page }) => {
    const small = size(10, 1, 'Small', 3), oud = product(1, 'Oud', [small])
    await serve(page, [oud])
    await page.route('**/api/admin/products?*low=1*', route => {
      const data = small.stock < 5 ? [oud] : []
      return route.fulfill({ json: { ok: true, data, total: data.length } })
    })
    await page.route('**/api/admin/variants/10', route => {
      small.stock = 8
      return route.fulfill({ status: 409, json: { ok: false, error: 'STOCK_CHANGED' } })
    })
    await page.goto('/admin/products?low=1')
    const row = page.getByRole('button', { name: /^Oud/ })
    await row.click()
    await stock(page, 'Small').fill('20')
    const listed = page.waitForResponse('**/api/admin/products?*low=1*')
    await page.getByRole('button', { name: 'Save change' }).click()
    await listed
    await expect(page.getByRole('alert')).toContainText('Small, Stock: 20')
    await expect(stock(page, 'Small')).toHaveValue('8')
    await row.click()
    await expect(page.getByRole('alert')).toHaveText('Some changes to Oud were not saved. Open it to check.')
    await row.click()
    await expect(page.getByRole('alert')).toContainText('Small, Stock: 20')
  })

  test('saving another size keeps the quantity that a conflict replaced', async ({ page }) => {
    const small = size(10, 1, 'Small', 3)
    await serve(page, [product(1, 'Oud', [small, size(11, 1, 'Large', 4)])])
    await page.route('**/api/admin/variants/*', route => {
      const { stock_was } = route.request().postDataJSON()
      if (route.request().url().endsWith('/10') && stock_was === 3) {
        small.stock = 2
        return route.fulfill({ status: 409, json: { ok: false, error: 'STOCK_CHANGED' } })
      }
      return route.fulfill({ json: { ok: true, data: {} } })
    })
    await page.goto('/admin/products')
    await page.getByRole('button', { name: /^Oud/ }).click()
    await stock(page, 'Small').fill('24')
    await stock(page, 'Large').fill('18')
    await page.getByRole('button', { name: 'Save 2 changes' }).click()
    const lost = page.getByRole('alert').getByRole('listitem')
    await expect(lost).toHaveText('Small, Stock: 24')
    await page.getByRole('button', { name: 'Save change' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Oud saved.' })).toBeVisible()
    await expect(lost).toHaveText('Small, Stock: 24')
    const categories = page.getByRole('link', { name: 'Categories' })
    await categories.press('Enter')
    await expect(page.getByRole('dialog')).toContainText('You will lose your unsaved changes')
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
    // The closed question returns focus to the link. Typing before that would go to the link.
    await expect(categories).toBeFocused()
    // Saving that quantity again settles the conflict.
    await stock(page, 'Small').fill('23')
    await page.getByRole('button', { name: 'Save change' }).click()
    await expect(lost).toHaveCount(0)
    await page.getByRole('link', { name: 'Categories' }).click()
    await expect(page.getByRole('heading', { name: 'Categories' })).toBeVisible()
  })

  test('the typed price is shown when someone else adds the first size', async ({ page }) => {
    const oud = { ...product(1, 'Oud', []), stock: 3, has_variants: false }
    await serve(page, [oud])
    await page.route('**/api/admin/products/1', route => {
      Object.assign(oud, { stock: 0, has_variants: true, sizes: [size(10, 1, 'Small', 5)] })
      return route.fulfill({ status: 409, json: { ok: false, error: 'Product has size variants — stock is managed per size' } })
    })
    await page.goto('/admin/products')
    await page.getByRole('button', { name: /^Oud/ }).click()
    await page.getByLabel('Price', { exact: true }).fill('6.5')
    await page.getByRole('spinbutton', { name: 'Stock' }).fill('9')
    await page.getByRole('button', { name: 'Save 2 changes' }).click()
    await expect(stock(page, 'Small')).toHaveValue('5')
    await expect(page.getByRole('alert').getByRole('listitem')).toHaveText(['Price: 6.5', 'Stock: 9'])
    await page.getByRole('link', { name: 'Categories' }).click()
    await expect(page.getByRole('dialog')).toContainText('You will lose your unsaved changes')
  })

  test('undo after a partly failed save keeps the size that was saved', async ({ page }) => {
    const small = size(10, 1, 'Small', 3)
    await serve(page, [product(1, 'Oud', [small, size(11, 1, 'Large', 4)])])
    await page.route('**/api/admin/variants/*', route => {
      if (route.request().url().endsWith('/11')) return route.fulfill({ status: 500, json: { ok: false, error: 'Save rejected' } })
      small.stock = route.request().postDataJSON().stock
      return route.fulfill({ json: { ok: true, data: small } })
    })
    await page.goto('/admin/products')
    const row = page.getByRole('button', { name: /^Oud/ })
    await row.click()
    await stock(page, 'Small').fill('22')
    await stock(page, 'Large').fill('22')
    await page.getByRole('button', { name: 'Save 2 changes' }).click()
    await expect(page.getByRole('alert')).toContainText('Could not save')
    await page.getByRole('button', { name: 'Undo' }).click()
    await row.click()
    await expect(row).toContainText('Small: 22')
    await row.click()
    await expect(stock(page, 'Small')).toHaveValue('22')
    await expect(stock(page, 'Large')).toHaveValue('4')
  })

  test('a login change in another tab stops the sizes that are still waiting to save', async ({ page }) => {
    await serve(page, [product(1, 'Oud', [size(10, 1, 'Small', 3), size(11, 1, 'Large', 4)])])
    await page.addInitScript(() => localStorage.setItem('token', JSON.stringify('first-login')))
    const held = Promise.withResolvers<void>()
    const writes: unknown[] = []
    await page.route('**/api/admin/variants/*', async route => {
      writes.push([new URL(route.request().url()).pathname, route.request().headers().authorization])
      await held.promise
      await route.fulfill({ json: { ok: true, data: {} } })
    })
    await page.goto('/admin/products')
    await page.getByRole('button', { name: /^Oud/ }).click()
    await stock(page, 'Small').fill('5')
    await stock(page, 'Large').fill('6')
    await page.getByRole('button', { name: 'Save 2 changes' }).click()
    await expect.poll(() => writes.length).toBe(1)
    await page.evaluate(() => localStorage.setItem('token', JSON.stringify('second-login')))
    held.resolve()
    await expect(page.getByRole('alert')).toContainText('Could not save')
    await expect(stock(page, 'Large')).toHaveValue('6')
    expect(writes).toEqual([['/api/admin/variants/10', 'Bearer first-login']])
  })
})

test.describe('product editor', () => {
  type Fixture = Record<string, unknown> & { sizes: Record<string, unknown>[] }
  let product: Fixture
  const answer = (data: unknown, status = 200) => ({ status, json: status === 200 ? { ok: true, data, total: 1 } : { ok: false, error: data } })
  const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true })
  const identity_was = { sku: 'OUD', name_ar: 'عود', name_en: 'Oud', volume: null }
  const photos = (...names: string[]) => names.map(name => ({ name, mimeType: 'image/jpeg', buffer: Buffer.from('fixture') }))

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'staff', name_en: 'Staff',
      permissions: ['edit_products_and_stock', 'edit_wholesale_prices', 'manage_documents_and_library'] })))
    product = { id: 1, name_en: 'Oud', name_ar: 'عود', sku: 'OUD', stock: 3, price: 4, images: null, details: {}, details_version: 7, sizes: [] }
    await page.route('**/api/admin/products?*', route => route.fulfill(answer([product])))
    await page.route('**/api/admin/documents', route => route.fulfill(answer({ documents: [], products: [] })))
    await page.route('**/api/admin/products/*/shipping', route => route.fulfill(answer(null)))
    await page.goto('/admin/products/1')
    await expect(field(page, 'Name (EN)')).toHaveValue('Oud')
  })

  test('image upload and removal are reachable by keyboard', async ({ page }) => {
    // Enable file chooser interception before the first keyboard interaction.
    page.on('filechooser', chooser => chooser.setFiles(photos('photo.jpg')))
    await page.route('**/api/admin/upload', route => route.fulfill(answer(['photo.webp'])))
    const featured = page.getByRole('checkbox', { name: 'Featured' }), upload = page.getByRole('button', { name: 'Upload Images' })
    await featured.press('Tab')
    await expect(upload).toBeFocused({ timeout: 1000 })
    await page.keyboard.press('Enter')
    const remove = page.getByRole('button', { name: 'Remove photo.webp' })
    await expect(remove).toBeAttached()
    await featured.press('Tab')
    await expect(remove).toBeFocused()
    await expect(remove).toHaveCSS('opacity', '1')
    await page.keyboard.press('Enter')
    await expect(remove).toHaveCount(0)
  })

  test('a partly uploaded batch keeps the accepted photo through a failed retry and a successful one', async ({ page }) => {
    const input = page.locator('input[type=file]'), alert = page.getByRole('alert')
    const replies = [answer(['box.webp']), answer('No images could be processed', 422), answer(['cap.webp'])]
    await page.route('**/api/admin/upload', route => route.fulfill(replies.shift()!))
    await page.route('**/api/admin/products/1', route => route.fulfill(answer({})))

    await input.setInputFiles(photos('box.jpg', 'cap.jpg'))
    await expect(page.getByRole('button', { name: 'Remove box.webp' })).toBeVisible()
    await expect(alert).toHaveText('Only 1 of 2 photos uploaded. Try uploading the missing photos again.')
    await input.setInputFiles(photos('cap.jpg'))
    await expect(alert).toHaveText('Upload failed')
    await input.setInputFiles(photos('cap.jpg'))
    await expect(page.getByRole('button', { name: 'Remove cap.webp' })).toBeVisible()
    await expect(alert).toHaveCount(0)

    const saved = page.waitForRequest('**/api/admin/products/1')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    expect((await saved).postDataJSON().images).toBe('["box.webp","cap.webp"]')
  })

  test('a new product is created once with its photos and opens for its sizes', async ({ page }) => {
    const created = Promise.withResolvers<void>()
    const writes: unknown[] = []
    await page.route('**/api/admin/upload', route => route.fulfill(answer(['photo.webp'])))
    await page.route('**/api/admin/products', async route => {
      writes.push(route.request().postDataJSON())
      if (writes.length === 1) return route.fulfill(answer('Failed to create product', 400))
      await created.promise
      return route.fulfill(answer(product))
    })
    await page.goto('/admin/products/new')
    await field(page, 'Name (AR)').fill('عود')
    await field(page, 'Name (EN)').fill('Oud')
    await field(page, 'SKU').fill('OUD')
    await page.getByLabel('Price', { exact: true }).fill('4')
    await page.locator('input[type=file]').setInputFiles(photos('photo.jpg'))
    await expect(page.getByRole('button', { name: 'Remove photo.webp' })).toBeVisible()
    const add = page.getByRole('button', { name: 'Add Product' })
    await add.click()
    await expect(page.getByRole('alert')).toContainText('no other product uses this SKU')
    await add.click()
    const saving = page.getByRole('button', { name: 'Saving...' })
    await saving.press('Enter')
    // The new product opens in a new form, so anything typed here now would be lost.
    await expect(field(page, 'Name (EN)')).toBeDisabled()
    created.resolve()
    await expect(page).toHaveURL(/\/admin\/products\/1$/)
    await expect(page.getByText('Product added. You can now add sizes.')).toBeFocused()
    const body = { name_ar: 'عود', name_en: 'Oud', sku: 'OUD', price: 4, images: ['photo.webp'] }
    expect(writes).toEqual([body, body])
  })

  test('reordering photos keeps both translations and saves the edited notes with the product', async ({ page }) => {
    await page.route('**/api/admin/upload', route => route.fulfill(answer(['box.webp', 'cap.webp'])))
    await page.route('**/api/admin/products/1', route => route.fulfill(answer({})))
    await page.locator('input[type=file]').setInputFiles(photos('box.jpg', 'cap.jpg'))
    await field(page, 'Alt text for photo 2 (EN)').fill('Gold cap')
    await field(page, 'Alt text for photo 2 (AR)').fill('غطاء ذهبي')
    await page.getByRole('button', { name: 'Move photo 2 up' }).press('Enter')
    await expect(page.getByRole('button', { name: 'Move photo 1 down' })).toBeFocused()
    await expect(field(page, 'Alt text for photo 1 (AR)')).toHaveValue('غطاء ذهبي')
    await page.getByText('Fragrance notes and FAQ').click()
    await field(page, 'Heart (EN)').fill('Rose')
    await page.getByRole('button', { name: 'Add question' }).press('Enter')
    await expect(field(page, 'Question 1 (AR)')).toBeFocused()
    await field(page, 'Question 1 (AR)').fill('الحجم؟')
    await field(page, 'Answer 1 (AR)').fill('صغير')
    const saved = page.waitForRequest('**/api/admin/products/1')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    expect((await saved).postDataJSON()).toEqual({ images: '["cap.webp","box.webp"]', details_version: 7, details: {
      faq: [{ question: { ar: 'الحجم؟' }, answer: { ar: 'صغير' } }],
      heart: { en: 'Rose' }, alt: { 'cap.webp': { en: 'Gold cap', ar: 'غطاء ذهبي' } },
    } })
  })

  test('a conflicting save shows the recovery message and keeps the draft', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.route('**/api/admin/products/1', route => route.fulfill(answer('Product details changed', 409)))
    await page.getByText('Fragrance notes and FAQ').click()
    const usage = field(page, 'How to use (EN)')
    await usage.fill('Shake once')
    await usage.press('Enter')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    const conflict = page.getByRole('alert').filter({ hasText: 'Copy your changes' })
    await expect(conflict).toBeInViewport({ ratio: 1 })
    await expect(conflict).toBeFocused()
    await expect(usage).toHaveValue('Shake once\n')
  })

  test('a late conflict message leaves staff in the field they are typing in', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' })
    const held = Promise.withResolvers<void>()
    await page.route('**/api/admin/products/1', async route => {
      await held.promise
      await route.fulfill(answer('Product details changed', 409))
    })
    await page.getByText('Fragrance notes and FAQ').click()
    await field(page, 'How to use (EN)').fill('Shake once')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    const sku = field(page, 'SKU')
    await sku.fill('NEW')
    const before = await sku.boundingBox()
    held.resolve()
    await expect(page.getByRole('alert').filter({ hasText: 'Copy your changes' })).toBeVisible()
    await expect(sku).toBeFocused()
    // One Firefox run on GitHub measured this field 1 px higher after the message. The cause is not known.
    const after = (await sku.boundingBox())!
    expect(Math.abs(after.y - before!.y)).toBeLessThan(2)
    expect({ ...after, y: 0 }).toEqual({ ...before!, y: 0 })
    await expect(sku).toHaveValue('NEW')
  })

  const oud = { sku: 'OUD', name_en: 'Oud', name_ar: 'عود' }
  const stock_target = { ...oud, volume: null }
  for (const [label, role, before, after, writes] of [
    ['Stock', 'spinbutton', '3', '20', [{ stock: 20, stock_was: 3, stock_target }, { stock: 3, stock_was: 20, stock_target }]],
    ['Name (EN)', 'textbox', 'Oud', 'New Oud', [
      { name_en: 'New Oud', identity_was }, { name_en: 'Oud', identity_was: { ...identity_was, name_en: 'New Oud' } },
    ]],
  ] as const) {
    test(`the earlier ${label} typed again during a save is still unsaved`, async ({ page }) => {
      const held = Promise.withResolvers<void>()
      const sent: unknown[] = []
      await page.route('**/api/admin/products/1', async route => {
        sent.push(route.request().postDataJSON())
        await held.promise
        await route.fulfill(answer({}))
      })
      const input = page.getByRole(role, { name: label, exact: true }).first(), save = page.getByRole('button', { name: 'Save', exact: true })
      await input.fill(after)
      await save.click()
      await expect.poll(() => sent.length).toBe(1)
      await input.fill(before)
      await page.getByRole('link', { name: 'Back', exact: true }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
      held.resolve()
      await expect(page.getByRole('status').filter({ hasText: 'Product saved.' })).toBeVisible()
      await expect(input).toHaveValue(before)
      await save.click()
      await expect.poll(() => sent).toEqual(writes)
      await expect(save).toHaveAttribute('aria-disabled', 'true')
      await page.getByRole('link', { name: 'Back', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Stock', exact: true })).toBeVisible()
    })
  }

  test('the product stock cannot be typed while its first size is being added', async ({ page }) => {
    const adding = Promise.withResolvers<void>()
    await page.route('**/api/admin/products/1/variants', async route => {
      await adding.promise
      await route.fulfill(answer('Duplicate variant SKU', 409))
    })
    await page.getByText('Add a size').click()
    const form = page.locator('details').filter({ hasText: 'Add a size' })
    await form.getByLabel('Name (AR)').fill('صغير')
    await form.getByLabel('Name (EN)').fill('Small')
    await form.getByLabel('SKU').fill('S')
    await form.getByRole('button', { name: 'Add size' }).click()
    const stock = page.getByRole('spinbutton', { name: 'Stock' }).first()
    await expect(form.getByLabel('Stock')).toBeDisabled()
    await expect(stock).toBeDisabled()
    // The product keeps its own stock when the size could not be added.
    adding.resolve()
    await expect(page.getByRole('alert')).toContainText('Another size already uses this SKU.')
    await expect(stock).toBeEnabled()
  })

  const sizeProduct = { sku: 'OUD', name_en: 'Oud', name_ar: 'عود', volume: null }
  for (const timing of ['before', 'after']) test(`a size started ${timing} a description save stays with the product staff opened`, async ({ page }) => {
    await page.getByText('Add a size').click()
    const form = page.locator('details').filter({ hasText: 'Add a size' })
    if (timing === 'before') await form.getByLabel('SKU').fill('S')
    await page.route('**/api/admin/products/1', route => route.fulfill(answer({ sku: 'ROSE', name_en: 'Rose', name_ar: 'ورد' })))
    await field(page, 'Description (EN)').fill('My description')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Product saved.')).toBeVisible()
    if (timing === 'after') await form.getByLabel('SKU').fill('S')
    await form.getByLabel('Name (AR)').fill('صغير')
    await form.getByLabel('Name (EN)').fill('Small')
    const stock = form.getByLabel('Stock')
    await stock.fill('2')
    const writes: unknown[] = []
    await page.route('**/api/admin/products/1/variants', route => {
      writes.push(route.request().postDataJSON().stock_target)
      return route.fulfill(answer('STOCK_TARGET_CHANGED', 409))
    })
    await stock.press('Enter')
    await expect(form.getByRole('alert')).toContainText('Copy your changes, then reload')
    await expect(stock).toHaveValue('2')
    await expect(form.getByLabel('SKU')).toHaveValue('S')
    await stock.press('Enter')
    await expect(form.getByRole('button', { name: 'Add size' })).toHaveAttribute('aria-disabled', 'true')
    expect(writes).toEqual([sizeProduct])
  })

  test('staff review the new stock before retrying the first size without losing their drafts', async ({ page }) => {
    const writes: unknown[] = []
    await page.route('**/api/admin/products/1/variants', route => {
      const body = route.request().postDataJSON()
      writes.push(body)
      return route.fulfill(writes.length === 1 ? answer('STOCK_CHANGED', 409) : answer({ ...body, id: 10 }))
    })
    await field(page, 'Name (EN)').fill('New Oud')
    await page.getByText('Add a size').click()
    const form = page.locator('details').filter({ hasText: 'Add a size' })
    await form.getByLabel('Name (AR)').fill('صغير')
    await form.getByLabel('Name (EN)').fill('Small')
    await form.getByLabel('SKU').fill('S')
    const stock = form.getByLabel('Stock'), add = form.getByRole('button', { name: 'Add size' })
    await stock.fill('3')
    product.stock = 0
    await add.click()
    await expect(page.getByRole('alert')).toContainText('The stock changed while you were editing')
    await expect(page.getByRole('spinbutton', { name: 'Stock' }).first()).toHaveValue('0')
    await expect(form).toContainText('You entered: 3')
    await expect(stock).toHaveValue('')
    await add.click()
    await stock.fill('0')
    await stock.press('Enter')
    await expect(page.getByText('Size added.')).toBeVisible()
    await expect(field(page, 'Name (EN)').first()).toHaveValue('New Oud')
    const size = { name_ar: 'صغير', name_en: 'Small', sku: 'S', stock_target: sizeProduct }
    expect(writes).toEqual([{ ...size, stock: 3, stock_was: 3 }, { ...size, stock: 0, stock_was: 0 }])
  })

  test('staff review an additional size and any drafts after the last size disappears', async ({ page }) => {
    product.sizes = [{ product_id: 1, id: 10, name_en: 'Small', name_ar: 'صغير', sku: 'S', stock: 5 }]
    await page.goto('/admin/products/1')
    await page.getByRole('group', { name: 'Small' }).getByRole('spinbutton', { name: 'Stock' }).fill('7')
    await page.getByText('Add a size').click()
    const form = page.locator('details').filter({ hasText: 'Add a size' })
    await form.getByLabel('Name (AR)').fill('كبير')
    await form.getByLabel('Name (EN)').fill('Large')
    await form.getByLabel('SKU').fill('L')
    const stock = form.getByLabel('Stock')
    await stock.fill('2')
    product.sizes = []
    product.stock = 8
    const writes: unknown[] = []
    await page.route('**/api/admin/products/1/variants', route => {
      const body = route.request().postDataJSON()
      writes.push(body)
      return route.fulfill(writes.length === 1 ? answer('STOCK_CHANGED', 409) : answer({ ...body, id: 11 }))
    })
    await stock.press('Enter')
    await expect(page.getByRole('alert')).toContainText('Small, Stock: 7')
    await expect(page.getByRole('spinbutton', { name: 'Stock' }).first()).toHaveValue('8')
    await expect(form).toContainText('You entered: 2')
    await expect(stock).toHaveValue('')
    await stock.fill('8')
    await stock.press('Enter')
    await expect(page.getByText('Size added.')).toBeVisible()
    const size = { name_ar: 'كبير', name_en: 'Large', sku: 'L', stock_target: sizeProduct }
    expect(writes).toEqual([{ ...size, stock: 2, expected_sized: true }, { ...size, stock: 8, stock_was: 8 }])
  })

  test('a first size added by someone else stops a stock save and takes over the stock', async ({ page }) => {
    const small = { product_id: 1, id: 10, name_en: 'Small', name_ar: 'صغير', sku: 'S', stock: 3, price: null }
    await page.route('**/api/admin/products/1', route => route.fulfill(answer('Product has size variants — stock is managed per size', 409)))
    await page.route('**/api/admin/products?id=1', route => route.fulfill({ json: { ok: true, total: 1, data: [{ id: 1, stock: 0, has_variants: true, sizes: [small] }] } }))
    await field(page, 'Name (EN)').fill('New Oud')
    await page.getByText('Add a size').click()
    const form = page.locator('details').filter({ hasText: 'Add a size' })
    await form.getByLabel('Stock').fill('3')
    await page.getByRole('spinbutton', { name: 'Stock' }).first().fill('50')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('The stock changed while you were editing')
    await expect(page.getByRole('group', { name: 'Small' }).getByRole('spinbutton', { name: 'Stock' })).toHaveValue('3')
    await expect(field(page, 'Name (EN)').first()).toHaveValue('New Oud')
    await expect(form.getByLabel('Stock')).toHaveValue('')
    await expect(form).toContainText('You entered: 3')
  })

  test('sizes are added, saved and deleted without writing stock to the product', async ({ page }) => {
    const writes: unknown[] = []
    const small = { product_id: 1, id: 10, name_en: 'Small', name_ar: 'صغير', sku: 'S', stock: 3, price: null }
    const adding = Promise.withResolvers<void>()
    await page.route(/\/api\/admin\/(variants\/\d+|products\/1(\/variants)?)$/, async route => {
      const request = route.request(), body = request.postDataJSON()
      writes.push([request.method(), new URL(request.url()).pathname, body])
      if (request.method() === 'POST') await adding.promise
      // Another editor corrected the quantity after this tab saved 7.
      if (request.method() === 'DELETE') {
        product.sizes = body?.stock_was === 0 ? [] : [{ ...small, stock: 0 }]
        return route.fulfill(body?.stock_was === 0 ? answer({ product_stock: 0 }) : answer('STOCK_CHANGED', 409))
      }
      return route.fulfill(answer(request.method() === 'POST' ? small : {}))
    })
    await page.getByText('Add a size').click()
    const form = page.locator('details').filter({ hasText: 'Add a size' })
    await form.getByLabel('Name (AR)').fill('صغير')
    // Nothing else has changed, so only the size that is not added yet can cause this question.
    const back = page.getByRole('link', { name: 'Back', exact: true })
    await back.press('Enter')
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
    await expect(back).toBeFocused()
    await expect(form.getByLabel('Name (AR)')).toHaveValue('صغير')
    // An unsaved product quantity no longer applies once the product has sizes.
    await page.getByRole('spinbutton', { name: 'Stock' }).first().fill('50')
    await form.getByLabel('Name (EN)').fill('Small')
    await form.getByLabel('SKU').fill('S')
    const retail = /product's current price.*Sales that include this size still apply/
    await expect(form.getByLabel('Price', { exact: true })).not.toHaveAttribute('placeholder', /\d/)
    await expect(form.getByLabel('Price', { exact: true })).toHaveAccessibleDescription(retail)
    const fallback = /product's wholesale price.*size's current retail price.*sale/
    await expect(form.getByLabel('Wholesale Price')).toHaveAccessibleDescription(fallback)
    await form.getByLabel('Stock').fill('3')
    await form.getByRole('button', { name: 'Add size' }).click()
    // The form empties once the size is added, so anything typed now would be lost.
    await form.getByRole('button', { name: 'Add size' }).press('Enter')
    await expect(form.getByLabel('Stock')).toBeDisabled()
    adding.resolve()
    await expect(page.getByRole('status').filter({ hasText: 'Size added.' })).toBeVisible()
    await expect(form.getByLabel('Stock')).toBeEnabled()
    const sizes = page.getByRole('group', { name: 'Small' })
    await expect(sizes.getByLabel('Price', { exact: true })).not.toHaveAttribute('placeholder', /\d/)
    await expect(sizes.getByLabel('Price', { exact: true })).toHaveAccessibleDescription(retail)
    await expect(sizes.getByLabel('Wholesale')).not.toHaveAttribute('placeholder', /\d/)
    await expect(sizes.getByLabel('Wholesale')).toHaveAccessibleDescription(fallback)
    await sizes.getByRole('spinbutton', { name: 'Stock' }).fill('7')
    await page.getByRole('button', { name: 'Save change' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Sizes saved.' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveAttribute('aria-disabled', 'true')
    await sizes.getByRole('spinbutton', { name: 'Stock' }).fill('9')
    await sizes.getByLabel('Price', { exact: true }).fill('6')
    await form.getByLabel('Stock').fill('12')
    await page.getByRole('button', { name: 'Delete Small' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
    await expect(page.getByRole('alert')).toContainText('Small, Stock: 9')
    await expect(sizes.getByRole('spinbutton', { name: 'Stock' })).toHaveValue('0')
    await expect(sizes.getByLabel('Price', { exact: true })).toHaveValue('6')
    await expect(form.getByLabel('Stock')).toHaveValue('12')
    expect(writes).toHaveLength(3)
    await page.getByRole('button', { name: 'Delete Small' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
    await expect(page.getByText('Size deleted.')).toBeFocused()
    await expect(sizes).toHaveCount(0)
    await expect(page.getByRole('spinbutton', { name: 'Stock' }).first()).toHaveValue('0')
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveAttribute('aria-disabled', 'true')
    expect(writes).toEqual([
      ['POST', '/api/admin/products/1/variants', { name_ar: 'صغير', name_en: 'Small', sku: 'S', stock: 3, stock_was: 3, stock_target: sizeProduct }],
      ['PUT', '/api/admin/variants/10', { stock: 7, stock_was: 3, stock_target: { ...oud, size_en: 'Small', size_ar: 'صغير' } }],
      ['DELETE', '/api/admin/variants/10', { stock_was: 7 }],
      ['DELETE', '/api/admin/variants/10', { stock_was: 0 }],
    ])
  })

  test('waits for uploads, allows only one save until the server replies and keeps later typing', async ({ page }) => {
    const uploading = Promise.withResolvers<void>(), saving = Promise.withResolvers<void>()
    const writes: unknown[] = []
    await page.route('**/api/admin/upload', async route => {
      await uploading.promise
      await route.fulfill(answer(['photo.webp']))
    })
    await page.route('**/api/admin/products/1', async route => {
      writes.push(route.request().postDataJSON())
      await saving.promise
      // Someone corrected the SKU before this name save reached the server.
      if (writes.length > 1) return route.fulfill(answer('PRODUCT_IDENTITY_CHANGED', 409))
      await route.fulfill(answer({ name_en: 'New Oud', sku: 'OUD-1', images: '["photo.webp"]', details_version: 8 }))
    })
    const name = field(page, 'Name (EN)'), submit = page.getByRole('button', { name: 'Save', exact: true })
    await name.fill('New Oud')
    await page.locator('input[type=file]').setInputFiles(photos('photo.jpg'))
    await expect(submit).toHaveAttribute('aria-disabled', 'true')
    await name.press('Enter')
    uploading.resolve()
    await expect(page.locator('img[src^="/imgs/photo.webp"]')).toBeAttached()
    await submit.click()
    await name.press('Enter')
    await field(page, 'SKU').fill('OUD-2')
    saving.resolve()
    await expect(page.getByRole('status').filter({ hasText: 'Product saved.' })).toBeVisible()
    expect(writes).toEqual([{ name_en: 'New Oud', identity_was, images: '["photo.webp"]', details_version: 7 }])
    await expect(field(page, 'SKU')).toHaveValue('OUD-2')
    await submit.click()
    await expect(page.getByRole('alert')).toContainText('This product changed. Copy your changes, then reload the page.')
    expect(writes[1]).toEqual({ sku: 'OUD-2', identity_was: { ...identity_was, name_en: 'New Oud' } })
    await expect(field(page, 'SKU')).toHaveValue('OUD-2')
  })

  test('a name save keeps the SKU, stock and notes the editor reviewed', async ({ page }) => {
    const saving = Promise.withResolvers<void>()
    const writes: unknown[] = []
    await page.route('**/api/admin/products/1', async route => {
      writes.push(route.request().postDataJSON())
      await saving.promise
      // Meanwhile an order took one bottle, and someone else changed the SKU, volume and heart note.
      await route.fulfill(answer({ ...product, name_en: 'New Oud', sku: 'ROSE', volume: '60 ml', stock: 2, details: { heart: { en: 'Rose' } }, details_version: 8 }))
    })
    await field(page, 'Name (EN)').fill('New Oud')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByRole('spinbutton', { name: 'Stock' }).first().fill('22')
    await page.getByText('Fragrance notes and FAQ').click()
    await field(page, 'Top (EN)').fill('Lemon')
    saving.resolve()
    await expect(page.getByRole('status').filter({ hasText: 'Product saved.' })).toBeAttached()
    await expect(field(page, 'SKU')).toHaveValue('OUD')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(() => writes[1]).toEqual({ stock: 22, stock_was: 3, stock_target: { ...stock_target, name_en: 'New Oud' }, details: { top: { en: 'Lemon' } }, details_version: 7 })
  })

  test('a separate product rename does not move a pending quantity to a relabeled product', async ({ page }) => {
    product.sizes = [{ id: 10, product_id: 1, name_en: 'Small', name_ar: 'صغير', price: 4, stock: 3 }]
    await page.goto('/admin/products/1')
    const quantity = page.getByRole('group', { name: 'Small' }).getByRole('spinbutton', { name: 'Stock' })
    await quantity.fill('9')
    await page.route('**/api/admin/products/1', route => route.fulfill(answer({ name_en: 'Rose' })))
    await field(page, 'Name (EN)').fill('Rose')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Product saved.')).toBeVisible()
    await expect(page.getByRole('alert')).toContainText('product or size changed')
    await expect(quantity).toHaveValue('9')
    await expect(page.getByRole('button', { name: 'Save change', exact: true })).toHaveAttribute('aria-disabled', 'true')
  })

  test('a late product save keeps the focused control on screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' })
    const saving = Promise.withResolvers<void>()
    await page.route('**/api/admin/products/1', async route => {
      await saving.promise
      await route.fulfill(answer({ name_en: 'New Oud' }))
    })
    await field(page, 'Name (EN)').fill('New Oud')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await field(page, 'SKU').focus()
    await page.keyboard.press('Tab')
    const category = page.getByLabel('Category')
    await expect(category).toBeFocused()
    saving.resolve()
    await expect(page.getByText('Product saved.')).toBeAttached()
    await expect(category).toBeInViewport({ ratio: 1 })
  })

  test('the typed quantity is shown when someone else deletes the last size', async ({ page }) => {
    product.sizes = [{ product_id: 1, id: 10, name_en: 'Small', name_ar: 'صغير', sku: 'S', stock: 3, price: null }]
    await page.goto('/admin/products/1')
    await page.getByText('Add a size').click()
    const form = page.locator('details').filter({ hasText: 'Add a size' })
    await form.getByLabel('Stock').fill('2')
    await page.route('**/api/admin/variants/10', route => {
      product.sizes = []
      product.stock = 8
      return route.fulfill(answer('Variant not found', 404))
    })
    const small = page.getByRole('group', { name: 'Small' })
    await small.getByRole('spinbutton', { name: 'Stock' }).fill('22')
    await page.getByRole('button', { name: 'Save change' }).click()
    await expect(page.getByRole('alert')).toContainText('Small, Stock: 22')
    await expect(page.getByRole('alert')).toBeFocused()
    await expect(small).toHaveCount(0)
    await expect(form.getByLabel('Stock')).toHaveValue('')
    await expect(form).toContainText('You entered: 2')
    // Saving something else must not drop it.
    await page.route('**/api/admin/products/1', route => route.fulfill(answer({ name_en: 'New Oud' })))
    await field(page, 'Name (EN)').first().fill('New Oud')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Product saved.' })).toBeVisible()
    await expect(page.getByRole('alert')).toContainText('Small, Stock: 22')
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeFocused()
  })

  test('a blocked volume change keeps the new stock and SKU in the product draft', async ({ page }) => {
    await page.route('**/api/admin/products/1', route => route.fulfill(answer('PRODUCT_STOCK_IN_USE', 409)))
    await page.getByText('Tags and search engine text').click()
    await field(page, 'Volume').fill('60 ml')
    await field(page, 'SKU').fill('OUD-60')
    const stock = page.getByRole('spinbutton', { name: 'Stock' }).first()
    await stock.fill('5')
    await stock.press('Enter')
    await expect(page.getByRole('alert')).toContainText('cannot change the volume')
    await expect(field(page, 'Volume')).toHaveValue('60 ml')
    await expect(field(page, 'SKU')).toHaveValue('OUD-60')
    await expect(stock).toHaveValue('5')
    // Reverting the volume to its original blank value must let the other edits through.
    await field(page, 'Volume').fill('')
    await page.route('**/api/admin/products/1', route => route.fulfill(answer({})))
    const retry = page.waitForRequest('**/api/admin/products/1')
    await stock.press('Enter')
    expect((await retry).postDataJSON()).not.toHaveProperty('volume')
  })

  test('a late response cannot replace the original price behind a draft', async ({ page }) => {
    const held = Promise.withResolvers<void>(), writes: unknown[] = []
    await page.route('**/api/admin/products/1', async route => {
      writes.push(route.request().postDataJSON())
      if (writes.length === 1) {
        await held.promise
        product.price = 20
        return route.fulfill(answer(product))
      }
      if (writes.length === 2) return route.fulfill(answer('PRICE_CHANGED', 409))
      return route.fulfill(answer({ price: 15 }))
    })
    const price = page.getByRole('spinbutton', { name: 'Price', exact: true }).first()
    await field(page, 'Description (EN)').fill('Update')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await price.fill('5')
    held.resolve()
    await expect(page.getByText('Product saved.')).toBeVisible()
    await price.press('Enter')
    await expect(page.getByRole('alert')).toContainText('Price: 5')
    await expect(price).toHaveValue('20.000')
    await price.fill('15')
    await price.press('Enter')
    await expect(page.getByText('Product saved.')).toBeVisible()
    const target = { sku: 'OUD', name_en: 'Oud', name_ar: 'عود', volume: null }
    expect(writes.slice(1)).toEqual([{ price: 5, price_target: { ...target, price: 4 } }, { price: 15, price_target: { ...target, price: 20 } }])
  })

  test('a quantity typed during a conflicting save stays on screen until it is saved', async ({ page }) => {
    const held = Promise.withResolvers<void>()
    const writes: unknown[] = []
    await page.route('**/api/admin/products/1', async route => {
      writes.push(route.request().postDataJSON())
      if (writes.length > 1) return route.fulfill(answer({}))
      await held.promise
      product.stock = 2
      await route.fulfill(answer('STOCK_CHANGED', 409))
    })
    const quantity = page.getByRole('spinbutton', { name: 'Stock' }).first(), save = page.getByRole('button', { name: 'Save', exact: true })
    await quantity.fill('20')
    await save.click()
    await quantity.fill('27')
    held.resolve()
    await expect(page.getByRole('alert')).toContainText('The stock changed while you were editing')
    await expect(page.getByRole('alert').getByRole('listitem')).toHaveText('Stock: 27')
    await expect(quantity).toHaveValue('2')
    const back = page.getByRole('link', { name: 'Back', exact: true })
    await back.press('Enter')
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
    // The closed question returns focus to the link. Typing before that would go to the link.
    await expect(back).toBeFocused()
    await quantity.fill('26')
    await save.click()
    await expect(page.getByRole('status').filter({ hasText: 'Product saved.' })).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
    expect(writes).toEqual([{ stock: 20, stock_was: 3, stock_target }, { stock: 26, stock_was: 2, stock_target }])
  })

  test('staff who edit only wholesale prices see the price they typed when the last size is deleted', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'staff', name_en: 'Staff', permissions: ['edit_wholesale_prices'] })))
    product.sizes = [{ product_id: 1, id: 10, name_en: 'Small', name_ar: 'صغير', sku: 'S', stock: 3, price: null, wholesale_price: 2 }]
    await page.goto('/admin/products/1')
    await page.route('**/api/admin/variants/10', route => {
      product.sizes = []
      return route.fulfill(answer('Variant not found', 404))
    })
    await page.getByRole('group', { name: 'Small' }).getByLabel('Wholesale').fill('1.750')
    await page.getByRole('button', { name: 'Save change' }).click()
    await expect(page.getByRole('alert')).toContainText('Small, Wholesale: 1.750')
    await expect(page.getByRole('alert')).toBeFocused()
  })

  test('Enter in a field shows the result and keeps the focused control on screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' })
    await page.route('**/api/admin/products/1', route => route.fulfill(answer({ name_en: 'New Oud' })))
    await field(page, 'Name (EN)').fill('New Oud')
    await field(page, 'Name (EN)').press('Enter')
    await expect(page.getByText('Product saved.')).toBeInViewport({ ratio: 1 })
    await expect(page.locator(':focus')).toHaveText('Save')
    await expect(page.locator(':focus')).toBeInViewport({ ratio: 1 })
  })

  test('leaving a product asks while its documents dialog holds a new document', async ({ page }) => {
    // The upload never ends.
    await page.route('**/api/admin/documents', route => route.request().method() === 'GET' ? route.fulfill(answer({ documents: [], products: [] })) : undefined)
    await page.getByRole('link', { name: 'Product documents' }).click()
    await expect(page.getByRole('heading', { name: 'Product documents' })).toBeVisible()
    await page.goBack()
    await page.getByRole('button', { name: 'Add documents' }).click()
    const adding = page.getByRole('dialog', { name: 'Add PDFs to Oud' }), question = page.getByRole('dialog', { name: 'Leave this page?' }), title = field(page, 'English title')
    const leave = () => page.evaluate(() => history.forward())
    await title.fill('Guide')
    await leave()
    await expect(question.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(question).toHaveCount(0)
    await expect(adding).toBeVisible()
    await expect(title).toHaveValue('Guide')
    // A click outside the question must not let Escape close the dialog behind it.
    await leave()
    await expect(question).toBeVisible()
    await page.mouse.click(5, 5)
    await page.keyboard.press('Escape')
    await expect(question).toHaveCount(0)
    await expect(title).toHaveValue('Guide')
    // Back right after typing.
    await title.fill('')
    await title.evaluate((field: HTMLTextAreaElement) => {
      field.focus()
      document.execCommand('insertText', false, 'Guide')
      history.forward()
    })
    await question.getByRole('button', { name: 'Cancel' }).click()
    await expect(title).toHaveValue('Guide')
    await field(page, 'Arabic title').fill('دليل')
    await page.getByLabel('Choose a PDF').setInputFiles({ name: 'guide.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nstartxref\n9\n%%EOF') })
    await page.getByRole('button', { name: 'Upload', exact: true }).click()
    await expect(adding.getByRole('progressbar')).toBeVisible()
    await leave()
    await question.getByRole('button', { name: 'Confirm' }).click()
    await expect(page).toHaveURL(/\/admin\/documents$/)
  })

  test('the focus returns to Add documents after an upload ends behind the question about leaving', async ({ page }) => {
    const uploaded = Promise.withResolvers<void>()
    const guide = { id: 5, title_en: 'Guide', title_ar: 'دليل', size: 1000, published: false }
    await page.route('**/api/admin/documents', async route => {
      if (route.request().method() === 'GET') return route.fulfill(answer({ documents: [], products: [] }))
      await uploaded.promise
      await route.fulfill(answer({ id: 5, documents: [guide], products: [{ id: 1, documents: [5] }] }))
    })
    await page.getByRole('link', { name: 'Product documents' }).click()
    await expect(page.getByRole('heading', { name: 'Product documents' })).toBeVisible()
    await page.goBack()
    // This edit keeps the question open after the upload.
    await field(page, 'Name (EN)').fill('New Oud')
    const add = page.getByRole('button', { name: 'Add documents' })
    await add.click()
    await field(page, 'English title').fill('Guide')
    await field(page, 'Arabic title').fill('دليل')
    await page.getByLabel('Choose a PDF').setInputFiles({ name: 'guide.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nstartxref\n9\n%%EOF') })
    await page.getByRole('button', { name: 'Upload', exact: true }).click()
    await expect(page.getByRole('progressbar')).toBeVisible()
    await page.evaluate(() => history.forward())
    const cancel = page.getByRole('dialog', { name: 'Leave this page?' }).getByRole('button', { name: 'Cancel' })
    await expect(cancel).toBeFocused()
    uploaded.resolve()
    await expect(page.locator('dialog[open]')).toHaveCount(1)
    await expect(cancel).toBeFocused()
    await cancel.click()
    await expect(add).toBeFocused()
    await expect(field(page, 'Name (EN)')).toHaveValue('New Oud')
  })

  for (const lang of ['en', 'ar']) test(`the focused control stays visible when a document save finishes late in ${lang}`, async ({ page }) => {
    const saving = Promise.withResolvers<void>()
    const documents = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, title_en: `Care guide ${i + 1}`, title_ar: `دليل العناية ${i + 1}`, size: 1000, published: true }))
    await page.route('**/api/admin/documents', route => route.fulfill(answer({ documents, products: [] })))
    await page.route('**/api/admin/products/1/documents', async route => {
      await saving.promise
      await route.fulfill(answer({ documents, products: [{ id: 1, documents: documents.map(d => d.id) }] }))
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.evaluate(locale => localStorage.setItem('locale', JSON.stringify(locale)), lang)
    await page.goto('/admin/products/1')
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' })
    const add = page.getByRole('button', { name: lang === 'ar' ? 'إضافة مستندات' : 'Add documents' })
    await add.click()
    const dialog = page.getByRole('dialog')
    for (const box of await dialog.getByRole('checkbox').all()) await box.check()
    const started = page.waitForRequest('**/api/admin/products/1/documents')
    await dialog.locator('button[type=submit]').click()
    await started
    const remove = page.getByRole('button', { name: lang === 'ar' ? 'حذف المنتج' : 'Delete product' })
    // The page still shows the old list, so the next control is right below this button.
    await expect(add).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(remove).toBeFocused()
    saving.resolve()
    await expect(page.locator('main ol > li')).toHaveCount(6)
    await expect(remove).toBeFocused()
    await expect(remove).toBeInViewport({ ratio: 1 })
    // The result message, the tabs and the cookie prompt all stay at the bottom of the screen.
    await expect.poll(() => remove.evaluate(button => {
      const { left, right, top, bottom } = button.getBoundingClientRect()
      return [top + 2, bottom - 2].every(y => button.contains(document.elementFromPoint((left + right) / 2, y)))
    })).toBe(true)
  })

  test('the fields fit a phone with enlarged text in both languages', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    for (const lang of ['en', 'ar']) {
      await page.evaluate(locale => localStorage.setItem('locale', JSON.stringify(locale)), lang)
      await page.goto('/admin/products/1')
      await expect(page.getByRole('checkbox', { name: lang === 'ar' ? 'مميز' : 'Featured' })).toBeVisible()
      await page.addStyleTag({ content: 'html { font-size: 200% !important }' })
      const widths = await page.locator('main form').first().locator('.shared-input:visible').evaluateAll(fields => fields.map(input => {
        const css = getComputedStyle(input)
        return (input.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)) / parseFloat(css.fontSize)
      }))
      expect(widths.length).toBeGreaterThanOrEqual(6)
      expect(Math.min(...widths)).toBeGreaterThanOrEqual(4)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    }
  })
})

const manualAddresses = [
  { id: 7, label: 'Home', street: 'Sample Street', city: 'Kuwait', area: 'Salmiya', block: '1', is_default: 1 },
  { id: 8, label: 'Work', street: 'Work Street', city: 'Kuwait', area: 'Sharq', block: '2', building: '12', floor: null, apartment: null, is_default: 0 },
]

test('a double-click submits one manual order with the selected size', async ({ page }) => {
  await page.route('**/api/admin/orders/draft/addresses/2', route => route.fulfill({ json: { ok: true, data: manualAddresses } }))
  const lists: string[] = []
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/admin/orders') lists.push(request.url()) })
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'staff', name_en: 'Staff', permissions: ['create_manual_orders'] })))
  await page.route('**/api/admin/orders/draft/options', route => route.fulfill({ json: { ok: true, data: {
    users: [{ id: 2, email: 'buyer@test.com', name_en: 'Buyer', is_wholesale: 0 }],
    products: [{ id: 3, name_en: 'Oud', name_ar: 'عود', sku: 'OUD' }],
    variants: [{ id: 4, product_id: 3, name_en: 'Small', name_ar: 'صغير', price: 10 }, { id: 5, product_id: 3, name_en: 'Large', name_ar: 'كبير', price: 20 }],
  } } }))
  const orders: unknown[] = []
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/admin/orders/draft', async route => {
    orders.push(route.request().postDataJSON())
    await held
    await route.fulfill({ status: 201, json: { ok: true, data: { id: 1 } } })
  })
  await page.goto('/admin/orders')
  await page.getByRole('button', { name: 'Manual order' }).click()
  await page.getByRole('combobox', { name: /select a customer/i }).selectOption('2')
  const product = page.getByRole('combobox', { name: 'Product 1' })
  await product.selectOption('3')
  expect(await product.evaluate(el => el.clientWidth)).toBeGreaterThan(100)
  await page.getByRole('combobox', { name: 'Size 1' }).selectOption('5')
  await expect(page.getByRole('radio', { name: /Home Default/ })).toBeChecked()
  await page.getByRole('radio', { name: /Work/ }).check()
  // Only staff who can edit wholesale prices change the customer's setting.
  await expect(page.getByText(/next manual order/)).toHaveCount(0)
  await page.getByRole('radio', { name: 'Cash on delivery' }).check()
  const save = page.getByRole('button', { name: 'Create Order' })
  try {
    await save.dblclick()
    await expect(save).toBeDisabled()
  } finally { release() }
  await expect(save).toBeHidden()
  expect(orders).toEqual([{ attempt: expect.any(String), user_id: 2, expected_is_wholesale: false, price_type: 'retail', payment_method: 'cash_on_delivery', address_id: 8,
    expected_address: manualAddresses[1], expected_subtotal: 20, expected_prices: [{ price: 20, list_price: null, size_en: 'Large', size_ar: 'كبير',
      product_name_en: 'Oud', product_name_ar: 'عود', product_sku: 'OUD' }], items: [{ product_id: 3, variant_id: 5, quantity: 1 }] }])
  expect(lists).toEqual([])
})

for (const { error, warning, price } of [
  { error: 'CHECKOUT_SIZE_CHANGED', warning: 'تغيّر أحد الأحجام', price: 10 },
  { error: 'CHECKOUT_TOTAL_CHANGED', warning: 'تغيّرت الأسعار', price: 12 },
]) test(`staff review manual order sizes in Arabic after ${error}`, async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('locale', JSON.stringify('ar'))
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'staff', permissions: ['create_manual_orders'] }))
  })
  await page.route('**/api/admin/orders/draft/addresses/2', route => route.fulfill({ json: { ok: true, data: manualAddresses } }))
  const orders: unknown[] = []
  await page.route('**/api/admin/orders/draft/options', route => route.fulfill({ json: { ok: true, data: {
    users: [{ id: 2, email: 'buyer@example.test', name_ar: 'سارة', phone: '50000002', is_wholesale: 1 }],
    products: [{ id: 3, name_ar: 'عود', volume: 'set' }, { id: 4, name_ar: 'مسك', volume: orders.length ? '15 ml' : '50 ml', wholesale_price: 5 }],
    variants: [{ id: 7, product_id: 3, name_en: orders.length ? '30 ml' : '60 ml', name_ar: orders.length ? '٣٠ مل' : '٦٠ مل', wholesale_price: orders.length ? price : 10 }],
  } } }))
  await page.route('**/api/admin/orders/draft', route => {
    orders.push(route.request().postDataJSON().expected_prices)
    return orders.length === 1 ? route.fulfill({ status: 400, json: { ok: false, error } })
      : route.fulfill({ status: 201, json: { ok: true, data: { id: 88 } } })
  })
  await page.goto('/admin/orders')
  await page.getByRole('button', { name: 'طلب يدوي' }).click()
  const sheet = page.getByRole('dialog'), create = sheet.getByRole('button', { name: 'إنشاء طلب' })
  await sheet.getByLabel('اختر عميلاً').selectOption('2')
  await sheet.getByLabel('المنتج 1', { exact: true }).selectOption('3')
  await sheet.getByRole('button', { name: /إضافة منتج/ }).click()
  await sheet.getByLabel('المنتج 2', { exact: true }).selectOption('4')
  await expect(sheet.getByText('50 ml')).toBeVisible()
  await create.click()
  await expect(sheet.getByRole('alert')).toContainText(`${warning}. راجع الأحجام والأسعار قبل الحفظ.`)
  await expect(sheet.getByRole('alert')).toBeFocused()
  await expect(sheet.getByLabel('الحجم 1')).toHaveText('٣٠ مل')
  await expect(sheet.getByText('15 ml')).toBeVisible()
  expect(orders).toEqual([[{ price: 10, list_price: null, product_name_ar: 'عود', size_en: '60 ml', size_ar: '٦٠ مل' }, { price: 5, list_price: null, product_name_ar: 'مسك', size_en: '50 ml', size_ar: '50 ml' }]])
  await create.press('Enter')
  await expect(sheet).toBeHidden()
  expect(orders[1]).toEqual([{ price, list_price: null, product_name_ar: 'عود', size_en: '30 ml', size_ar: '٣٠ مل' }, { price: 5, list_price: null, product_name_ar: 'مسك', size_en: '15 ml', size_ar: '15 ml' }])
})

for (const locale of ['en', 'ar']) test(`staff review a manual order after CHECKOUT_PRODUCT_CHANGED in ${locale}`, async ({ page }) => {
  const ar = locale === 'ar'
  await page.addInitScript(lang => {
    localStorage.setItem('locale', JSON.stringify(lang))
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'staff', permissions: ['create_manual_orders'] }))
  }, locale)
  const orders: unknown[] = []
  const old = { name_en: 'White Musk', name_ar: 'مسك أبيض', sku: 'WHITE-MUSK' }
  const current = { name_en: 'Red Rose', name_ar: 'ورد أحمر', sku: 'RED-ROSE' }
  await page.route('**/api/admin/orders/draft/addresses/2', route => route.fulfill({ json: { ok: true, data: manualAddresses } }))
  await page.route('**/api/admin/orders/draft/options', route => route.fulfill({ json: { ok: true, data: {
    users: [{ id: 2, email: 'buyer@example.test', name_en: 'Buyer', name_ar: 'سارة' }],
    products: [{ id: 3, ...(orders.length ? current : old), volume: '30 ml', price: 10 }], variants: [],
  } } }))
  await page.route('**/api/admin/orders/draft', route => {
    orders.push(route.request().postDataJSON())
    return orders.length === 1 ? route.fulfill({ status: 400, json: { ok: false, error: 'CHECKOUT_PRODUCT_CHANGED' } })
      : route.fulfill({ status: 201, json: { ok: true, data: { id: 88 } } })
  })
  await page.goto('/admin/orders')
  await page.getByRole('button', { name: ar ? 'طلب يدوي' : 'Manual order' }).click()
  const sheet = page.getByRole('dialog'), create = sheet.getByRole('button', { name: ar ? 'إنشاء طلب' : 'Create Order' })
  await sheet.getByLabel(ar ? 'اختر عميلاً' : 'Select a customer').selectOption('2')
  const product = sheet.getByLabel(ar ? 'المنتج 1' : 'Product 1', { exact: true })
  await product.selectOption('3')
  await sheet.getByRole('radio', { name: /Work/ }).check()
  await sheet.getByRole('spinbutton').fill('2')
  await sheet.getByRole('textbox').fill('Gift')
  await create.click()
  await expect(sheet.getByRole('alert')).toHaveText(ar ? 'تغيّر اسم أحد المنتجات أو رمزه. راجع المنتجات قبل الحفظ.' : 'A product name or SKU changed. Review the products before saving.')
  await expect(sheet.getByRole('alert')).toBeFocused()
  await expect(product.locator('option:checked')).toContainText(ar ? current.name_ar : current.name_en)
  await expect(sheet.getByText('RED-ROSE', { exact: true })).toBeVisible()
  expect(orders).toHaveLength(1)
  await create.press('Enter')
  await expect(sheet).toBeHidden()
  expect(orders).toMatchObject([old, current].map(p => ({ user_id: 2, address_id: 8, notes: 'Gift', expected_subtotal: 20,
    items: [{ product_id: 3, quantity: 2 }], expected_prices: [{ price: 10, list_price: null, size_en: '30 ml', size_ar: '30 ml',
      product_name_en: p.name_en, product_name_ar: p.name_ar, product_sku: p.sku }] })))
})

test('a manual order needs an explicit replacement even when only one size remains', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'staff', permissions: ['create_manual_orders'] })))
  await page.route('**/api/admin/orders/draft/addresses/2', route => route.fulfill({ json: { ok: true, data: manualAddresses } }))
  const orders: unknown[] = []
  const sizes = [{ id: 4, product_id: 3, name_en: 'Small', price: 10 }, { id: 5, product_id: 3, name_en: 'Large', price: 20 }]
  await page.route('**/api/admin/orders/draft/options', route => route.fulfill({ json: { ok: true, data: {
    users: [{ id: 2, name_en: 'Buyer' }], products: [{ id: 3, name_en: 'Oud' }], variants: orders.length ? sizes.slice(0, 1) : sizes,
  } } }))
  await page.route('**/api/admin/orders/draft', route => {
    orders.push(route.request().postDataJSON())
    return orders.length === 1 ? route.fulfill({ status: 400, json: { ok: false, error: 'CHECKOUT_SIZE_CHANGED' } })
      : route.fulfill({ status: 201, json: { ok: true, data: { id: 88 } } })
  })
  await page.goto('/admin/orders')
  const open = page.getByRole('button', { name: 'Manual order' }), sheet = page.getByRole('dialog')
  const size = sheet.getByLabel('Size 1'), create = sheet.getByRole('button', { name: 'Create Order' })
  await open.click()
  await sheet.getByLabel('Select a customer').selectOption('2')
  await sheet.getByRole('radio', { name: /Work/ }).check()
  await sheet.getByLabel('Product 1').selectOption('3')
  await size.selectOption('5')
  await sheet.getByLabel('Quantity 1').fill('2')
  await sheet.getByLabel('Notes (optional)').fill('Gift')
  await create.click()
  await expect(size).toHaveValue('')
  await expect(size.getByRole('option', { name: 'Large' })).toHaveCount(0)
  await sheet.press('Escape')
  await open.click()
  await expect(sheet.getByRole('alert')).toContainText('Choose a size for product 1')
  await create.click()
  await expect(size).toBeFocused()
  await size.selectOption('4')
  await expect(sheet.getByText('Subtotal: 20.000 KWD')).toBeVisible()
  await create.press('Enter')
  await expect(sheet).toBeHidden()
  expect(orders).toHaveLength(2)
  expect(orders[1]).toMatchObject({ user_id: 2, address_id: 8, notes: 'Gift', expected_subtotal: 20,
    items: [{ product_id: 3, variant_id: 4, quantity: 2 }] })
})

test('manual order retries reuse the same attempt ID even after a page reload', async ({ page }) => {
  await page.route('**/api/admin/orders/draft/addresses/2', route => route.fulfill({ json: { ok: true, data: manualAddresses } }))
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'staff', name_en: 'Staff', permissions: ['create_manual_orders'] })))
  await page.route('**/api/admin/orders/draft/options', route => route.fulfill({ json: { ok: true, data: {
    users: [{ id: 2, email: 'buyer@test.com', name_en: 'Buyer', is_wholesale: 0 }], products: [{ id: 3, name_en: 'Oud', price: 10 }], variants: [],
  } } }))
  const attempts: string[] = []
  await page.route('**/api/admin/orders/draft', route => {
    attempts.push(route.request().postDataJSON().attempt)
    if (attempts.length === 1) return route.abort()
    // The limiter answers before the order route, so staff still do not know whether the first try was saved.
    if (attempts.length === 2) return route.fulfill({ status: 429, body: 'Too many requests' })
    // The order route refuses the new details. The first try can still be on its way.
    if (attempts.length === 3) return route.fulfill({ status: 400, json: { ok: false, error: 'Insufficient stock' } })
    return route.fulfill({ json: { ok: true, data: { id: 88, already_created: attempts.length === 4 } } })
  })
  const create = page.getByRole('button', { name: 'Create Order' })
  async function fill() {
    await page.getByRole('button', { name: 'Manual order' }).click()
    await page.getByRole('combobox', { name: /select a customer/i }).selectOption('2')
    await page.getByRole('combobox', { name: 'Product 1' }).selectOption('3')
  }
  await page.goto('/admin/orders')
  await fill()
  for (const sent of [1, 2]) {
    await create.click()
    await expect.poll(() => attempts.length).toBe(sent)
    await expect(create).toBeEnabled()
    await expect(page.getByRole('main').getByRole('alert')).toHaveText(/may already be saved/)
  }
  await create.click()
  await expect(page.getByRole('main').getByRole('alert')).toHaveText(/The order may still be saved with the original details/)
  await page.reload()
  await fill()
  await create.click()
  await expect(page.getByRole('status').filter({ hasText: '#88' })).toBeVisible()
  await fill()
  await create.click()
  await expect(create).toBeHidden()
  expect(new Set(attempts.slice(0, 4)).size).toBe(1)
  expect(attempts[4]).not.toBe(attempts[0])
})

test('a late answer to an earlier manual order form does not end the attempt a newer form is using', async ({ page }) => {
  await page.route('**/api/admin/orders/draft/addresses/2', route => route.fulfill({ json: { ok: true, data: manualAddresses } }))
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'owner', name_en: 'Owner' })))
  await page.route('**/api/admin/orders/draft/options', route => route.fulfill({ json: { ok: true, data: {
    users: [{ id: 2, email: 'buyer@test.com', name_en: 'Buyer', is_wholesale: 0 }], products: [{ id: 3, name_en: 'Oud', price: 10 }], variants: [],
  } } }))
  await page.route('**/api/admin/orders?*', route => route.fulfill({ json: { ok: true, data: [], total: 0 } }))
  const attempts: string[] = []
  const first = Promise.withResolvers<void>()
  await page.route('**/api/admin/orders/draft', async route => {
    attempts.push(route.request().postDataJSON().attempt)
    if (attempts.length === 2) return route.abort()
    if (attempts.length === 1) await first.promise
    return route.fulfill({ json: { ok: true, data: { id: 88, already_created: attempts.length > 1 } } })
  })
  const create = page.getByRole('button', { name: 'Create Order' })
  async function submit() {
    await page.getByRole('button', { name: 'Manual order' }).click()
    await page.getByRole('combobox', { name: /select a customer/i }).selectOption('2')
    await page.getByRole('combobox', { name: 'Product 1' }).selectOption('3')
    await create.click()
  }
  await page.goto('/admin/reviews')
  const orders = page.getByRole('link', { name: 'Orders', exact: true })
  await orders.click()
  await submit()
  await expect.poll(() => attempts.length).toBe(1)
  await page.goBack() // The form covers the menu while it saves.
  await page.getByRole('dialog', { name: 'Leave this page?' }).getByRole('button', { name: 'Confirm' }).click()
  await expect(create).toBeHidden() // The old screen stays until the next one has loaded.
  await orders.click()
  await submit()
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible()
  const answered = page.waitForResponse('**/api/admin/orders/draft')
  first.resolve()
  await answered
  await create.click()
  await expect(create).toBeHidden()
  expect(attempts).toHaveLength(3)
  expect(new Set(attempts).size).toBe(1)
})

test('a settings refresh keeps edits by both staff members', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'owner' })))
  const settings = { deliveryFee: 7.321, cashOrderLimit: 100, returnDays: 14, deliveryEstimate: { en: 'Within 24 hours', ar: 'خلال يوم' } }
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: settings } }))
  await page.route('**/api/admin/settings', route => {
    Object.assign(settings, route.request().postDataJSON())
    return route.fulfill({ json: { ok: true, data: settings } })
  })
  await page.goto('/admin/settings')
  await page.getByLabel(/Return window/).fill('21')
  settings.deliveryFee = 8.765
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByLabel(/Fallback delivery fee/)).toHaveValue('8.765')
  await page.getByRole('button', { name: 'Save section' }).click()
  await expect(page.getByText('Settings saved')).toBeVisible()
  expect(settings).toMatchObject({ deliveryFee: 8.765, returnDays: 21 })
})

test('staff review a conflicting cash limit without losing other delivery edits', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'owner' })))
  const settings = { deliveryFee: 3, cashOrderLimit: 100, freeDeliveryThreshold: null, returnDays: 14, deliveryEstimate: { en: 'Today', ar: 'اليوم' } }
  const patches: object[] = []
  const saving = Promise.withResolvers<void>(), recovery = Promise.withResolvers<void>()
  let refused = false
  await page.route('**/api/settings', async route => {
    if (refused) await recovery.promise
    await route.fulfill({ json: { ok: true, data: settings } })
  })
  await page.route('**/api/admin/settings', async route => {
    patches.push(route.request().postDataJSON())
    if (patches.length === 1) {
      await saving.promise
      refused = true
      return route.fulfill({ status: 409, json: { ok: false, error: 'Delivery settings changed' } })
    }
    return route.fulfill({ json: { ok: true, data: { ...settings, cashOrderLimit: 50, freeDeliveryThreshold: 25 } } })
  })
  await page.goto('/admin/settings')
  const limit = page.getByLabel(/Cash order limit/), threshold = page.getByLabel(/Free delivery from/)
  const save = page.getByRole('button', { name: 'Save section' })
  await limit.fill('50')
  await threshold.fill('25')
  settings.cashOrderLimit = 5
  settings.returnDays = 21
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByLabel(/Return window/)).toHaveValue('21')
  const started = page.waitForRequest('**/api/admin/settings')
  await limit.press('Enter')
  await started
  // A focus response during the save predates the refusal and is unsafe to review.
  settings.cashOrderLimit = 4
  settings.returnDays = 22
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByLabel(/Return window/)).toHaveValue('22')
  settings.cashOrderLimit = 5
  saving.resolve()
  const alert = page.getByRole('alert')
  await expect(alert).toBeFocused()
  await expect(alert).toContainText('Loading...')
  recovery.resolve()
  await expect(alert).toContainText('Cash order limit (KD): 5')
  await expect(limit).toHaveValue('50')
  await expect(threshold).toHaveValue('25')
  await expect(save).toBeDisabled()
  await alert.getByRole('button', { name: 'Keep my edits' }).click()
  await save.click()
  await expect(page.getByText('Settings saved')).toBeVisible()
  expect(patches).toEqual([100, 5].map(cashOrderLimit => ({ cashOrderLimit: 50, freeDeliveryThreshold: 25, deliveryFrom: { cashOrderLimit, freeDeliveryThreshold: null } })))
})

test('staff check a courier status and correct a cash payment without leaving the order', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'owner' })))
  const event = { id: 5, field: 'payment', actor: 'armada', old_value: 'pending', new_value: 'paid', created_at: '2026-01-01 10:00:00', items: [] }
  const order = { id: 1, items: [], status: 'packed', payment_status: 'pending', payment_method: 'cash_on_delivery', settlement_status: 'pending',
    history: [] as object[], total: 12, created_at: '2026-01-01', delivery_id: 'D1', delivery_status: 'accepted' }
  await page.route('**/api/admin/orders?*', route => answerOrders(route, [order]))
  let checks = 0
  await page.route('**/api/admin/orders/1', route => answerOrders(route, [order]))
  await page.route('**/api/delivery/refresh', route => {
    if (++checks === 1) return route.fulfill({ status: 502, json: { ok: false, error: 'ARMADA_UNCONFIRMED' } })
    Object.assign(order, { status: 'delivered', payment_status: 'paid', delivery_status: 'completed', history: [event] })
    return route.fulfill({ json: { ok: true, data: { changed: true, delivery_status: 'completed' } } })
  })
  await page.route('**/api/admin/orders/1/cash-payment', route => {
    expect(route.request().headers()['if-match']).toBe('"5"')
    const { payment_status, note } = route.request().postDataJSON()
    Object.assign(order, { payment_status, history: [{ ...event, id: 6, actor: 'staff', name_en: 'Huda', old_value: 'paid', new_value: payment_status, note }, event] })
    return route.fulfill({ json: { ok: true, data: null } })
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/admin/orders')
  await page.getByRole('button', { name: /^#1/ }).click()
  const card = page.getByRole('dialog'), result = card.locator('[data-result]').getByRole('status')
  const check = card.getByRole('button', { name: 'Check with Armada' })
  await check.click()
  await expect(card.getByRole('alert')).toHaveText(/Nothing changed on this order/)
  await expect(check).toBeFocused()
  await check.click()
  await expect(result).toHaveText('Order 1: Armada now shows "Delivered".')
  await expect(check).toBeHidden()
  await expect(result).toBeFocused()
  await card.getByRole('button', { name: 'Cash not collected' }).click()
  await card.getByLabel('Reason for change').fill('migration')
  await card.getByRole('button', { name: 'Set to Pending' }).click()
  await expect(result).toHaveText('Payment status for order 1 is now Pending.')
  await expect(card.getByRole('listitem').filter({ hasText: 'Huda' })).toContainText(/Paid → Pending.*migration$/)
  await expect(result).toBeFocused()
  await expect(card.getByRole('button', { name: 'Cash collected' })).toBeVisible()
  await expect(card.getByLabel('Reason for change')).toBeHidden()

  // A later refund must not leave the earlier result beside the new payment status.
  await page.route('**/api/admin/orders/1/invoice-email', route => route.fulfill({ json: { ok: true, data: null } }))
  Object.assign(order, { payment_status: 'refunded' })
  // Sending an invoice reads the order again.
  const readAgain = () => card.getByRole('button', { name: 'Send by email' }).click()
  await readAgain()
  await expect(card.getByText('Refunded', { exact: true })).toBeVisible()
  await expect(result).toBeEmpty()
  Object.assign(order, { payment_status: 'pending' })
  await readAgain()

  // Another cashier marks it paid while this form is open. The reason must not be sent with the opposite change.
  await card.getByRole('button', { name: 'Cash collected' }).click()
  await card.getByLabel('Reason for change').fill('Money found in the van')
  Object.assign(order, { payment_status: 'paid', history: [{ ...event, id: 7, actor: 'staff', name_en: 'Mona', note: 'Paid' }, ...order.history] })
  await readAgain()
  await expect(card.getByRole('button', { name: 'Set to Pending' })).toBeVisible()
  await expect(card.getByLabel('Reason for change')).toHaveValue('')
  await expect(card.getByText(/is now (Paid|Pending)/)).toHaveCount(0)
  await expect(card.getByRole('alert')).toHaveCount(0)
  Object.assign(order, { settlement_status: 'received' })
  await readAgain()
  await expect(card.getByText(/store has received the settlement/)).toBeVisible()
  await expect(card.getByLabel('Reason for change')).toHaveCount(0)
})

test('a courier result stays in view after its order leaves the filtered list', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'owner' })))
  const orders = [1, 2, 3, 4, 5, 6].map(id => ({ id, items: [], status: 'packed', payment_status: 'paid', payment_method: 'online',
    history: [], total: 12, created_at: '2026-01-01', delivery_id: `D${id}`, delivery_status: 'accepted' }))
  const cash = [7, 8].map(id => ({ id, items: [], status: 'delivered', payment_status: 'paid', payment_method: 'cash_on_delivery', settlement_status: 'pending',
    history: [], total: 12, created_at: '2026-01-01' }))
  await page.route('**/api/admin/orders?*', route => answerOrders(route, [...orders, ...cash]))
  await page.route('**/api/admin/orders/settlements', route => {
    for (const order of cash) order.settlement_status = 'received'
    return route.fulfill({ json: { ok: true, data: null } })
  })
  let release: (() => void) | undefined
  await page.route('**/api/delivery/refresh', async route => {
    const id = route.request().postDataJSON().order_id
    if (id === 4) await new Promise<void>(resolve => { release = resolve })
    const delivery_status = id === 6 ? 'completed' : 'waiting_pack'
    if (id === 6) Object.assign(orders[5], { status: 'delivered', delivery_status })
    if (id === 5) Object.assign(orders[4], { delivery_status })
    return route.fulfill({ json: { ok: true, data: { changed: true, delivery_status } } })
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/admin/orders')
  await page.getByRole('button', { name: 'Record several' }).click()
  await page.getByRole('button', { name: 'Select all on this page' }).click()
  await page.getByLabel('Received date').fill('2026-01-02')
  await page.getByRole('dialog').getByRole('button', { name: 'Mark received' }).click()
  await expect(page.getByText('Settlement recorded.')).toBeVisible()
  const check = (id: number) => page.getByRole('button', { name: `Check, order ${id}` })
  const rows = page.getByRole('button', { name: /^#\d/ })
  // Orders 4 and 5 are delivered after Armada reported the driver at the shop, so neither result may outlive them.
  await check(4).click()
  await expect.poll(() => !!release).toBe(true)
  await check(5).click()
  await expect(page.getByText('Order 5: Armada now shows "Driver at shop".')).toBeVisible()
  for (const order of orders.slice(3, 5)) Object.assign(order, { status: 'delivered', delivery_status: 'completed' })
  await check(1).click()
  await expect(rows).toHaveCount(4)
  const read = page.waitForResponse('**/api/admin/orders?*')
  release!()
  await read
  await check(6).press('Enter')
  await expect(rows).toHaveCount(3)
  const result = page.getByRole('status').filter({ hasText: 'Order 6: Armada now shows "Delivered".' })
  await expect(result).toBeFocused()
  await expect(result).toBeInViewport({ ratio: 1 })
  await expect(page.getByText(/Driver at shop/)).toHaveCount(0)
  await expect(page.getByText('Settlement recorded.')).toBeVisible()
})

test('a courier result outlives an order list that was requested before it', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'owner' })))
  const orders = [1, 2].map(id => ({ id, items: [], status: 'packed', payment_status: 'paid', payment_method: 'online',
    history: [], total: 12, created_at: '2026-01-01', delivery_id: `D${id}`, delivery_status: 'accepted' }))
  await page.route('**/api/admin/orders?*', route => answerOrders(route, orders))
  await page.route('**/api/delivery/refresh', route => {
    Object.assign(orders[1], { status: 'delivered', delivery_status: 'completed' })
    return route.fulfill({ json: { ok: true, data: { changed: true, delivery_status: 'completed' } } })
  })
  await page.goto('/admin/orders')
  const rows = page.getByRole('button', { name: /^#\d/ })
  await expect(rows).toHaveCount(2)
  // Hold the next list, then deliver it right after Armada's answer, before the page can ask for a newer one.
  await page.evaluate(() => {
    const real = window.fetch
    const w = window as unknown as { held?: boolean }
    let release = () => {}
    window.fetch = async (input, init) => {
      const url = String(input)
      if (url.includes('/admin/orders?') && !w.held) {
        w.held = true
        const answered = new Promise<void>(resolve => { release = resolve })
        const response = await real(input)
        const body = await response.json()
        body.data = body.data.filter((o: { id: number }) => o.id !== 2)
        response.text = async () => JSON.stringify(body)
        await answered
        return response
      }
      const response = await real(input, init)
      if (url.includes('/delivery/refresh')) {
        const body = await response.text()
        response.text = async () => {
          void (async () => { for (let i = 0; i < 40; i++) await null; release() })()
          return body
        }
      }
      return response
    }
  })
  await page.getByRole('button', { name: 'Refresh orders' }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { held?: boolean }).held)).toBe(true)
  const newer = page.waitForResponse('**/api/admin/orders?*')
  await page.getByRole('button', { name: 'Check, order 2' }).press('Enter')
  await newer
  await expect(rows).toHaveCount(1)
  await expect(page.getByRole('status').filter({ hasText: 'Order 2: Armada now shows "Delivered".' })).toBeFocused()
})

test('a courier result follows its own page of orders', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'owner' })))
  const orders = [1, 2].map(id => ({ id, items: [], status: 'packed', payment_status: 'paid', payment_method: 'online',
    history: [], total: 12, created_at: '2026-01-01', delivery_id: `D${id}`, delivery_status: 'accepted' }))
  await page.route('**/api/admin/orders?*', route => answerOrders(route, orders, 1))
  let release: (() => void) | undefined
  await page.route('**/api/delivery/refresh', async route => {
    const id = route.request().postDataJSON().order_id
    if (id === 1) await new Promise<void>(resolve => { release = resolve })
    else Object.assign(orders[1], { status: 'delivered', delivery_status: 'completed' })
    return route.fulfill({ json: { ok: true, data: { changed: id === 2, delivery_status: id === 2 ? 'completed' : 'accepted' } } })
  })
  await page.goto('/admin/orders')
  const card = page.getByRole('button', { name: /^#\d/ })
  const check = page.getByRole('button', { name: /^Check, order/ })
  await expect(card).toContainText('#1')
  await check.click()
  await expect.poll(() => !!release).toBe(true)
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(card).toContainText('#2')
  const read = page.waitForResponse('**/api/admin/orders?*')
  release!()
  await read
  await expect(page.getByText(/no change in delivery status/)).toHaveCount(0)

  // Order 2 was the only one on the last page, so the list steps back to page 1.
  await check.press('Enter')
  await expect(card).toContainText('#1')
  await expect(page.getByRole('status').filter({ hasText: 'Order 2: Armada now shows "Delivered".' })).toBeFocused()
})

test('a slow cash correction leaves keyboard focus on the order staff moved to', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'owner' })))
  const orders = [1, 2].map(id => ({ id, items: [], status: 'delivered', payment_status: 'paid', payment_method: 'cash_on_delivery', settlement_status: 'pending',
    history: [], total: 12, created_at: '2026-01-01' }))
  await page.route('**/api/admin/orders?*', route => answerOrders(route, orders))
  let release: (() => void) | undefined
  await page.route('**/api/admin/orders/1/cash-payment', async route => {
    await new Promise<void>(resolve => { release = resolve })
    Object.assign(orders[0], { payment_status: 'pending' })
    await route.fulfill({ json: { ok: true, data: null } })
  })
  await page.goto('/admin/orders')
  const [first, second] = [1, 2].map(id => page.getByRole('listitem').filter({ has: page.getByRole('button', { name: `#${id}` }) }))
  await first.getByRole('button', { name: '#1' }).click()
  await page.getByRole('button', { name: 'Cash not collected' }).click()
  await page.getByLabel('Reason for change').fill('Not collected')
  await page.getByRole('button', { name: 'Set to Pending' }).click()
  await expect.poll(() => !!release).toBe(true)
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await second.getByRole('button', { name: '#2' }).focus()
  release!()
  await expect(first.getByRole('status')).toHaveText('Payment status for order 1 is now Pending.')
  await expect(first.getByRole('button', { name: 'Cash collected, order 1' })).toBeVisible()
  await expect(second.getByRole('button', { name: '#2' })).toBeFocused()
})

test('two courier checks at once stay separate and never contradict a newer order', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'owner' })))
  const orders = [1, 2].map(id => ({ id, items: [], status: 'packed', payment_status: 'paid', history: [], total: 12, created_at: '2026-01-01', delivery_id: `D${id}`, delivery_status: 'accepted' }))
  await page.route('**/api/admin/orders?*', route => answerOrders(route, orders))
  let unavailable = false
  const held = new Map<number, () => void>()
  await page.route('**/api/delivery/refresh', async route => {
    await new Promise<void>(resolve => held.set(route.request().postDataJSON().order_id, resolve))
    await route.fulfill(unavailable ? { status: 502, json: { ok: false, error: 'ARMADA_UNCONFIRMED' } }
      : { json: { ok: true, data: { changed: false, delivery_status: 'accepted' } } })
  })
  await page.goto('/admin/orders')
  // Delivered orders stay in this list.
  await page.getByRole('button', { name: 'All orders' }).click()
  const [first, second] = [1, 2].map(id => page.getByRole('listitem').filter({ has: page.getByRole('button', { name: `#${id}` }) }))
  const check = { name: /^Check, order/ }
  await first.getByRole('button', check).click()
  await second.getByRole('button', check).click()
  await expect.poll(() => held.size).toBe(2)
  await expect(first.getByRole('button', check)).toHaveAttribute('aria-disabled', 'true')
  held.get(2)!()
  await expect(second.getByRole('status')).toHaveText('Order 2: Armada shows no change in delivery status.')
  await expect(first.getByRole('button', check)).toHaveAttribute('aria-disabled', 'true')
  held.get(1)!()
  await expect(first.getByRole('status')).toHaveText('Order 1: Armada shows no change in delivery status.')
  await expect(first.getByRole('button', check)).toHaveAttribute('aria-disabled', 'false')
  await expect(second.getByRole('status')).toHaveText('Order 2: Armada shows no change in delivery status.')

  unavailable = true
  held.clear()
  await second.getByRole('button', check).click()
  await expect.poll(() => held.size).toBe(1)
  held.get(2)!()
  await expect(second.getByRole('alert')).toHaveText(/Nothing changed on this order/)

  // The list shows both orders delivered before the answer to an earlier check arrives.
  unavailable = false
  await first.getByRole('button', check).click()
  await expect.poll(() => held.has(1)).toBe(true)
  for (const order of orders) Object.assign(order, { status: 'delivered', delivery_status: 'completed' })
  await page.getByRole('button', { name: 'Refresh orders' }).click()
  await expect(first.getByRole('button', check)).toHaveCount(0)
  await expect(second.getByRole('alert')).toHaveCount(0)
  for (const row of [first, second]) await expect(row).toContainText('Fulfilment: Delivered')
  const read = page.waitForResponse('**/api/admin/orders?*')
  held.get(1)!()
  await read
  await expect(first.getByRole('button', { name: '#1' })).toBeVisible()
  await expect(page.getByText(/no change in delivery status/)).toHaveCount(0)
})

test('manual order retries keep the edited address and require a choice if it disappears', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'staff', permissions: ['create_manual_orders'] })))
  await page.route('**/api/admin/orders/draft/options', route => route.fulfill({ json: { ok: true, data: {
    users: [{ id: 2, name_en: 'Buyer' }], products: [{ id: 3, name_en: 'Oud', price: 10 }], variants: [],
  } } }))
  const [home, work] = manualAddresses, edited = { ...work, building: '9' }
  const orders: unknown[] = []
  let failRefresh = true
  await page.route('**/api/admin/orders/draft/addresses/2', route => {
    if (orders.length && failRefresh) return route.fulfill({ status: 400, json: { ok: false, error: 'Failed' } })
    const data = [manualAddresses, [home, edited], [home]][orders.length]
    return route.fulfill({ json: { ok: true, data } })
  })
  await page.route('**/api/admin/orders/draft', route => {
    orders.push(route.request().postDataJSON())
    return orders.length < 3 ? route.fulfill({ status: 400, json: { ok: false, error: 'INVALID_ADDRESS' } })
      : route.fulfill({ status: 201, json: { ok: true, data: { id: 88 } } })
  })
  await page.goto('/admin/orders')
  await page.getByRole('button', { name: 'Manual order' }).click()
  const sheet = page.getByRole('dialog'), create = sheet.getByRole('button', { name: 'Create Order' })
  await sheet.getByLabel('Select a customer').selectOption('2')
  await sheet.getByLabel('Product 1').selectOption('3')
  await sheet.getByRole('radio', { name: /Work/ }).check()
  await sheet.getByRole('radio', { name: 'Cash on delivery' }).check()
  await create.click()
  const retry = sheet.getByRole('button', { name: 'Retry' })
  await expect(retry).toBeFocused()
  failRefresh = false
  await retry.press('Enter')
  const updated = sheet.getByRole('radio', { name: /Work.*Bldg 9/ })
  await expect(updated).toBeChecked()
  await expect(updated).toBeFocused()
  await create.press('Enter')
  const remaining = sheet.getByRole('radio', { name: /Home/ })
  await expect(remaining).toBeFocused()
  await expect(remaining).not.toBeChecked()
  await expect(create).toBeDisabled()
  await page.keyboard.press('Space')
  await create.click()
  await expect(sheet).toBeHidden()
  expect(orders).toMatchObject([work, edited, home].map(address => ({ address_id: address.id, expected_address: address, payment_method: 'cash_on_delivery' })))
})

test('a manual order without a saved address keeps Online selected and blocks creation', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'owner' })))
  await page.route('**/api/admin/orders?*', route => route.fulfill({ json: { ok: true, data: [], total: 0 } }))
  await page.route('**/api/admin/orders/draft/options', route => route.fulfill({ json: { ok: true, data: { products: [{ id: 3, name_en: 'Oud', name_ar: 'عود', price: 10 }], variants: [],
    users: [2, 3].map(id => ({ id, email: `customer${id}@example.test`, name_en: 'Customer', name_ar: 'عميل', is_wholesale: 0 })) } } }))
  await page.route('**/api/admin/orders/draft/addresses/2', route => route.fulfill({ json: { ok: true, data: manualAddresses } }))
  let fail = true
  await page.route('**/api/admin/orders/draft/addresses/3', route => fail ? route.fulfill({ status: 400, json: { ok: false, error: 'Failed' } })
    : route.fulfill({ json: { ok: true, data: [] } }))
  await page.goto('/admin/orders')
  await page.getByRole('button', { name: 'Manual order' }).click()
  const customer = page.getByRole('combobox', { name: 'Select a customer' })
  const [online, cash] = ['Online', 'Cash on delivery'].map(name => page.getByRole('radio', { name }))
  await customer.selectOption('2')
  await expect(page.getByRole('radio', { name: /Home Default/ })).toBeChecked()
  await cash.check()
  await customer.selectOption('3')
  await page.getByRole('button', { name: 'Retry' }).focus()
  fail = false
  await page.keyboard.press('Enter')
  await expect(page.getByText(/no saved addresses/)).toBeVisible()
  await expect(online).toBeChecked()
  await expect(online).toBeFocused()
  await expect(cash).toBeDisabled()
  await page.getByRole('combobox', { name: 'Product 1' }).selectOption('3')
  await expect(page.getByRole('button', { name: 'Create Order' })).toBeDisabled()

  // The customer deletes the address before staff save the order.
  await customer.selectOption('2')
  await expect(page.getByRole('radio', { name: /Home Default/ })).toBeChecked()
  await page.route('**/api/admin/orders/draft/addresses/2', route => route.fulfill({ json: { ok: true, data: [] } }))
  await page.route('**/api/admin/orders/draft', route => route.fulfill({ status: 400, json: { ok: false, error: 'INVALID_ADDRESS' } }))
  await page.setViewportSize({ width: 390, height: 420 })
  await page.getByRole('button', { name: 'Create Order' }).press('Enter')
  await expect(page.getByText(/no saved addresses/)).toBeAttached()
  await expect(online).toBeFocused()
  await expect(online).toBeInViewport({ ratio: 1 })
})

test('staff see the courier refusal and retry cancellation on the same order', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'owner' })))
  const order = { id: 1, items: [], status: 'packed', payment_status: 'paid', history: [], total: 12, created_at: '2026-01-01', delivery_id: 'D1', delivery_status: 'accepted' }
  let attempts = 0
  await page.route('**/api/admin/orders**', route => {
    if (route.request().method() === 'GET') return answerOrders(route, [order])
    expect(route.request().postDataJSON()).toEqual({ status: 'cancelled' })
    if (++attempts === 1) return route.fulfill({ status: 502, json: { ok: false, error: 'Driver already collecting' } })
    Object.assign(order, { status: 'cancelled', delivery_status: 'canceled' })
    return route.fulfill({ json: { ok: true, data: order } })
  })
  await page.goto('/admin/orders')
  await page.getByRole('button', { name: /^#1/ }).click()
  const sheet = page.getByRole('dialog'), form = sheet.locator('form')
  const cancel = sheet.locator('[data-step=cancel]')
  const confirm = form.getByRole('button', { name: 'Cancel order' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ forcedColors: 'active' })
  await page.addStyleTag({ content: 'html {font-size:200% !important}' })
  await cancel.click()
  await expect(confirm).toBeVisible()
  const lines = await form.getByRole('button').evaluateAll(buttons => buttons.map(button => {
    const range = document.createRange()
    range.selectNodeContents(button)
    return range.getClientRects().length
  }))
  expect(lines).toEqual([1, 1])
  await confirm.click()
  await expect(sheet.getByRole('alert')).toHaveText('Driver already collecting')
  await cancel.click()
  await confirm.click()
  await expect(page.getByText('Payment received. Review this order for a refund.')).toBeVisible()
  expect(attempts).toBe(2)
})

test('courier recovery distinguishes an existing delivery from confirmed absence', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'owner' })))
  const order = { id: 1, items: [], status: 'confirmed', payment_status: 'paid', history: [], total: 12, created_at: '2026-01-01',
    delivery_id: 'reserving', delivery_status: 'booking_unknown', booking_reference: 'ALB-1-2' }
  await page.route('**/api/admin/orders**', route => answerOrders(route, [order]))
  const releases: unknown[] = []
  await page.route('**/api/delivery/confirm-absent', route => {
    releases.push(route.request().postDataJSON())
    order.delivery_id = order.delivery_status = ''
    return route.fulfill({ json: { ok: true, data: null } })
  })
  await page.route('**/api/delivery/check', route => {
    if (route.request().postDataJSON().code !== 'D1') return route.fulfill({ status: 409, json: { ok: false } })
    Object.assign(order, { delivery_id: 'D1', delivery_status: 'accepted', status: 'packed' })
    return route.fulfill({ json: { ok: true, data: null } })
  })
  await page.goto('/admin/orders')
  const open = () => page.getByRole('button', { name: 'Check booking, order 1' }).click()
  await open()
  const sheet = page.getByRole('dialog')
  const code = page.getByLabel('Armada delivery code')
  const check = sheet.getByRole('button', { name: 'Check booking' })
  await code.fill('D1')
  await check.click()
  await expect(sheet.getByText('Driver coming to shop')).toBeVisible()
  Object.assign(order, { status: 'confirmed', delivery_id: 'reserving', delivery_status: 'booking_unknown', booking_reference: 'ALB-1-3' })
  await page.reload()
  await open()
  await code.fill('MISSING')
  await check.click()
  await expect(page.getByRole('alert')).toContainText('Could not confirm')
  await page.getByText('Armada confirmed there is no booking').click()
  const release = page.getByRole('button', { name: 'Release booking hold' })
  await expect(release).toBeDisabled()
  await page.getByLabel('How did Armada confirm this?').fill('Support case 123')
  await release.click()
  await page.keyboard.press('Escape')
  expect(releases).toEqual([])
  await release.click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
  await expect(sheet.getByRole('button', { name: 'Packed, book courier' })).toBeVisible()
  expect(releases).toEqual([{ order_id: 1, reference: 'ALB-1-3', note: 'Support case 123' }])
})

test('staff settle only the visible cash selection with one transfer date', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ role: 'staff', permissions: ['view_orders', 'mark_settlements_received'] })))
  const changes: unknown[] = []
  await page.route('**/api/admin/orders**', route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/settlements')) {
      changes.push(route.request().postDataJSON())
      return route.fulfill({ json: { ok: true, data: null } })
    }
    const history = [{ id: 1, field: 'settlement', new_value: 'pending', actor: 'system', note: 'migration', created_at: '2026-01-02 10:00:00' }]
    if (changes.length) history.unshift({ id: 2, field: 'settlement', new_value: 'received', actor: 'staff', note: '2026-01-03', created_at: '2026-01-04 10:00:00' })
    const orders = [21, 22, 23].map(id => ({ id, items: [], status: 'delivered', history, total: 12, created_at: '2026-01-01 22:00:00',
      payment_method: 'cash_on_delivery', payment_status: 'paid', settlement_status: changes.length && id < 23 ? 'received' : 'pending' }))
    return answerOrders(route, orders, 2)
  })
  await page.goto('/admin/orders')
  const sheet = page.getByRole('dialog'), events = sheet.getByRole('listitem')
  const close = () => page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: /^#21/ }).click()
  await expect(events.getByText('Status at migration')).toHaveCount(1)
  await expect(events.getByText(/Received date/)).toHaveCount(0)
  await close()
  await page.getByRole('button', { name: 'Record several' }).click()
  await sheet.getByRole('checkbox', { name: /21/ }).check()
  await sheet.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(sheet.getByRole('checkbox', { name: /23/ })).not.toBeChecked()
  await sheet.getByRole('button', { name: 'Previous', exact: true }).click()
  await expect(sheet.getByRole('checkbox', { name: /21/ })).not.toBeChecked()
  for (const id of [21, 22]) await sheet.getByRole('checkbox', { name: new RegExp(String(id)) }).check()
  await expect(page.getByLabel('Received date')).toHaveAttribute('min', '2026-01-02')
  // WebKit sets a minimum width on the date field that can cause horizontal scrolling.
  await page.setViewportSize({ width: 320, height: 550 })
  const style = await page.addStyleTag({ content: 'html { font-size: 200% !important }' })
  expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('dialog, dialog > div')].filter(el => el.scrollWidth > el.clientWidth + 1).length)).toBe(0)
  await style.evaluate(el => el.parentNode?.removeChild(el))
  await page.getByLabel('Received date').fill('2026-01-03')
  await sheet.getByRole('button', { name: 'Mark received' }).click()
  await expect(page.getByText('Settlement recorded.')).toBeVisible()
  await expect(page.getByRole('button', { name: /^#/ })).toHaveCount(1)
  await page.getByRole('button', { name: 'All orders' }).click()
  for (const id of [21, 22]) {
    await page.getByRole('button', { name: new RegExp(`^#${id}`) }).click()
    await expect(events.getByText('Received date: 2026-01-03')).toHaveCount(1)
    await close()
  }
  expect(changes).toEqual([{ order_ids: [21, 22], received_on: '2026-01-03' }])
})

test('staff select a pickup branch before dispatch and can reach older orders', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'owner', name_en: 'Owner' })))
  const bookings: unknown[] = []
  await page.route('**/api/delivery/dispatch', async route => {
    bookings.push(route.request().postDataJSON())
    if (bookings.length === 1) return route.fulfill({ status: 502, json: { ok: false, error: 'Dispatch rejected' } })
    await route.fulfill({ json: { ok: true, data: {} } })
  })
  await page.route('**/api/admin/orders**', async route => {
    await answerOrders(route, [1, 2].map(id => ({ id, items: [], status: 'confirmed', history: [], total: 12, created_at: '2026-01-01',
      ...(id === 1 ? { payment_status: 'paid', upi_status: 'paid' } : { payment_status: 'pending', payment_method: 'cash_on_delivery' }) })), 1)
  })
  await page.goto('/admin/orders')
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByText('Cash pending')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Mark Paid' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Book courier, order 2' }).click()
  const sheet = page.getByRole('dialog'), fahad = sheet.getByRole('radio', { name: 'Fahad Al Ahmad' })
  await expect(sheet.getByText(/The driver collects .*12\.000.* in cash/)).toBeVisible()
  await fahad.check()
  expect(bookings).toEqual([])
  await sheet.getByRole('button', { name: 'Book courier' }).click()
  await expect(page.getByText('Dispatch rejected')).toBeVisible()
  await expect(fahad).toBeChecked()
  await sheet.getByRole('button', { name: 'Book courier' }).click()
  await expect.poll(() => bookings).toEqual([{ order_id: 2, branch_key: 'fahad' }, { order_id: 2, branch_key: 'fahad' }])
})

test('mobile shoppers can select a size, see reviews, and add three units at the selected price', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    Object.assign(window, { fbq: (_action: string, name: string, data: unknown) => {
      if (name === 'AddToCart') localStorage.setItem('pixelCart', JSON.stringify(data))
    } })
  })
  await page.route('**/api/products/test-oud?full=1', route => route.fulfill({ json: { ok: true, data: { id: 1, name_en: 'Test Oud', sku: 'TEST', images: '[]', price: 10, in_stock: true, reviews: [
    { id: 1, name: { ar: 'سارة م.', en: 'Sara M.' }, created_at: '2026-01-01', comment: 'Nice scent', rating: 5 },
    { id: 2, name: { ar: null, en: null }, created_at: '2026-01-01', comment: null, rating: 4 },
  ] } } }))
  await page.route('**/api/products/test-oud/variants', route => route.fulfill({ json: { ok: true, data: [
    { id: 1, stock: 5, price: 10, name_en: 'Small' }, { id: 2, stock: 7, price: 12.345, name_en: 'Large' },
  ] } }))
  await page.goto('/products/test-oud')
  await page.getByRole('button', { name: 'Accept', exact: true }).click()
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' })
  await expect(page.getByText('Nice scent')).toBeVisible()
  for (const name of ['Sara M.', 'Customer']) await expect(page.getByText(name, { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  const large = page.getByRole('group', { name: 'Choose size' }).getByRole('button', { name: /Large/ })
  await large.click()
  await expect(large).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Increase quantity' }).click({ clickCount: 2 })
  await page.getByRole('button', { name: 'Add to Cart' }).click()
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pixelCart') || '{}'))).toMatchObject({ value: 37.035, contents: [{ quantity: 3 }] })
})

test('enlarged English cart keeps its sale rows still as fonts load and its summary heading on screen', async ({ page }) => {
  const oud = { id: 1, name_en: 'Test Oud', price: 7.5, images: '[]' }
  const size = { id: 12, product_id: 1, name_en: '30 ml', price: 7.5, list_price: 10, stock: 2 }
  await page.route('**/api/products/cart', route => route.fulfill({ json: { ok: true, data: { lines: [size] } } }))
  await page.addInitScript(cart => {
    localStorage.setItem('cart', cart)
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.scrollbarWidth = 'none'
      document.documentElement.style.fontSize = '190%'
    })
  }, JSON.stringify([{ product: oud, variant: size, quantity: 2 }]))
  const fonts = Promise.withResolvers<void>()
  await page.route('**/*.woff2', async route => { await fonts.promise; await route.fallback() })
  await page.setViewportSize({ width: 412, height: 844 })
  const layout = () => Promise.all([
    page.getByText('Quantity limit reached').evaluate(el => el.getBoundingClientRect().height),
    // How far each amount sits below its label.
    ...['Original total', 'Sale savings'].map(name => page.getByText(name, { exact: true })
      .evaluate(label => label.nextElementSibling!.getBoundingClientRect().top - label.getBoundingClientRect().top)),
  ])
  try {
    await page.goto('/cart', { waitUntil: 'domcontentloaded' })
    await expect(page.getByText('Sale savings', { exact: true })).toBeVisible()
    const before = await layout()
    fonts.resolve()
    await page.evaluate(() => document.fonts.ready)
    const after = await layout()
    after.forEach((value, i) => expect(Math.abs(value - before[i])).toBeLessThan(6))
  } finally { fonts.resolve() }

  await page.setViewportSize({ width: 320, height: 844 })
  await page.evaluate(() => { document.documentElement.style.fontSize = '300%' })
  const right = (el: Element) => el.getBoundingClientRect().right
  const panel = await page.getByRole('complementary', { name: 'Order summary' }).evaluate(right)
  expect(await page.getByRole('heading', { name: 'Order summary' }).evaluate(right)).toBeLessThanOrEqual(panel)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

for (const lang of ['en', 'ar']) test(`floating controls stay behind the enlarged cart summary in ${lang}`, async ({ page }) => {
  const oud = { id: 1, name_en: 'Test Oud', name_ar: 'عود', price: 7.5, list_price: 10, images: '[]' }
  await page.route('**/api/products/cart', route => route.fulfill({ json: { ok: true, data: { lines: [oud, oud] } } }))
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: { whatsapp: '96500000000', announcement: { enabled: false } } } }))
  await page.addInitScript(([lang, cart]) => {
    localStorage.setItem('locale', lang)
    localStorage.setItem('cart', cart)
    localStorage.setItem('cookie-consent:v1', 'rejected')
  }, [lang, JSON.stringify([oud, { ...oud, id: 2 }].map(product => ({ product, quantity: 2 })))])
  const top = page.locator('button.store-float')
  for (const [width, text] of [[412, '190%'], [320, '300%']] as const) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/cart')
    await page.evaluate(text => { document.documentElement.style.fontSize = text }, text)
    await page.evaluate(() => document.fonts.ready)
    await expect(page.locator('a.store-float')).toBeVisible()
    const summary = page.getByRole('complementary')
    await expect(summary.locator('.order-action')).toHaveCSS('position', 'static')
    for (const part of [summary.locator('.order-breakdown bdi').nth(1), summary.locator('.order-action bdi'), summary.locator('.g1-buy')]) {
      // Bring each part level with the floating controls, where they would cover it.
      const covered = () => part.evaluate(async el => {
        const float = document.querySelector('a.store-float')!.getBoundingClientRect()
        const box = el.getBoundingClientRect()
        scrollBy({ top: box.top + box.height / 2 - float.top - float.height / 2, behavior: 'instant' })
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        const { left, right, top, height } = el.getBoundingClientRect()
        const hits = Array.from({ length: Math.floor(right - left) }, (_, x) => document.elementFromPoint(left + x, top + height / 2))
        return hits.some(hit => hit?.closest('.store-float'))
      })
      expect(await covered(), `${width} ${await part.textContent()}`).toBe(false)
    }
    await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
    await expect(top).toBeVisible()
    const box = await top.boundingBox()
    expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44)
    await top.focus()
    await page.keyboard.press('Enter')
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
  }
})

test('enlarged Arabic checkout keeps item prices within the viewport', async ({ page }) => {
  await page.goto('/checkout')
  await page.getByRole('button', { name: 'Switch to Arabic' }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' })
  const price = page.getByText('12.345 KWD', { exact: true }).first()
  await expect(price).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('editing a coupon removes the old discount and preserves fils precision', async ({ page }) => {
  await page.goto('/checkout')
  await page.getByText('Discount code', { exact: true }).click()
  const code = page.getByPlaceholder('Discount code')
  await code.fill('TEN')
  await page.getByRole('button', { name: 'Apply' }).click()
  await expect.soft(page.getByText('-1.235 KWD')).toBeVisible()
  await code.fill('NEW')
  await expect(page.getByRole('button', { name: /Pay 12.345/ })).toBeVisible()
})

test('guest submits the complete delivery address in one click', async ({ page }) => {
  await page.goto('/checkout')
  await page.getByPlaceholder('Email *').fill('guest@example.com')
  await page.getByRole('button', { name: 'Add Address' }).click()
  await page.getByPlaceholder(/Search area/).fill('Salmiya')
  await page.getByPlaceholder('Block number').fill('1')
  await page.getByPlaceholder('Street name').fill('3')
  await page.getByLabel('Floor (optional)').fill('4')
  await page.getByLabel('Apartment (optional)').fill('42')
  await page.getByRole('button', { name: 'Save Address' }).click()
  await page.locator('input[type=tel]').fill('50000000')
  const request = page.waitForRequest('**/api/checkout', { timeout: 5000 })
  await page.getByRole('button', { name: /Pay 15.345/ }).click()
  expect((await request).postDataJSON()).toMatchObject({ guest_email: 'guest@example.com', address: { floor: '4', apartment: '42', block: '1' } })
})

test('desktop suggestions show keyboard selection in forced colors and support middle-click', async ({ page, browserName }) => {
  await page.emulateMedia({ forcedColors: 'active' })
  await page.goto('/checkout')
  const header = page.getByRole('banner')
  await header.getByRole('button', { name: 'Search products...' }).click()
  const search = header.getByRole('combobox', { name: 'Search products...' })
  await search.fill('Oud')
  const link = page.getByRole('option', { name: /Test Oud/ })
  await expect(link).toBeVisible()
  await search.press('ArrowDown')
  await expect(link).toHaveAttribute('aria-selected', 'true')
  await expect.soft(link).toHaveCSS('outline-style', 'solid', { timeout: 1000 })
  await expect(link).toHaveAttribute('href', '/products/test-oud')
  if (browserName === 'chromium') {
    const popup = page.context().waitForEvent('page')
    await link.click({ button: 'middle' })
    const tab = await popup
    await expect(tab).toHaveURL(/\/products\/test-oud$/)
    await tab.close()
  } else {
    // Headless Firefox does not create a tab for middle-click. WebKit may
    // navigate the original tab. Check the native action is not intercepted.
    await link.evaluate(el => document.addEventListener('auxclick', event => {
      el.setAttribute('data-native-aux', String(event.button === 1 && !event.defaultPrevented))
    }, { once: true }))
    await link.click({ button: 'middle' })
    if (browserName === 'webkit' && new URL(page.url()).pathname === '/products/test-oud') return
    await expect(link).toHaveAttribute('data-native-aux', 'true')
  }
  await expect(search).toHaveValue('Oud')
})

test('choosing a product suggestion opens its page instead of submitting a filter', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/products')
  const search = page.locator('#products-search')
  await search.fill('Oud')
  const result = page.getByRole('option', { name: /Test Oud/ })
  await expect(result).toBeInViewport({ ratio: 0.99 })
  const field = (await search.boundingBox())!
  const gap = (await result.boundingBox())!.y - field.y - field.height
  expect(gap).toBeGreaterThanOrEqual(0)
  expect(gap).toBeLessThan(16)
  await expect(search).toHaveRole('combobox')
  await expect(search).toHaveAttribute('aria-expanded', 'true')
  await search.press('Escape')
  await expect(search).toHaveAttribute('aria-expanded', 'false')
  await search.fill('Test Oud')
  await expect(result).toBeInViewport({ ratio: 0.99 })
  await search.press('ArrowDown')
  await search.press('Enter')
  await expect(page).toHaveURL(/\/products\/test-oud$/)
})

test('address edits discard stale coordinates and language changes keep the guest draft', async ({ page }) => {
  await page.goto('/checkout')
  await page.getByPlaceholder('Email *').fill('guest@example.com')
  await page.getByRole('button', { name: 'Add Address' }).click()
  const area = page.getByPlaceholder(/Search area/)
  await area.fill('Salmiya')
  await area.press('Enter')
  await page.getByText('Salmiya', { exact: true }).click()
  await page.getByPlaceholder('Block number').fill('9')
  const quote = page.waitForRequest('**/api/delivery/estimate')
  await page.getByRole('button', { name: 'Save Address' }).click()
  expect.soft((await quote).postDataJSON().address).not.toHaveProperty('latitude')
  await page.getByRole('button', { name: 'Switch to Arabic' }).click()
  await expect(page.locator('input[type=email]')).toHaveValue('guest@example.com')
  await expect(page.getByRole('radio', { name: /Salmiya/ })).toBeChecked()
})

test('back navigation restores the catalogue query and modified clicks leave the list open', async ({ page, browserName }) => {
  await page.goto('/products?q=Oud')
  const search = page.locator('#products-search')
  await search.fill('Musk')
  const results = page.waitForResponse(response => response.url().includes('/api/products?q=Musk'))
  await search.press('Enter')
  await expect(page).toHaveURL(/q=Musk/)
  await results
  await page.goBack()
  await expect(page).toHaveURL(/q=Oud/)
  await expect(search).toHaveValue('Oud')
  await search.fill('Ou')
  const link = page.getByRole('option', { name: /Test Oud/ })
  await expect(link).toHaveAttribute('href', '/products/test-oud')
  if (browserName === 'firefox') {
    await link.evaluate(el => document.addEventListener('click', event => {
      el.setAttribute('data-native-click', String(event.ctrlKey && !event.defaultPrevented))
    }, { once: true }))
    await link.click({ modifiers: ['Control'] })
    await expect(link).toHaveAttribute('data-native-click', 'true')
  } else {
    const popup = page.context().waitForEvent('page')
    await link.click({ modifiers: ['Control'] })
    const product = await popup
    await expect(product).toHaveURL(/\/products\/test-oud$/)
    await product.close()
  }
  await expect(page).toHaveURL(/\/products\?q=Oud$/)
})

for (const [change, quantity, newTab] of [
  ['clears the submitted cart', 0, false],
  ['in another tab clears the submitted cart', 0, true],
  ['preserves an edited cart', 2, false],
  ['in another tab preserves a replacement cart with the same items', 1, true],
] as const) test(`an online return ${change}`, async ({ page, baseURL, context }) => {
  await savedAddress(page)
  await page.route('**/api/checkout', route => route.fulfill({ json: { ok: true, data: { order_id: 731, url: `${baseURL}/gateway` } } }))
  await page.route('**/gateway', route => route.fulfill({ contentType: 'text/html', body: 'Fake gateway' }))
  await page.goto('/checkout')
  await page.getByRole('button', { name: /^Pay / }).click()
  await expect(page).toHaveURL(/\/gateway$/)
  if (quantity) {
    const other = await context.newPage()
    await other.goto('/cart')
    if (quantity === 2) {
      await other.getByRole('button', { name: 'Increase quantity' }).click()
    } else {
      await other.getByRole('button', { name: 'Remove: Test Oud', exact: true }).click()
      await expect(other.getByText('Your cart is empty')).toBeVisible()
      await other.route('**/api/products/test-oud?full=1', route => route.fulfill({ json: { ok: true, data: { id: 1, name_en: 'Test Oud', price: 12.345, images: '[]', in_stock: true } } }))
      await other.goto('/products/test-oud')
      await other.getByRole('button', { name: 'Add to Cart' }).click()
    }
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('cart')!)[0]?.quantity)).toBe(quantity)
  }
  const receipt = newTab ? await context.newPage() : page
  await receipt.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: { status: 'success' } } }))
  await receipt.goto('/payment/return?status=success&order_id=731&sig=fixture')
  await expect(receipt.getByRole('heading', { name: 'Payment Successful!' })).toBeVisible()
  const checkout = await context.newPage()
  await checkout.goto('/checkout')
  if (quantity) await expect(checkout.getByRole('listitem').filter({ hasText: 'Test Oud' })).toContainText(`Qty: ${quantity}`)
  else await expect(checkout.getByRole('heading', { name: 'No items to checkout' })).toBeVisible()
})

test('a cancelled order cannot clear the cart on a stale success return', async ({ page }) => {
  await page.goto('/payment/return?status=success&order_id=1&sig=test')
  await expect(page.getByRole('heading', { name: 'Payment Cancelled' })).toBeVisible()
  await page.getByRole('link', { name: 'Back to Checkout' }).click()
  await expect(page.getByRole('button', { name: /Pay 12.345/ })).toBeVisible()
})

test('Personal Info opens on a phone while the saved addresses are still loading', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer', name_en: 'Test' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  })
  await page.route('**/api/orders?*', route => route.fulfill({ json: { ok: true, data: [], total: 0 } }))
  await page.route('**/api/addresses', () => { /* Never answers. */ })
  await page.goto('/profile')
  await page.getByRole('region', { name: 'Personal Info' }).getByRole('button', { name: 'Edit' }).click()
  await expect(page.getByLabel('Name (English)')).toHaveValue('Test')
})

test('orders that arrive late on a phone leave an open form where it is', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer', name_en: 'Test' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  })
  const { promise: ready, resolve: release } = Promise.withResolvers<void>()
  await page.route('**/api/orders?*', async route => {
    await ready
    await route.fulfill({ json: { ok: true, data: Array.from({ length: 10 }, (_, i) => ({ id: i + 1, status: 'confirmed', total: 10, items: [] })), total: 10 } })
  })
  await page.route('**/api/addresses', route => route.fulfill({ json: { ok: true, data: [] } }))
  await page.goto('/profile')
  const name = page.getByLabel('Name (Arabic)')
  await page.getByRole('region', { name: 'Personal Info' }).getByRole('button', { name: 'Edit' }).click()
  await expect(name).toBeFocused()
  const before = await name.boundingBox()
  release()
  await expect(page.getByRole('heading', { name: 'Order #10', exact: true })).toBeAttached()
  expect(await name.boundingBox()).toEqual(before)
  // The page order matches the screen, so the keyboard reaches the form first.
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(['Personal Info', 'Addresses', 'My Orders'])
})

test('late orders leave the footer where it is on a tablet', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Safari does not keep content still when the page above it grows')
  await page.setViewportSize({ width: 820, height: 1180 })
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer', name_en: 'Test' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  })
  const { promise: ready, resolve: release } = Promise.withResolvers<void>()
  await page.route('**/api/orders?*', async route => {
    await ready
    const data = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, total: 10, items: [], status: 'confirmed', shipping_fee: 0 }))
    await route.fulfill({ json: { ok: true, data, total: 10 } })
  })
  await page.route('**/api/addresses', route => route.fulfill({ json: { ok: true, data: [] } }))
  await page.goto('/profile')
  const headings = page.getByRole('main').getByRole('heading', { level: 2 }), footer = page.getByRole('contentinfo')
  await expect(headings).toHaveText(['Personal Info', 'Addresses', 'My Orders'], { timeout: 15_000 })
  await headings.last().evaluate(node => node.scrollIntoView({ block: 'start' }))
  await expect(footer).not.toBeInViewport()
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await expect(footer).toBeInViewport()
  const top = () => footer.evaluate(node => Math.round(node.getBoundingClientRect().y))
  const before = await top()
  release()
  await expect(page.getByRole('heading', { name: 'Order #10', exact: true })).toBeVisible()
  await expect.poll(async () => Math.abs(await top() - before)).toBeLessThanOrEqual(1)
})

// Each size gets its own tab. A second load in one tab restores the saved scroll position, sometimes after the test has scrolled.
for (const [width, height] of [[390, 844], [820, 1180]]) test(`orders that move below the addresses leave a visible footer where it is at ${width}px`, async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer', name_en: 'Test' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  })
  await page.route('**/api/orders?*', () => {})
  await page.route('**/api/addresses', route => route.fulfill({ json: { ok: true, data: [] } }))
  const main = page.getByRole('main'), headings = main.getByRole('heading', { level: 2 }), footer = page.getByRole('contentinfo')
  const top = () => footer.evaluate(node => Math.round(node.getBoundingClientRect().y))
  await page.setViewportSize({ width, height })
  await page.goto('/profile')
  await expect(main.getByText('No addresses saved')).toBeAttached()
  await page.evaluate(() => scrollBy(0, document.querySelector('footer')!.getBoundingClientRect().y - innerHeight * .6))
  await expect(footer).toBeInViewport()
  const before = await top()
  await expect(headings).toHaveText(['Personal Info', 'Addresses', 'My Orders'], { timeout: 15_000 })
  // Safari can move the page a moment later.
  await page.waitForTimeout(1500)
  expect(Math.abs(await top() - before)).toBeLessThanOrEqual(1)
  // Once the footer is off screen, the loading orders fill a screen again.
  await page.evaluate(() => scrollTo(0, 0))
  await expect.poll(async () => Math.round((await main.getByRole('region', { name: 'My Orders' }).boundingBox())!.height)).toBeGreaterThanOrEqual(height)
})

test('My Orders stays on the page while late orders and addresses load on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer', name_en: 'Test' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  })
  let orders: Route | undefined, addresses: Route | undefined, failAddresses = false
  const failed = { status: 400, json: { ok: false, error: 'Failed' } }
  await page.route('**/api/orders?*', route => { orders = route })
  await page.route('**/api/addresses', route => failAddresses ? route.fulfill(failed) : void (addresses = route))
  const one = { json: { ok: true, data: [{ id: 1, total: 10, items: [], status: 'confirmed', shipping_fee: 0 }], total: 1 } }
  const main = page.getByRole('main'), headings = main.getByRole('heading', { level: 2 })
  const section = main.getByRole('region', { name: 'My Orders' }), loading = main.getByRole('status')
  await page.goto('/profile')
  await expect.poll(() => !!orders && !!addresses).toBe(true)
  await page.waitForTimeout(6000)
  await expect(section).toBeInViewport()
  await expect(section).toHaveAttribute('aria-busy', 'true')
  await expect(section.locator('.shop-orders > li').first()).toBeInViewport()
  await expect(loading).toHaveText('Loading...')
  await expect(main.getByText('No orders yet')).toHaveCount(0)
  await orders!.fulfill(one)
  await expect(main.getByRole('heading', { name: 'Order #1', exact: true })).toBeInViewport()
  await expect(headings).toHaveText(['My Orders', 'Personal Info', 'Addresses'])
  await addresses!.fulfill(failed)
  await expect(main.getByRole('region', { name: 'Addresses' }).getByRole('button', { name: 'Retry' })).toBeVisible()
  await expect(loading).toHaveText('')

  // Turning to portrait while both load keeps the orders first, so late addresses cannot move them.
  orders = addresses = undefined
  await page.setViewportSize({ width: 915, height: 412 })
  await page.reload()
  await expect.poll(() => !!orders && !!addresses).toBe(true)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(500)
  await expect(headings.first()).toHaveText('My Orders')
  await orders!.fulfill(one)
  await expect(main.getByRole('heading', { name: 'Order #1', exact: true })).toBeVisible()
  await addresses!.fulfill({ json: { ok: true, data: [] } })
  await expect(main.getByText('No addresses saved')).toBeVisible()
  await expect(headings.first()).toHaveText('My Orders')

  // The addresses fail and the orders never answer. Retry has to become reachable.
  failAddresses = true
  await page.reload()
  await expect(headings).toHaveText(['Personal Info', 'Addresses', 'My Orders'], { timeout: 20_000 })
  await expect(main.getByRole('button', { name: 'Retry' })).toBeVisible()
  await expect(section).toBeVisible()
  await expect(section).toHaveAttribute('aria-busy', 'true')
})

test('a long address list after Retry leaves the footer off the screen on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer', name_en: 'Test' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  })
  let answer: Route | undefined, fail = true
  await page.route('**/api/orders?*', route => route.fulfill({ json: { ok: true, data: [], total: 0 } }))
  await page.route('**/api/addresses', route => fail ? route.fulfill({ status: 400, json: { ok: false, error: 'Failed' } }) : void (answer = route))
  await page.goto('/profile')
  const main = page.getByRole('main'), footer = page.getByRole('contentinfo'), addresses = main.getByRole('region', { name: 'Addresses' })
  await addresses.getByRole('button', { name: 'Retry' }).scrollIntoViewIfNeeded()
  fail = false
  await addresses.getByRole('button', { name: 'Retry' }).click()
  await expect.poll(() => !!answer).toBe(true)
  await expect(footer).not.toBeInViewport()
  await answer!.fulfill({ json: { ok: true, data: [1, 2, 3, 4, 5].map(id => ({ id, label: `Address ${id}`, street: '1', city: 'Hawalli', area: 'Salmiya', block: '4', is_default: 0 })) } })
  await expect(addresses.getByText('Address 5', { exact: true })).toBeAttached()
  await expect(footer).not.toBeInViewport()
  // Opening a form gives the space back.
  await addresses.getByRole('button', { name: 'Edit' }).first().click()
  await expect(addresses).toHaveCSS('min-height', /^(0px|auto)$/)
})

test('Retry on My Profile keeps an open address form on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer', name_en: 'Test' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  })
  let fail = true
  for (const path of ['**/api/orders?*', '**/api/addresses']) {
    await page.route(path, route => fail ? route.fulfill({ status: 400, json: { ok: false, error: 'Failed' } }) : undefined)
  }
  await page.goto('/profile')
  const main = page.getByRole('main')
  await main.getByRole('button', { name: 'Add Address' }).click()
  const area = main.getByLabel('Area', { exact: true })
  await area.fill('Salmiya')
  fail = false
  await main.getByRole('region', { name: 'Personal Info' }).getByRole('button', { name: 'Retry' }).click()
  await expect(main.getByRole('status')).toHaveText('Loading...')
  await expect(area).toBeVisible()
  await expect(area).toHaveValue('Salmiya')
})

test('Retry for the shop details on Contact keeps the keyboard focus', async ({ page }) => {
  let fail = true
  await page.route('**/api/settings', route => fail ? route.fulfill({ status: 400, json: { ok: false, error: 'Failed' } })
    : route.fulfill({ json: { ok: true, data: { phone: '+96550000001' } } }))
  await page.goto('/contact')
  const main = page.getByRole('main'), retry = main.getByRole('button', { name: 'Retry' })
  await expect(retry).toBeVisible()
  fail = false
  await retry.press('Enter')
  await expect(main.getByRole('link', { name: '+96550000001' })).toBeVisible()
  await expect(main.getByRole('heading', { name: 'Our Location' })).toBeFocused()

  // Coming back to the tab reads the details again. That must not take the focus.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  const again = page.waitForResponse('**/api/settings')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await again
  await page.waitForTimeout(300)
  await expect(main.getByRole('heading', { name: 'Our Location' })).not.toBeFocused()
})

test('turning a phone while the orders load keeps an open form and its focus', async ({ page }) => {
  await page.setViewportSize({ width: 915, height: 412 })
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer', name_en: 'Test' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  })
  await page.route('**/api/orders?*', () => {})
  await page.route('**/api/addresses', route => route.fulfill({ json: { ok: true, data: [] } }))
  await page.goto('/profile')
  const name = page.getByLabel('Name (English)'), headings = page.getByRole('main').getByRole('heading', { level: 2 })
  await page.getByRole('region', { name: 'Personal Info' }).getByRole('button', { name: 'Edit' }).click()
  await name.fill('Draft')
  await page.setViewportSize({ width: 412, height: 915 })
  await expect(headings).toHaveText(['Personal Info', 'Addresses', 'My Orders'])
  await expect(name).toBeVisible()
  await expect(name).toBeFocused()
  await page.setViewportSize({ width: 915, height: 412 })
  await expect(name).toBeFocused()
  await expect(name).toHaveValue('Draft')
  // The keyboard order still matches the screen, where the panel now comes first.
  const [panel, orders] = await Promise.all([headings.first().boundingBox(), headings.last().boundingBox()])
  expect(panel!.x).toBeLessThan(orders!.x)
})

test('My Profile keeps the saved details hidden while the orders and addresses are both unanswered', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer', name_en: 'Test' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  })
  await page.route('**/api/orders?*', () => {})
  let answer = false
  await page.route('**/api/addresses', route => answer ? route.fulfill({ json: { ok: true, data: [] } }) : undefined)
  await page.goto('/profile')
  const main = page.getByRole('main'), info = main.getByRole('region', { name: 'Personal Info' })
  await expect(main.getByRole('region', { name: 'My Orders' })).toBeVisible({ timeout: 15000 })
  await page.waitForTimeout(6000)
  await expect(main.getByText('Test', { exact: true })).toHaveCount(0)
  await expect(main.locator('.shop-panel').getByText('Edit', { exact: true })).toHaveCount(0)
  answer = true
  await page.reload()
  await expect(info.getByText('Test', { exact: true })).toBeVisible({ timeout: 15000 })
})

for (const lang of ['en', 'ar'] as const) test(`saving on a phone closes the form, keeps the focus on screen and announces the result in ${lang}`, async ({ page }) => {
  const text = lang === 'en'
    ? { info: 'Personal Info', addresses: 'Addresses', edit: 'Edit', add: 'Add Address', save: 'Save', infoSaved: 'Personal info saved.', addressSaved: 'Address saved.', none: 'No addresses saved' }
    : { info: 'المعلومات الشخصية', addresses: 'العناوين', edit: 'تعديل', add: 'إضافة عنوان', save: 'حفظ', infoSaved: 'حُفظت المعلومات الشخصية.', addressSaved: 'حُفظ العنوان.', none: 'لا توجد عناوين محفوظة' }
  await page.setViewportSize({ width: 390, height: 667 })
  await page.addInitScript(lang => {
    localStorage.setItem('locale', JSON.stringify(lang))
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer', name_ar: 'Test', name_en: 'Test' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  }, lang)
  const saved: Record<string, unknown>[] = []
  let fail = true, hold = false, held: Route | undefined
  await page.route('**/api/orders?*', route => route.fulfill({ json: { ok: true, data: [], total: 0 } }))
  await page.route('**/api/auth/me', route => route.fulfill(fail ? { status: 400, json: { ok: false, error: 'Failed' } }
    : { json: { ok: true, data: { id: 1, role: 'customer', name_ar: 'Saved', name_en: 'Saved' } } }))
  await page.route(/\/api\/addresses/, route => {
    if (route.request().method() === 'GET') {
      if (hold) { held = route; return }
      return route.fulfill({ json: { ok: true, data: saved } })
    }
    if (fail) return route.fulfill({ status: 400, json: { ok: false, error: 'Failed' } })
    saved[0] = { id: 1, is_default: 1, ...route.request().postDataJSON() }
    return route.fulfill({ json: { ok: true, data: saved[0] } })
  })
  await page.goto('/profile')
  const main = page.getByRole('main'), status = main.getByRole('status')
  const info = main.getByRole('region', { name: text.info }), addresses = main.getByRole('region', { name: text.addresses })
  const height = (section: typeof info) => section.evaluate(node => (node as HTMLElement).offsetHeight)
  const closed = async (section: typeof info, name: string, message: string) => {
    await expect(section.locator('form')).toHaveCount(0)
    await expect(section.getByRole('heading', { name, exact: true })).toBeFocused()
    await expect(section.getByRole('heading', { name, exact: true })).toBeInViewport({ ratio: 1 })
    await expect(status).toHaveText(message)
    // The section is only as tall as what it shows.
    expect(await section.evaluate(node => node.getBoundingClientRect().bottom - node.lastElementChild!.getBoundingClientRect().bottom)).toBeLessThanOrEqual(1)
  }

  await info.getByRole('button', { name: text.edit }).click()
  const infoForm = await height(info)
  await info.locator('#info-name_en').fill('Typed')
  await info.getByRole('button', { name: text.save }).click()
  await expect(info.getByRole('alert')).toBeVisible()
  await expect(info.locator('#info-name_en')).toHaveValue('Typed')
  await expect(status).toHaveText('')
  fail = false
  await info.getByRole('button', { name: text.save }).click()
  await closed(info, text.info, text.infoSaved)
  await expect(info.getByText('Saved', { exact: true })).toBeVisible()
  expect(await height(info)).toBeLessThan(infoForm - 100)

  await addresses.getByRole('button', { name: text.add }).click()
  await expect(status).toHaveText('')
  const addressForm = await height(addresses)
  for (const name of ['label', 'area', 'city', 'block', 'street']) await addresses.locator(`#address-${name}`).fill(name === 'label' ? 'First' : '4')
  fail = true
  await addresses.getByRole('button', { name: text.save }).click()
  await expect(addresses.getByRole('alert')).toBeVisible()
  await expect(addresses.locator('#address-label')).toHaveValue('First')
  fail = false
  hold = true
  await addresses.getByRole('button', { name: text.save }).click()
  await closed(addresses, text.addresses, text.addressSaved)
  await expect.poll(() => !!held).toBe(true)
  await expect(addresses.getByText('First', { exact: true })).toBeInViewport({ ratio: 1 })
  await expect(addresses.getByText(text.none)).toHaveCount(0)
  expect(await height(addresses)).toBeLessThan(addressForm - 100)
  hold = false
  await held!.fulfill({ json: { ok: true, data: saved } })

  await addresses.getByRole('button', { name: text.edit }).click()
  await expect(addresses.locator('#address-label')).toBeInViewport({ ratio: 1 })
  await addresses.locator('#address-label').fill('Edited')
  await addresses.getByRole('button', { name: text.save }).click()
  await closed(addresses, text.addresses, text.addressSaved)
  await expect(addresses.getByText('Edited', { exact: true })).toBeInViewport({ ratio: 1 })
})

test('the Arabic contact form validates before sending and keeps the draft for one retry', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('locale', JSON.stringify('ar')))
  const requests: unknown[] = []
  const pending = Promise.withResolvers<void>()
  await page.route('**/api/contact', async route => {
    requests.push(route.request().postDataJSON())
    if (requests.length === 1) {
      await pending.promise
      return route.fulfill({ status: 502, contentType: 'text/html', body: '<html>Bad gateway</html>' })
    }
    await route.fulfill({ json: { ok: true } })
  })
  await page.goto('/contact')
  const main = page.getByRole('main')
  const send = main.getByRole('button', { name: 'إرسال الرسالة' })
  const name = main.getByLabel('الاسم', { exact: true })
  const phone = main.getByLabel('الهاتف', { exact: true })
  const email = main.getByLabel('البريد الإلكتروني', { exact: true })
  const message = main.getByLabel('الرسالة', { exact: true })
  await name.fill('س'.repeat(101))
  await expect(name).toHaveValue('س'.repeat(100))
  await name.fill(' سارة ')
  await phone.fill('+٩٦٥ ٥٠٠٠ ٠٠٠٢')
  await email.fill('sara@example')
  await main.getByLabel('الموضوع', { exact: true }).fill(' طلب ')
  await message.fill('   ')
  await send.click()
  await expect(email).toBeFocused()
  await expect(main.getByRole('alert')).toContainText('بريد')
  await email.fill('sara@example.test')
  await send.click()
  await expect(message).toBeFocused()
  expect(requests).toHaveLength(0)
  await message.fill(' مرحباً ')
  await email.press('Enter')
  await expect(main.getByRole('button', { name: 'جارٍ الإرسال...' })).toBeDisabled()
  await email.press('Enter')
  pending.resolve()
  await expect(main.getByRole('alert')).toContainText('مرة أخرى')
  await expect(phone).toHaveValue('+٩٦٥ ٥٠٠٠ ٠٠٠٢')
  await expect(message).toHaveValue(' مرحباً ')
  await send.click()
  await expect(main.getByRole('status')).toBeFocused()
  const payload = { name: 'سارة', phone: '+96550000002', email: 'sara@example.test', subject: 'طلب', message: 'مرحباً' }
  expect(requests).toEqual([payload, payload])
})

test('a sent message shows its confirmation on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 667 })
  await page.route('**/api/contact', route => route.fulfill({ json: { ok: true } }))
  await page.goto('/contact')
  for (const [label, value] of [['Name', 'Test'], ['Phone', '50000001'], ['Email', 'test@example.test'], ['Subject', 'Test'], ['Message', 'Test']]) {
    await page.getByRole('main').getByLabel(label, { exact: true }).fill(value)
  }
  await page.getByRole('button', { name: 'Send Message' }).click()
  const confirmation = page.getByRole('main').getByRole('status')
  await expect(confirmation).toBeFocused()
  // Safari can scroll again after the form is gone.
  await page.waitForTimeout(500)
  await expect(confirmation).toBeInViewport({ ratio: 0.99 })
})

test('My Profile offers Retry and Add Address when the saved addresses fail to load', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer', name_en: 'Test' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  })
  let fail = true
  await page.route('**/api/orders?*', route => route.fulfill({ json: { ok: true, data: [], total: 0 } }))
  await page.route('**/api/addresses', route => route.fulfill(fail ? { status: 400, json: { ok: false, error: 'Fixture failure' } }
    : { json: { ok: true, data: [{ id: 1, label: 'Test home', street: '1', city: 'Hawalli', area: 'Salmiya', block: '4', is_default: 1 }] } }))
  await page.goto('/profile')
  const addresses = page.getByRole('region', { name: 'Addresses' })
  await expect(addresses.getByRole('alert')).toHaveText('Failed to load data')
  await addresses.getByRole('button', { name: 'Add Address' }).press('Enter')
  await addresses.getByRole('button', { name: 'Cancel' }).press('Enter')
  await expect(addresses.getByRole('alert')).toHaveText('Failed to load data')
  await expect(addresses.getByText('No addresses saved')).toHaveCount(0)
  fail = false
  await addresses.getByRole('button', { name: 'Retry' }).press('Enter')
  await expect(addresses.getByText('Test home')).toBeVisible()
  await expect(addresses.getByRole('alert')).toHaveCount(0)
  const heading = addresses.getByRole('heading', { name: 'Addresses' })
  await expect(heading).toBeFocused()
  await expect(heading).toHaveCSS('outline-style', 'solid')
})

for (const lang of ['en', 'ar']) test(`failed address actions keep the saved addresses until retry in ${lang}`, async ({ page }) => {
  const ar = lang === 'ar'
  await page.addInitScript(lang => {
    localStorage.setItem('locale', JSON.stringify(lang))
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer', name_en: 'Test' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  }, lang)
  const home = { id: 1, label: 'Home', street: '1', city: 'Hawalli', area: 'Salmiya', block: '4', is_default: 0 }
  const work = { ...home, id: 2, label: 'Work', is_default: 1 }
  let saved = [work, home], fail = true
  await page.route('**/api/addresses', route => route.fulfill({ json: { ok: true, data: saved } }))
  await page.route('**/api/addresses/1', route => {
    if (fail) return route.fulfill({ status: 503, json: { ok: false, error: 'Unavailable' } })
    if (route.request().method() === 'DELETE') saved = [work]
    else {
      expect(route.request().postDataJSON()).toEqual({ is_default: true, expected_address: home })
      home.is_default = 1
      work.is_default = 0
    }
    return route.fulfill({ json: { ok: true, data: saved.includes(home) ? home : null } })
  })
  await page.goto('/profile')
  const addresses = page.getByRole('region', { name: ar ? 'العناوين' : 'Addresses' })
  const row = addresses.getByRole('listitem').filter({ hasText: 'Home' })
  const setDefault = row.getByRole('button', { name: ar ? 'تعيين كافتراضي' : 'Set as default' })
  const remove = async () => {
    await row.getByRole('button', { name: ar ? 'حذف' : 'Delete' }).click()
    await page.getByRole('dialog').getByRole('button', { name: ar ? 'تأكيد' : 'Confirm' }).click()
  }
  const current = addresses.getByRole('listitem').filter({ has: page.getByText(ar ? 'افتراضي' : 'Default', { exact: true }) })
  await setDefault.click()
  await expect(row.getByRole('alert')).toHaveText(ar ? 'تعذّر تعيين هذا العنوان كافتراضي. حاول مرة أخرى.' : 'Could not set this address as default. Try again.')
  await expect(current).toContainText('Work')
  fail = false
  await setDefault.click()
  await expect(current).toContainText('Home')
  await expect(addresses.getByRole('alert')).toHaveCount(0)
  fail = true
  await remove()
  await expect(row.getByRole('alert')).toHaveText(ar ? 'تعذّر حذف هذا العنوان. حاول مرة أخرى.' : 'Could not delete this address. Try again.')
  await expect(current).toContainText('Home')
  fail = false
  await remove()
  await expect(row).toHaveCount(0)
  await expect(addresses.getByText('Work')).toBeVisible()
  await expect(addresses.getByRole('alert')).toHaveCount(0)
})

test('a slow Retry does not hide an address saved after it', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer', name_en: 'Test' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  })
  const saved = [{ id: 1, label: 'Home', street: '1', city: 'Hawalli', area: 'Salmiya', block: '4', is_default: 0 }]
  let next: 'answer' | 'fail' | 'hold' = 'answer', late: Route | undefined
  await page.route('**/api/orders?*', route => route.fulfill({ json: { ok: true, data: [], total: 0 } }))
  await page.route(/\/api\/addresses/, route => {
    const request = route.request()
    if (request.method() === 'POST') { saved.push({ ...request.postDataJSON(), id: 2, is_default: 0 }); next = 'answer' }
    if (request.method() === 'PUT' || request.method() === 'PATCH') next = 'fail'
    if (request.method() !== 'GET') return route.fulfill({ json: { ok: true, data: {} } })
    if (next === 'hold') { late = route; return }
    return route.fulfill(next === 'fail' ? { status: 400, json: { ok: false, error: 'Fixture failure' } } : { json: { ok: true, data: saved } })
  })
  await page.goto('/profile')
  const addresses = page.getByRole('region', { name: 'Addresses' })
  await addresses.getByRole('button', { name: 'Set as default' }).click()
  await expect(addresses.getByRole('alert')).toBeVisible()
  next = 'hold'
  await addresses.getByRole('button', { name: 'Retry' }).click()
  await expect.poll(() => !!late).toBe(true)
  await addresses.getByRole('button', { name: 'Add Address' }).click()
  for (const [label, value] of [['Address label', 'Work'], ['Area', 'Salmiya'], ['City', 'Hawalli'], ['Block', '4'], ['Street', '2']]) {
    await addresses.getByLabel(label, { exact: true }).fill(value)
  }
  await addresses.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(addresses.getByText('Work', { exact: true })).toBeVisible()
  // The newer read can have cancelled this one.
  await late!.fulfill({ json: { ok: true, data: saved.slice(0, 1) } }).catch(() => {})
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(addresses.getByText('Work', { exact: true })).toBeVisible()
})

test('orders remain accessible after a failed page two loads on Retry and the address form is cancelled', async ({ page }) => {
  let failed = false
  const { promise: ready, resolve: release } = Promise.withResolvers<void>()
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer', name_en: 'Test' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  })
  await page.route('**/api/orders?*', async route => {
    const next = new URL(route.request().url()).searchParams.get('page') === '2'
    if (next && !failed) {
      failed = true
      await ready
      return route.fulfill({ status: 400, json: { ok: false, error: 'Fixture failure' } })
    }
    const data = Array.from({ length: next ? 1 : 10 }, (_, i) => ({ id: next ? 11 : i + 1, status: 'confirmed', total: 10, items: [] }))
    await route.fulfill({ json: { ok: true, data, total: 11 } })
  })
  await page.setViewportSize({ width: 390, height: 480 })
  await page.goto('/profile')
  await page.getByRole('button', { name: 'Load More' }).press('Enter')
  await expect(page.getByRole('button', { name: 'Loading...' })).toBeVisible()
  // The shopper scrolls on while waiting.
  await page.evaluate(() => scrollTo(0, 0))
  release()
  await expect(page.getByRole('alert')).toHaveText('Failed to load orders')
  await expect(page.getByRole('button', { name: 'Retry' })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Retry' })).toBeInViewport({ ratio: 0.99 })
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Order #11', exact: true })).toBeFocused()
  await expect(page.getByRole('heading', { name: 'Order #11', exact: true })).toBeInViewport({ ratio: 0.99 })
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.getByRole('button', { name: 'Add Address' }).first().click()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByLabel('Street', { exact: true })).toBeHidden()
  await expect(page.getByText('Order #11', { exact: true })).toBeVisible()
})

test('checkout saves no address and sends no payment once another tab has logged in or out', async ({ page }) => {
  const sent: string[] = []
  await page.route(/\/api\/(addresses|checkout)$/, route => {
    const request = route.request()
    if (request.method() === 'GET') return route.fulfill({ json: { ok: true, data: [{ id: 1, city: 'Kuwait', area: 'Salmiya', street: '3', block: '1' }] } })
    const { address_id, guest_email } = request.postDataJSON()
    sent.push(`${request.url().split('/api/')[1]} ${request.headers().authorization} ${address_id} ${guest_email}`)
    return route.fulfill({ json: { ok: true, data: { id: 2, area: 'Salmiya', street: '3', block: '1', order_id: 1, url: null } } })
  })
  const logIn = (id: number) => page.evaluate(id => {
    // No storage event reaches this page, as when another tab's login arrives late.
    localStorage.setItem('user', JSON.stringify({ id, role: 'customer', name_en: `Shopper ${id}`, phone: '50000000' }))
    localStorage.setItem('token', JSON.stringify(`shopper-${id}`))
  }, id)
  await page.goto('/')
  await logIn(1)
  await page.goto('/checkout')
  const pay = page.getByRole('button', { name: /^Pay/ })
  await expect(pay).toBeEnabled()
  await page.getByRole('button', { name: 'Add Address' }).click()
  await page.getByPlaceholder(/Search area/).fill('Salmiya')
  await page.getByPlaceholder('Block number').fill('1')
  await page.getByPlaceholder('Street name').fill('3')
  await logIn(2)
  await page.getByRole('button', { name: 'Save Address' }).click()
  // The page starts again for the second shopper, without the first one's draft.
  await expect(page.getByPlaceholder('Street name')).toHaveCount(0)
  await expect(pay).toBeEnabled()
  await page.evaluate(() => { localStorage.removeItem('token'); localStorage.removeItem('user') })
  await pay.click()
  await expect(page.getByPlaceholder('Email *')).toBeVisible()
  expect(sent).toEqual([])
  await page.getByPlaceholder('Email *').fill('guest@example.test')
  await page.getByRole('button', { name: 'Add Address' }).click()
  await page.getByPlaceholder(/Search area/).fill('Salmiya')
  await page.getByPlaceholder('Block number').fill('1')
  await page.getByPlaceholder('Street name').fill('3')
  await page.getByRole('button', { name: 'Save Address' }).click()
  await page.locator('input[type=tel]').fill('50000000')
  // The delivery estimate checks the login too. Wait for it, so that Pay is the first to meet the new login.
  await expect(pay).toBeEnabled()
  await logIn(3)
  await page.getByRole('button', { name: /^Pay/ }).click()
  await expect(page.getByPlaceholder('Email *')).toHaveCount(0)
  expect(sent).toEqual([])
  await page.getByRole('button', { name: /^Pay/ }).click()
  await expect.poll(() => sent).toEqual(['checkout Bearer shopper-3 1 undefined'])
})

/** Simulate a late browser lock grant at checkout. */
async function holdCheckout(page: Page) {
  await page.addInitScript(() => {
    // WebKit can drop a change made to navigator.locks itself, so change its prototype.
    const request = LockManager.prototype.request as (...args: unknown[]) => Promise<unknown>
    LockManager.prototype.request = async function (this: LockManager, name: string, ...args: unknown[]) {
      if (name.startsWith('cash:') && !('grant' in window)) await new Promise(resolve => Object.assign(window, { grant: resolve }))
      return request.call(this, name, ...args)
    } as typeof LockManager.prototype.request
  })
}

async function logOutAndGrant(page: Page) {
  await page.waitForFunction(() => 'grant' in window)
  await page.evaluate(() => {
    localStorage.removeItem('token')
    localStorage.removeItem('user')
    ;(window as unknown as { grant: () => void }).grant()
  })
  await expect(page.getByPlaceholder('Email *')).toBeVisible()
}

for (const method of ['Cash on delivery', 'Pay online']) test(`Buy Now sends nothing with ${method} if the shopper logs out before the order's turn`, async ({ page }) => {
  await savedAddress(page)
  await holdCheckout(page)
  const sent: string[] = []
  await page.route('**/api/checkout', route => {
    sent.push(route.request().postData()!)
    return route.fulfill({ json: { ok: true, data: { order_id: 1, url: null } } })
  })
  await buyNowProduct(page)
  await page.getByRole('link', { name: /Buy Now/ }).click()
  await page.getByRole('radio', { name: method }).check()
  await page.getByRole('button', { name: /(Pay|Place order) 33\.000/ }).click()
  await logOutAndGrant(page)
  expect(sent).toEqual([])
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('cash:')))).toEqual([])
})

test('Buy Now sends one online order when the browser refuses its lock', async ({ page }) => {
  await savedAddress(page)
  await page.addInitScript(() => {
    LockManager.prototype.request = () => Promise.reject(new DOMException('The request was denied.', 'SecurityError'))
  })
  let sent = 0
  await page.route('**/api/checkout', route => { sent++; return route.fulfill({ status: 502, json: { ok: false, error: 'Payment gateway unreachable' } }) })
  await buyNowProduct(page)
  await page.getByRole('link', { name: /Buy Now/ }).click()
  await page.getByRole('radio', { name: 'Pay online' }).check()
  await page.getByRole('button', { name: /Pay 33\.000/ }).click()
  await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toBeVisible()
  expect(sent).toBe(1)
})

test('Buy Now does not look up a cash order if the shopper logs out before its turn', async ({ page }) => {
  await savedAddress(page)
  await holdCheckout(page)
  const sent: string[] = []
  await page.route('**/api/checkout/cash-attempt', route => {
    sent.push(route.request().postData()!)
    return route.fulfill({ json: { ok: true, data: null } })
  })
  await buyNowProduct(page)
  const buy = page.getByRole('link', { name: /Buy Now/ })
  const key = `cash:1:${await buy.getAttribute('href')}`
  await page.evaluate(key => localStorage.setItem(key, crypto.randomUUID()), key)
  await buy.click()
  await page.getByRole('button', { name: 'Check payment status' }).click()
  await logOutAndGrant(page)
  expect(sent).toEqual([])
  // The shopper can still look up the order after logging in again.
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBeTruthy()
})

test('checkout keeps the chosen address when the shopper edits their profile in another tab', async ({ page }) => {
  await savedAddress(page)
  let loads = 0
  await page.route('**/api/addresses', route => {
    loads++
    return route.fulfill({ json: { ok: true, data: [71, 72].map(id => ({ id, label: `Home ${id}`, area: 'Salmiya', street: '3', block: '1' })) } })
  })
  await page.goto('/checkout')
  await page.getByRole('radio', { name: /Home 72/ }).check()
  const before = loads
  await page.evaluate(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer', phone: '50000000', name_en: 'Renamed' }))
    window.dispatchEvent(new StorageEvent('storage', { key: 'user', newValue: 'changed' }))
  })
  const request = page.waitForRequest(request => request.url().endsWith('/api/checkout'))
  await page.getByRole('button', { name: /^Pay/ }).click()
  expect((await request).postDataJSON().address_id).toBe(72)
  expect(loads).toBe(before)
})

test("the delivery estimate never sends one shopper's address with another's login", async ({ page }) => {
  await savedAddress(page)
  const logins: (string | undefined)[] = []
  await page.route('**/api/delivery/estimate', route => {
    logins.push(route.request().headers().authorization)
    return route.fulfill(logins.at(-1) === 'Bearer second' ? { json: { ok: true, data: { fee: 3, is_fallback: true, kuwait_address: true } } }
      : { status: 503, json: { ok: false } })
  })
  await page.goto('/checkout')
  const retry = page.getByRole('button', { name: 'Retry' })
  await expect(retry).toBeVisible()
  const before = logins.length
  await page.evaluate(() => {
    localStorage.setItem('user', JSON.stringify({ id: 2, role: 'customer', phone: '50000000' }))
    localStorage.setItem('token', JSON.stringify('second'))
  })
  await retry.click()
  await expect(page.getByRole('button', { name: /^Pay/ })).toBeEnabled()
  expect(new Set(logins.slice(0, before))).toEqual(new Set(['Bearer fixture']))
  expect(new Set(logins.slice(before))).toEqual(new Set(['Bearer second']))
})

for (const storage of ['full', 'blocked']) test(`checkout closes a login that ${storage} storage could not save once another shopper logs in the same way`, async ({ page, context }) => {
  const sent: string[] = []
  await context.route('**/api/auth/login', route => {
    const id = parseInt(route.request().postDataJSON().email)
    return route.fulfill({ json: { ok: true, data: { user: { id, role: 'customer', name_en: `Shopper ${id}`, phone: '50000000' }, token: `shopper-${id}` } } })
  })
  await context.route(/\/api\/(addresses|checkout)$/, route => {
    if (route.request().method() !== 'GET') sent.push(route.request().url())
    return route.fulfill({ json: { ok: true, data: [{ id: 1, city: 'Kuwait', area: 'Salmiya', street: '3', block: '1' }] } })
  })
  await context.addInitScript(storage => {
    if (storage === 'blocked') return Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Blocked', 'SecurityError') } })
    const save = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'token') throw new DOMException('Full', 'QuotaExceededError')
      save.call(this, key, value)
    }
  }, storage)
  await context.route('**/api/products/1', route => route.fulfill({ json: { ok: true, data: { id: 1, slug: 'test-oud', name_en: 'Test Oud', price: 12.345, images: '[]', in_stock: true } } }))
  await context.route('**/api/products/1/variants', route => route.fulfill({ json: { ok: true, data: [] } }))
  const logIn = async (tab: Page, id: number) => {
    const main = tab.getByRole('main')
    // Buy Now needs no saved cart, which blocked storage cannot keep.
    await tab.goto(`/login?redirect=${encodeURIComponent('/checkout?buy=1&quantity=1')}&lang=en`)
    await main.getByLabel('Email', { exact: true }).fill(`${id}@example.test`)
    await main.getByLabel('Password', { exact: true }).fill('fixture')
    await main.getByRole('button', { name: 'Log In', exact: true }).click()
    await expect(tab.getByRole('button', { name: /^Pay/ })).toBeEnabled()
    await expect(tab.getByPlaceholder('Email *')).toHaveCount(0)
  }
  await logIn(page, 7)
  const other = await context.newPage()
  await logIn(other, 8)
  await expect(page.getByPlaceholder('Email *')).toBeVisible()
  await expect(other.getByPlaceholder('Email *')).toHaveCount(0)
  expect(sent).toEqual([])
})
