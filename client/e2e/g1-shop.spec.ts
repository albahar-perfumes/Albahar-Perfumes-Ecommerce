import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test'

const rosewood = { id: 1, sku: 'WOOD', slug: 'rosewood', name_en: 'Rosewood', name_ar: 'خشب الورد', price: 5.5, has_variants: true, in_stock: true, category_id: 1, images: '[]' }
const rosewoodIdentity = { sku: 'WOOD', name_en: 'Rosewood', name_ar: 'خشب الورد' }
const musk = { ...rosewood, id: 2, sku: 'MUSK', slug: 'musk', name_en: 'Musk', name_ar: 'مسك', price: 8, has_variants: false }
const sizes = [{ id: 11, product_id: 1, name_en: '15 ml', name_ar: '١٥ مل', price: 5.5, stock: 1 },
  { id: 12, product_id: 1, name_en: '30 ml', name_ar: '٣٠ مل', price: 11, list_price: 12, stock: 3 }]

test.beforeEach(async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    localStorage.setItem('locale', 'en')
    localStorage.setItem('cookie-consent:v1', 'rejected')
  })
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== baseURL) return route.abort()
    const path = url.pathname
    let data: unknown
    if (path === '/api/products') {
      const ids = url.searchParams.get('ids')?.split(',').map(Number)
      data = [rosewood, musk].filter(p => !ids || ids.includes(p.id))
    } else if (path === '/api/products/rosewood') data = url.searchParams.has('full') ? { ...rosewood, related: [musk], reviews: [] } : rosewood
    else if (path === '/api/products/rosewood/variants') data = sizes
    else if (path === '/api/categories') data = [{ id: 1, slug: 'oils', name_en: 'Oils', name_ar: 'أدهان' }]
    else if (path === '/api/products/cart') {
      const { items } = route.request().postDataJSON() as { items: { variant_id?: number }[] }
      data = { lines: items.map(i => sizes.find(s => s.id === i.variant_id) ?? musk) }
    } else if (path.startsWith('/imgs/')) return route.fulfill({ status: 204 })
    else if (path.startsWith('/api/')) data = []
    else return route.continue()
    return route.fulfill({ json: { ok: true, data, total: Array.isArray(data) ? data.length : 0 } })
  })
})

test('a product lists its documents with links to open and download, and shows no section without any', async ({ page }) => {
  await page.goto('/products/rosewood')
  await expect(page.getByRole('heading', { name: 'Customer Reviews' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Product documents' })).toHaveCount(0)
  await page.route('**/api/products/rosewood?full=1', route => route.fulfill({ json: { ok: true, data: { ...rosewood,
    documents: [{ id: 'abc', title_ar: 'دليل', title_en: 'Care guide', size: 1572864 }] } } }))
  await page.reload()
  const row = page.getByRole('listitem').filter({ hasText: 'Care guide' })
  await expect(row).toContainText('PDF · 1.5 MB')
  const open = row.getByRole('link', { name: 'Open Care guide (opens in a new tab)' })
  await expect(open).toHaveAttribute('href', '/documents/abc?lang=en')
  await expect(open).toHaveAttribute('target', '_blank')
  await expect(row.getByRole('link', { name: 'Download Care guide' })).toHaveAttribute('href', '/documents/abc?lang=en&download')
})

test('cards show the approved average and count, keep unrated sizes and respect stock', async ({ page }) => {
  await page.route('**/api/products?*', route => route.fulfill({ json: { ok: true, total: 3, data: [
    { ...musk, volume: '12ML', list_price: 10, rating_average: 4.75, review_count: 24 },
    { ...rosewood, rating_average: null, review_count: 0 },
    { ...musk, id: 3, slug: 'oud', name_en: 'Oud', in_stock: false, rating_average: 5, review_count: 1 },
  ] } }))
  await page.goto('/products')
  const cards = page.getByRole('article')
  const rated = cards.filter({ has: page.getByRole('heading', { name: 'Musk' }) })
  await expect(rated.getByRole('img', { name: 'Rating: 4.8 out of 5. Reviews: 24' })).toContainText('4.8 (24)')
  await expect(rated).toContainText('12 ml')
  await expect(rated.locator('del')).toHaveText('10.000 KWD')
  await expect(rated.getByRole('link')).toHaveAccessibleName(/Original price.*10\.000 KWD.*Sale price.*8\.000 KWD/)
  await expect(rated.getByText('8.000 KWD', { exact: true })).toBeVisible()
  const unrated = cards.filter({ has: page.getByRole('heading', { name: 'Rosewood' }) })
  await expect(unrated).toContainText('Choose size')
  await expect(unrated.getByRole('img')).toHaveCount(0)
  await expect(unrated).not.toContainText(/reviews|\(0\)/i)
  await expect(unrated).not.toContainText(/Original price|Sale price/)
  const sold = cards.filter({ has: page.getByRole('heading', { name: 'Oud' }) })
  await expect(sold).toContainText('Sold Out')
  await expect(sold.getByRole('button', { name: 'Save Oud' })).toBeVisible()
  await expect(sold.getByRole('button', { name: 'Add Oud to cart' })).toHaveCount(0)
  await rated.getByRole('button', { name: 'Add Musk to cart' }).click()
  await expect(rated.getByRole('status')).toHaveText('Added to cart')
})

async function signInShopper(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 7, role: 'customer' }))
    localStorage.setItem('token', JSON.stringify('fixture'))
  })
}

async function submitReview(page: Page) {
  await signInShopper(page)
  await page.route('**/api/reviews/mine?*', route => route.fulfill({ json: { ok: true, data: null } }))
  const requests: Route[] = []
  await page.route('**/api/reviews', route => { requests.push(route) })
  await page.goto('/products/rosewood')
  await page.getByRole('button', { name: '4 out of 5 stars', disabled: false }).click()
  const comment = page.getByRole('textbox', { name: 'Your Review (optional)' })
  await comment.fill('Cedar and rose')
  const submit = page.getByRole('button', { name: /Submit Review|Submitting/ })
  await submit.press('Enter')
  await expect.poll(() => requests.length).toBe(1)
  return { requests, comment, submit }
}

test('a review that fails after Cart and Back can be retried with the original draft', async ({ page }) => {
  const { requests, comment, submit } = await submitReview(page)
  await page.getByRole('banner').getByRole('link', { name: 'Cart' }).click()
  await expect(page.getByRole('heading', { name: 'Your Cart', exact: true })).toBeVisible()
  await page.goBack()
  await expect(page.getByText('No reviews yet')).toBeVisible()
  await requests[0].fulfill({ status: 503, json: { ok: false } })
  await expect(page.getByRole('alert')).toHaveText('Failed to submit review')
  await expect(comment).toHaveValue('Cedar and rose')
  await expect(page.getByRole('button', { name: '4 out of 5 stars', pressed: true })).toBeVisible()
  await submit.click()
  await expect.poll(() => requests.length).toBe(2)
  expect(requests[1].request().postDataJSON()).toMatchObject({ product_id: 1, rating: 4, comment: 'Cedar and rose' })
  await requests[1].fulfill({ status: 201, json: { ok: true, data: {} } })
  await expect(page.getByText('We received your review. It will appear once approved.')).toBeVisible()
})

async function openCartAndGoBack(page: Page) {
  await page.getByRole('banner').getByRole('link', { name: 'Cart' }).click()
  await expect(page.getByRole('heading', { name: 'Your Cart', exact: true })).toBeVisible()
  await page.goBack()
}

test('a review that was never sent is still there after Cart and Back, and is gone once sent', async ({ page }) => {
  await signInShopper(page)
  let mine: 'approved' | null = null
  await page.route('**/api/reviews/mine?*', route => route.fulfill({ json: { ok: true, data: mine } }))
  const sent: unknown[] = []
  await page.route('**/api/reviews', route => {
    sent.push(route.request().postDataJSON())
    return route.fulfill({ status: 201, json: { ok: true, data: {} } })
  })
  await page.goto('/products/rosewood')
  const comment = page.getByRole('textbox', { name: 'Your Review (optional)' })
  await page.getByRole('button', { name: '4 out of 5 stars' }).click()
  await comment.fill('fresh roses')
  await page.route('**/api/products/rosewood?full=1', route => route.fulfill({ json: { ok: true, data: { ...rosewood, name_en: 'Rosewood Oil' } } }))
  await openCartAndGoBack(page)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rosewood Oil')
  await expect(comment).toHaveValue('fresh roses')
  await expect(page.getByRole('button', { name: '4 out of 5 stars', pressed: true })).toBeVisible()
  await page.getByRole('button', { name: 'Submit Review' }).click()
  await expect(page.getByText('We received your review. It will appear once approved.')).toBeVisible()
  expect(sent).toEqual([{ product_id: 1, rating: 4, comment: 'fresh roses', expected_product: rosewoodIdentity }])
  mine = 'approved'
  await openCartAndGoBack(page)
  await expect(page.getByText('You already reviewed this product')).toBeVisible()
  // The shop can remove a review later. The form then starts empty.
  mine = null
  await openCartAndGoBack(page)
  await expect(comment).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Submit Review' })).toBeDisabled()
})

test('changes to a review that failed to send are still there after Cart and Back', async ({ page }) => {
  const { requests, comment, submit } = await submitReview(page)
  await requests[0].fulfill({ status: 503, json: { ok: false } })
  await expect(page.getByRole('alert')).toHaveText('Failed to submit review')
  await page.getByRole('button', { name: '2 out of 5 stars' }).click()
  await comment.fill('Too sharp')
  await openCartAndGoBack(page)
  await expect(comment).toHaveValue('Too sharp')
  await expect(page.getByRole('button', { name: '2 out of 5 stars', pressed: true })).toBeVisible()
  await submit.click()
  await expect.poll(() => requests.length).toBe(2)
  expect(requests[1].request().postDataJSON()).toEqual({ product_id: 1, rating: 2, comment: 'Too sharp', expected_product: rosewoodIdentity })
})

test('a review draft stays with its product and its shopper', async ({ page, context }) => {
  await serveAccounts(context)
  await page.route('**/api/auth/logout', route => route.fulfill({ json: { ok: true, data: null } }))
  await page.route('**/api/reviews/mine?*', route => route.fulfill({ json: { ok: true, data: null } }))
  await page.route('**/api/products/musk?full=1', route => route.fulfill({ json: { ok: true, data: { ...musk, related: [], reviews: [] } } }))
  await page.goto('/')
  await logInUnheard(page, shopper(7, 'Noura'))
  await page.goto('/products/rosewood')
  const comment = page.getByRole('textbox', { name: 'Your Review (optional)' }), main = page.getByRole('main')
  const submit = page.getByRole('button', { name: 'Submit Review' }), title = page.getByRole('heading', { level: 1 })
  await page.getByRole('button', { name: '4 out of 5 stars' }).click()
  await comment.fill('Noura on Rosewood')
  await main.getByRole('article').getByRole('link', { name: /Musk/ }).click()
  await expect(title).toHaveText('Musk')
  await expect(comment).toHaveValue('')
  await expect(submit).toBeDisabled()
  await page.goBack()
  await expect(title).toHaveText('Rosewood')
  await expect(comment).toHaveValue('Noura on Rosewood')
  // Every step from here stays in the same document, so the draft is still in memory.
  await page.evaluate(() => { document.documentElement.dataset.same = 'yes' })
  await page.getByRole('banner').getByRole('button', { name: 'Menu' }).click()
  await page.getByRole('button', { name: 'Log Out' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
  await expect(page).toHaveURL(url => url.pathname === '/')
  await page.goBack()
  await expect(main.getByText('Please log in to leave a review')).toBeVisible()
  await page.getByRole('banner').getByRole('button', { name: 'Menu' }).click()
  await page.getByRole('link', { name: 'Log In' }).click()
  await main.getByLabel('Email', { exact: true }).fill('8@example.test')
  await main.getByLabel('Password', { exact: true }).fill('fixture')
  await main.getByRole('button', { name: 'Log In', exact: true }).click()
  await expect(page).toHaveURL(url => url.pathname === '/')
  await page.goBack()
  await expect(page).toHaveURL(/\/login/)
  await page.goBack()
  await expect(title).toHaveText('Rosewood')
  await expect(comment).toHaveValue('')
  await expect(submit).toBeDisabled()
  expect(await page.evaluate(() => document.documentElement.dataset.same)).toBe('yes')
})

test('a replacement while writing a review is distinct from a duplicate', async ({ page }) => {
  const { requests } = await submitReview(page)
  expect(requests[0].request().postDataJSON().expected_product).toEqual(rosewoodIdentity)
  await requests[0].fulfill({ status: 409, json: { ok: false, error: 'REVIEW_PRODUCT_CHANGED' } })
  await expect(page.getByText('This product has changed. Your review was not saved.')).toBeFocused()
  await page.route('**/api/products/rosewood?full=1', route => route.fulfill({ json: { ok: true, data: { ...musk, id: rosewood.id } } }))
  await openCartAndGoBack(page)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Musk')
  await expect(page.getByRole('textbox', { name: 'Your Review (optional)' })).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Submit Review' })).toBeDisabled()
})

for (const id of [musk.id, rosewood.id]) test(`a review for Rosewood is cleared when Musk takes over its address with id ${id}`, async ({ page }) => {
  await signInShopper(page)
  await page.route('**/api/reviews/mine?*', route => route.fulfill({ json: { ok: true, data: null } }))
  await page.goto('/products/rosewood')
  const comment = page.getByRole('textbox', { name: 'Your Review (optional)' })
  await expect(comment).toBeVisible()
  await page.getByRole('banner').getByRole('link', { name: 'Cart' }).click()
  await expect(page.getByRole('heading', { name: 'Your Cart', exact: true })).toBeVisible()
  const gate = Promise.withResolvers<void>()
  await page.route('**/api/products/rosewood?full=1', async route => {
    await gate.promise
    await route.fulfill({ json: { ok: true, data: { ...musk, id, reviews: [] } } })
  })
  await page.route('**/api/products/rosewood/variants', route => route.fulfill({ json: { ok: true, data: [] } }))
  await page.goBack()
  await page.getByRole('button', { name: '4 out of 5 stars' }).click()
  await comment.fill('Loved Rosewood')
  gate.resolve()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Musk')
  await expect(comment).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Submit Review' })).toBeDisabled()
})

test('a review saved in Cart stays private and cannot be resubmitted after Back', async ({ page }) => {
  const { requests, submit } = await submitReview(page)
  await page.getByRole('banner').getByRole('link', { name: 'Cart' }).click()
  await expect(page.getByRole('heading', { name: 'Your Cart', exact: true })).toBeVisible()
  const saved = page.waitForResponse('**/api/reviews')
  await requests[0].fulfill({ status: 201, json: { ok: true, data: {} } })
  await (await saved).finished()
  const list = Promise.withResolvers<void>()
  await page.route('**/api/products/rosewood?full=1', async route => { await list.promise; await route.fallback() })
  await page.goBack()
  const received = page.getByText('We received your review. It will appear once approved.')
  await expect(received).toBeVisible()
  const answered = page.waitForEvent('requestfinished', request => request.url().endsWith('/api/products/rosewood?full=1'))
  list.resolve()
  await answered
  await expect(page.getByText('No reviews yet')).toBeVisible()
  await expect(received).toBeVisible()
  await expect(submit).toHaveCount(0)
  await expect(page.getByText('Cedar and rose')).toHaveCount(0)
  expect(requests).toHaveLength(1)
})

test('keyboard review submission keeps focus for a retry and moves it to the result', async ({ page }) => {
  const { requests, submit } = await submitReview(page)
  await expect(submit).toBeFocused()
  await expect(submit).toHaveAttribute('aria-busy', 'true')
  await expect(submit).toHaveAttribute('aria-disabled', 'true')
  await page.keyboard.press('Enter')
  await page.keyboard.down('Space')
  await requests[0].fulfill({ status: 503, json: { ok: false } })
  await expect(page.getByRole('alert')).toHaveText('Failed to submit review')
  await page.keyboard.up('Space')
  await expect(submit).toBeFocused()
  await expect(submit).toBeEnabled()
  expect(requests).toHaveLength(1)
  await page.keyboard.down('Space')
  await page.keyboard.press('Enter')
  await expect.poll(() => requests.length).toBe(2)
  await requests[1].fulfill({ status: 503, json: { ok: false } })
  await expect(submit).toBeEnabled()
  await page.keyboard.up('Space')
  await expect(page.getByRole('alert')).toBeVisible()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect.poll(() => requests.length).toBe(3)
  await requests[2].fulfill({ status: 409, json: { ok: false } })
  const notice = page.getByText('You already reviewed this product')
  await expect(notice).toBeFocused()
  await page.keyboard.press('Enter')
  // End can still be scrolling when the response replaces the button.
  await page.evaluate(() => new Promise<void>(resolve => {
    let timer: number
    function onScroll() {
      clearTimeout(timer)
      timer = window.setTimeout(() => { window.removeEventListener('scroll', onScroll); resolve() }, 150)
    }
    window.addEventListener('scroll', onScroll)
    onScroll()
  }))
  await expect(notice).toBeInViewport({ ratio: 1 })
  expect(requests).toHaveLength(3)
})

test('a successful review leaves focus alone after the shopper leaves the form', async ({ page }) => {
  const { requests } = await submitReview(page)
  const cart = page.getByRole('banner').getByRole('link', { name: 'Cart' })
  await cart.focus()
  await requests[0].fulfill({ status: 201, json: { ok: true, data: {} } })
  await expect(page.getByText('We received your review. It will appear once approved.')).toBeVisible()
  await expect(cart).toBeFocused()
})

test('the product page uses approved totals and keeps a pending review private across reloads', async ({ page }) => {
  await signInShopper(page)
  let pending = false
  await page.route('**/products/rosewood', async route => {
    if (route.request().resourceType() !== 'document') return route.fallback()
    const response = await route.fetch()
    const metadata = `<script data-served type="application/ld+json">{"@type":"Product","name":"Old"}</script>
      <link data-served rel="canonical" href="https://shop.test/old" /><link data-served rel="alternate" hreflang="en" href="https://shop.test/en" />`
    const html = (await response.text()).replace('<title>', '<title data-served>').replace('<meta name="description"', '<meta data-served name="description"')
    await route.fulfill({ response, body: html.replace('</head>', `${metadata}</head>`) })
  })
  await page.route('**/api/products/rosewood?full=1', route => route.fulfill({ json: { ok: true, data: { ...rosewood, rating_average: 4.8, review_count: 32 } } }))
  await page.route('**/api/reviews/mine?*', route => route.fulfill({ json: { ok: true, data: pending ? 'pending' : null } }))
  await page.route('**/api/reviews', route => { pending = true; return route.fulfill({ status: 201, json: { ok: true, data: {} } }) })
  await page.goto('/products/rosewood')
  await expect(page.getByRole('link', { name: '32 reviews' })).toBeVisible()
  const products = () => page.locator('script[type="application/ld+json"]').evaluateAll(scripts =>
    scripts.map(s => JSON.parse(s.textContent || '{}')).filter(row => row['@type'] === 'Product'))
  await expect.poll(products).toEqual([expect.objectContaining({ aggregateRating: { '@type': 'AggregateRating', ratingValue: 4.8, reviewCount: 32 } })])
  const canonical = page.locator('link[rel=canonical]'), alternate = page.locator('link[rel=alternate]')
  await expect(canonical).toHaveAttribute('href', /\/products\/rosewood$/)
  await expect(page.locator('head title')).toHaveCount(1)
  await expect(alternate).toHaveCount(3)
  // This product has no description, so the server's must not stay.
  await expect(page.locator('meta[name=description]')).toHaveCount(0)
  await page.getByRole('button', { name: '5 out of 5 stars', disabled: false }).click()
  await page.getByRole('button', { name: 'Submit Review' }).click()
  await expect(page.getByText('We received your review. It will appear once approved.')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Pending approval')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Submit Review' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: '32 reviews' })).toBeVisible()
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'All products' }).click()
  await expect.poll(products).toEqual([])
  await expect(canonical).toHaveAttribute('href', /\/products$/)
  await expect(alternate.first()).toHaveAttribute('href', /\/products\?lang=en$/)
  await expect(alternate).toHaveCount(3)

  // A product that fails to load must not leave the page without search tags.
  await page.route(/\/api\/products\/amber/, route => route.fulfill({ status: 503, json: { ok: false } }))
  await page.evaluate(() => { history.pushState(null, '', '/products/amber'); dispatchEvent(new PopStateEvent('popstate')) })
  await expect(canonical).toHaveAttribute('href', /\/products\/amber$/)
  await expect(page).toHaveTitle('AlBahar Perfumes')
  for (const tag of ['head title', 'meta[name=description]', 'link[rel=canonical]']) await expect(page.locator(tag)).toHaveCount(1)
})

