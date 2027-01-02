import { expect, test, type Page } from '@playwright/test'

async function storefront(page: Page, baseURL: string | undefined, lang: string) {
  const requests: string[] = []
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== baseURL) {
      requests.push(url.hostname)
      return route.fulfill({ contentType: 'application/javascript', body: '' })
    }
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { ok: true, data: [], total: 0 } })
    if (url.pathname.startsWith('/imgs/')) return route.fulfill({ status: 204 })
    return route.continue()
  })
  await page.addInitScript(locale => localStorage.setItem('locale', locale), lang)
  const ar = lang === 'ar'
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  return {
    requests, accept: button(ar ? 'قبول' : 'Accept'), reject: button(ar ? 'رفض' : 'Reject'),
    settings: button(ar ? 'إعدادات ملفات تعريف الارتباط' : 'Cookie settings'),
    policy: page.getByRole('region').getByRole('link', { name: ar ? 'سياسة الخصوصية' : 'Privacy policy' }),
  }
}

test('staff visits leave shopper tracking and guest favourites untouched', async ({ page, baseURL }) => {
  const { requests } = await storefront(page, baseURL, 'en')
  const wishlist: string[] = []
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/wishlist')) wishlist.push(request.method())
  })
  await page.addInitScript(() => {
    localStorage.setItem('cookie-consent:v1', 'accepted')
    localStorage.setItem('user', JSON.stringify({ role: 'staff', id: 1, permissions: ['view_orders'] }))
    localStorage.setItem('token', JSON.stringify('fixture'))
    localStorage.setItem('wishlist', '[17]')
  })
  await page.goto('/admin/orders')
  await expect(page.getByText('No orders need work right now.')).toBeVisible()
  expect(requests).toEqual([])
  expect(wishlist).toEqual([])
  expect(await page.evaluate(() => localStorage.getItem('wishlist'))).toBe('[17]')
  await page.goto('/cart')
  await expect.poll(() => requests.slice().sort()).toEqual([
    'analytics.tiktok.com', 'connect.facebook.net', 'www.clarity.ms', 'www.googletagmanager.com',
  ])
})

test('unknown and retired admin addresses never start shopper tracking', async ({ page, baseURL }) => {
  const { requests } = await storefront(page, baseURL, 'en')
  await page.addInitScript(() => {
    localStorage.setItem('cookie-consent:v1', 'accepted')
    localStorage.setItem('user', JSON.stringify({ role: 'staff', id: 1, permissions: ['view_orders'] }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  })
  for (const path of ['/admin/nothing', '/admin/orders/nothing']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: 'Page Not Found' })).toBeVisible()
    expect(requests).toEqual([])
    await expect(page.getByRole('main')).toHaveCount(1)
    await expect(page.getByRole('navigation', { name: 'Admin pages' })).toBeVisible()
  }
  await page.goto('/admin/users')
  await expect(page).toHaveURL(/\/admin\/customers$/)
  await expect(page.getByRole('heading', { name: 'Customers' })).toBeVisible()
  expect(requests).toEqual([])
})