test('a page never holds two sets of search tags while it starts in another language than the server sent', async ({ page }) => {
  await page.route('**/products', async route => {
    if (route.request().resourceType() !== 'document') return route.fallback()
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()).replace('<title>', '<title data-served lang="ar">').replace('<meta name="description"', '<meta data-served name="description"') })
  })
  await page.addInitScript(() => {
    const counts = Object.assign(window, { most: 0 })
    new MutationObserver(() => {
      for (const tag of ['head title', 'meta[name=description]', 'link[rel=canonical]']) counts.most = Math.max(counts.most, document.querySelectorAll(tag).length)
    }).observe(document, { childList: true, subtree: true })
  })
  await page.goto('/products')
  await expect(page).toHaveTitle('Products — AlBahar Perfumes')
  await expect(page.getByRole('article').first()).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { most: number }).most)).toBe(1)
})

test.describe('a shopper with a German browser in Los Angeles', () => {
  test.use({ locale: 'de-DE', timezoneId: 'America/Los_Angeles' })
  test('sees review dates in the shop language and on the day in Kuwait', async ({ page }) => {
    await page.route('**/api/products/rosewood?full=1', route => route.fulfill({ json: { ok: true, data: { ...rosewood, reviews: ['20:59:59', '21:30:00'].map((time, id) => (
      { id, rating: 5, comment: `At ${time}`, name: { ar: 'سارة م.', en: 'Sara M.' }, created_at: `2026-01-05 ${time}` })) } } }))
    await page.goto('/products/rosewood')
    const review = (time: string) => page.locator('#reviews .bg-surface').filter({ hasText: time })
    await expect(review('20:59:59')).toContainText('5 Jan 2026')
    await expect(review('21:30:00')).toContainText('6 Jan 2026')
    await page.getByRole('button', { name: 'Switch to Arabic' }).click()
    await expect(review('21:30:00')).toContainText('٦ يناير ٢٠٢٦')
  })
})

test('a failed review preserves the draft and a duplicate cannot be submitted again', async ({ page }) => {
  await signInShopper(page)
  await page.route('**/api/reviews/mine?*', route => route.fulfill({ json: { ok: true, data: null } }))
  let attempts = 0
  await page.route('**/api/reviews', route => route.fulfill({ status: ++attempts === 1 ? 500 : 409, json: { ok: false, error: 'Fixture failure' } }))
  await page.goto('/products/rosewood')
  const draft = page.getByPlaceholder('Share your experience with this product...')
  await draft.fill('Light floral scent')
  await page.getByRole('button', { name: '5 out of 5 stars' }).click()
  const submit = page.getByRole('button', { name: 'Submit Review' })
  await submit.click()
  await expect(page.getByText('Failed to submit review')).toBeVisible()
  await page.getByRole('banner').getByRole('button', { name: /Switch to Arabic/ }).click()
  await expect(page.getByRole('alert')).toHaveText('فشل إرسال التقييم')
  await page.getByRole('banner').getByRole('button', { name: /التبديل إلى الإنجليزية/ }).click()
  await expect(draft).toHaveValue('Light floral scent')
  await submit.click()
  await expect(page.getByText('You already reviewed this product')).toBeVisible()
  await expect(submit).toHaveCount(0)
})

test('staff can retry approval and only pending reviews have an Approve action', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 8, role: 'staff', permissions: ['manage_reviews'] }))
    localStorage.setItem('token', JSON.stringify('moderator'))
  })
  let attempts = 0
  await page.route('**/api/admin/reviews?*', route => route.fulfill({ json: { ok: true, total: 1,
    data: [{ id: 3, product_name_en: 'Musk', user_name_en: 'Shopper', rating: 4, created_at: '2026-01-31 21:00:00', approved: attempts === 2 ? 1 : 0 }] } }))
  await page.route('**/api/admin/reviews/3/approve', route => route.fulfill(++attempts === 1
    ? { status: 500, json: { ok: false } } : { json: { ok: true, data: null } }))
  await page.goto('/admin/reviews')
  await expect(page.getByText('Pending approval')).toBeVisible()
  // 21:00 UTC is already the next day in Kuwait.
  await expect(page.getByRole('cell', { name: '1 February 2026' })).toBeVisible()
  const approve = page.getByRole('button', { name: 'Approve', exact: true })
  await approve.click()
  await expect(page.getByRole('alert')).toHaveText('Could not approve the review. Try again.')
  await page.getByRole('button', { name: /Switch to Arabic/ }).click()
  await expect(page.getByRole('alert')).toHaveText('تعذّر اعتماد التقييم. حاول مرة أخرى.')
  await expect(page.getByRole('cell', { name: '1 فبراير 2026' })).toBeVisible()
  await page.getByRole('button', { name: /التبديل إلى الإنجليزية/ }).click()
  await approve.click()
  await expect(page.getByRole('cell', { name: 'Approved' })).toBeVisible()
  await expect(approve).toHaveCount(0)
})

test('guest reviews combine sizes and distinguish a duplicate from a new submission', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 320 })
  const item = { product_id: 1, name_en: 'Rosewood', quantity: 1 }
  await page.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: { status: 'success' } } }))
  await page.route('**/api/payment/order-items?*', route => route.fulfill({ json: { ok: true, data: {
    items: [...sizes.map(size => ({ ...item, variant_name_en: size.name_en })), { ...item, product_id: 2, name_en: 'Musk' }],
  } } }))
  await page.route('**/api/reviews/guest', route => route.fulfill(route.request().postDataJSON().product_id === 1
    ? { status: 201, json: { ok: true, data: {} } } : { status: 409, json: { ok: false } }))
  await page.goto('/payment/return?status=success&order_id=731&sig=fixture')
  await page.getByRole('button', { name: '5 out of 5 stars' }).click()
  await page.getByRole('button', { name: 'Submit Review' }).click()
  await expect(page.getByText('Product 2 of 2')).toBeVisible()
  await expect(page.getByText('We received your review. It will appear once approved.')).toBeInViewport({ ratio: 1 })
  await page.getByRole('button', { name: '5 out of 5 stars' }).click()
  await page.getByRole('button', { name: 'Submit Review' }).click()
  await expect(page.getByText('You already reviewed this product')).toBeInViewport({ ratio: 1 })
  await expect(page.getByText('We received your review. It will appear once approved.')).toHaveCount(0)
})

test('the desktop card previews its second photo and keeps the first when the pointer leaves', async ({ page }) => {
  await page.route('**/api/products?*', route => route.fulfill({ json: { ok: true, total: 1,
    data: [{ ...musk, images: '["product-saffron-musk.webp","product-pomegranate-musk.webp"]' }] } }))
  await page.goto('/products')
  const card = page.getByRole('article')
  const photos = card.locator('picture img')
  await expect(photos).toHaveCount(1)
  await photos.first().hover()
  await expect(photos.last()).toHaveAttribute('src', '/g1/pomegranate.webp')
  await expect(card.locator('picture').last()).toHaveCSS('opacity', '1')
  await page.getByRole('heading', { level: 1 }).hover()
  await expect(photos).toHaveCount(1)
  await expect(photos).toHaveAttribute('src', '/g1/saffron.webp')
})

test.describe('Arabic touch catalogue', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 680 } })

  test('shows localized weight and rating without requesting a second photo', async ({ page }) => {
    const requests: string[] = []
    page.on('request', request => { if (request.url().includes('second.webp')) requests.push(request.url()) })
    await page.route('**/api/products?*', route => route.fulfill({ json: { ok: true, total: 1,
    data: [{ ...musk, volume: '12gm', list_price: 10, images: '["product-saffron-musk.webp","second.webp"]', rating_average: 5, review_count: 1 }] } }))
    await page.goto('/products')
    await page.getByRole('banner').getByRole('button', { name: /Switch to Arabic/ }).tap()
    const card = page.getByRole('article')
    await expect(card).toContainText('12 غ')
    await expect(card.getByRole('link')).toHaveAccessibleName(/السعر قبل الخصم.*10\.000 KWD.*السعر بعد الخصم.*8\.000 KWD/)
    await expect(card.getByRole('img', { name: 'التقييم: 5.0 من 5. عدد التقييمات: 1' })).toBeVisible()
    await card.locator('picture img').first().hover()
    await card.getByRole('button', { name: 'احفظ مسك في المفضلة' }).tap()
    await expect(card.getByRole('button', { name: 'احفظ مسك في المفضلة' })).toHaveAttribute('aria-pressed', 'true')
    expect(requests).toEqual([])
  })
})

test('recently viewed lists successful visits in browser order, independently of saves', async ({ page }) => {
  await page.route('**/api/products/musk?full=1', route => route.fulfill({ json: { ok: true, data: musk } }))
  await page.goto('/products/rosewood')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rosewood')
  await page.goto('/products/musk')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Musk')
  await page.route('**/api/products/rosewood/variants', route => route.fulfill({ json: { ok: true, data: [] } }))
  await page.goto('/products/rosewood')
  await expect(page.getByRole('alert')).toHaveText('Failed to load product')

  // Neither viewed product is on the first page of the unfiltered catalogue.
  await page.route('**/api/products?*', route => {
    const params = new URL(route.request().url()).searchParams
    if (params.has('ids') || params.has('sku')) return route.fallback()
    const data = Array.from({ length: 100 }, (_, i) => ({ ...musk, id: 102 - i }))
    return route.fulfill({ json: { ok: true, data, total: 102 } })
  })
  await page.goto('/products?saved=1')
  await expect(page.getByText('Select the heart on a fragrance to save it here.')).toBeVisible()
  const viewed = page.getByRole('region', { name: 'Recently viewed' })
  await expect(viewed.getByRole('heading', { level: 3 })).toHaveText(['Musk', 'Rosewood'])
  await viewed.getByRole('button', { name: 'Save Musk' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Musk' })).toBeVisible()
  const link = viewed.getByRole('link', { name: /Musk/ })
  await link.press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Musk')
  await page.goBack()
  await expect(link).toBeFocused()
})

test('Back keeps recent focus visible when the saved grid finishes loading, without interrupting a new search', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.addInitScript(() => {
    localStorage.setItem('wishlist', '[1,2]')
    localStorage.setItem('recently-viewed', '[2,1]')
  })
  await page.goto('/products?saved=1')
  const viewed = page.getByRole('region', { name: 'Recently viewed' })
  const size = viewed.getByRole('link', { name: 'Choose size for Rosewood' })
  await size.press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rosewood')
  await page.getByRole('button', { name: 'Save Rosewood' }).press('Space')
  const saved = Promise.withResolvers<void>()
  await page.route('**/api/products?*', async route => {
    if (new URL(route.request().url()).searchParams.get('ids') === '2') await saved.promise
    await route.fallback()
  })
  await page.getByRole('button', { name: 'Back', exact: true }).press('Enter')
  await expect(size).toBeFocused()
  await page.keyboard.press('Shift')
  saved.resolve()
  await expect(page.getByRole('heading', { level: 2, name: 'Musk' })).toBeVisible()
  await expect(size).toBeFocused()
  await expect(size).toBeInViewport()

  await size.press('Enter')
  const recent = Promise.withResolvers<void>()
  await page.route('**/api/products?ids=*', async route => { await recent.promise; await route.fallback() })
  await page.getByRole('button', { name: 'Back', exact: true }).press('Enter')
  const search = page.getByRole('combobox', { name: 'Search...' })
  await search.press('r')
  recent.resolve()
  await expect(size).toBeVisible()
  await page.keyboard.press('o')
  await expect(search).toHaveValue('ro')
})

test('guest wishlist edits keep changes made in another tab before the storage event arrives', async ({ page }) => {
  await page.goto('/products')
  const rose = page.getByRole('button', { name: 'Save Rosewood', exact: true })
  await expect(rose).toHaveAttribute('aria-pressed', 'false')
  // This page gets no storage event for its own writes, just like a tab still waiting for one.
  await page.evaluate(() => localStorage.setItem('wishlist', '[1]'))
  await page.getByRole('button', { name: 'Save Musk', exact: true }).press('Space')
  await expect(rose).toHaveAttribute('aria-pressed', 'true')

  // The other tab has already made the same removal, then the same save.
  await page.evaluate(() => localStorage.setItem('wishlist', '[2]'))
  await rose.click()
  await expect(rose).toHaveAttribute('aria-pressed', 'false')
  await page.evaluate(() => localStorage.setItem('wishlist', '[2,1]'))
  await rose.press('Enter')
  await page.goto('/products?saved=1')
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(['Musk', 'Rosewood'])
})

test('a guest can save a product and retry a failed account merge without losing it', async ({ page }) => {
  await page.goto('/products')
  await page.getByRole('button', { name: 'Save Rosewood', exact: true }).click()
  await page.goto('/products?saved=1')
  await expect(page.getByRole('heading', { name: 'Rosewood' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Musk' })).toHaveCount(0)
  let offline = true
  await page.route('**/api/wishlist/merge', route => {
    expect(route.request().postDataJSON()).toEqual({ product_ids: [1] })
    return route.fulfill(offline ? { status: 503, json: { ok: false } } : { json: { ok: true, data: [2, 1] } })
  })
  await page.evaluate(() => {
    localStorage.setItem('user', JSON.stringify({ id: 7, role: 'customer' }))
    localStorage.setItem('token', JSON.stringify('test-customer'))
  })
  await page.reload()
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('wishlist'))).toBe('[1]')
  offline = false
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('heading', { name: 'Rosewood' })).toHaveCount(1)
  await expect(page.getByRole('heading', { name: 'Musk' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('wishlist'))).toBe('[]')
})

test('two open shop tabs merge the guest list once when a shopper signs in', async ({ page, context }) => {
  test.slow()
  const merges: unknown[] = []
  const shopper = { id: 7, role: 'customer', name_en: 'Shopper' }
  await context.route('**/api/auth/login', route => route.fulfill({ json: { ok: true, data: { user: shopper, token: 'shopper' } } }))
  await context.route('**/api/wishlist/merge', route => {
    merges.push(route.request().postDataJSON())
    return route.fulfill({ json: { ok: true, data: [1] } })
  })
  await context.route('**/api/wishlist', route => route.fulfill({ json: { ok: true, data: merges.length ? [1] : [] } }))
  await page.goto('/products')
  await page.getByRole('button', { name: 'Save Rosewood', exact: true }).click()
  const login = await context.newPage()
  await login.goto('/login?lang=en&redirect=/products%3Fsaved%3D1')
  await login.getByLabel('Email', { exact: true }).fill('shopper@example.test')
  await login.getByLabel('Password', { exact: true }).fill('synthetic-test')
  await login.getByRole('button', { name: 'Log In', exact: true }).press('Enter')
  await expect(login.getByRole('heading', { name: 'Rosewood' })).toBeVisible()
  await page.bringToFront()
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Shopper' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Save Rosewood', exact: true })).toHaveAttribute('aria-disabled', 'false')
  expect(await page.evaluate(() => localStorage.getItem('wishlist'))).toBe('[]')
  expect(merges).toEqual([{ product_ids: [1] }])
})

test('a search keeps the best match first until the shopper picks Newest, also after Load More', async ({ page }) => {
  const sorts: (string | null)[] = []
  const found = Array.from({ length: 14 }, (_, i) => ({ ...musk, id: i + 1, slug: `musk-${i}`, name_en: `Musk ${i}` }))
  await page.route('**/api/products?*', route => {
    const sort = new URL(route.request().url()).searchParams.get('sort')
    sorts.push(sort)
    return route.fulfill({ json: { ok: true, total: 14, data: sort ? found.toReversed() : found } })
  })
  await page.goto('/products?q=musk')
  const names = page.getByRole('article').getByRole('heading')
  await expect(names.first()).toHaveText('Musk 0')
  await page.getByRole('button', { name: 'Load More' }).click()
  await expect(names).toHaveText(found.map(p => p.name_en))
  expect(new Set(sorts)).toEqual(new Set([null]))
  await page.getByRole('button', { name: 'Filters' }).click()
  const sort = page.getByLabel('Sort')
  await expect(sort.getByRole('option', { selected: true })).toHaveText('Best match')
  await sort.selectOption('Newest')
  await expect(names.first()).toHaveText('Musk 13')
  expect(sorts.at(-1)).toBe('newest')
  await page.goto('/products')
  await expect(page.locator('#shop-filters option').first()).toHaveText('Newest')
})