for (const lang of ['ar', 'en']) {
  test(`optional trackers wait for consent and stop on withdrawal in ${lang}`, async ({ page, baseURL }) => {
    // Multiple full loads of the uncompiled dev build.
    test.slow()
    const { requests, accept, reject, settings, policy } = await storefront(page, baseURL, lang)
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/cart')
    await expect(page.getByRole('main')).toBeVisible()
    expect(requests).toEqual([])
    await expect(accept).toBeVisible()
    await expect(reject).toBeVisible()
    const main = page.getByRole('main')
    await page.evaluate(() => document.fonts.ready)
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const before = await main.boundingBox()
    await reject.click()
    await expect(reject).toBeHidden()
    expect(await main.boundingBox()).toEqual(before)
    // Reopening a shorter desktop strip must not clamp the previous scroll position.
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const desktop = await main.boundingBox()
    await settings.press('Enter')
    await expect(accept).toBeVisible()
    expect(await main.boundingBox()).toEqual(desktop)
    await reject.click()
    await page.reload()
    await settings.click()
    await policy.click()
    await expect(page).toHaveURL(/\/terms#privacy$/)
    await expect(main).toContainText('Microsoft Clarity')
    expect(requests).toEqual([])
    await accept.click()
    const domains = ['analytics.tiktok.com', 'connect.facebook.net', 'www.clarity.ms', 'www.googletagmanager.com']
    await expect.poll(() => requests.slice().sort()).toEqual(domains)
    const google = await page.evaluate(() => (window as Window & { dataLayer?: IArguments[] }).dataLayer?.map(args => Array.from(args)))
    expect(google?.slice(0, 2)).toEqual(['denied', 'granted'].map((value, i) => [
      'consent', i ? 'update' : 'default',
      { analytics_storage: value, ad_storage: value, ad_user_data: value, ad_personalization: value },
    ]))
    expect(google).toEqual(expect.arrayContaining([['config', 'G-TEST'], ['config', 'AW-123']]))
    requests.length = 0
    await page.reload()
    await expect.poll(() => requests.slice().sort()).toEqual(domains)
    await expect(accept).toBeHidden()
    await settings.click()
    requests.length = 0
    await page.evaluate(() => {
      window.addEventListener('pagehide', () => navigator.sendBeacon('https://www.google-analytics.com/collect', 'fake'))
    })
    await reject.click()
    await expect(settings).toBeFocused()
    await reloadEntry(page)
    await expect(settings).toBeVisible()
    await expect(accept).toBeHidden()
    expect(requests).toEqual([])
  })
}

async function shoppingActions(page: Page) {
  return page.evaluate(() => {
    const w = window as Window & { dataLayer?: IArguments[]; fbq?: { queue: unknown[][] }; ttq?: unknown[][] }
    return [(w.dataLayer ?? []).map(args => Array.from(args)), w.fbq?.queue ?? [], w.ttq ?? []].map(queue =>
      queue.map(args => args[1]).filter(name => ['contact', 'Contact', 'add_to_cart', 'AddToCart'].includes(String(name))))
  })
}

test('withdrawing consent keeps the selected quantity and keyboard focus', async ({ page, baseURL }) => {
  const { accept, settings, reject, requests } = await storefront(page, baseURL, 'en')
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: { whatsapp: '96500000000' } } }))
  await page.route('**/api/products/test-oud?full=1', route => route.fulfill({ json: { ok: true, data: {
    id: 1, sku: 'TEST', name_en: 'Oud', price: 12, images: '[]', in_stock: true,
  } } }))
  await page.goto('/products/test-oud')
  await accept.click()
  await expect.poll(() => requests.length).toBe(4)
  await page.getByRole('button', { name: 'Increase quantity' }).click({ clickCount: 2 })
  await settings.press('Enter')
  await reject.press('Enter')
  await page.waitForLoadState('networkidle')
  await expect(settings).toBeFocused()
  await page.getByRole('button', { name: 'Add to Cart' }).click()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('cart')!)[0]?.quantity)).toBe(3)
  requests.length = 0
  await settings.click()
  await accept.click()
  await expect(settings).toBeFocused()
  const chat = page.getByRole('link', { name: 'Order on WhatsApp' })
  await chat.evaluate(el => el.addEventListener('click', event => event.preventDefault()))
  await chat.click()
  await page.getByRole('button', { name: 'Add to Cart' }).click()
  await page.getByRole('link', { name: 'Cart', exact: true }).click()
  await expect(page).toHaveURL(/\/cart$/)
  await expect.poll(() => requests.length).toBe(4)
  await expect(page.getByText('72.000 KWD').first()).toBeVisible()
  expect(await shoppingActions(page)).toEqual([['contact', 'add_to_cart'], ['Contact', 'AddToCart'], ['Contact', 'AddToCart']])
  await page.goBack()
  await expect(page.getByRole('button', { name: 'Add to Cart' })).toBeVisible()
  await page.getByRole('button', { name: 'Add to Cart' }).click()
  await expect.poll(() => page.evaluate(() => (window as Window & { ttq?: unknown[][] }).ttq?.filter(args => args[1] === 'AddToCart').length)).toBe(2)
})

for (const revoked of [false, true]) test(`queued actions ${revoked ? 'expire on withdrawal during navigation' : 'survive a native reload once'}`, async ({ page, baseURL, context }) => {
  test.slow()
  const { accept, reject, settings } = await storefront(page, baseURL, 'en')
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: { whatsapp: '96500000000' } } }))
  await page.route('**/api/products/test-oud?full=1', route => route.fulfill({ json: { ok: true, data: {
    id: 1, sku: 'TEST', name_en: 'Oud', price: 12, images: '[]', in_stock: true,
  } } }))
  await page.goto('/products/test-oud')
  await accept.click()
  await settings.click()
  await reject.click()
  await settings.click()
  await accept.click()
  const chat = page.getByRole('link', { name: 'Order on WhatsApp' })
  await chat.evaluate(el => el.addEventListener('click', event => event.preventDefault()))
  await chat.click()
  await page.getByRole('button', { name: 'Add to Cart' }).click()
  if (revoked) {
    const other = await context.newPage()
    await other.goto('/cart')
    await page.route(`${baseURL}/cart`, async route => {
      for (const name of ['Reject', 'Accept']) {
        await other.getByRole('button', { name: 'Cookie settings' }).click()
        await other.getByRole('button', { name, exact: true }).click()
      }
      await route.continue()
    }, { times: 1 })
    await Promise.all([page.waitForEvent('load'), page.getByRole('link', { name: 'Cart', exact: true }).click()])
  } else {
    // A cached page resumes without running the startup script again.
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    })
    await page.getByRole('button', { name: 'Increase quantity' }).click()
    await page.getByRole('button', { name: 'Add to Cart' }).click()
    await reloadEntry(page)
  }
  await expect(settings).toBeVisible()
  if (revoked) {
    expect(await shoppingActions(page)).toEqual([[], [], []])
    return
  }
  expect(await shoppingActions(page)).toEqual([
    ['contact', 'add_to_cart', 'add_to_cart'], ['Contact', 'AddToCart', 'AddToCart'], ['Contact', 'AddToCart', 'AddToCart'],
  ])
  await reloadEntry(page)
  await expect(settings).toBeVisible()
  expect(await shoppingActions(page)).toEqual([[], [], []])
})

test('rejection survives reload if an old grant is read-only', async ({ page, baseURL }) => {
  const { requests, settings, reject } = await storefront(page, baseURL, 'en')
  await page.addInitScript(() => {
    localStorage.setItem('cookie-consent:v1', 'accepted')
    for (const method of ['setItem', 'removeItem'] as const) {
      const original = Storage.prototype[method]
      Storage.prototype[method] = function (key: string, value?: string) {
        if (key === 'cookie-consent:v1') throw new Error('Read only')
        Reflect.apply(original, this, [key, value])
      }
    }
  })
  await page.goto('/cart')
  await expect.poll(() => requests.length).toBe(4)
  await settings.click()
  requests.length = 0
  await reject.click()
  await expect(reject).toBeHidden()
  await reloadEntry(page)
  await expect(settings).toBeVisible()
  await page.waitForLoadState('networkidle')
  expect(requests).toEqual([])
})

test('the product WhatsApp link follows the selected size and reports contact only after consent', async ({ page, baseURL }) => {
  const { accept } = await storefront(page, baseURL, 'en')
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: { whatsapp: '96500000042' } } }))
  await page.route('**/api/products/oud?full=1', route => route.fulfill({ json: { ok: true, data: {
    id: 1, sku: 'TEST', name_en: 'Rose & Oud', price: 5, images: '[]', in_stock: true, has_variants: true,
  } } }))
  await page.route('**/api/products/oud/variants', route => route.fulfill({ json: { ok: true, data: [
    { id: 11, name_en: '15 ml', stock: 3, price: 8.875, list_price: 12 },
    { id: 12, name_en: '2 × 15 ml', stock: 0, price: 9 },
  ] } }))
  await page.setViewportSize({ width: 375, height: 500 })
  await page.goto('/products/oud?utm_source=test')
  const chat = page.locator('a[href^="https://api.whatsapp.com/"]')
  await expect(chat).toHaveAccessibleName('Order on WhatsApp')
  await page.getByRole('button', { name: 'Increase quantity' }).click()
  const link = new URL((await chat.getAttribute('href'))!)
  expect(link.searchParams.get('phone')).toBe('96500000042')
  expect(link.searchParams.get('text')).toBe(`I would like to order Rose & Oud · 15 ml\nQuantity: 2\nPrice: 17.750 KWD\n${baseURL}/products/oud?variant=11`)
  await chat.evaluate(el => el.addEventListener('click', event => event.preventDefault()))
  await chat.click()
  expect(await shoppingActions(page)).toEqual([[], [], []])
  await accept.click()
  await chat.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const target = (await chat.boundingBox())!
  // Continue straight to WhatsApp without waiting for the router to render again.
  const destination = await page.getByRole('button', { name: /2 × 15 ml.*Sold out/ }).evaluate(size => {
    const order = document.querySelector<HTMLAnchorElement>('a[href^="https://api.whatsapp.com/"]')!
    let href = ''
    order.addEventListener('click', () => { href = order.href }, { once: true })
    if (!(size instanceof HTMLButtonElement)) throw new Error('Expected a size button')
    size.click()
    order.click()
    return href
  })
  await expect(page.getByRole('button', { name: /Out of Stock.*2 × 15 ml/ })).toBeDisabled()
  await expect(chat).toHaveAccessibleName('Ask about availability')
  const inquiry = new URL(destination)
  expect(inquiry.searchParams.get('text')).toBe(`Is Rose & Oud · 2 × 15 ml available?\nQuantity: 1\nPrice: 9.000 KWD\n${baseURL}/products/oud?variant=12`)
  expect(await shoppingActions(page)).toEqual([['contact'], ['Contact'], ['Contact']])
  // A replacement header must not move the action out from under the pointer.
  await page.evaluate(async () => { await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame) })
  await page.mouse.click(target.x + target.width / 2, target.y + target.height / 2)
  expect(await shoppingActions(page)).toEqual([['contact', 'contact'], ['Contact', 'Contact'], ['Contact', 'Contact']])

  // On short screens, switching between fixed and in-flow must settle on one position.
  for (const [width, height, fontSize] of [[640, 360, 100], [320, 568, 125]]) {
    await page.setViewportSize({ width, height })
    await page.addStyleTag({ content: `html { font-size: ${fontSize}% !important }` })
    const positions = await chat.evaluate(async link => {
      await document.fonts.ready
      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
      const values = new Set<string>()
      for (let frame = 0; frame < 8; frame++) {
        await new Promise(requestAnimationFrame)
        const { top, height } = link.getBoundingClientRect()
        values.add(`${top}:${height}`)
      }
      return [...values]
    })
    expect(positions).toHaveLength(1)
  }
})