test('a size match opens at its sale price and Back restores the search result after changing sizes', async ({ page }) => {
  await page.route('**/api/products?*', route => route.fulfill({ json: { ok: true, total: 1,
    data: [{ ...rosewood, price: 11, list_price: 12, variant_id: 12, variant_name_en: '30 ml', variant_name_ar: '٣٠ مل' }] } }))
  await page.goto('/products?q=Rosewood+30ml')
  const match = page.getByRole('link', { name: /Rosewood.*30 ml.*11\.000/ })
  await match.press('Enter')
  await expect(page).toHaveURL(/rosewood\?variant=12$/)
  await expect(page.getByRole('button', { name: /30 ml.*11\.000/ })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: /Increase quantity.*Rosewood.*30 ml/ }).click()
  await expect(page.getByText('22.000 KWD', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /15 ml.*5\.500/ }).click()
  await expect(page.getByRole('button', { name: /Increase quantity.*Rosewood.*15 ml/ })).toBeDisabled()
  await page.goBack()
  await expect(match).toBeFocused()
})

for (const [second, total] of [
  ['Musk', '13.500 KWD'],
  ['the last Rosewood again', '5.500 KWD'],
] as const) test(`two open tabs keep the correct cart after adding Rosewood then ${second}`, async ({ page, context }) => {
  await page.goto('/products/rosewood')
  const other = await context.newPage()
  await other.goto('/products/rosewood')
  const addRosewood = /Add to Cart.*Rosewood.*15 ml/
  const addSecond = other.getByRole('button', { name: second === 'Musk' ? 'Add Musk to cart' : addRosewood })
  await expect(addSecond).toBeEnabled()
  await page.getByRole('button', { name: addRosewood }).click()
  await expect.poll(() => other.evaluate(() => JSON.parse(localStorage.getItem('cart') ?? '[]')[0]?.product.id)).toBe(rosewood.id)
  await addSecond.click()
  if (second !== 'Musk') {
    await expect(other.getByText('All available units are in your cart')).toBeVisible()
    await expect(addSecond).toBeDisabled()
  }
  await page.goto('/cart')
  await expect(page.getByRole('link', { name: /Rosewood.*15 ml/ })).toBeVisible()
  await expect(page.getByRole('status', { name: 'Total' })).toContainText(total)
})

test('a product page addition gives a quick-added row its stock limit in other tabs', async ({ page, context }) => {
  await page.goto('/products')
  await page.getByRole('button', { name: 'Add Musk to cart' }).click()
  const other = await context.newPage()
  await other.route('**/api/products/cart', route => route.fulfill({ json: { ok: true, data: { lines: [{ price: 9, list_price: null }] } } }))
  await other.goto('/cart')
  const increase = other.getByRole('button', { name: /Increase quantity/ })
  const total = other.getByRole('status', { name: 'Total' })
  await expect(total).toContainText('9.000 KWD')
  await page.route('**/api/products/musk?full=1', route => route.fulfill({ json: { ok: true, data: { ...musk, available_quantity: 2 } } }))
  await page.goto('/products/musk')
  await page.getByRole('button', { name: /Add to Cart.*Musk/ }).click()
  await expect.poll(() => other.evaluate(() => JSON.parse(localStorage.getItem('cart')!)[0])).toMatchObject({ quantity: 2, product: { price: 9, available_quantity: 2 } })
  await increase.click()
  await expect(increase).toBeDisabled()
  await expect(total).toContainText('18.000 KWD')
})

test('quantity buttons apply one step to the cart saved by the other tab', async ({ page, context }) => {
  const product = { ...musk, price: 10, list_price: null, available_quantity: 4 }
  await page.addInitScript(product => localStorage.setItem('cart', JSON.stringify([{ product, quantity: 1 }])), product)
  await context.route('**/api/products/cart', route => route.fulfill({ json: { ok: true, data: { lines: [product] } } }))
  await page.goto('/cart')
  const other = await context.newPage()
  await other.goto('/cart')
  const increase = (tab: Page) => tab.getByRole('button', { name: /Increase quantity/ })
  const saved = () => other.evaluate(() => JSON.parse(localStorage.getItem('cart')!)[0]?.quantity)
  await expect(increase(other)).toBeEnabled()
  await increase(page).click()
  await expect.poll(saved).toBe(2)
  await increase(page).click()
  await expect.poll(saved).toBe(3)
  await increase(other).click()
  await expect.poll(saved).toBe(4)
  await other.reload()
  await expect(other.getByRole('status', { name: 'Total' })).toContainText('40.000 KWD')
  const atLimit = await other.evaluate(() => localStorage.getItem('cart'))
  await increase(page).click()
  await expect(increase(page)).toBeDisabled()
  // A rejected step must not change the revision used to clear a submitted cart.
  expect(await page.evaluate(() => localStorage.getItem('cart'))).toBe(atLimit)

  await other.getByRole('button', { name: /Decrease quantity/ }).click()
  await expect.poll(saved).toBe(3)
  await page.getByRole('button', { name: /Decrease quantity/ }).press('Enter')
  await expect.poll(saved).toBe(2)
  await other.getByRole('button', { name: 'Remove: Musk' }).click()
  await expect.poll(saved).toBeUndefined()
  await increase(page).click()
  await expect(page.getByText('Your cart is empty')).toBeVisible()
})

test('a rejected addition in a second tab shows the stock warning without success', async ({ page, context }) => {
  const other = await context.newPage()
  for (const tab of [page, other]) {
    await tab.goto('/products/rosewood?variant=12')
    await tab.getByRole('button', { name: /Increase quantity.*30 ml/ }).click()
  }
  const add = (tab: Page) => tab.getByRole('button', { name: /Add to Cart.*30 ml/ })
  await add(page).click()
  const saved = () => other.evaluate(() => JSON.parse(localStorage.getItem('cart')!)[0]?.quantity)
  await expect.poll(saved).toBe(2)
  await add(other).click()
  await expect(other.getByText('You can add up to 1 more to your cart.')).toBeVisible()
  expect(await saved()).toBe(2)
  expect(await other.getByText(/^Added!|^Added to cart$/).count()).toBe(0)
  await other.getByRole('button', { name: /Decrease quantity.*30 ml/ }).click()
  await add(other).click()
  await expect.poll(saved).toBe(3)
  await expect(other.getByRole('button', { name: /Added to cart.*30 ml/ })).toBeDisabled()
})

for (const storage of ['full', 'blocked']) test(`the cart keeps additions in memory when storage is ${storage}`, async ({ page }) => {
  await page.addInitScript(storage => {
    if (storage === 'blocked') return Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Blocked', 'SecurityError') } })
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'cart') throw new DOMException('Full', 'QuotaExceededError')
      write.call(this, key, value)
    }
  }, storage)
  await page.goto('/products/rosewood?lang=en')
  await page.getByRole('button', { name: /Add to Cart.*Rosewood.*15 ml/ }).click()
  await page.getByRole('button', { name: 'Add Musk to cart' }).click()
  await expect(page.getByRole('banner').getByRole('link', { name: 'Cart' })).toHaveText('2')
})

test('two sizes have separate cart totals, controls and links back to their selected sizes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.goto('/products/rosewood?variant=12x')
  const button = (name: RegExp) => page.getByRole('button', { name })
  await expect(button(/15 ml.*5\.500/)).toHaveAttribute('aria-pressed', 'true')
  await button(/Add to Cart/).click()
  await button(/30 ml.*11\.000/).click()
  await button(/Add to Cart/).click()
  await page.goto('/cart')
  await expect(button(/Increase quantity.*Rosewood.*15 ml/)).toBeDisabled()
  await button(/Increase quantity.*Rosewood.*30 ml/).press('Enter')
  const summary = page.getByRole('complementary', { name: 'Order summary' })
  await expect(summary).toContainText('29.500 KWD')
  await expect(summary).toContainText('-2.000 KWD')
  await expect(summary.getByRole('status', { name: 'Total' })).toContainText('27.500 KWD')
  await button(/Remove.*Rosewood.*15 ml/).press('Enter')
  await expect(button(/Remove.*Rosewood.*15 ml/)).toHaveCount(0)
  await expect(page.getByText('22.000 KWD', { exact: true }).first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.getByRole('link', { name: /Rosewood.*30 ml/ }).click()
  await expect(page).toHaveURL(/rosewood\?variant=12$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Rosewood' })).toBeVisible()
  await button(/Increase quantity.*Rosewood.*30 ml/).click()
  await expect(button(/Add to Cart.*Rosewood.*30 ml/)).toBeDisabled()
  await expect(page.getByRole('link', { name: /Buy Now/ })).toBeVisible()
})

test('a late account response cannot overwrite guest saves after logout', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 7, role: 'customer' }))
    localStorage.setItem('token', JSON.stringify('signed-in'))
  })
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/wishlist', async route => {
    await held
    await route.fulfill({ json: { ok: true, data: [1] } })
  })
  const pending = page.waitForRequest('**/api/wishlist', { timeout: 20000 })
  await page.goto('/products')
  await pending
  await page.evaluate(() => { window.dispatchEvent(new Event('session-expired')) })
  await page.getByRole('button', { name: 'Save Musk', exact: true }).click()
  release()
  await page.getByRole('main').getByRole('link', { name: 'Saved products' }).click()
  await expect(page.getByRole('heading', { name: 'Musk' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Rosewood' })).toHaveCount(0)
})

const shopper = (id: number, name: string) => ({ id, role: 'customer', name_en: name, name_ar: name, email: `${id}@example.test`, phone: '' })

for (const answer of ['the save succeeds', 'the save fails']) test(`My Profile starts again when another shopper logs in from a second tab, even if ${answer} later`, async ({ page, context }) => {
  const address = (id: number, label: string) => ({ id, user_id: id, label, street: '1', city: 'Hawalli', area: 'Salmiya', block: '4', is_default: 1 })
  const [first, second] = [shopper(7, 'Noura'), shopper(8, 'Huda')]
  const signIn = (tab: Page, user: typeof first) => tab.evaluate(user => {
    localStorage.setItem('user', JSON.stringify(user))
    localStorage.setItem('token', JSON.stringify(`shopper-${user.id}`))
  }, user)
  const writes: string[] = []
  const held: (() => Promise<void>)[] = []
  await context.route(/\/api\/(auth\/me|addresses)/, route => {
    const request = route.request(), token = request.headers().authorization
    if (request.method() === 'GET') return route.fulfill({ json: { ok: true, data: [token === 'Bearer shopper-8' ? address(8, 'Huda home') : address(7, 'Noura home')] } })
    writes.push(`${request.method()} ${token}`)
    const data = request.url().endsWith('/me') ? { ...first, name_en: 'Noura saved' } : address(7, 'Noura saved')
    held.push(() => route.fulfill(answer === 'the save fails' ? { status: 400, json: { ok: false, error: 'Late failure' } } : { json: { ok: true, data } }))
  })
  await page.goto('/')
  await signIn(page, first)
  await page.goto('/profile')
  const main = page.getByRole('main')
  await expect(main.getByText('Noura home')).toBeVisible()
  await main.getByRole('button', { name: 'Edit' }).nth(1).click()
  await main.getByLabel('Address label').fill('Private label')
  await main.getByRole('button', { name: 'Edit' }).first().click()
  await main.getByLabel('Name (English)').fill('Noura draft')
  for (const name of ['Personal Info', 'Addresses']) await main.getByRole('region', { name }).getByRole('button', { name: 'Save' }).click()
  await expect.poll(() => writes).toEqual(['PUT Bearer shopper-7', 'PUT Bearer shopper-7'])

  const other = await context.newPage()
  await other.goto('/')
  await signIn(other, second)
  await page.bringToFront()
  await expect(main.getByText('Huda home')).toBeVisible()
  await expect(main.getByRole('textbox')).toHaveCount(0)

  await main.getByRole('button', { name: 'Edit' }).nth(1).click()
  await expect(main.getByLabel('Address label')).toHaveValue('Huda home')
  await main.getByRole('button', { name: 'Edit' }).first().click()
  await expect(main.getByLabel('Name (English)')).toHaveValue('Huda')
  // The client sends this event after it reads a saved change's whole response.
  await page.evaluate(() => {
    let left = 2
    Object.assign(window, { answered: new Promise<void>(resolve => window.addEventListener('request-answered', () => { if (!--left) setTimeout(resolve) })) })
  })
  await Promise.all(held.map(release => release()))
  await page.evaluate(() => (window as Window & { answered?: Promise<void> }).answered)
  await expect(main.getByLabel('Address label')).toHaveValue('Huda home')
  await expect(main.getByLabel('Name (English)')).toHaveValue('Huda')
  await expect(main.getByText('Late failure')).toHaveCount(0)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('user')!).name_en)).toBe('Huda')
})

test('My Profile saves nothing once another shopper has logged in, even before the page shows it, and changes to them', async ({ page }) => {
  // A page gets no storage event for its own changes, so this is the moment before the second tab's login arrives.
  const logIn = (user: ReturnType<typeof shopper>) => page.evaluate(user => {
    localStorage.setItem('user', JSON.stringify(user))
    localStorage.setItem('token', JSON.stringify(`shopper-${user.id}`))
  }, user)
  const writes: string[] = []
  await page.route(/\/api\/(auth\/me|addresses)/, route => {
    const request = route.request()
    if (request.method() !== 'GET') writes.push(`${request.method()} ${request.postData()}`)
    return route.fulfill({ json: { ok: true, data: [7, 9].map(id => ({ id, label: `Home ${id}`, street: '1', city: 'Hawalli', area: 'Salmiya', block: '4', is_default: +(id === 7) })) } })
  })
  await page.goto('/')
  await logIn(shopper(7, 'Noura'))
  await page.goto('/profile')
  const main = page.getByRole('main')
  // Each action meets a new login that this page has not heard about.
  const actions = [
    async () => {
      await main.getByRole('button', { name: 'Delete' }).first().click()
      await logIn(shopper(8, 'Huda'))
      await page.getByRole('button', { name: 'Confirm' }).click()
    },
    async () => {
      await logIn(shopper(9, 'Maha'))
      await main.getByRole('button', { name: 'Set as default' }).click()
    },
    ...['Personal Info', 'Addresses'].map((name, i) => async () => {
      await main.getByRole('region', { name }).getByRole('button', { name: 'Edit' }).first().click()
      await logIn(shopper(10 + i, `Shopper ${10 + i}`))
      await main.getByRole('region', { name }).getByRole('button', { name: 'Save' }).click()
    }),
  ]
  for (const [i, act] of actions.entries()) {
    await expect(main.getByRole('heading', { name: 'Personal Info' })).toBeVisible()
    await act()
    await expect(main.getByText(['Huda', 'Maha', 'Shopper 10', 'Shopper 11'][i], { exact: true })).toBeVisible()
    await expect(main.getByRole('textbox')).toHaveCount(0)
  }
  expect(writes).toEqual([])
})

test('My Profile saves nothing once another tab has logged out, even before the page shows it', async ({ page, context }) => {
  const saved = await serveAccounts(context)
  await page.route('**/api/auth/logout', route => route.fulfill({ json: { ok: true, data: null } }))
  await openProfile(page)
  const main = page.getByRole('main')
  await main.getByRole('button', { name: 'Edit' }).first().click()
  await main.getByLabel('Name (English)').fill('Noura draft')
  // The other tab's logout, without the storage events that would reach this page.
  await page.evaluate(() => { localStorage.removeItem('token'); localStorage.removeItem('user') })
  await main.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page).toHaveURL(/\/login/)
  expect(saved).toEqual([])
})

// The answers belong to whoever the request's own login names, as on the server.
async function serveAccounts(context: BrowserContext) {
  const saved: string[] = []
  await context.route(/\/api\/(auth\/(me|login)|addresses)/, route => {
    const request = route.request(), token = request.headers().authorization
    const user = token?.startsWith('Bearer shopper-7') ? shopper(7, 'Noura') : shopper(8, 'Huda')
    if (request.url().endsWith('/login')) return route.fulfill({ json: { ok: true, data: { user: shopper(8, 'Huda'), token: 'shopper-8' } } })
    if (request.method() === 'GET') return route.fulfill({ json: { ok: true, data: [{ id: 1, label: `${user.name_en} home`, street: '1', city: 'Hawalli', area: 'Salmiya', block: '4', is_default: 1 }] } })
    saved.push(`${token} ${request.postDataJSON().name_en}`)
    return route.fulfill({ json: { ok: true, data: { ...user, ...request.postDataJSON() } } })
  })
  return saved
}

async function openProfile(page: Page) {
  await page.goto('/')
  await page.evaluate(user => {
    localStorage.setItem('user', JSON.stringify(user))
    localStorage.setItem('token', JSON.stringify('shopper-7'))
  }, shopper(7, 'Noura'))
  await page.goto('/profile')
  await expect(page.getByRole('main').getByText('Noura home')).toBeVisible()
}

for (const storage of ['full', 'blocked']) test(`a login that ${storage} storage cannot save keeps each shopper's profile apart`, async ({ page, context }) => {
  const saved = await serveAccounts(context)
  await openProfile(page)
  const other = await context.newPage()
  await other.addInitScript(storage => {
    if (storage === 'blocked') return Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Blocked', 'SecurityError') } })
    const save = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'token') throw new DOMException('Full', 'QuotaExceededError')
      save.call(this, key, value)
    }
  }, storage)
  await other.goto('/login?redirect=/profile&lang=en')
  const main = other.getByRole('main')
  await main.getByLabel('Email', { exact: true }).fill('8@example.test')
  await main.getByLabel('Password', { exact: true }).fill('fixture')
  await main.getByRole('button', { name: 'Log In', exact: true }).click()
  await expect(main.getByText('Huda home')).toBeVisible()
  await other.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
  await main.getByRole('button', { name: 'Edit' }).first().click()
  await main.getByLabel('Name (English)').fill('Huda saved')
  await main.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(main.getByText('Huda saved', { exact: true })).toHaveCount(1)
  expect(saved).toEqual(['Bearer shopper-8 Huda saved'])
  // Full storage loses the first login too. Blocked storage never reaches the first tab.
  if (storage === 'full') await expect(page).toHaveURL(/\/login/)
  else await expect(page.getByRole('main').getByText('Noura home')).toBeVisible()
  await expect(page.getByRole('main').getByText('Huda')).toHaveCount(0)
})

for (const storage of ['full', 'blocked']) test(`favourites and reviews work after a login that ${storage} storage cannot save`, async ({ page }) => {
  await page.addInitScript(storage => {
    if (storage === 'blocked') return Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Blocked', 'SecurityError') } })
    const save = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'token') throw new DOMException('Full', 'QuotaExceededError')
      save.call(this, key, value)
    }
  }, storage)
  const sent: string[] = []
  await page.route('**/api/auth/login', route => route.fulfill({ json: { ok: true, data: { user: shopper(7, 'Noura'), token: 'shopper-7' } } }))
  await page.route(/\/api\/(wishlist|reviews)/, route => {
    const request = route.request(), path = new URL(request.url()).pathname
    sent.push(`${request.method()} ${path} ${request.headers().authorization}`)
    const data = path === '/api/reviews/mine' ? null : path === '/api/wishlist/1' ? [1] : request.method() === 'POST' ? { id: 1 } : []
    return route.fulfill({ json: { ok: true, data } })
  })
  await page.goto('/login?redirect=/products&lang=en')
  const main = page.getByRole('main')
  await main.getByLabel('Email', { exact: true }).fill('7@example.test')
  await main.getByLabel('Password', { exact: true }).fill('fixture')
  await main.getByRole('button', { name: 'Log In', exact: true }).click()
  const save = page.getByRole('button', { name: 'Save Rosewood', exact: true })
  await expect(save).toHaveAttribute('aria-disabled', 'false')
  await save.click()
  await expect.poll(() => sent).toContain('PUT /api/wishlist/1 Bearer shopper-7')
  await page.getByRole('link', { name: /Rosewood/ }).first().click()
  await page.getByRole('button', { name: '4 out of 5 stars', disabled: false }).click()
  await page.getByRole('button', { name: 'Submit Review' }).click()
  await expect(page.getByText('We received your review. It will appear once approved.')).toBeVisible()
  expect(sent.filter(line => !line.startsWith('GET'))).toEqual(['PUT /api/wishlist/1 Bearer shopper-7', 'POST /api/reviews Bearer shopper-7'])
  expect(sent.filter(line => !line.endsWith('Bearer shopper-7'))).toEqual([])
})

test('My Profile ignores a new user until their token arrives', async ({ page, context }) => {
  await serveAccounts(context)
  await openProfile(page)
  const main = page.getByRole('main')
  const save = (key: string, value: unknown) => page.evaluate(([key, newValue]) => {
    localStorage.setItem(key, newValue)
    window.dispatchEvent(new StorageEvent('storage', { key, newValue }))
  }, [key, JSON.stringify(value)])
  await save('user', { ...shopper(7, 'Noura'), name_en: 'Noura renamed' })
  await expect(main.getByText('Noura renamed', { exact: true })).toBeVisible()
  await save('user', shopper(8, 'Huda'))
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(main.getByText('Noura renamed', { exact: true })).toBeVisible()
  await save('token', 'shopper-8')
  await expect(main.getByText('Huda', { exact: true })).toBeVisible()
  await expect(main.getByText('Huda home')).toBeVisible()
})

test('Personal Info saves only the edited name and keeps the phone another tab saved', async ({ page, context }) => {
  await serveAccounts(context)
  await openProfile(page)
  const info = page.getByRole('region', { name: 'Personal Info' })
  const other = await context.newPage()
  await other.goto('/')
  const changePhone = (phone: string) => other.evaluate(phone => {
    localStorage.setItem('user', JSON.stringify({ ...JSON.parse(localStorage.getItem('user')!), phone }))
  }, phone)
  await changePhone('50000001')
  await expect(info).toContainText('50000001')
  await info.getByRole('button', { name: 'Edit' }).click()
  await changePhone('50000002')
  const writes: Route[] = []
  await page.route('**/api/auth/me', route => { writes.push(route) })
  await info.getByLabel('Name (English)').fill(' Noura saved ')
  await info.getByRole('button', { name: 'Save' }).click()
  await expect.poll(() => writes.length).toBe(1)
  expect(writes[0].request().postDataJSON()).toEqual({ name_en: 'Noura saved' })
  await page.getByRole('banner').getByRole('link', { name: 'Cart' }).click()
  await expect(info).toHaveCount(0)
  await changePhone('50000003')
  await writes[0].fulfill({ json: { ok: true, data: { id: 7, name_en: 'Noura saved', phone: '50000002' } } })
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('user')!).name_en === 'Noura saved')
  await page.goBack()
  await expect(info).toContainText('Noura saved')
  await expect(info).toContainText('50000003')
  await info.getByRole('button', { name: 'Edit' }).click()
  await info.getByLabel('Phone').fill('')
  await info.getByRole('button', { name: 'Save' }).click()
  await expect.poll(() => writes.length).toBe(2)
  expect(writes[1].request().postDataJSON()).toEqual({ phone: '' })
  await changePhone('50000002')
  await writes[1].fulfill({ json: { ok: true, data: { id: 7 } } })
  await expect(info.getByRole('heading')).toBeFocused()
  await expect(info).not.toContainText('5000000')
})

test('Personal Info locks the draft while saving and lets the shopper retry after failure', async ({ page, context }) => {
  await serveAccounts(context)
  await openProfile(page)
  const requests: Route[] = []
  await page.route('**/api/auth/me', route => { requests.push(route) })
  const info = page.getByRole('region', { name: 'Personal Info' }), phone = info.getByLabel('Phone')
  await info.getByRole('button', { name: 'Edit' }).click()
  await phone.fill('50000002')
  await phone.press('Enter')
  await expect.poll(() => requests.length).toBe(1)
  await expect(phone).toBeFocused()
  await expect(phone).not.toBeEditable()
  await expect(info.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  await requests[0].fulfill({ status: 400, json: { ok: false, error: 'Failed' } })
  await expect(phone).toBeEditable()
  await expect(phone).toHaveValue('50000002')
  await phone.fill('50000003')
  await phone.press('Enter')
  await expect.poll(() => requests.length).toBe(2)
  expect(requests[1].request().postDataJSON()).toEqual({ phone: '50000003' })
  await requests[1].fulfill({ json: { ok: true, data: { id: 7, phone: '50000003' } } })
  await expect(info.getByRole('heading')).toBeFocused()
  await expect(info).toContainText('50000003')
})

test('My Profile keeps a draft when the same shopper logs in again, and closes when Back finds the login gone', async ({ page, context }) => {
  const saved = await serveAccounts(context)
  await openProfile(page)
  const name = page.getByRole('main').getByLabel('Name (English)')
  await page.getByRole('main').getByRole('button', { name: 'Edit' }).first().click()
  await name.fill('Noura draft')
  const reread = page.waitForRequest(request => request.headers().authorization === 'Bearer shopper-7-again')
  await page.evaluate(() => {
    localStorage.setItem('token', JSON.stringify('shopper-7-again'))
    window.dispatchEvent(new StorageEvent('storage', { key: 'token' }))
  })
  await reread
  await expect(name).toHaveValue('Noura draft')
  await page.getByRole('main').getByRole('button', { name: 'Save', exact: true }).click()
  await expect(name).toHaveCount(0)
  expect(saved).toEqual(['Bearer shopper-7-again Noura draft'])
  await page.evaluate(() => {
    // Another tab's logout removes the token before the user.
    localStorage.removeItem('token')
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
  })
  await expect(page).toHaveURL(/\/login/)
})

test('a refused cancellation checks only that order and keeps the loaded pages', async ({ page, context }) => {
  await serveAccounts(context)
  const order = { id: 5, status: 'placed', total: 12, shipping_fee: 0, items: [] }
  await page.route('**/api/orders?*', route => {
    const second = new URL(route.request().url()).searchParams.get('page') === '2'
    const data = second ? [order] : Array.from({ length: 10 }, (_, i) => ({ ...order, id: 15 - i }))
    return route.fulfill({ json: { ok: true, data, total: 11 } })
  })
  let writes = 0
  const request = new Promise<Route>(resolve => page.route('**/api/orders/5/cancel', route => { writes++; resolve(route) }))
  let reads = 0
  await page.route('**/api/orders/5', route => ++reads === 1
    ? route.fulfill({ status: 404, json: { ok: false } })
    : route.fulfill({ json: { ok: true, data: { ...order, status: 'confirmed' } } }))
  await openProfile(page)
  await page.getByRole('button', { name: 'Load More' }).click()
  const row = page.getByRole('listitem').filter({ has: page.locator('#order-5') })
  const cancel = row.getByRole('button', { name: 'Cancel' })
  await cancel.press('Enter')
  await page.getByRole('button', { name: 'Confirm' }).press('Enter')
  await expect(cancel).toBeDisabled()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await (await request).fulfill({ status: 400, json: { ok: false, error: 'Only placed orders can be cancelled' } })
  await expect(row.getByRole('alert')).toBeVisible()
  await expect(cancel).toHaveCount(0)
  await expect(row).not.toContainText('Placed')
  await row.getByRole('button', { name: 'Retry' }).press('Enter')
  await expect(row.getByText('Confirmed', { exact: true })).toBeVisible()
  await expect(row.getByRole('heading')).toBeFocused()
  await expect(page.getByRole('region', { name: 'My Orders' }).getByRole('button', { name: 'Cancel' })).toHaveCount(10)
  expect(writes).toBe(1)
})

test('a cancellation that fails late leaves the rest of My Profile open', async ({ page, context }) => {
  await serveAccounts(context)
  const order = { id: 5, status: 'placed', total: 12, shipping_fee: 0, items: [], created_at: '2026-12-01 09:00:00' }
  await page.route('**/api/orders?*', route => route.fulfill({ json: { ok: true, data: [order], total: 1 } }))
  await page.route('**/api/orders/5', route => {
    expect(route.request().headers().authorization).toBe('Bearer shopper-7-again')
    return route.fulfill({ json: { ok: true, data: order } })
  })
  const cancelled = new Promise<Route>(resolve => page.route('**/api/orders/5/cancel', resolve))
  await openProfile(page)
  const main = page.getByRole('main'), name = main.getByLabel('Name (English)')
  await main.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('button', { name: 'Confirm' }).click()
  const late = await cancelled
  const reread = page.waitForResponse(response => response.request().headers().authorization === 'Bearer shopper-7-again')
  await page.evaluate(() => {
    localStorage.setItem('token', JSON.stringify('shopper-7-again'))
    window.dispatchEvent(new StorageEvent('storage', { key: 'token' }))
  })
  await reread
  await main.getByRole('region', { name: 'Personal Info' }).getByRole('button', { name: 'Edit' }).click()
  await name.fill('Noura draft')
  await late.fulfill({ status: 401, json: { ok: false, error: 'Unauthorized' } })
  await expect(main.getByRole('alert')).toHaveText('Could not cancel this order. Try again.')
  await expect(name).toHaveValue('Noura draft')
  await expect(name).toBeFocused()
  await expect(main.getByText('Noura home')).toBeVisible()
  await page.route('**/api/orders/5/cancel', route => route.abort('connectionreset'))
  await page.route('**/api/orders/5', route => route.fulfill({ json: { ok: true, data: { ...order, status: 'cancelled' } } }))
  const orders = main.getByRole('region', { name: 'My Orders' })
  await orders.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(orders.getByText('Cancelled')).toBeVisible()
  await expect(orders.getByRole('button', { name: 'Cancel' })).toHaveCount(0)
  await expect(main.getByRole('alert')).toHaveCount(0)
  await expect(name).toHaveValue('Noura draft')
})

async function openReviewPopup(page: Page) {
  await page.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: { status: 'success' } } }))
  await page.route('**/api/payment/order-items?*', route => route.fulfill({ json: { ok: true, data: { items: [
    { product_id: 1, quantity: 1, sku: 'WOOD', name_en: 'Rosewood', name_ar: 'خشب الورد' },
    { product_id: 2, quantity: 1, sku: 'MUSK', name_en: 'Musk', name_ar: 'مسك' },
  ] } } }))
  await page.goto('/payment/return?status=success&order_id=731&sig=fixture')
  return page.getByRole('dialog', { name: 'Rate this product' })
}

test('a replaced product in a signed-in receipt can be skipped without losing the next review', async ({ page }) => {
  await page.goto('/')
  await logInUnheard(page, shopper(7, 'Noura'))
  const sent: unknown[] = []
  await page.route('**/api/reviews', route => {
    sent.push(route.request().postDataJSON())
    return route.fulfill(sent.length === 1 ? { status: 409, json: { ok: false, error: 'REVIEW_PRODUCT_CHANGED' } }
      : { status: 201, json: { ok: true, data: {} } })
  })
  const popup = await openReviewPopup(page)
  const submit = popup.getByRole('button', { name: 'Submit Review' })
  await popup.getByRole('button', { name: '4 out of 5 stars' }).click()
  await popup.getByRole('textbox').fill('Rosewood draft')
  await submit.click()
  await expect(popup.getByRole('alert')).toContainText('This product has changed')
  await popup.getByRole('button', { name: 'Skip' }).click()
  await expect(popup.getByRole('textbox')).toHaveValue('')
  await popup.getByRole('button', { name: '5 out of 5 stars' }).click()
  await submit.click()
  await expect(popup.getByRole('status')).toContainText('We received your review')
  expect(sent).toEqual([
    { product_id: 1, rating: 4, comment: 'Rosewood draft', expected_product: { sku: 'WOOD', name_en: 'Rosewood', name_ar: 'خشب الورد' } },
    { product_id: 2, rating: 5, expected_product: { sku: 'MUSK', name_en: 'Musk', name_ar: 'مسك' } },
  ])
})

test('skipping a review opens a fresh form and submits only the next product', async ({ page }) => {
  const sent: number[] = []
  await page.route('**/api/reviews/guest', route => {
    sent.push(route.request().postDataJSON().product_id)
    return route.fulfill({ json: { ok: true, data: {} } })
  })
  const popup = await openReviewPopup(page)
  const comment = popup.getByRole('textbox'), skip = popup.getByRole('button', { name: 'Skip' })
  await popup.getByRole('button', { name: '4 out of 5 stars' }).click()
  await comment.fill('Rosewood draft')
  await skip.click()
  await expect(popup.getByText('Product 2 of 2')).toBeVisible()
  await expect(comment).toHaveValue('')
  await expect(popup.getByRole('button', { pressed: true })).toHaveCount(0)
  await expect(skip).toHaveCount(0)
  expect(sent).toEqual([])
  await popup.getByRole('button', { name: '5 out of 5 stars' }).click()
  await popup.getByRole('button', { name: 'Submit Review' }).click()
  await expect(popup.getByRole('status')).toContainText('We received your review')
  expect(sent).toEqual([2])
})

test('the review popup works from the keyboard and returns focus to the result', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 410 })
  const sent: number[] = []
  await page.route('**/api/reviews/guest', route => {
    sent.push(route.request().postDataJSON().product_id)
    return route.fulfill(sent.length === 1 ? { status: 400, json: { ok: false } } : { json: { ok: true, data: {} } })
  })
  const popup = await openReviewPopup(page), title = popup.getByRole('heading')
  await expect(title).toBeFocused()
  await expect(popup.getByText('Product 1 of 2')).toBeVisible()
  const submit = popup.getByRole('button', { name: 'Submit Review' })
  await popup.getByRole('button', { name: '4 out of 5 stars' }).press('Enter')
  await submit.focus()
  await page.keyboard.down('Enter')
  await expect(popup.getByRole('alert')).toHaveText('Failed to submit review')
  await expect(submit).toBeFocused()
  await expect(submit).toBeInViewport({ ratio: 0.99 })
  // The key is still held, so it repeats.
  await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  expect(sent).toEqual([1])
  await page.keyboard.press('Enter')
  await expect(popup.getByRole('status')).toContainText('We received your review')
  await expect(popup.getByText('Product 2 of 2')).toBeVisible()
  await expect(title).toBeFocused()
  // Tab may visit the browser's own controls, but never the page behind the popup.
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest('dialog[open]'))).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(popup).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Payment Successful!' })).toBeFocused()
  expect(sent).toEqual([1, 1])
})

test('closing a review popup that opened late shows the result again', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 })
  await page.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: { status: 'success' } } }))
  const { promise: ready, resolve: release } = Promise.withResolvers<void>()
  await page.route('**/api/payment/order-items?*', async route => {
    await ready
    await route.fulfill({ json: { ok: true, data: { items: [{ product_id: 1, quantity: 1, name_en: 'Rosewood' }] } } })
  })
  await page.goto('/payment/return?status=success&order_id=731&sig=fixture')
  const result = page.getByRole('heading', { name: 'Payment Successful!' })
  await expect(result).toBeVisible()
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await expect(result).not.toBeInViewport()
  release()
  await expect(page.getByRole('dialog', { name: 'Rate this product' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(result).toBeFocused()
  await expect(result).toBeInViewport({ ratio: 1 })
})

// Shaped like the server's tokens, which name their user in the first part.
const tokenFor = (id: number) => `${Buffer.from(JSON.stringify({ id })).toString('base64url')}.signature`

async function serveTokens(page: Page) {
  const writes: string[] = []
  await page.route(/\/api\/(auth\/me|addresses)/, route => {
    const request = route.request(), name = request.headers().authorization === `Bearer ${tokenFor(7)}` ? 'Noura' : 'Huda'
    if (request.method() !== 'GET') writes.push(`${name}: ${request.postData()}`)
    return route.fulfill({ json: { ok: true, data: [{ id: 1, label: `${name} home`, street: '1', city: 'Hawalli', area: 'Salmiya', block: '4', is_default: 1 }] } })
  })
  return writes
}

/** Records every saved detail that reaches the page, even for one frame. */
async function watchDetails(page: Page) {
  await page.addInitScript(() => {
    const seen = new Set<string>()
    Object.assign(window, { seen })
    new MutationObserver(() => {
      for (const text of document.querySelector('main')?.textContent?.match(/Noura|Huda|@example\.test/g) ?? []) seen.add(text)
    }).observe(document, { childList: true, subtree: true, characterData: true })
  })
  return () => page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen])
}

test('My Profile opened halfway through another login does not mix the two shoppers', async ({ page }) => {
  const writes = await serveTokens(page), details = await watchDetails(page)
  await page.goto('/')
  await page.evaluate(([user, token]) => {
    localStorage.setItem('user', user)
    localStorage.setItem('token', token)
  }, [shopper(8, 'Huda'), tokenFor(7)].map(value => JSON.stringify(value)))
  await page.goto('/profile')
  await expect(page).toHaveURL(/\/login/)
  expect(await details()).toEqual([])
  await page.evaluate(token => localStorage.setItem('token', token), JSON.stringify(tokenFor(8)))
  await page.goto('/profile')
  await expect(page.getByRole('main').getByText('Huda home')).toBeVisible()
  expect(await details()).toContain('Huda')
  expect(writes).toEqual([])
})