test('Buy Now reports only the direct line after consent, even if delivery arrives first', async ({ page, baseURL }) => {
  const { accept, requests } = await storefront(page, baseURL, 'en')
  await page.addInitScript(() => {
    localStorage.setItem('cart', JSON.stringify([{ product: { id: 2, name_en: 'Musk', price: 10 }, quantity: 3 }]))
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer', phone: '50000000' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  })
  await page.route('**/api/addresses', route => route.fulfill({ json: { ok: true, data: [{ id: 1, area: 'Salmiya' }] } }))
  await page.route('**/api/delivery/estimate', route => route.fulfill({ json: { ok: true, data: { fee: 3, is_fallback: false, kuwait_address: true } } }))
  const product = { id: 1, sku: 'TEST', name_en: 'Oud', price: 12, images: '[]', in_stock: true, available_quantity: 2 }
  await page.route('**/api/products/oud?full=1', route => route.fulfill({ json: { ok: true, data: product } }))
  const release = Promise.withResolvers<void>()
  await page.route('**/api/products/1', async route => {
    await release.promise
    await route.fulfill({ json: { ok: true, data: product } })
  })
  await page.goto('/products/oud')
  await page.getByRole('button', { name: /Increase quantity/ }).click()
  await expect(page.getByRole('button', { name: /Increase quantity/ })).toBeDisabled()
  expect(requests).toEqual([])
  await accept.click()
  const delivery = page.waitForResponse('**/api/delivery/estimate')
  await page.getByRole('link', { name: /Buy Now/ }).click()
  await delivery
  await page.evaluate(() => new Promise(requestAnimationFrame))
  release.resolve()
  await expect(page.getByRole('button', { name: /Pay 27\.000/ })).toBeVisible()
  const events = () => page.evaluate(() => ((window as Window & { dataLayer?: IArguments[] }).dataLayer ?? [])
    .filter(args => args[0] === 'event' && ['begin_checkout', 'add_to_cart'].includes(args[1])).map(args => [args[1], args[2]]))
  await expect.poll(events).toEqual([['begin_checkout', { currency: 'KWD', value: 27, items: [{ item_id: '1', item_name: 'Oud', price: 12, quantity: 2 }] }]])
})

test('TikTok receives the current page and a cart addition only after acceptance', async ({ page, baseURL, browserName }) => {
  const { accept, requests } = await storefront(page, baseURL, 'en')
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: { whatsapp: '96500000000' } } }))
  await page.route('**/api/products/test-oud?full=1', route => route.fulfill({ json: { ok: true, data: {
    id: 1, sku: 'TEST', name_en: 'Oud', price: 12.345, images: '[]', in_stock: true,
  } } }))
  await page.goto('/products/test-oud')
  await page.getByRole('button', { name: 'Increase quantity' }).click()
  expect(requests).toEqual([])
  await accept.click()
  await page.getByRole('button', { name: 'Add to Cart' }).click()
  const chat = page.getByRole('link', { name: 'Order on WhatsApp' })
  await chat.evaluate(el => el.addEventListener('click', event => event.preventDefault()))
  await chat.click()
  const events = await page.evaluate(() => Array.from((window as Window & { ttq?: unknown[] }).ttq ?? []))
  expect(events).toContainEqual(['page'])
  expect(events).toContainEqual(['track', 'Contact'])
  expect(events).toContainEqual(['track', 'AddToCart', expect.objectContaining({
    currency: 'KWD', value: 24.69, contents: [expect.objectContaining({ content_id: 'TEST', quantity: 2 })],
  })])
  if (browserName === 'chromium') {
    const [tab] = await Promise.all([page.context().waitForEvent('page'), chat.click({ button: 'middle' })])
    await expect(tab).toHaveURL(/^https:\/\/api\.whatsapp\.com\//)
    expect(await shoppingActions(page)).toEqual([
      ['add_to_cart', 'contact', 'contact'], ['AddToCart', 'Contact', 'Contact'], ['AddToCart', 'Contact', 'Contact'],
    ])
  }
})

test('page speed reaches GA4 only after acceptance', async ({ page, baseURL, browserName }) => {
  const { accept } = await storefront(page, baseURL, 'en')
  const vitals = () => page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    const layer = (window as Window & { dataLayer?: IArguments[] }).dataLayer ?? []
    return layer.map(args => Array.from(args)).filter(args => args[0] === 'event' && ['LCP', 'CLS', 'INP'].includes(String(args[1])))
  })
  await page.goto('/reset-password?token=private-reset')
  await expect(page.getByLabel('New Password')).toBeVisible()
  expect(await vitals()).toEqual([])
  // web-vitals skips LCP and CLS for pages it sees as hidden when it starts.
  await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }))
  await accept.click()
  await page.waitForLoadState('networkidle')
  await page.getByLabel('New Password').click()
  await page.keyboard.type('fixture-password')
  await expect.poll(async () => (await vitals()).map(args => args[1])).toEqual(expect.arrayContaining(browserName === 'chromium' ? ['CLS', 'LCP', 'INP'] : ['LCP']))
  const [, , params] = (await vitals()).find(args => args[1] === 'LCP')!
  expect(params).toEqual(expect.objectContaining({
    value: expect.any(Number), metric_id: expect.any(String), metric_value: expect.any(Number), metric_delta: expect.any(Number),
    send_to: 'G-TEST', page_location: `${baseURL}/reset-password`,
  }))
  expect(page.url()).not.toContain('private-reset')
  expect(await page.evaluate(() => performance.getEntriesByType('navigation')[0].name)).not.toContain('private-reset')
  await reloadEntry(page)
  await expect(page.getByLabel('New Password')).toBeVisible()
})

// A real reload keeps history state. Playwright's Firefox page.reload() can
// instead create a fresh navigation to the URL without the signed link state.
async function reloadEntry(page: Page) {
  await Promise.all([page.waitForEvent('load', { timeout: 0 }), page.evaluate(() => location.reload())])
}

async function purchases(page: Page) {
  return page.evaluate(() => {
    const w = window as Window & { dataLayer?: IArguments[]; fbq?: { queue: unknown[][] }; ttq?: unknown[][] }
    return {
      google: (w.dataLayer ?? []).map(args => Array.from(args)).filter(args => args[1] === 'purchase'),
      meta: (w.fbq?.queue ?? []).filter(args => args[1] === 'Purchase'),
      tiktok: (w.ttq ?? []).filter(args => args[1] === 'Purchase'),
    }
  })
}

test('a reopened cash receipt shows delivery and payment separately', async ({ page, baseURL }) => {
  test.slow() // Signed landing and three full reloads.
  await storefront(page, baseURL, 'en')
  let data = { status: 'cash_on_delivery', order_status: 'delivery_failed' }
  await page.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data } }))
  await page.goto('/payment/return?status=cash_on_delivery&order_id=731&sig=fixture')
  await expect(page.getByRole('heading', { name: 'Not delivered' })).toBeVisible()
  await expect(page.getByText('Payment: Pending')).toBeVisible()
  data = { status: 'cash_on_delivery', order_status: 'delivered' }
  await reloadEntry(page)
  await expect(page.getByRole('heading', { name: 'Delivered' })).toBeVisible()
  await expect(page.getByText('Payment: Pending')).toBeVisible()
  data = { status: 'cash_on_delivery', order_status: 'returned' }
  await reloadEntry(page)
  await expect(page.getByRole('heading', { name: 'Returned' })).toBeVisible()
  await expect(page.getByText('No payment due', { exact: true })).toBeVisible()
  data = { status: 'cash_paid', order_status: 'returned' }
  await reloadEntry(page)
  await expect(page.getByRole('heading', { name: 'Returned' })).toBeVisible()
  await expect(page.getByText('Payment: Paid')).toBeVisible()
})

test('a failed cash order lookup can recover on reload without a false purchase', async ({ page, baseURL }) => {
  const { accept } = await storefront(page, baseURL, 'en')
  await page.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: { status: 'cash_on_delivery' } } }))
  let available = false
  await page.route('**/api/payment/order-items?*', route => available
    ? route.fulfill({ json: { ok: true, data: { order_id: 731, total: 15.345, items: [] } } })
    : route.fulfill({ status: 404, json: { ok: false, error: 'Order not found' } }))
  await page.goto('/payment/return?status=cash_on_delivery&order_id=731&sig=fixture')
  await expect(page.getByRole('heading', { name: 'Order confirmed' })).toBeVisible()
  await accept.click()
  await page.waitForLoadState('networkidle')
  expect(await purchases(page)).toEqual({ google: [], meta: [], tiktok: [] })
  available = true
  await reloadEntry(page)
  await expect.poll(async () => (await purchases(page)).google).toEqual([
    ['event', 'purchase', expect.objectContaining({ transaction_id: '731', value: 15.345 })],
  ])
})

test('reaccepting during a purchase lets only the fresh page report it', async ({ page, baseURL }) => {
  test.slow() // Signed landing, clean document, then a new grant.
  const { accept, reject, settings } = await storefront(page, baseURL, 'en')
  await page.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: { status: 'cash_on_delivery' } } }))
  await page.route('**/api/payment/order-items?*', route => route.fulfill({ json: { ok: true, data: { order_id: 731, total: 12, items: [] } } }))
  await page.goto('/payment/return?status=cash_on_delivery&order_id=731&sig=fixture')
  await expect(page.getByRole('heading', { name: 'Order confirmed' })).toBeVisible()
  // Pause dispatch as if another tab were still checking this purchase.
  await page.evaluate(() => {
    void navigator.locks.request('purchase:731', () => new Promise<void>(resolve => {
      window.addEventListener('release-purchase', () => resolve(), { once: true })
    }))
  })
  await accept.click()
  await expect.poll(() => page.evaluate(async () => (await navigator.locks.query()).pending?.length)).toBe(1)
  await settings.click()
  await reject.click()
  await settings.click()
  // Finish the old document's queued work before allowing the new one to load.
  let release!: () => void
  const released = new Promise<void>(resolve => { release = resolve })
  await page.exposeFunction('purchaseReleased', release)
  await accept.evaluate(button => button.addEventListener('click', () => {
    window.dispatchEvent(new Event('release-purchase'))
    void navigator.locks.request('purchase:731', () => (window as Window & { purchaseReleased?: () => void }).purchaseReleased?.())
  }, { once: true }))
  await page.route('**/payment/return?*', async route => {
    await released
    await route.continue()
  }, { times: 1 })
  await Promise.all([page.waitForEvent('load'), accept.click()])
  await expect.poll(async () => Object.values(await purchases(page)).map(queue => queue.length)).toEqual([1, 1, 1])
})