test('a login press that starts while the form is being sent does not send it again', async ({ page }) => {
  const sent: Route[] = []
  await page.route('**/api/auth/login', route => { sent.push(route) })
  await page.goto('/login')
  const main = page.getByRole('main'), submit = main.locator('[type=submit]')
  await main.getByLabel('Email').fill('noura@example.test')
  await main.getByLabel('Password', { exact: true }).fill('fixture-password')
  await submit.press('Enter')
  await expect.poll(() => sent.length).toBe(1)
  await expect(submit).toHaveAttribute('aria-disabled', 'true')
  await page.keyboard.press('Enter')
  await page.keyboard.down('Space')
  await submit.hover()
  await page.mouse.down()
  await sent[0].fulfill({ status: 401, json: { ok: false, error: 'Invalid email or password' } })
  await expect(main.getByRole('alert')).toBeVisible()
  await page.keyboard.up('Space')
  await submit.hover()
  await page.mouse.up()
  await expect(submit).not.toHaveAttribute('aria-disabled')
  expect(sent).toHaveLength(1)
  await submit.click()
  await expect.poll(() => sent.length).toBe(2)
})

test('an address saved before the same shopper logs in again keeps Personal Info on the page', async ({ page, context }) => {
  await serveAccounts(context)
  const reads: string[] = []
  page.on('request', request => { if (request.method() === 'GET' && request.url().endsWith('/api/addresses')) reads.push(request.headers().authorization) })
  const saved = new Promise<Route>(resolve => page.route('**/api/addresses/*', resolve))
  await openProfile(page)
  const main = page.getByRole('main'), info = main.getByRole('region', { name: 'Personal Info' }), addresses = main.getByRole('region', { name: 'Addresses' })
  await addresses.getByRole('button', { name: 'Edit' }).click()
  await addresses.getByRole('button', { name: 'Save' }).click()
  const late = await saved
  await page.evaluate(() => {
    localStorage.setItem('token', JSON.stringify('shopper-7-again'))
    window.dispatchEvent(new StorageEvent('storage', { key: 'token' }))
  })
  await expect.poll(() => reads.at(-1)).toBe('Bearer shopper-7-again')
  await expect(info.getByRole('button', { name: 'Edit' })).toBeVisible()
  const count = reads.length
  await late.fulfill({ json: { ok: true, data: {} } })
  await expect.poll(() => reads.length).toBe(count + 1)
  expect(reads.at(-1)).toBe('Bearer shopper-7-again')
  await expect(addresses.getByText('Noura home')).toBeVisible()
  await expect(info.getByRole('button', { name: 'Edit' })).toBeVisible()
})

test('My Profile explains a rejected phone in both languages and keeps the draft for retry', async ({ page }) => {
  await signInShopper(page)
  await page.route('**/api/auth/me', route => {
    if (route.request().method() !== 'PUT') return route.fallback()
    const edits = route.request().postDataJSON()
    if (edits.phone === '123') return route.fulfill({ status: 422, json: { ok: false, error: 'Invalid phone number format' } })
    return route.fulfill({ json: { ok: true, data: { ...shopper(7, 'Noura'), ...edits } } })
  })
  await page.goto('/profile')
  const info = page.getByRole('region', { name: /Personal Info|المعلومات الشخصية/ })
  await info.getByRole('button', { name: 'Edit' }).click()
  const ar = info.locator('[name=name_ar]'), en = info.locator('[name=name_en]'), phone = info.locator('[name=phone]')
  await ar.fill('هدى')
  await en.fill('Huda')
  await phone.fill('123')
  await phone.press('Enter')
  await expect(info.getByRole('alert')).toHaveText('Phone: Check your details and try again.')
  await page.getByRole('button', { name: 'Switch to Arabic' }).click()
  await expect(info.getByRole('alert')).toHaveText('الهاتف: راجع البيانات وحاول مرة أخرى.')
  await expect(ar).toHaveValue('هدى')
  await expect(en).toHaveValue('Huda')
  await expect(phone).toHaveValue('123')
  await phone.fill('50000002')
  await info.getByRole('button', { name: 'حفظ' }).click()
  await expect(info).toContainText('50000002')
  await expect(info).toContainText('هدى')
  await expect(info.getByRole('alert')).toHaveCount(0)
})

test('My Profile hides other validation errors without blaming the phone', async ({ page }) => {
  await signInShopper(page)
  await page.route('**/api/auth/me', route => route.fulfill({ status: 422, json: { ok: false, error: 'English name must be a string (max 100 chars)' } }))
  await page.goto('/profile')
  const info = page.getByRole('region', { name: 'Personal Info' })
  await info.getByRole('button', { name: 'Edit' }).click()
  await info.getByLabel('Name (Arabic)').fill('هدى')
  await info.getByLabel('Name (English)').fill('H'.repeat(101))
  await info.getByRole('button', { name: 'Save' }).click()
  await expect(info.getByRole('alert')).toHaveText('Save failed')
})

test('My Profile shows no saved details for a login the server rejects', async ({ page }) => {
  const details = await watchDetails(page), held: Route[] = []
  await page.route(/\/api\/(orders\?|addresses)/, route => { held.push(route) })
  await page.goto('/')
  await page.evaluate(([user, token]) => {
    localStorage.setItem('user', user)
    localStorage.setItem('token', token)
  }, [shopper(7, 'Noura'), tokenFor(7)].map(value => JSON.stringify(value)))
  await page.goto('/profile')
  await expect(page.getByRole('heading', { name: 'Personal Info' })).toBeVisible()
  await expect.poll(() => new Set(held.map(route => new URL(route.request().url()).pathname)).size).toBe(2)
  expect(await details()).toEqual([])
  for (const route of held) await route.fulfill({ status: 401, json: { ok: false, error: 'Unauthorized' } }).catch(() => {})
  await expect(page).toHaveURL(/\/login/)
  expect(await details()).toEqual([])
})

test('My Profile opens on Retry after the orders and addresses both fail', async ({ page }) => {
  const details = await watchDetails(page)
  let fail = true
  await page.route(/\/api\/(orders\?|addresses)/, route => route.fulfill(fail ? { status: 400, json: { ok: false, error: 'Fixture failure' } }
    : { json: { ok: true, data: [], total: 0 } }))
  await page.goto('/')
  await page.evaluate(([user, token]) => {
    localStorage.setItem('user', user)
    localStorage.setItem('token', token)
  }, [shopper(7, 'Noura'), tokenFor(7)].map(value => JSON.stringify(value)))
  await page.goto('/profile')
  const info = page.getByRole('region', { name: 'Personal Info' })
  await expect(info.getByRole('alert')).toHaveText('Failed to load data')
  expect(await details()).toEqual([])
  fail = false
  await info.getByRole('button', { name: 'Retry' }).press('Enter')
  await expect(info.getByText('Noura', { exact: true })).toBeVisible()
  await expect(info.getByRole('heading')).toBeFocused()
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0)
})

test('My Profile does not open on saved details without a token, when the cookie can belong to someone else', async ({ page, context }) => {
  // Requests without a token get Huda's account, as the server would answer her cookie.
  const writes = await serveTokens(page), details = await watchDetails(page)
  await page.goto('/')
  await context.addCookies([{ name: 'token', value: tokenFor(8), url: page.url(), httpOnly: true }])
  await page.evaluate(user => localStorage.setItem('user', user), JSON.stringify(shopper(7, 'Noura')))
  const reads: string[] = []
  page.on('request', request => { if (/^\/api\/(orders|addresses)/.test(new URL(request.url()).pathname)) reads.push(request.url()) })
  await page.goto('/profile')
  await expect(page).toHaveURL(/\/login/)
  expect(await details()).toEqual([])
  expect(reads).toEqual([])
  expect(writes).toEqual([])
})

test('My Profile drops a draft when another login finishes while the page reads the saved one', async ({ page }) => {
  const writes = await serveTokens(page)
  await page.goto('/')
  const [noura, huda] = [shopper(7, 'Noura'), shopper(8, 'Huda')].map(user => ({ user: JSON.stringify(user), token: JSON.stringify(tokenFor(user.id)) }))
  await page.evaluate(saved => { Object.entries(saved).forEach(([key, value]) => localStorage.setItem(key, value)) }, noura)
  await page.goto('/profile')
  const main = page.getByRole('main')
  await expect(main.getByText('Noura home')).toBeVisible()
  await main.getByRole('button', { name: 'Edit' }).first().click()
  await main.getByLabel('Name (English)').fill('Noura draft')
  await page.evaluate(saved => {
    const read = Storage.prototype.getItem
    Storage.prototype.getItem = function (key) {
      const value = read.call(this, key)
      if (key === 'user') {
        Storage.prototype.getItem = read
        Object.entries(saved).forEach(([key, value]) => localStorage.setItem(key, value))
      }
      return value
    }
    for (const key of ['user', 'user', 'token']) window.dispatchEvent(new StorageEvent('storage', { key, newValue: 'changed' }))
  }, huda)
  await expect(main.getByText('Huda home')).toBeVisible()
  await expect(main.getByText('Huda', { exact: true })).toBeVisible()
  await expect(main.getByRole('textbox')).toHaveCount(0)
  expect(writes).toEqual([])
})

test('an unavailable size remains unavailable through a direct link and changing the photo keeps focus', async ({ page }) => {
  await page.route('**/api/products/rosewood?full=1', route => route.fulfill({ json: { ok: true, data: { ...rosewood, images: '["front.webp","back.webp"]' } } }))
  await page.route('**/imgs/**', route => route.fulfill({ status: 204 }))
  await page.route('**/api/products/rosewood/variants', route => route.fulfill({ json: { ok: true, data: [sizes[0], { ...sizes[1], stock: 0 }] } }))
  await page.goto('/products/rosewood?variant=12')
  const second = page.getByRole('button', { name: 'Product photo 2' })
  await second.press('Enter')
  await expect(second).toBeFocused()
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('img', { name: 'Rosewood' })).toHaveAttribute('src', '/imgs/back.webp?w=800')
  await expect(page.getByRole('button', { name: /Out of Stock.*30 ml/ })).toBeDisabled()
  await page.getByRole('button', { name: /15 ml.*5\.500/ }).click()
  await expect(page.getByRole('button', { name: /Add to Cart.*15 ml/ })).toBeEnabled()
})

test('product details follow the language and the visible photo after filtering the gallery', async ({ page }) => {
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: {
    shipping: { en: 'Local delivery', ar: 'توصيل محلي' }, returns: { en: 'Bring the receipt' },
  } } }))
  await page.route('**/api/products/rosewood?full=1', route => route.fulfill({ json: { ok: true, data: {
    ...rosewood, images: '["product-discovery-set-2.jpg","product-joy-perfume-1.jpg"]',
    details: {
      top: { en: 'Lime', ar: 'ليمون' }, ingredients: { en: 'Rose water', ar: 'ماء الورد' },
      faq: [{ question: { en: 'When?' }, answer: { en: 'At night' } }],
      alt: { 'product-joy-perfume-1.jpg': { en: 'Bottle in sunlight', ar: 'زجاجة في الشمس' } },
    },
  } } }))
  await page.goto('/products/rosewood')
  await expect(page.getByText('At night')).toBeVisible()
  await expect(page.getByText('Rose water')).toBeVisible()
  await page.getByText('Returns and exchanges', { exact: true }).click()
  await expect(page.getByText('Bring the receipt')).toBeVisible()
  const zoom = page.getByRole('button', { name: /Enlarge photo/ })
  await zoom.press('Enter')
  await expect(page.getByRole('dialog').getByRole('img', { name: 'Bottle in sunlight' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(zoom).toBeFocused()
  await page.getByRole('button', { name: 'Switch to Arabic' }).click()
  await expect(page.getByRole('img', { name: 'زجاجة في الشمس' })).toHaveAttribute('src', '/g1/sun-joy.webp')
  await expect(page.getByText('ليمون')).toBeVisible()
  await page.getByText('الشحن', { exact: true }).click()
  await expect(page.getByText('توصيل محلي')).toBeVisible()
  await expect(page.getByText('At night')).toHaveCount(0)
  await expect(page.getByText('الإرجاع والاستبدال')).toHaveCount(0)
})

test('a product never shows an unfinished store text, even after staff sign out while offline', async ({ page, context }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('opened')) return
    sessionStorage.setItem('opened', 'yes')
    localStorage.setItem('token', JSON.stringify('fixture-staff'))
    localStorage.setItem('user', JSON.stringify({ id: 7, role: 'staff', name_en: 'Laila', permissions: ['edit_store_settings'] }))
  })
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: {
    shipping: { en: 'Within [number] days', ar: 'غداً' }, returns: { en: 'Bring the receipt', ar: '' },
  } } }))
  await page.goto('/products/rosewood')
  await expect(page.getByText('Bring the receipt')).toBeVisible()
  await expect(page.getByText('[number]')).toHaveCount(0)
  await page.route('**/api/settings', route => route.abort())
  const other = await context.newPage()
  await other.goto('/contact')
  await other.evaluate(() => { localStorage.removeItem('user'); localStorage.removeItem('token') })
  await other.close()
  await page.getByRole('button', { name: 'Menu' }).click()
  await expect(page.getByRole('link', { name: 'Log In' })).toBeVisible()
  await expect(page.getByText('[number]')).toHaveCount(0)
})

const longProduct = { ...rosewood, related: [musk], reviews: [], rating_average: 5, review_count: 3, details: {
  top: { en: 'Lime' }, heart: { en: 'Rose' }, base: { en: 'Oud' }, ingredients: { en: 'Rose water' }, usage: { en: 'Apply to the wrists' },
} }

// The isolated client has no store server, so add what the server's embedProduct puts into the page.
async function serveProduct(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 })
  const settings = { shipping: { en: 'Local delivery' }, returns: { en: 'Bring the receipt' } }
  const json = JSON.stringify({ slug: 'rosewood', product: longProduct, variants: sizes, categories: [], settings })
  await page.route('**/products/rosewood', async route => {
    if (route.request().resourceType() !== 'document') return route.fallback()
    const response = await route.fetch()
    const body = (await response.text()).replace('<div id="root"></div>', () => `<div id="root"><script id="served-product" type="application/json">${json}</script></div>`)
    await route.fulfill({ response, body })
  })
  // WebKit can drop the space reserved for an image that is answered without content, which moves the reviews.
  await page.route('**/imgs/trust-badges.webp', route => route.fulfill({ path: '../data/imgs/trust-badges.webp' }))
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: settings } }))
  await page.route('**/api/products/rosewood?full=1', route => route.fulfill({ json: { ok: true, data: longProduct } }))
}

function settle(page: Page) {
  return page.evaluate(async () => {
    const frames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    await frames()
    await document.fonts.ready
    await frames()
  })
}

test('a served product opens at #reviews with every section in place before the API answers', async ({ page, browserName }) => {
  await serveProduct(page)
  const gate = Promise.withResolvers<void>()
  await page.route(url => /^\/api\/(settings|categories|products)/.test(url.pathname), async route => { await gate.promise; await route.fallback() })
  await page.goto('/products/rosewood#reviews')
  await expect(page.getByRole('heading', { name: 'Customer Reviews' })).toBeInViewport()
  for (const row of ['Shipping', 'Returns and exchanges']) await expect(page.getByText(row, { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'You May Also Like' })).toBeVisible()
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  await settle(page)
  const footer = await page.getByRole('contentinfo').boundingBox()
  const shifts = browserName === 'chromium' && await page.evaluateHandle(() => {
    const values: number[] = []
    new PerformanceObserver(list => list.getEntries().forEach(e => { if ('value' in e) values.push(Number(e.value)) })).observe({ type: 'layout-shift' })
    return values
  })
  const answered = page.waitForResponse('**/api/products/rosewood?full=1')
  gate.resolve()
  await (await answered).finished()
  await settle(page)
  expect(Math.abs((await page.getByRole('contentinfo').boundingBox())!.y - footer!.y)).toBeLessThan(100)
  if (shifts) expect(await shifts.evaluate(values => values.reduce((sum, value) => sum + value, 0))).toBeLessThan(0.1)
})

// The address changes before the cart is drawn. Until then the product page is still open, and Back would refresh nothing.
async function leaveForCart(page: Page) {
  await page.getByRole('banner').getByRole('link', { name: 'Cart' }).evaluate((link: HTMLElement) => link.click())
  await expect(page.getByRole('heading', { name: 'Your Cart', exact: true })).toBeVisible()
}

test('Back and reload return to the same place on a long product page', async ({ page }) => {
  test.slow()
  await serveProduct(page)
  // Slow enough that the position has to be restored before the product arrives.
  await page.route('**/api/products/rosewood?full=1', async route => { await new Promise(resolve => setTimeout(resolve, 300)); await route.fallback() })
  await page.goto('/products/rosewood')
  const heading = page.getByRole('heading', { name: 'Customer Reviews' })
  await expect(heading).toBeAttached()
  await settle(page)
  await page.locator('#reviews').evaluate(el => scrollTo(0, scrollY + el.getBoundingClientRect().top))
  const left = await page.evaluate(() => scrollY)
  expect(left).toBeGreaterThan(1000)
  const distance = () => page.evaluate(left => Math.abs(scrollY - left), left)
  for (const how of ['Back', 'reload']) {
    if (how === 'Back') await leaveForCart(page)
    // React's development mode cancels a first request. Only the one that the page uses finishes.
    const answered = page.waitForEvent('requestfinished', request => request.url().endsWith('/api/products/rosewood?full=1'))
    if (how === 'Back') {
      await page.goBack()
    } else {
      // Playwright's own reload can crash its Firefox tab.
      await page.evaluate(() => { setTimeout(() => location.reload()) })
    }
    await expect(heading).toBeInViewport()
    await answered
    await settle(page)
    expect(await distance(), how).toBeLessThan(100)
  }
})

for (const answer of ['a sold-out size', 'a failure']) test(`Back sells nothing from memory before the refresh brings ${answer}`, async ({ page }) => {
  await serveProduct(page)
  await page.goto('/products/rosewood?variant=11')
  const add = page.getByRole('button', { name: /(Add to Cart|Out of Stock): Rosewood · 15 ml/ })
  const buy = page.getByRole('link', { name: /Buy Now/ })
  const quick = page.getByRole('button', { name: 'Add Musk to cart' })
  await expect(add).not.toHaveAttribute('aria-disabled')
  await expect(quick).toBeEnabled()
  await settle(page)
  await page.locator('#reviews').evaluate(el => scrollTo(0, scrollY + el.getBoundingClientRect().top))
  const left = await page.evaluate(() => scrollY)
  const distance = () => page.evaluate(left => Math.abs(scrollY - left), left)
  await leaveForCart(page)
  const failing = answer === 'a failure'
  const product = Promise.withResolvers<void>()
  const variants = Promise.withResolvers<void>()
  await page.route(url => url.pathname.startsWith('/api/products'), async route => {
    const size = route.request().url().endsWith('/variants')
    await (size ? variants : product).promise
    if (failing) return route.fulfill({ status: size ? 404 : 503, json: { ok: false } })
    if (size) return route.fulfill({ json: { ok: true, data: [{ ...sizes[0], stock: 0 }, sizes[1]] } })
    await route.fallback()
  })
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Customer Reviews' })).toBeInViewport()
  await expect(add).toHaveAttribute('aria-disabled', 'true')
  await expect(quick).toBeDisabled()
  await expect(page.locator('.g1-purchase-bar').getByText('Loading...')).toBeAttached()
  for (const control of [add, buy, quick]) await control.evaluate((el: HTMLElement) => el.click())
  await expect(page).toHaveURL(/\/products\/rosewood/)
  product.resolve()
  if (failing) {
    const retry = page.getByRole('button', { name: 'Retry' })
    await expect(page.getByRole('alert')).toHaveText('Failed to load product')
    await expect(retry).toBeAttached()
    await expect(buy).toHaveCount(0)
    await settle(page)
    expect(await distance()).toBeLessThan(2)
    // The other request then finds that the product is gone.
    variants.resolve()
    await expect(page.getByRole('heading', { name: 'Rosewood', level: 1 })).toHaveCount(0)
    await expect(retry).toBeVisible()
  } else {
    variants.resolve()
    await expect(add).toHaveAccessibleName(/Out of Stock/)
    await expect(add).toBeDisabled()
    await expect(quick).toBeEnabled()
    await settle(page)
    expect(await distance()).toBeLessThan(100)
  }
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cart') ?? '[]'))).toEqual([])
})

test('Back sells nothing from memory when the shopper left before the first refresh', async ({ page }) => {
  await serveProduct(page)
  // A page that a test answers has no transfer size, so the shop would take it for a cached one.
  await page.addInitScript(() => Object.defineProperty(PerformanceResourceTiming.prototype, 'transferSize', { get: () => 1000 }))
  const gone = Promise.withResolvers<void>()
  await page.route(url => url.pathname.startsWith('/api/products/rosewood'), async route => {
    await gone.promise
    await route.fulfill({ status: 404, json: { ok: false } })
  })
  await page.goto('/products/rosewood')
  const add = page.getByRole('button', { name: 'Add to Cart: Rosewood · 15 ml' })
  const buy = page.getByRole('link', { name: /Buy Now/ })
  const quick = page.getByRole('button', { name: 'Add Musk to cart' })
  // The page just came from the server, so it can sell before the refresh.
  await expect(add).not.toHaveAttribute('aria-disabled')
  await leaveForCart(page)
  await page.goBack()
  await expect(add).toHaveAttribute('aria-disabled', 'true')
  await expect(buy).toHaveAttribute('aria-disabled', 'true')
  await expect(quick).toBeDisabled()
  for (const control of [add, buy, quick]) await control.evaluate((el: HTMLElement) => el.click())
  await expect(page).toHaveURL(/\/products\/rosewood/)
  gone.resolve()
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cart') ?? '[]'))).toEqual([])
})

const reviewed = { ...longProduct, reviews: Array.from({ length: 10 }, (_, id) => (
  { id, rating: 5, comment: 'Cedar and rose. '.repeat(id + 1), name: { ar: 'سارة م.', en: 'Sara M.' }, created_at: '2026-01-05 12:00:00' })) }

const top = (page: Page, selector: string) => page.locator(selector).evaluate(el => el.getBoundingClientRect().top)

const atEnd = (page: Page) => page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))

/** Opens Rosewood from the catalogue. Each request waits until the returned function gives its status. */
async function openHeld(page: Page) {
  const waiting: Route[] = []
  await page.route('**/api/products/rosewood?full=1', route => { waiting.push(route) })
  await page.goto('/products')
  // The browser's own correction would hide a movement that the shop causes.
  await page.addStyleTag({ content: 'html { overflow-anchor: none }' })
  await page.getByRole('article').filter({ hasText: 'Rosewood' }).getByRole('link').first().click()
  await expect(page.locator('.g1-product-loading')).toBeAttached()
  await settle(page)
  return async (status: number) => {
    await expect.poll(() => waiting.length).toBeGreaterThan(0)
    // React's development mode cancels a first request, which can no longer be answered.
    for (const route of waiting.splice(0)) await route.fulfill({ status, json: status === 200 ? { ok: true, data: reviewed } : { ok: false } }).catch(() => {})
  }
}

for (const [width, result] of [[390, 'arrives'], [390, 'fails'], [1440, 'arrives']] as const) {
  test(`the footer stays still at ${width} px when a product opened from the catalogue ${result} late`, async ({ page, browserName }) => {
    await page.setViewportSize({ width, height: 844 })
    const asked: string[] = []
    page.on('request', request => { if (/\/api\/reviews(\?|$)/.test(request.url())) asked.push(request.url()) })
    const answer = await openHeld(page)
    await atEnd(page)
    await settle(page)
    const before = await top(page, '.store-footer')
    expect(before).toBeLessThan(844)
    const shifts = browserName === 'chromium' && await page.evaluateHandle(() => {
      const values: number[] = []
      new PerformanceObserver(list => list.getEntries().forEach(e => { if ('value' in e) values.push(Number(e.value)) })).observe({ type: 'layout-shift' })
      return values
    })
    await answer(result === 'arrives' ? 200 : 400)
    if (result === 'arrives') {
      // The reviews and related products come with the product, so nothing above the footer grows later.
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rosewood')
      await expect(page.locator('#reviews .space-y-4 > .bg-surface')).toHaveCount(10)
      await expect(page.getByRole('heading', { name: 'You May Also Like' })).toBeAttached()
    } else {
      await expect(page.getByRole('main').getByRole('alert')).toHaveText('Failed to load product')
      await expect(page.getByRole('main').getByRole('button', { name: 'Retry' })).toBeInViewport({ ratio: 1 })
    }
    await settle(page)
    expect(Math.abs(await top(page, '.store-footer') - before)).toBeLessThan(2)
    if (shifts) expect(await shifts.evaluate(values => values.reduce((sum, value) => sum + value, 0))).toBeLessThan(0.1)
    expect(asked).toEqual([])
  })
}

test('the failed product page keeps focus on Retry and shows only the failure in red', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/api/categories', route => route.fulfill({ json: { ok: true, data: [
    { id: 1, slug: 'oud-oils', name_en: 'Oud oils', name_ar: 'دهن العود' },
  ] } }))
  const answer = await openHeld(page)
  await atEnd(page)
  await answer(400)
  const main = page.getByRole('main'), message = main.getByRole('alert'), retry = main.getByRole('button', { name: 'Retry' })
  const colour = () => message.evaluate(el => getComputedStyle(el).color)
  const float = page.locator('button.store-float')
  await expect(message).toHaveText('Failed to load product')
  const failure = await colour()
  await expect(main.getByRole('link', { name: 'Oud oils' })).toHaveAttribute('href', '/products?category_slug=oud-oils')
  await expect(float).toBeHidden()
  await retry.press('Enter')
  await expect(message).toHaveText('Loading...')
  expect(await colour()).not.toBe(failure)
  await expect(retry).toBeFocused()
  await expect(retry).toHaveAttribute('aria-disabled', 'true')
  expect(await page.evaluate(() => scrollY)).toBe(0)
  await answer(400)
  await expect(message).toHaveText('Failed to load product')
  await expect(retry).toBeFocused()
  await retry.press('Enter')
  await expect(message).toHaveText('Loading...')
  await answer(200)
  await expect(main.getByRole('button', { name: /Add to Cart.*15 ml/ })).toBeFocused()
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport()
  await atEnd(page)
  await expect(float).toBeVisible()
})

test('a product that loads after Retry shows its focused button on desktop with reduced motion and 200% text', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 844 })
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%' }))
  const answer = await openHeld(page)
  await answer(400)
  await page.getByRole('main').getByRole('button', { name: 'Retry' }).press('Enter')
  await answer(200)
  const add = page.getByRole('button', { name: /Add to Cart.*15 ml/ })
  await expect(add).toBeFocused()
  await settle(page)
  await expect(add).toBeInViewport({ ratio: 1 })
})

async function shopDepartments(page: Page) {
  await page.route('**/api/categories', route => route.fulfill({ json: { ok: true, data: [
    ['oud-oils', 'Oud Oils', 'دهن العود'], ['musk-oils', 'Musk Oils', 'دهن المسك'], ['incense', 'Incense', 'عود البخور'],
    ['flower-oils', 'Flower Oils', 'دهن الورد'], ['perfumes', 'Perfumes', 'عطور'], ['perfume-oils', 'Perfume Oils', 'زيوت العطور'],
  ].map(([slug, name_en, name_ar], i) => ({ id: i + 1, slug, name_en, name_ar })) } }))
}

test('Retry stays readable with 200% text and does not cover a focused department', async ({ page, browserName }) => {
  test.slow()
  await page.setViewportSize({ width: 390, height: 844 })
  await shopDepartments(page)
  await page.addInitScript(() => {
    localStorage.removeItem('cookie-consent:v1')
    document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%' })
  })
  const answer = await openHeld(page)
  await answer(400)
  const main = page.getByRole('main'), message = main.getByRole('alert'), retry = main.getByRole('button', { name: 'Retry' })
  await expect(message).toHaveText('Failed to load product')
  await expect(page.locator('.cookie-strip')).toBeVisible()
  for (const place of ['top', 'end']) {
    await page.evaluate(place => scrollTo(0, place === 'end' ? document.documentElement.scrollHeight : 0), place)
    await settle(page)
    for (const part of [message, retry]) await expect(part, place).toBeInViewport({ ratio: 1 })
  }
  // The page is long enough for this button here, but it would lie over the departments.
  const float = page.locator('button.store-float')
  await expect(float).toBeAttached()
  await expect(float).toBeHidden()
  await page.evaluate(() => scrollTo(0, 0))
  await retry.focus()
  const links = main.getByRole('navigation').getByRole('link'), tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab'
  const count = 5
  await expect(links).toHaveCount(count)
  async function press(key: string, index: number) {
    await page.keyboard.press(key)
    const link = links.nth(index)
    await expect(link).toBeFocused()
    await settle(page)
    const box = (await link.boundingBox())!, bar = (await page.locator('.g1-purchase-actions').boundingBox())!
    expect(box.y, `${key} ${index}`).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height, `${key} ${index}`).toBeLessThanOrEqual(bar.y)
  }
  for (let i = 0; i < count; i++) await press(tab, i)
  await page.keyboard.press(tab)
  for (let i = count - 1; i >= 0; i--) await press(tab.replace('Tab', 'Shift+Tab'), i)
})

test('Retry stays on screen at the end of the failed page on desktop with 200% text', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 844 })
  await page.addInitScript(() => {
    localStorage.removeItem('cookie-consent:v1')
    document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%' })
  })
  // The shop's own departments make its Arabic footer taller than a single one would.
  await shopDepartments(page)
  const answer = await openHeld(page)
  await answer(400)
  const main = page.getByRole('main')
  // At this width the button left the screen in Arabic only.
  await page.getByRole('banner').getByRole('button', { name: /Switch to Arabic/ }).click()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.locator('.cookie-strip')).toBeVisible()
  await atEnd(page)
  await settle(page)
  for (const part of [main.getByRole('alert'), main.getByRole('button', { name: 'إعادة المحاولة' })]) await expect(part).toBeInViewport({ ratio: 1 })
})

test('store information that changes while it is read waits until the shopper has passed it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const texts = (shipping: string) => ({ shipping: { en: shipping }, returns: { en: 'Bring the receipt' } })
  let settings = texts('')
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: settings } }))
  await page.route('**/api/products/rosewood?full=1', route => route.fulfill({ json: { ok: true, data: reviewed } }))
  await page.goto('/products/rosewood')
  await page.addStyleTag({ content: 'html { overflow-anchor: none }' })
  const row = page.locator('.g1-information summary').filter({ hasText: 'Shipping' })
  await expect(page.getByText('Returns and exchanges', { exact: true })).toBeVisible()
  const refresh = async (shipping: string) => {
    settings = texts(shipping)
    const answered = page.waitForEvent('requestfinished', request => request.url().endsWith('/api/settings'))
    await page.evaluate(() => { dispatchEvent(new Event('focus')) })
    await answered
    await settle(page)
  }
  // The end of the information is on screen, with the reviews below it.
  await page.locator('.g1-information').evaluate(el => scrollBy(0, el.getBoundingClientRect().bottom - 200))
  await settle(page)
  const reading = await top(page, '#reviews')
  await refresh('Local delivery')
  expect(Math.abs(await top(page, '#reviews') - reading)).toBeLessThan(2)
  await expect(row).toHaveCount(0)
  // Once the shopper is past it, the row is added above the screen and the reviews stay where they are.
  await page.locator('#reviews').evaluate(el => scrollBy(0, el.getBoundingClientRect().top - 20))
  await expect(row).toHaveCount(1)
  await settle(page)
  expect(Math.abs(await top(page, '#reviews') - 20)).toBeLessThan(2)
  await refresh('')
  await expect(row).toHaveCount(0)
  expect(Math.abs(await top(page, '#reviews') - 20)).toBeLessThan(2)
})

test('store information that first arrives while the product details are read waits too', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const gate = Promise.withResolvers<void>()
  await page.route('**/api/settings', async route => {
    await gate.promise
    // React's development mode cancels a first request, which can no longer be answered.
    await route.fulfill({ json: { ok: true, data: { shipping: { en: 'Local delivery' }, returns: { en: 'Bring the receipt' } } } }).catch(() => {})
  })
  const answer = await openHeld(page)
  await answer(200)
  const ingredients = page.locator('.g1-information summary').filter({ hasText: 'Ingredients' })
  const row = page.locator('.g1-information summary').filter({ hasText: 'Shipping' })
  await ingredients.evaluate(el => scrollBy(0, el.getBoundingClientRect().top - 100))
  await settle(page)
  const reading = await ingredients.evaluate(el => el.getBoundingClientRect().top)
  const answered = page.waitForEvent('requestfinished', request => request.url().endsWith('/api/settings'))
  gate.resolve()
  await answered
  await settle(page)
  expect(Math.abs(await ingredients.evaluate(el => el.getBoundingClientRect().top) - reading)).toBeLessThan(2)
  await expect(row).toHaveCount(0)
  await page.locator('#reviews').evaluate(el => scrollBy(0, el.getBoundingClientRect().top - 20))
  await expect(row).toHaveCount(1)
})

test('the rating link opens the reviews after arriving from the catalogue', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const how of ['click', 'Enter']) {
    await page.goto('/products')
    await page.getByRole('article').filter({ hasText: 'Rosewood' }).getByRole('link').first().click()
    const rating = page.getByRole('link', { name: 'No ratings yet' })
    if (how === 'click') await rating.click()
    else await rating.press('Enter')
    await expect(page).toHaveURL(/#reviews$/)
    await expect(page.getByRole('heading', { name: 'Customer Reviews' })).toBeInViewport()
    await expect(page.getByRole('heading', { name: 'Customer Reviews' })).toBeFocused()
  }
})

test('a late category keeps the gallery in place on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/api/products/rosewood?full=1', route => route.fulfill({ json: { ok: true, data: {
    ...rosewood, name_en: 'Midnight Cedar Eau de Parfum', images: '["product-joy-perfume-1.jpg"]',
  } } }))
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/categories', async route => { await held; await route.fallback() })
  await page.goto('/products/rosewood')
  const gallery = page.getByRole('button', { name: /Enlarge photo/ })
  await expect(gallery).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const before = await gallery.boundingBox()
  release()
  const category = page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Oils' })
  await expect(category).toBeVisible()
  expect((await category.boundingBox())?.width).toBeGreaterThanOrEqual(44)
  expect((await gallery.boundingBox())?.y).toBe(before?.y)
  await page.setViewportSize({ width: 320, height: 568 })
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' })
  const current = page.getByRole('navigation', { name: 'Breadcrumb' }).getByText('Midnight Cedar Eau de Parfum')
  expect((await current.boundingBox())?.width).toBeGreaterThanOrEqual(44)
  expect((await category.boundingBox())?.width).toBeGreaterThanOrEqual(44)
})

test('a long category path arriving after the products keeps mobile layout shift below 0.1', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Requires layout-shift performance entries')
  const names = ['المسك الأبيض وخشب الصندل', 'زيوت المسك الفاخرة', 'الأدهان العطرية']
  const categories = ['White musk and sandalwood', 'Traditional musk oils', 'Perfume oils'].map((name_en, i) => ({
    id: i + 1, parent_id: i === 2 ? null : i + 2, slug: `oil-${i}`, name_en, name_ar: names[i],
  }))
  await page.setViewportSize({ width: 320, height: 568 })
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '150%' }))
  let gate = Promise.withResolvers<void>()
  await page.route('**/api/categories', async route => { await gate.promise; await route.fulfill({ json: { ok: true, data: categories } }) })
  const trail = page.getByRole('navigation', { name: /Breadcrumb|مسار التصفح/ })
  const phones = { arabic: { width: 390, height: 844, text: '150%' }, 'small arabic': { width: 360, height: 640, text: '125%' } }
  for (const step of ['product', 'listing', 'card', 'arabic', 'small arabic'] as const) {
    gate = Promise.withResolvers<void>()
    const phone = step === 'arabic' || step === 'small arabic' ? phones[step] : undefined
    if (phone) {
      await page.setViewportSize(phone)
      await page.route('**/api/products?*', route => route.fulfill({ json: { ok: true, total: 8,
        data: Array.from({ length: 8 }, (_, i) => ({ ...musk, id: i + 1, slug: `musk-${i}` })) } }))
    }
    if (step === 'card') {
      await page.getByRole('article').first().getByRole('link').first().press('Enter')
      await expect(trail.getByRole('button', { name: 'Back' })).toBeVisible()
      await expect(trail.getByText('Traditional musk oils')).toBeVisible()
    } else {
      await page.goto(step === 'product' ? '/products/rosewood' : '/products?category_slug=oil-0&q=rose&in_stock=1')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      if (phone) {
        await page.evaluate(text => { document.documentElement.style.fontSize = text }, phone.text)
        await page.getByRole('banner').getByRole('button', { name: /Switch to Arabic/ }).click()
        // Match a phone's full-width viewport even on hosts with a scrollbar gutter.
        await page.addStyleTag({ content: 'html { scrollbar-gutter: auto; }' })
        await expect(page.getByRole('article')).toHaveCount(8)
        expect((await page.getByRole('main').boundingBox())?.width).toBe(phone.width)
      }
    }
    const shifts = await page.evaluateHandle(async () => {
      await document.fonts.ready
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const values: number[] = []
      new PerformanceObserver(list => list.getEntries().forEach(e => { if ('value' in e) values.push(Number(e.value)) })).observe({ type: 'layout-shift' })
      return values
    })
    const before = await trail.boundingBox()
    gate.resolve()
    await expect(trail.getByText(phone ? names[0] : 'White musk and sandalwood', { exact: true })).toBeVisible()
    if (phone) expect((await trail.boundingBox())?.height).toBe(before?.height)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    expect(await shifts.evaluate(values => values.reduce((sum, value) => sum + value, 0))).toBeLessThan(0.1)
  }
})