for (const destination of ['stay', 'Track order', 'View Orders']) test(`renewing consent keeps an online review draft and reports after dismissal: ${destination}`, async ({ page, baseURL, context }) => {
  test.slow()
  await storefront(page, baseURL, 'en')
  const signedIn = destination === 'View Orders'
  if (signedIn) await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'customer' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  })
  await page.route('**/api/orders/731/tracking?sig=fixture', route => route.fulfill({ json: { ok: true, data: { id: 731, status: 'placed', steps: [] } } }))
  await page.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: { status: 'success' } } }))
  await page.route('**/api/payment/order-items?*', route => route.fulfill({ json: { ok: true, data: {
    order_id: 731, total: 12, items: [{ product_id: 1, name_en: 'Oud', sku: 'TEST', quantity: 1, unit_price: 12 }],
  } } }))
  await page.goto('/payment/return?status=success&order_id=731&sig=fixture')
  const comment = page.getByLabel('Your comment (optional)')
  await comment.fill('Gift for a friend')
  const other = await context.newPage()
  await other.goto('/cart')
  // The initial purchase lookup fails after the review form has loaded.
  await page.route('**/api/payment/order-items?*', route => route.fulfill({ status: 404, json: { ok: false } }), { times: 1 })
  const lookup = page.waitForResponse('**/api/payment/order-items?*')
  await other.getByRole('button', { name: 'Accept', exact: true }).click()
  expect((await lookup).status()).toBe(404)
  for (const name of ['Reject', 'Accept']) {
    await other.getByRole('button', { name: 'Cookie settings' }).click()
    const changed = page.evaluate(() => new Promise<void>(resolve => window.addEventListener('storage', event => {
      if (event.key === 'cookie-consent:v1') resolve()
    })))
    await other.getByRole('button', { name, exact: true }).click()
    await changed
    await expect(comment).toHaveValue('Gift for a friend')
  }
  const review = new Promise<import('@playwright/test').Route>(resolve => page.route(signedIn ? '**/api/reviews' : '**/api/reviews/guest', route => resolve(route)))
  await page.getByRole('button', { name: '5 out of 5 stars' }).click()
  await page.getByRole('button', { name: 'Submit Review' }).click()
  const post = await review
  expect(post.request().postDataJSON()).toMatchObject({ comment: 'Gift for a friend', rating: 5 })
  await page.getByRole('button', { name: 'Close', exact: true }).first().click()
  await expect(comment).toBeHidden()
  const countdown = page.getByText(/Opening order tracking in|Opening your orders in/)
  if (destination === 'stay') {
    await expect(countdown).toBeHidden()
  } else {
    await page.getByRole(signedIn ? 'button' : 'link', { name: destination, exact: true }).click()
    await expect(page).toHaveURL(signedIn ? /\/profile$/ : /\/orders\/731\/tracking$/)
  }
  await Promise.all([
    page.waitForEvent('load', { timeout: 15000 }),
    post.fulfill({ json: { ok: true, data: {} } }),
  ])
  await expect.poll(async () => Object.values(await purchases(page)).map(queue => queue.length)).toEqual([1, 1, 1])
  if (destination === 'stay') await expect(countdown).toBeVisible()
  else await expect(page.getByRole('heading', { name: signedIn ? 'My Profile' : /#731/ })).toBeVisible()
  await expect(comment).toBeHidden()
})

test('a first grant reports an online purchase while a review is still submitting', async ({ page, baseURL }) => {
  const { accept } = await storefront(page, baseURL, 'en')
  await page.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: { status: 'success' } } }))
  await page.route('**/api/payment/order-items?*', route => route.fulfill({ json: { ok: true, data: {
    order_id: 731, total: 12, items: [{ product_id: 1, name_en: 'Oud', sku: 'TEST', quantity: 1, unit_price: 12 }],
  } } }))
  const review = new Promise<import('@playwright/test').Route>(resolve => page.route('**/api/reviews/guest', route => resolve(route)))
  await page.goto('/payment/return?status=success&order_id=731&sig=fixture')
  await page.getByRole('button', { name: '5 out of 5 stars' }).click()
  await page.getByRole('button', { name: 'Submit Review' }).click()
  const post = await review
  await page.getByRole('button', { name: 'Close', exact: true }).first().click()
  await accept.click()
  await expect.poll(async () => Object.values(await purchases(page)).map(queue => queue.length)).toEqual([1, 1, 1])
  await post.fulfill({ json: { ok: true, data: {} } })
  await expect(page.getByText('Opening order tracking in')).toBeVisible()
  expect(Object.values(await purchases(page)).map(queue => queue.length)).toEqual([1, 1, 1])
})

test('a guest can open order tracking in a new tab', async ({ page, baseURL, browserName }) => {
  test.slow() // Both tabs load a signed URL and then the cleaned document.
  await storefront(page, baseURL, 'en')
  await page.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: { status: 'cash_on_delivery' } } }))
  await page.context().route('**/api/orders/731/tracking*', route => route.request().url().endsWith('?sig=fixture') ? route.fulfill({ json: { ok: true, data: {
    id: 731, status: 'dispatched', steps: [],
  } } }) : route.fulfill({ status: 404, json: { ok: false } }))
  await page.goto('/payment/return?status=cash_on_delivery&order_id=731&sig=fixture')
  const link = page.getByRole('link', { name: 'Track order' })
  await expect(link).toBeVisible({ timeout: 15000 })
  const [tab] = await Promise.all([
    page.context().waitForEvent('page'),
    link.click(browserName === 'chromium' ? { button: 'middle' } : { modifiers: ['Control'] }),
  ])
  await expect(tab.locator('[aria-current="step"]')).toHaveText(/Dispatched/, { timeout: 15000 })
  expect(tab.url()).not.toContain('fixture')
})

test('out of stock mobile controls cannot add a product by keyboard', async ({ page, baseURL }) => {
  await storefront(page, baseURL, 'en')
  await page.setViewportSize({ width: 375, height: 812 })
  await page.route('**/api/products/test-oud?full=1', route => route.fulfill({ json: { ok: true, data: {
    id: 1, sku: 'TEST', name_en: 'Oud', price: 12, images: '[]', in_stock: false,
  } } }))
  await page.goto('/products/test-oud')
  const buttons = page.locator('.mobile-purchase button')
  await expect(buttons).toHaveCount(3)
  for (const button of await buttons.all()) await expect(button).toBeDisabled()
})

for (const status of ['cash_on_delivery', 'cash_paid', 'success']) {
  test(`a ${status} order is reported once to each tracker after consent`, async ({ page, baseURL }) => {
    const { accept } = await storefront(page, baseURL, 'en')
    await page.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: { status } } }))
    await page.route('**/api/payment/order-items?*', route => route.fulfill({ json: { ok: true, data: {
      order_id: 731, total: 27.69, items: [{ product_id: 1, sku: 'TEST', quantity: 2, unit_price: 12.345, name_en: 'Oud', name_ar: 'عود', variant_name_en: null, variant_name_ar: null }],
    } } }))
    await page.goto(`/payment/return?status=${status}&order_id=731&sig=fixture`)
    await expect(page.getByText('#731').first()).toBeVisible()
    expect(await purchases(page)).toEqual({ google: [], meta: [], tiktok: [] })
    // The review dialog covers the strip until the shopper closes it.
    if (status === 'success') await page.getByRole('button', { name: 'Close' }).first().click()
    await accept.click()
    await expect.poll(async () => (await purchases(page)).tiktok.length).toBe(1)
    expect(page.url()).not.toContain('sig=')
    const item = { item_id: '1', item_name: 'Oud', price: 12.345, quantity: 2 }
    expect(await purchases(page)).toEqual({
      google: [['event', 'purchase', { transaction_id: '731', currency: 'KWD', value: 27.69, items: [item] }]],
      meta: [['track', 'Purchase', {
        value: 27.69, currency: 'KWD', content_type: 'product', content_ids: ['TEST'], contents: [{ id: 'TEST', quantity: 2, item_price: 12.345 }],
      }, { eventID: '731' }]],
      tiktok: [['track', 'Purchase', {
        value: 27.69, currency: 'KWD', content_type: 'product',
        contents: [{ content_id: 'TEST', content_type: 'product', content_name: 'Oud', price: 12.345, quantity: 2 }],
      }, { event_id: '731' }]],
    })
    await reloadEntry(page)
    await expect(page.getByText('#731').first()).toBeVisible()
    await page.waitForLoadState('networkidle')
    expect(await purchases(page)).toEqual({ google: [], meta: [], tiktok: [] })
  })
}

test('the cookie prompt stays at the bottom of the screen when the footer contains fixed elements', async ({ page, baseURL }) => {
  const { reject, settings } = await storefront(page, baseURL, 'en')
  await page.goto('/cart')
  // Safari before 18.4 lays out every size container this way.
  await page.addStyleTag({ content: '.store-footer { contain: layout }' })
  const prompt = page.getByRole('region', { name: 'Cookie settings' })
  const gap = () => prompt.evaluate(el => innerHeight - el.getBoundingClientRect().bottom)
  await expect.poll(gap).toBe(24)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(gap).toBe(0)
  await reject.click()
  await settings.press('Enter')
  await expect(prompt).toBeFocused()
  expect(await gap()).toBe(0)
  await reject.press('Enter')
  await expect(settings).toBeFocused()
})