/** Saves another login in this tab. A page gets no storage event for its own changes, so it has not heard about it. */
const logInUnheard = (page: Page, user: ReturnType<typeof shopper>) => page.evaluate(user => {
  localStorage.setItem('user', JSON.stringify(user))
  localStorage.setItem('token', JSON.stringify(`shopper-${user.id}`))
}, user)

test('a logout in another tab ends a login that blocked storage could not save', async ({ page, context }) => {
  const saved = await serveAccounts(context)
  await context.route('**/api/auth/logout', route => route.fulfill({ json: { ok: true, data: null } }))
  await context.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Blocked', 'SecurityError') } }))
  const other = await context.newPage()
  for (const tab of [page, other]) {
    const main = tab.getByRole('main')
    await tab.goto('/login?redirect=/profile&lang=en')
    await main.getByLabel('Email', { exact: true }).fill('8@example.test')
    await main.getByLabel('Password', { exact: true }).fill('fixture')
    await main.getByRole('button', { name: 'Log In', exact: true }).click()
    await expect(main.getByText('Huda home')).toBeVisible()
  }
  const main = page.getByRole('main')
  await main.getByRole('button', { name: 'Edit' }).first().click()
  await main.getByLabel('Name (English)').fill('Huda draft')
  await other.getByRole('main').getByRole('button', { name: 'Log Out' }).click()
  await expect(other).not.toHaveURL(/\/profile/)
  await expect(page).toHaveURL(/\/login/)
  expect(saved).toEqual([])
})

test('a login that storage could not save does not return after the login that replaced it ends', async ({ page, context }) => {
  await serveAccounts(context)
  await page.addInitScript(() => {
    const save = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'token' && value.includes('shopper-8')) throw new DOMException('Full', 'QuotaExceededError')
      save.call(this, key, value)
    }
  })
  await page.goto('/login?redirect=/profile&lang=en')
  const main = page.getByRole('main')
  await main.getByLabel('Email', { exact: true }).fill('8@example.test')
  await main.getByLabel('Password', { exact: true }).fill('fixture')
  await main.getByRole('button', { name: 'Log In', exact: true }).click()
  await expect(main.getByText('Huda home')).toBeVisible()
  await logInUnheard(page, shopper(7, 'Noura'))
  await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'token', newValue: 'changed' })))
  await expect(main.getByText('Noura home')).toBeVisible()
  const late: string[] = []
  page.on('request', request => { if (request.headers().authorization === 'Bearer shopper-8') late.push(request.url()) })
  // The other tab's login expires.
  await page.evaluate(() => {
    localStorage.removeItem('token')
    localStorage.removeItem('user')
    window.dispatchEvent(new StorageEvent('storage', { key: 'token', newValue: null }))
  })
  await expect(page).toHaveURL(/\/login/)
  await page.evaluate(() => { history.pushState(null, '', '/products'); dispatchEvent(new PopStateEvent('popstate')) })
  await expect(page.getByRole('button', { name: 'Save Rosewood', exact: true })).toHaveAttribute('aria-disabled', 'false')
  expect(late).toEqual([])
})

test("favourites and reviews wait while one shopper is saved beside another's token", async ({ page }) => {
  const sent: string[] = []
  await page.route(/\/api\/(wishlist|reviews\/mine)/, route => {
    sent.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`)
    return route.fulfill({ json: { ok: true, data: [] } })
  })
  await page.goto('/')
  await page.evaluate(([user, token]) => {
    localStorage.setItem('user', user)
    localStorage.setItem('token', token)
    localStorage.setItem('wishlist', '[1]')
  }, [shopper(8, 'Huda'), tokenFor(7)].map(value => JSON.stringify(value)))
  await page.goto('/products/rosewood')
  await expect(page.getByText('Please log in to leave a review')).toBeVisible()
  expect(sent).toEqual([])
  expect(await page.evaluate(() => localStorage.getItem('wishlist'))).toBe('[1]')
})

test('the review popup drops a draft when another shopper has logged in', async ({ page }) => {
  const sent: (string | undefined)[] = []
  await page.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: { status: 'success' } } }))
  await page.route('**/api/payment/order-items?*', route => route.fulfill({ json: { ok: true, data: { items: [{ product_id: 1, quantity: 1, name_en: 'Rosewood' }] } } }))
  await page.route('**/api/reviews', route => {
    sent.push(route.request().headers().authorization)
    return route.fulfill({ json: { ok: true, data: { id: 1 } } })
  })
  await page.goto('/')
  await logInUnheard(page, shopper(7, 'Noura'))
  await page.goto('/payment/return?status=success&order_id=731&sig=fixture')
  const popup = page.getByRole('dialog', { name: 'Rate this product' }), submit = popup.getByRole('button', { name: 'Submit Review' })
  await popup.getByRole('button', { name: '4 out of 5 stars' }).click()
  await popup.getByRole('textbox').fill('Noura draft')
  await logInUnheard(page, shopper(8, 'Huda'))
  await submit.click()
  await expect(popup.getByRole('textbox')).toHaveValue('')
  await expect(submit).toBeDisabled()
  expect(sent).toEqual([])
  await popup.getByRole('button', { name: '5 out of 5 stars' }).click()
  await submit.click()
  await expect.poll(() => sent).toEqual(['Bearer shopper-8'])
})

test('a logout heard late does not end the login that came after it', async ({ page, context }) => {
  await serveAccounts(context)
  await openProfile(page)
  const main = page.getByRole('main')
  await main.getByRole('button', { name: 'Edit' }).first().click()
  await page.evaluate(() => localStorage.setItem('latest-logout', 'earlier'))
  await logInUnheard(page, shopper(8, 'Huda'))
  await main.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(main.getByText('Huda home')).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'latest-logout', newValue: 'earlier' })))
  await expect(main.getByText('Huda home')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('token'))).toBe('"shopper-8"')
})

test('favourites load for the new shopper when the login changes during the first load', async ({ page }) => {
  const { promise: ready, resolve: release } = Promise.withResolvers<void>()
  const asked: (string | undefined)[] = []
  await page.route('**/api/wishlist', async route => {
    const login = route.request().headers().authorization
    asked.push(login)
    if (login === 'Bearer shopper-7') await ready
    await route.fulfill({ json: { ok: true, data: login === 'Bearer shopper-8' ? [1] : [] } })
  })
  await page.goto('/')
  await logInUnheard(page, shopper(7, 'Noura'))
  await page.goto('/products')
  await expect.poll(() => asked).toContain('Bearer shopper-7')
  await logInUnheard(page, shopper(8, 'Huda'))
  release()
  const save = page.getByRole('button', { name: 'Save Rosewood', exact: true })
  await expect(save).toHaveAttribute('aria-pressed', 'true')
  await expect(save).toHaveAttribute('aria-disabled', 'false')
})

test('a profile edit in another tab leaves a favourite being saved alone', async ({ page }) => {
  const { promise: ready, resolve: release } = Promise.withResolvers<void>()
  const sent: string[] = []
  await page.route(/\/api\/wishlist/, async route => {
    const method = route.request().method()
    sent.push(method)
    if (method === 'PUT') await ready
    await route.fulfill({ json: { ok: true, data: method === 'PUT' ? [1] : [] } })
  })
  await page.goto('/')
  await logInUnheard(page, shopper(7, 'Noura'))
  await page.goto('/products')
  const save = page.getByRole('button', { name: 'Save Rosewood', exact: true })
  await expect(save).toHaveAttribute('aria-disabled', 'false')
  await save.click()
  await expect.poll(() => sent).toContain('PUT')
  await logInUnheard(page, shopper(7, 'Renamed'))
  await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'user', newValue: 'changed' })))
  release()
  await expect(save).toHaveAttribute('aria-pressed', 'true')
  await expect(save).toHaveAttribute('aria-disabled', 'false')
  expect(sent.filter(method => method === 'PUT')).toHaveLength(1)
})

test('a logout in another tab ends a login still on its way when storage is blocked', async ({ page, context }) => {
  const saved = await serveAccounts(context)
  await context.route('**/api/auth/logout', route => route.fulfill({ json: { ok: true, data: null } }))
  await context.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Blocked', 'SecurityError') } }))
  const other = await context.newPage()
  const logIn = async (tab: Page) => {
    const main = tab.getByRole('main')
    await tab.goto('/login?redirect=/profile&lang=en')
    await main.getByLabel('Email', { exact: true }).fill('8@example.test')
    await main.getByLabel('Password', { exact: true }).fill('fixture')
    await main.getByRole('button', { name: 'Log In', exact: true }).click()
  }
  await logIn(page)
  await expect(page.getByRole('main').getByText('Huda home')).toBeVisible()
  // The server never answers this login.
  await other.route('**/api/auth/login', () => {})
  const asked = other.waitForRequest('**/api/auth/login')
  await logIn(other)
  await asked
  await page.getByRole('main').getByRole('button', { name: 'Log Out' }).click()
  await expect(other.getByRole('alert').filter({ hasText: 'The previous logout on this device must finish first' })).toBeVisible()
  await expect(other).toHaveURL(/\/login/)
  // A login that starts after the logout works.
  await other.unroute('**/api/auth/login')
  await logIn(other)
  await expect(other.getByRole('main').getByText('Huda home')).toBeVisible()
  expect(saved).toEqual([])
})

test('a token removed before a login that storage could not save does not end that login', async ({ page, context }) => {
  await serveAccounts(context)
  await page.addInitScript(() => {
    const save = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'token') throw new DOMException('Full', 'QuotaExceededError')
      save.call(this, key, value)
    }
  })
  const main = page.getByRole('main')
  await page.goto('/login?redirect=/profile&lang=en')
  await main.getByLabel('Email', { exact: true }).fill('8@example.test')
  await main.getByLabel('Password', { exact: true }).fill('fixture')
  await main.getByRole('button', { name: 'Log In', exact: true }).click()
  await expect(main.getByText('Huda home')).toBeVisible()
  await main.getByRole('button', { name: 'Edit' }).first().click()
  await main.getByLabel('Name (English)').fill('Huda draft')
  await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'token', newValue: null })))
  await main.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(main.getByText('Huda draft', { exact: true })).toBeVisible()
})

test("a review answered late leaves the next shopper's draft alone", async ({ page }) => {
  const { promise: ready, resolve: release } = Promise.withResolvers<void>()
  await page.route('**/api/payment/status?*', route => route.fulfill({ json: { ok: true, data: { status: 'success' } } }))
  await page.route('**/api/payment/order-items?*', route => route.fulfill({ json: { ok: true, data: { items: [{ product_id: 1, quantity: 1, name_en: 'Rosewood' }] } } }))
  await page.route('**/api/reviews', async route => { await ready; await route.fulfill({ json: { ok: true, data: { id: 1 } } }) })
  await page.goto('/')
  await logInUnheard(page, shopper(7, 'Noura'))
  await page.goto('/payment/return?status=success&order_id=731&sig=fixture')
  const popup = page.getByRole('dialog', { name: 'Rate this product' })
  await popup.getByRole('button', { name: '4 out of 5 stars' }).click()
  const answered = page.waitForResponse('**/api/reviews')
  await popup.getByRole('button', { name: 'Submit Review' }).click()
  await expect(popup.getByRole('button', { name: 'Submitting...' })).toBeVisible()
  await logInUnheard(page, shopper(8, 'Huda'))
  await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'token', newValue: 'changed' })))
  await expect(popup.getByRole('button', { name: 'Submit Review' })).toBeVisible()
  await popup.getByRole('button', { name: '5 out of 5 stars' }).click()
  await popup.getByRole('textbox').fill('Huda draft')
  release()
  await (await answered).finished()
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(popup.getByRole('textbox')).toHaveValue('Huda draft')
  await expect(popup.getByText('We received your review')).toHaveCount(0)
})

/** A browser set to block site data refuses both. */
const blockSiteData = () => {
  Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Blocked', 'SecurityError') } })
  // WebKit can drop a change made to navigator.locks itself, so change its prototype.
  LockManager.prototype.request = () => Promise.reject(new DOMException('The request was denied.', 'SecurityError'))
}

async function sendLogin(page: Page, redirect = '/profile') {
  await page.goto(`/login?redirect=${redirect}&lang=en`)
  await fillLogin(page)
}

async function fillLogin(page: Page, email = '8@example.test') {
  const main = page.getByRole('main')
  await main.getByLabel('Email', { exact: true }).fill(email)
  await main.getByLabel('Password', { exact: true }).fill('fixture')
  await main.getByRole('button', { name: 'Log In', exact: true }).click()
}

test('login, favourites and logout work when the browser blocks site data', async ({ page, context }) => {
  await context.addInitScript(blockSiteData)
  await serveAccounts(context)
  const sent: string[] = []
  await context.route(/\/api\/(wishlist|auth\/logout)/, route => {
    const path = new URL(route.request().url()).pathname
    if (route.request().method() !== 'GET') sent.push(`${route.request().method()} ${path}`)
    return route.fulfill({ json: { ok: true, data: path === '/api/wishlist/1' ? [1] : path === '/api/wishlist' ? [] : null } })
  })
  page.on('request', request => { if (request.url().endsWith('/api/auth/login')) sent.push('login') })
  await sendLogin(page, '/products')
  const save = page.getByRole('button', { name: 'Save Rosewood', exact: true })
  await expect(save).toHaveAttribute('aria-disabled', 'false')
  await save.click()
  await expect.poll(() => sent).toEqual(['login', 'PUT /api/wishlist/1'])
  await sendLogin(page)
  await expect(page.getByRole('main').getByText('Huda home')).toBeVisible()
  await page.getByRole('main').getByRole('button', { name: 'Log Out' }).click()
  await expect(page).not.toHaveURL(/\/profile/)
  await expect.poll(() => sent).toEqual(['login', 'PUT /api/wishlist/1', 'login', 'POST /api/auth/logout'])
})

for (const siteData of ['allowed', 'blocked']) {
  test(`a login that fails is sent once with site data ${siteData}`, async ({ page }) => {
    if (siteData === 'blocked') await page.addInitScript(blockSiteData)
    let sent = 0
    await page.route('**/api/auth/login', route => { sent++; return route.abort('connectionreset') })
    await sendLogin(page)
    await expect(page.getByRole('main').getByRole('alert')).toBeVisible()
    await expect(page.locator('[type=submit]')).not.toHaveAttribute('aria-disabled')
    expect(sent).toBe(1)
  })

  test(`a login that a logout in another tab stops is sent once with site data ${siteData}`, async ({ page, context }) => {
    if (siteData === 'blocked') await context.addInitScript(blockSiteData)
    await serveAccounts(context)
    await context.route('**/api/auth/logout', route => route.fulfill({ json: { ok: true, data: null } }))
    await sendLogin(page)
    await expect(page.getByRole('main').getByText('Huda home')).toBeVisible()
    const other = await context.newPage()
    let sent = 0
    // The server never answers this login.
    await other.route('**/api/auth/login', () => { sent++ })
    await sendLogin(other)
    await expect.poll(() => sent).toBe(1)
    await page.getByRole('main').getByRole('button', { name: 'Log Out' }).click()
    await expect(other.getByRole('alert').filter({ hasText: 'The previous logout on this device must finish first' })).toBeVisible()
    await expect(other.locator('[type=submit]')).not.toHaveAttribute('aria-disabled')
    expect(sent).toBe(1)
  })
}

test('an offline logout ends the login it was meant for after a reload', async ({ page, context }) => {
  await serveAccounts(context)
  const ended: (string | undefined)[] = []
  let connected = false
  await context.route('**/api/auth/logout', route => {
    if (!connected) return route.abort()
    ended.push(route.request().headers().authorization)
    return route.fulfill({ json: { ok: true, data: null } })
  })
  await openProfile(page)
  await page.getByRole('main').getByRole('button', { name: 'Log Out' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Keep this page open.' })).toBeVisible()
  connected = true
  await page.reload()
  await expect.poll(() => page.evaluate(() => localStorage.getItem('logout-unfinished'))).toBeNull()
  expect(ended).toEqual(['Bearer shopper-7'])
})

/** Fills the storage up to the browser's limit, then leaves room for this many characters. Removing 'fill' frees 4096. */
async function fillStorage(page: Page, room: number) {
  await page.evaluate(room => {
    let fill = 'x'.repeat(4096)
    localStorage.setItem('fill', fill)
    // Write each large piece once. Rewriting megabytes for every step takes seconds on a busy machine.
    for (let size = 2 ** 22; size >= 1024; size /= 2) try { localStorage.setItem(`fill-${size}`, 'x'.repeat(size)) } catch { /* Try a smaller piece. */ }
    for (let size = 1024; size >= 1; size /= 2) try {
      localStorage.setItem('fill', fill + 'x'.repeat(size))
      fill += 'x'.repeat(size)
    } catch { /* Try a smaller piece. */ }
    localStorage.setItem('fill', fill.slice(room))
  }, room)
}

async function serveLongTokens(context: BrowserContext) {
  await serveAccounts(context)
  const token = (login: number) => `shopper-8-${login}-${'x'.repeat(300)}`
  let logins = 0
  await context.route('**/api/auth/login', route => route.fulfill({ json: { ok: true, data: { user: shopper(8, 'Huda'), token: token(++logins) } } }))
  return token
}

test('an offline logout ends its login after a reload when storage filled up since the login', async ({ page, context }) => {
  const token = await serveLongTokens(context)
  const ended: (string | undefined)[] = []
  let connected = false
  await page.route('**/api/auth/logout', route => {
    if (!connected) return route.abort()
    ended.push(route.request().headers().authorization)
    return route.fulfill({ json: { ok: true, data: null } })
  })
  await sendLogin(page)
  const main = page.getByRole('main')
  await expect(main.getByText('Huda home')).toBeVisible()
  await fillStorage(page, 0)
  await main.getByRole('button', { name: 'Log Out' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Keep this page open.' })).toBeVisible()
  connected = true
  await page.reload()
  await expect.poll(() => ended).toEqual([`Bearer ${token(1)}`])
})

// Room for both logout markers, for one of them and for none, but never for a token.
for (const room of [200, 36, 0]) test(`an offline logout with ${room} characters of storage left ends only its own login`, async ({ page, context }) => {
  test.slow() // Four page loads fetch the unbundled client.
  const token = await serveLongTokens(context)
  await page.goto('/')
  await expect(page.getByRole('banner')).toBeVisible()
  await fillStorage(page, room)
  const ended: (string | undefined)[] = []
  let connected = false
  await context.route('**/api/auth/logout', route => {
    ended.push(route.request().headers().authorization)
    return route.fulfill({ json: { ok: true, data: null } })
  })
  await page.route('**/api/auth/logout', route => connected ? route.fallback() : route.abort())
  const other = await context.newPage()
  for (const tab of [page, other]) {
    await sendLogin(tab)
    await expect(tab.getByRole('main').getByText('Huda home')).toBeVisible()
  }
  await page.getByRole('main').getByRole('button', { name: 'Log Out' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Keep this page open.' })).toBeVisible()
  await expect(other).toHaveURL(/\/login/)
  // The other tab does not know which login to end. Someone frees storage, logs in there and starts typing.
  await other.evaluate(() => localStorage.removeItem('fill'))
  await sendLogin(other)
  await other.getByRole('main').getByRole('button', { name: 'Edit' }).first().click()
  const name = other.getByRole('main').getByLabel('Name (English)')
  await name.fill('Huda draft')
  connected = true
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(() => ended).toContain(`Bearer ${token(1)}`)
  await expect(page.getByRole('status').filter({ hasText: 'Keep this page open.' })).toHaveCount(0)
  await expect(name).toHaveValue('Huda draft')
  expect(await other.evaluate(() => localStorage.getItem('token'))).toBe(JSON.stringify(token(3)))
  for (const login of [undefined, `Bearer ${token(2)}`, `Bearer ${token(3)}`]) expect(ended).not.toContain(login)
})

test('a late logout that could not be saved leaves the unfinished logout of another tab alone', async ({ page, context }) => {
  test.slow() // Four page loads fetch the unbundled client.
  const token = await serveLongTokens(context)
  await page.goto('/')
  await expect(page.getByRole('banner')).toBeVisible()
  await fillStorage(page, 0)
  const other = await context.newPage()
  const ended: string[] = []
  const connected = { first: false, second: false }
  for (const [name, tab] of [['first', page], ['second', other]] as const) await tab.route('**/api/auth/logout', route => {
    if (!connected[name]) return route.abort()
    // The first tab may also retry the second logout later. Only its own retry counts here.
    if (name === 'first') connected.first = false
    ended.push(`${name} ${route.request().headers().authorization}`)
    return route.fulfill({ json: { ok: true, data: null } })
  })
  const warning = (tab: Page) => tab.getByRole('status').filter({ hasText: 'Keep this page open.' })
  async function logInAndOutOffline(tab: Page) {
    await sendLogin(tab)
    await expect(tab.getByRole('main').getByText('Huda home')).toBeVisible()
    await tab.getByRole('main').getByRole('button', { name: 'Log Out' }).click()
    await expect(warning(tab)).toBeVisible()
  }
  await logInAndOutOffline(page)
  expect(await page.evaluate(() => localStorage.getItem('logout-unfinished'))).toBeNull()
  await other.goto('/')
  await other.evaluate(() => localStorage.removeItem('fill'))
  await logInAndOutOffline(other)
  connected.first = true
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(() => ended).toEqual([`first Bearer ${token(1)}`])
  connected.second = true
  await other.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(() => ended).toEqual([`first Bearer ${token(1)}`, `second Bearer ${token(2)}`])
  for (const tab of [page, other]) await expect(warning(tab)).toHaveCount(0)
})

for (const second of ['saved', 'refused']) test(`logging out twice in one tab ends both logins with the second logout ${second} by storage`, async ({ page, context }) => {
  test.slow() // Three page loads fetch the unbundled client.
  const token = await serveLongTokens(context)
  // This screen shows another tab's login while its own logout is unfinished.
  await page.goto('/admin/homepage?lang=en#preview=private-link')
  const main = page.getByRole('main')
  await expect(main.getByRole('button', { name: 'Login', exact: true })).toBeVisible()
  await fillStorage(page, 0)
  const ended: (string | undefined)[] = []
  let answers = 0
  await context.route('**/api/auth/logout', route => route.abort())
  await page.route('**/api/auth/logout', route => {
    if (!answers) return route.abort()
    answers--
    ended.push(route.request().headers().authorization)
    return route.fulfill({ json: { ok: true, data: null } })
  })
  const warning = page.getByRole('status').filter({ hasText: 'Keep this page open.' })
  async function logOut() {
    await page.getByRole('button', { name: 'Logout' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
    await expect(main.getByRole('button', { name: 'Login', exact: true })).toBeVisible()
    await expect(warning).toBeVisible()
  }
  await main.getByLabel('Email', { exact: true }).fill('8@example.test')
  await main.getByLabel('Password', { exact: true }).fill('fixture')
  await main.getByRole('button', { name: 'Login', exact: true }).click()
  await logOut()
  expect(await page.evaluate(() => localStorage.getItem('logout-unfinished'))).toBeNull()
  // Someone frees storage in another tab and logs in there. The first tab then shows that login.
  const other = await context.newPage()
  await other.goto('/')
  await other.evaluate(() => localStorage.removeItem('fill'))
  await sendLogin(other)
  await expect(other.getByRole('main').getByText('Huda home')).toBeVisible()
  if (second === 'refused') await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError') } })
  await logOut()
  await expect(other).toHaveURL(/\/login/)
  expect(await page.evaluate(() => localStorage.getItem('logout-unfinished'))).toBe(second === 'saved' ? token(2) : null)
  // The connection drops again after the first answer.
  for (const sent of [[`Bearer ${token(1)}`], [`Bearer ${token(1)}`, `Bearer ${token(2)}`]]) {
    await expect(warning).toBeVisible()
    answers = 1
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect.poll(() => ended).toEqual(sent)
  }
  await expect(warning).toHaveCount(0)
})

test('the warning stays until both logins are ended when the second logout comes during a slow retry', async ({ page, context }) => {
  test.slow() // Three page loads fetch the unbundled client.
  const token = await serveLongTokens(context)
  await page.goto('/admin/homepage?lang=en#preview=private-link')
  const main = page.getByRole('main')
  const logIn = main.getByRole('button', { name: 'Login', exact: true })
  await expect(logIn).toBeVisible()
  await fillStorage(page, 0)
  const sent: (string | undefined)[] = []
  const answers = [Promise.withResolvers<void>(), Promise.withResolvers<void>()]
  let connected = false
  await context.route('**/api/auth/logout', route => route.abort())
  await page.route('**/api/auth/logout', async route => {
    if (!connected) return route.abort()
    const answer = answers[sent.length]
    sent.push(route.request().headers().authorization)
    await answer?.promise
    return route.fulfill({ json: { ok: true, data: null } })
  })
  const warning = page.getByRole('status').filter({ hasText: 'Keep this page open.' })
  const logOut = page.getByRole('button', { name: 'Logout' })
  await main.getByLabel('Email', { exact: true }).fill('8@example.test')
  await main.getByLabel('Password', { exact: true }).fill('fixture')
  await logIn.click()
  await logOut.click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
  await expect(warning).toBeVisible()
  const other = await context.newPage()
  await other.goto('/')
  await other.evaluate(() => localStorage.removeItem('fill'))
  await sendLogin(other)
  await expect(other.getByRole('main').getByText('Huda home')).toBeVisible()
  await logOut.click()
  connected = true
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(() => sent).toEqual([`Bearer ${token(1)}`])
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
  await expect(logOut).toHaveCount(0)
  await expect(warning).toBeVisible()
  answers[0].resolve()
  await expect.poll(() => sent).toEqual([`Bearer ${token(1)}`, `Bearer ${token(2)}`])
  await expect(warning).toBeVisible()
  answers[1].resolve()
  await expect(warning).toHaveCount(0)
  await expect(logIn).toBeVisible()
})

test('confirming a second logout after the first one failed still ends that login', async ({ page, context }) => {
  await serveAccounts(context)
  const ended: (string | undefined)[] = []
  let connected = false
  const { promise: lost, resolve: lose } = Promise.withResolvers<void>()
  await context.route('**/api/auth/logout', async route => {
    if (!connected) {
      await lost
      return route.abort()
    }
    ended.push(route.request().headers().authorization)
    return route.fulfill({ json: { ok: true, data: null } })
  })
  const warning = page.getByRole('status').filter({ hasText: 'Keep this page open.' })
  await openProfile(page)
  await page.getByRole('main').getByRole('button', { name: 'Log Out' }).click()
  // The menu still offers the logout while the first one waits for the server.
  await page.getByRole('banner').getByRole('button', { name: 'Menu' }).click()
  await page.locator('#store-drawer').getByRole('button', { name: 'Log Out' }).click()
  lose()
  await expect(warning).toHaveCount(1)
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  connected = true
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(warning).toHaveCount(0)
  expect(ended).toContain('Bearer shopper-7')
})

test('a cash order with a login that has ended is refused and leaves nothing to recover', async ({ page, context }) => {
  await serveAccounts(context)
  await context.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: { deliveryFee: 3, cashOrderLimit: 100, deliveryEstimate: { ar: 'اليوم', en: 'Today' } } } }))
  await context.route('**/api/delivery/estimate', route => route.fulfill({ json: { ok: true, data: { fee: 3, is_fallback: false, kuwait_address: true } } }))
  await context.route('**/api/products/2', route => route.fulfill({ json: { ok: true, data: musk } }))
  await context.route('**/api/products/2/variants', route => route.fulfill({ json: { ok: true, data: [] } }))
  const orders: (string | undefined)[] = []
  await context.route('**/api/checkout', route => {
    orders.push(route.request().headers().authorization)
    return route.fulfill({ status: 401, json: { ok: false, error: 'Unauthorized' } })
  })
  await openProfile(page)
  await page.goto('/checkout?buy=2&quantity=1')
  const main = page.getByRole('main')
  await main.locator('input[type=tel]').fill('55512345')
  await main.getByRole('radio', { name: 'Cash on delivery' }).check()
  await main.getByRole('button', { name: /^Place order 11/ }).click()
  await expect(main.locator('input[type=email]')).toBeVisible()
  expect(orders).toEqual(['Bearer shopper-7'])
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key === 'token' || key.startsWith('cash:')))).toEqual([])
})

test('without a browser lock, a late logout answer does not end the login after it', async ({ page, context }) => {
  await context.addInitScript(blockSiteData)
  await serveAccounts(context)
  const { promise: answer, resolve: release } = Promise.withResolvers<void>()
  const sent: string[] = []
  let connected = false
  await context.route('**/api/auth/logout', async route => {
    if (!connected) return route.abort()
    sent.push('logout')
    if (sent.length === 1) await answer
    return route.fulfill({ json: { ok: true, data: null } })
  })
  await sendLogin(page)
  const main = page.getByRole('main')
  await expect(main.getByText('Huda home')).toBeVisible()
  await main.getByRole('button', { name: 'Log Out' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Keep this page open.' })).toBeVisible()
  page.on('request', request => { if (request.url().endsWith('/api/auth/login')) sent.push('login') })
  connected = true
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(() => sent).toEqual(['logout'])
  await openInPlace(page, '/login?redirect=/profile')
  await fillLogin(page)
  await expect(main.locator('[type=submit]')).toHaveAttribute('aria-disabled', 'true')
  release()
  await expect(main.getByText('Huda home')).toBeVisible()
  expect(sent).toEqual(['logout', 'login'])
})

for (const siteData of ['allowed', 'blocked']) test(`the last login submitted is the one that stays, with site data ${siteData}`, async ({ page, context }) => {
  if (siteData === 'blocked') await context.addInitScript(blockSiteData)
  await serveAccounts(context)
  const sent: string[] = []
  await page.route('**/api/auth/login', route => {
    const { email } = route.request().postDataJSON()
    sent.push(email)
    // The first login never gets an answer.
    if (email !== '7@example.test') return route.fallback()
  })
  await page.goto('/login?redirect=/profile&lang=en')
  await fillLogin(page, '7@example.test')
  await expect.poll(() => sent).toEqual(['7@example.test'])
  await openInPlace(page, '/products')
  await expect(page.getByRole('button', { name: 'Save Rosewood', exact: true })).toBeVisible()
  await openInPlace(page, '/login?redirect=/profile')
  const dropped = page.waitForEvent('requestfailed', request => request.url().endsWith('/api/auth/login'))
  await fillLogin(page)
  // The browser no longer waits for the first login, so a late answer cannot replace the second.
  expect((await dropped).postDataJSON().email).toBe('7@example.test')
  await expect(page.getByRole('main').getByText('Huda home')).toBeVisible()
  expect(sent).toEqual(['7@example.test', '8@example.test'])
})

const refuseMessages = () => {
  window.BroadcastChannel = class { constructor() { throw new DOMException('Blocked', 'SecurityError') } } as unknown as typeof BroadcastChannel
}
const closeTabsMessage = (page: Page) => page.getByRole('status').filter({ hasText: /Close your other shop tabs|أغلق علامات تبويب المتجر الأخرى/ })

async function openInPlace(page: Page, path: string) {
  await page.evaluate(path => { history.pushState({}, '', path); dispatchEvent(new PopStateEvent('popstate', { state: {} })) }, path)
}

for (const refused of ['nothing', 'storage', 'storage and messages']) test(`logout asks to close other tabs only if they cannot hear it, with ${refused} refused`, async ({ page, context }) => {
  if (refused !== 'nothing') await context.addInitScript(blockSiteData)
  if (refused === 'storage and messages') await context.addInitScript(refuseMessages)
  await serveAccounts(context)
  await context.route('**/api/auth/logout', route => route.fulfill({ json: { ok: true, data: null } }))
  await sendLogin(page)
  await expect(page.getByRole('main').getByText('Huda home')).toBeVisible()
  const loggedOut = page.waitForResponse('**/api/auth/logout')
  await page.getByRole('main').getByRole('button', { name: 'Log Out' }).click()
  await loggedOut
  await expect(page).not.toHaveURL(/\/profile/)
  const message = closeTabsMessage(page)
  if (refused !== 'storage and messages') {
    // The admin adds the message half a second after a page load.
    await page.waitForTimeout(1000)
    return expect(message).toHaveCount(0)
  }
  await expect(message).toBeInViewport()
  expect(await page.evaluate(() => document.activeElement?.closest('[role=status]'))).toBeNull()
  // It stays on the next page and ends with the next login.
  await openInPlace(page, '/login')
  const main = page.getByRole('main')
  await main.getByLabel('Email', { exact: true }).fill('8@example.test')
  await expect(message).toBeVisible()
  await main.getByLabel('Password', { exact: true }).fill('fixture')
  await main.getByRole('button', { name: 'Log In', exact: true }).click()
  await expect(message).toHaveCount(0)
})

async function logOutOfAdmin(page: Page, context: BrowserContext, beforeReload = async () => {}) {
  await context.addInitScript(blockSiteData)
  await context.addInitScript(refuseMessages)
  await serveAccounts(context)
  await context.route('**/api/auth/logout', route => route.fulfill({ json: { ok: true, data: null } }))
  await page.goto('/admin/homepage?lang=en#preview=private-link')
  const main = page.getByRole('main')
  await main.getByLabel('Email', { exact: true }).fill('8@example.test')
  await main.getByLabel('Password', { exact: true }).fill('fixture')
  await main.getByRole('button', { name: 'Login', exact: true }).click()
  await page.getByRole('button', { name: 'Logout' }).click()
  await beforeReload()
  // The message also shows for a moment before the reload.
  const reloaded = page.waitForEvent('load')
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
  await reloaded
  await expect(page).toHaveURL(url => url.pathname === '/')
  await expect(page.getByRole('banner')).toBeVisible()
}

test('a logout from the admin asks to close other tabs after the page reloads into the shop', async ({ page, context }) => {
  await logOutOfAdmin(page, context)
  await expect(closeTabsMessage(page)).toBeInViewport()
  await page.reload()
  await expect(page.getByRole('banner')).toBeVisible()
  await page.waitForTimeout(1000)
  await expect(closeTabsMessage(page)).toHaveCount(0)
})

test('a login just after an admin logout stops the message that asks to close other tabs', async ({ page, context }) => {
  await page.clock.install()
  await logOutOfAdmin(page, context, () => page.clock.pauseAt(Date.now() + 60_000))
  await openInPlace(page, '/login')
  const main = page.getByRole('main')
  await main.locator('input[type=email]').fill('8@example.test')
  await main.locator('input[type=password]').fill('fixture')
  await main.locator('[type=submit]').click()
  await expect(page).not.toHaveURL(/\/login/)
  await page.clock.runFor(1000)
  await expect(closeTabsMessage(page)).toHaveCount(0)
})

test('leaving the page just after an admin logout still asks to close other tabs, once', async ({ page, context }) => {
  await page.clock.install()
  await logOutOfAdmin(page, context, () => page.clock.pauseAt(Date.now() + 60_000))
  await expect(closeTabsMessage(page)).toHaveCount(0)
  await openInPlace(page, '/products')
  await page.clock.runFor(1000)
  await expect(closeTabsMessage(page)).toBeInViewport()
  await page.goBack()
  await expect(page).toHaveURL(url => url.pathname === '/')
  await page.reload()
  await expect(page.getByRole('banner')).toBeVisible()
  await page.clock.runFor(1000)
  await expect(closeTabsMessage(page)).toHaveCount(0)
})

test('a login in another tab ends the message that asks to close other tabs', async ({ page, context }) => {
  await page.addInitScript(refuseMessages)
  // Storage has no room for the login, so removing the user frees none for the logout markers.
  await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError') } })
  await serveAccounts(context)
  await context.route('**/api/auth/logout', route => route.fulfill({ json: { ok: true, data: null } }))
  await sendLogin(page)
  await page.getByRole('main').getByRole('button', { name: 'Log Out' }).click()
  await expect(closeTabsMessage(page)).toBeInViewport()
  const other = await context.newPage()
  await sendLogin(other)
  await expect(other.getByRole('main').getByText('Huda home')).toBeVisible()
  await expect(closeTabsMessage(page)).toHaveCount(0)
})