for (const lang of ['ar', 'en']) {
  test(`both consent choices fit with enlarged text in ${lang}`, async ({ page, baseURL }) => {
    const { accept, reject } = await storefront(page, baseURL, lang)
    await page.addInitScript(() => localStorage.setItem('theme', 'dark'))
    await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: { whatsapp: '96500000000' } } }))
    await page.route('**/api/products/test-oud?full=1', route => route.fulfill({ json: { ok: true, data: {
      id: 1, sku: 'TEST', name_en: 'Oud', name_ar: 'عود', price: 12, list_price: 14, images: '[]', in_stock: true,
    } } }))
    await page.goto('/products/test-oud')
    await expect(accept).toBeVisible()
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' })
    await page.evaluate(() => document.fonts.ready)
    for (const width of [768, 375]) {
      await page.setViewportSize({ width, height: 812 })
      await expect(accept).toBeInViewport({ ratio: 1 })
      await expect(reject).toBeInViewport({ ratio: 1 })
      const strip = page.locator('.cookie-strip')
      expect(await strip.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
      const bar = page.locator('.mobile-purchase')
      if (width === 375) {
        await expect(bar).toBeVisible()
        const remaining = await page.evaluate(() => {
          const purchase = document.querySelector('.mobile-purchase')!
          const fixed = getComputedStyle(purchase).position === 'fixed'
          const top = (fixed ? purchase : document.querySelector('.cookie-strip')!).getBoundingClientRect().top
          return top - document.querySelector('header')!.getBoundingClientRect().height
        })
        expect(remaining).toBeGreaterThan(200)
      }
    }
    for (const [width, height] of [[320, 400], [667, 375], [740, 360], [667, 520]]) {
      await page.setViewportSize({ width, height })
      const order = page.getByRole('link', { name: lang === 'ar' ? 'اطلب عبر واتساب' : 'Order on WhatsApp' })
      await order.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
      await order.click({ trial: true })
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
      await expect(page.locator('a.store-float')).toHaveCount(0)
      await page.locator('button.store-float').click({ trial: true })
    }
    await page.setViewportSize({ width: 320, height: 320 })
    await page.evaluate(() => localStorage.setItem('cart', JSON.stringify([{ product: { id: 1, price: 12, images: '[]', name_en: 'Oud', name_ar: 'عود' }, quantity: 1 }])))
    await page.goto('/cart')
    await expect(page.locator('.mobile-purchase')).toBeVisible()
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' })
    await page.evaluate(() => document.fonts.ready)
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await expect(page.locator('button.store-float')).toBeVisible()
    await page.locator('a.store-float').click({ trial: true })
    await page.locator('button.store-float').click()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
    await reject.click()
  })

  test(`fixed shopping controls stay clickable with and without the strip in ${lang}`, async ({ page, baseURL }) => {
    // Six full loads of the uncompiled dev build.
    test.slow()
    const { reject } = await storefront(page, baseURL, lang)
    await page.setViewportSize({ width: 375, height: 812 })
    const product = { id: 1, sku: 'TEST', name_en: 'Oud', name_ar: 'عود', price: 12, images: '[]', in_stock: true }
    await page.addInitScript(item => {
      if (!localStorage.getItem('cart')) localStorage.setItem('cart', JSON.stringify([{ product: item, quantity: 1 }]))
    }, product)
    await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: {
      whatsapp: '96500000000', deliveryFee: 0, cashOrderLimit: 100,
      deliveryEstimate: { en: 'Within 24 hours', ar: 'خلال يوم' }, announcement: { enabled: false },
    } } }))
    await page.route('**/api/products/test-oud?full=1', route => route.fulfill({ json: { ok: true, data: product } }))
    const ar = lang === 'ar'
    const controls: Array<[string, 'button' | 'link', string | RegExp]> = [
      ['/products/test-oud', 'button', ar ? 'أضف إلى السلة' : 'Add to Cart'],
      ['/cart', 'link', ar ? /إتمام الشراء/ : /Checkout/],
      ['/checkout', 'button', ar ? /^دفع/ : /^Pay/],
    ]
    const top = page.getByRole('button', { name: ar ? 'العودة إلى أعلى الصفحة' : 'Back to top' })
    for (const choice of ['open', 'closed']) {
      for (const [path, role, name] of controls) {
        await page.goto(path)
        await expect(page.locator('.mobile-purchase')).toBeVisible()
        if (path === '/products/test-oud') {
          const chat = page.getByRole('link', { name: ar ? 'اطلب عبر واتساب' : 'Order on WhatsApp' })
          await chat.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await chat.click({ trial: true })
        }
        // The fixture pages are too short for BackToTop, which needs one screen of scroll.
        await page.addStyleTag({ content: 'main { min-height: 300vh }' })
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
        await expect(top).toBeVisible()
        const targets = [
          page.locator('.mobile-purchase').getByRole(role, { name }).first(),
          path === '/products/test-oud'
            ? page.getByRole('link', { name: ar ? /اشتر الآن/ : /Buy Now/ })
            : page.getByRole('link', { name: ar ? 'تحدث عبر واتساب' : 'Chat on WhatsApp' }),
          top,
          ...(choice === 'open' ? [reject] : []),
        ]
        for (const target of targets) {
          await expect(target).toBeVisible()
          await expect.poll(() => target.evaluate(element => {
            const box = element.getBoundingClientRect()
            return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
          }), `${choice} ${path} ${await target.getAttribute('aria-label') ?? await target.textContent()}`).toBe(true)
        }
      }
      if (choice === 'open') await reject.click()
    }
  })
}
