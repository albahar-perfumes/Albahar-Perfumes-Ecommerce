import { expect, test, type Page } from '@playwright/test'
import { houseFilm, originalSections, type HomeSection, type HomepageEditor } from '../../server/lib/homepage'

class Homepage {
  constructor(private page: Page) {}

  async setTitle(language: string, text: string) {
    await this.page.getByLabel(`Title · ${language}`, { exact: true }).fill(text)
  }

  async publish() {
    await this.page.getByRole('button', { name: 'Publish', exact: true }).click()
    await this.page.getByRole('dialog').getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(this.page.getByText('Homepage published in both languages.')).toBeVisible()
  }
}

test('a signed-out preview keeps its private destination and the guest list through staff login', async ({ page, context, baseURL }) => {
  test.slow()
  const unexpected: string[] = []
  await context.addInitScript(() => {
    localStorage.setItem('locale', 'en')
    localStorage.setItem('cookie-consent:v1', 'accepted')
    if (!localStorage.getItem('wishlist')) localStorage.setItem('wishlist', '[20]')
  })
  await context.route('**/*', route => {
    const req = route.request()
    const url = new URL(req.url())
    const leaked = req.url().includes('private-link') || req.headers().referer?.includes('private-link')
    if (url.origin !== baseURL && req.frame().page() !== page && !leaked) return route.abort()
    if (url.origin !== baseURL || url.pathname.startsWith('/api/wishlist') || leaked) {
      unexpected.push(url.hostname + url.pathname)
      return route.abort()
    }
    if (url.pathname === '/api/auth/login') return route.fulfill({ json: { ok: true, data: {
      token: 'fixture', user: { id: 7, role: 'staff', permissions: ['manage_pages_and_content'] },
    } } })
    if (url.pathname === '/api/admin/homepage/preview/read') {
      expect(req.postDataJSON()).toEqual({ token: 'private-link' })
      return route.fulfill({ status: 410, json: { ok: false, error: 'Preview expired' } })
    }
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { ok: true, data: [], total: 0 } })
    return route.continue()
  })
  const shop = await context.newPage()
  await shop.goto('/cart')
  await expect(shop.getByRole('banner')).toBeVisible()
  await page.goto('/admin/homepage#preview=private-link')
  await page.getByLabel('Email', { exact: true }).fill('editor@example.test')
  await page.getByLabel('Password', { exact: true }).fill('synthetic-test')
  await page.getByRole('button', { name: 'Login', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('Preview unavailable. Ask an editor for a new link.')
  await page.getByRole('link', { name: 'Skip to content' }).press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  await expect(page).toHaveURL(/#preview=private-link$/)
  await expect(page.getByRole('alert')).toHaveText('Preview unavailable. Ask an editor for a new link.')
  await shop.bringToFront()
  await shop.getByRole('button', { name: 'Menu', exact: true }).click()
  await expect(shop.getByRole('link', { name: 'Admin', exact: true })).toBeVisible()
  await shop.reload()
  await expect(shop.getByRole('banner')).toBeVisible()
  expect(unexpected).toEqual([])
  expect(await page.evaluate(() => localStorage.getItem('wishlist'))).toBe('[20]')
})

test('a failed film keeps the editor retry focused and reports the error outside the preview frame', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 7, role: 'staff', permissions: ['manage_pages_and_content'] }))
    localStorage.setItem('token', JSON.stringify('fixture-staff'))
  })
  const crop = { ...houseFilm.desk, video: '/api/homepage/media/00000000-0000-4000-8000-000000000000.mp4' }
  const draft = { ...houseFilm, desk: crop, mobile: null }
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== baseURL) return route.abort()
    if (url.pathname === crop.video) return route.fulfill({ status: 404 })
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const [hero] = originalSections(draft)
    const data = url.pathname === '/api/admin/homepage' ? { revision: 1, draft: [hero, hero, hero, hero] } : []
    return route.fulfill({ json: { ok: true, data, total: 0 } })
  })
  await page.goto('/admin/homepage?lang=en')
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  const controls = page.getByRole('button', { name: /Play preview/ })
  await expect(controls).toHaveCount(4)
  const last = controls.last()
  const { width, height } = (await last.boundingBox())!
  expect(Math.min(width, height)).toBeGreaterThanOrEqual(44)
  await last.press('Enter')
  await expect(page.frameLocator('iframe').locator('.home-hero').last()).toBeInViewport()
  const retry = page.getByRole('button', { name: /Retry.*4\. Saffron Musk/ })
  await expect(retry).toBeFocused()
  await expect(retry).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('status').filter({ hasText: 'Video unavailable' })).toBeInViewport({ ratio: 1 })
  await expect(controls).toHaveCount(3)
})

test('editors can preview a saved draft privately and publish both languages together', async ({ browser, page, context, baseURL }) => {
  test.slow()
  const state: HomepageEditor = { revision: 0, draft: null, published: null, updated: null, publishedBy: null, canRestore: false }
  const staff = { id: 7, name_ar: 'ليلى', name_en: 'Laila', role: 'staff', permissions: ['manage_pages_and_content'] }
  const stamp = { ...staff, at: '2026-12-20T09:00:00Z' }
  const unexpected: string[] = []
  await context.route('**/*', route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== baseURL || url.pathname.startsWith('/api/wishlist')) {
      unexpected.push(url.hostname + url.pathname)
      return route.abort()
    }
    const path = url.pathname
    if (!path.startsWith('/api/')) return route.continue()
    const respond = (data: unknown) => route.fulfill({ json: { ok: true, data, total: 0 } })
    if (path === '/api/admin/homepage') return respond(state)
    if (path === '/api/categories') return respond([{ id: 1, slug: 'gifts', name_ar: 'الهدايا', name_en: 'Gifts' }])
    if (path === '/api/admin/homepage/preview') return respond({ token: 'fixture-link' })
    if (path === '/api/admin/homepage/preview/read') {
      expect(request.postDataJSON()).toEqual({ token: 'fixture-link' })
      return respond(state.draft)
    }
    if (path === '/api/admin/homepage/draft' || path === '/api/admin/homepage/publish') {
      const { revision, sections } = request.postDataJSON() as { revision: number; sections: HomeSection[] }
      expect(revision).toBe(state.revision)
      state.revision++
      if (path.endsWith('/draft')) {
        state.draft = sections
        state.updated = stamp
      } else {
        state.published = sections
        state.publishedBy = stamp
        state.draft = null
        state.updated = null
      }
      return respond(state)
    }
    return respond([])
  })
  await context.addInitScript(user => {
    if (location.pathname.startsWith('/admin/')) {
      localStorage.setItem('user', JSON.stringify(user))
      localStorage.setItem('token', JSON.stringify('fixture-staff'))
      localStorage.setItem('cookie-consent:v1', 'accepted')
      if (localStorage.getItem('wishlist') === null) localStorage.setItem('wishlist', '[17]')
    }
  }, staff)
  await page.goto('/admin/homepage?lang=en')
  const editor = new Homepage(page)
  await expect(page.getByRole('button', { name: 'Switch to Arabic' })).toHaveAccessibleName(/العربية/)
  await editor.setTitle('English', 'Oud oils')
  await editor.setTitle('العربية', 'دهن العود')
  await page.getByRole('button', { name: 'Add section' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'FAQ', exact: true }).click()
  await editor.setTitle('English', 'About oud')
  await editor.setTitle('العربية', 'عن العود')
  for (const [language, question, answer] of [['English', 'Where?', 'Kuwait'], ['العربية', 'أين؟', 'الكويت']]) {
    await page.getByLabel(`Question · ${language}`, { exact: true }).fill(question)
    await page.getByLabel(`Answer · ${language}`, { exact: true }).fill(answer)
  }
  await page.getByRole('button', { name: 'Move up' }).press('Enter')
  await expect(page.getByRole('button', { name: 'Move up' })).toBeFocused()
  await page.getByRole('button', { name: 'Oud oils' }).click()
  await page.getByRole('button', { name: 'Switch to Arabic' }).click()
  await page.getByRole('button', { name: 'صور', exact: true }).click()
  const description = page.getByLabel('وصف الصورة · العربية', { exact: true })
  await description.fill('')
  await page.getByRole('button', { name: 'النصوص', exact: true }).click()
  await page.getByRole('button', { name: 'نشر', exact: true }).click()
  await expect(page.getByText('أكمل الحقل المحدد.')).toBeVisible()
  await expect(description).toBeFocused()
  await expect(description).toHaveAttribute('lang', 'ar')
  await description.fill('زجاجة دهن عود')
  await page.getByRole('button', { name: 'التبديل إلى الإنجليزية' }).click()
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByText('Draft saved.')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Title · English', { exact: true })).toHaveValue('Oud oils')
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(page.frameLocator('iframe').locator('.home-departments a').last()).toHaveAttribute('href', '/products?category_slug=gifts')
  await page.getByRole('button', { name: 'Create preview link' }).click()
  const opened = context.waitForEvent('page')
  await page.getByRole('link', { name: 'Open preview' }).click()
  const preview = await opened
  await expect(preview.getByRole('heading', { name: 'Oud oils', level: 1 })).toBeVisible({ timeout: 20000 })
  await preview.getByRole('link', { name: 'Skip to content' }).press('Enter')
  await expect(preview.getByRole('main')).toBeFocused()
  await expect(preview).toHaveURL(/#preview=/)
  await preview.getByRole('button', { name: 'Where?' }).click()
  await expect(preview.getByRole('region', { name: 'Where?' })).toHaveText('Kuwait')
  await expect(preview.getByRole('link', { name: 'Gifts' })).toHaveAttribute('href', '/products?category_slug=gifts')
  expect(unexpected).toEqual([])
  expect(await preview.evaluate(() => localStorage.getItem('wishlist'))).toBe('[17]')
  await preview.close()
  await page.getByRole('button', { name: 'Back to editor' }).click()

  const shop = await browser.newPage({ baseURL })
  await shop.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== baseURL) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const data = url.pathname === '/api/homepage' ? state.published : []
    return route.fulfill({ json: { ok: true, data, total: 0 } })
  })
  try {
    await shop.goto('/?lang=en')
    await expect(shop.getByRole('heading', { name: 'Saffron Musk', level: 1 })).toBeVisible()
    await editor.publish()
    await shop.reload()
    await expect(shop.getByRole('heading', { name: 'Oud oils', level: 1 })).toBeVisible()
    await shop.getByRole('banner').getByRole('button', { name: 'Switch to Arabic' }).click()
    await expect(shop.getByRole('heading', { name: 'دهن العود', level: 1 })).toBeVisible()
    await expect(shop.getByRole('button', { name: 'أين؟' })).toBeVisible()
    expect(unexpected).toEqual([])
  } finally {
    await shop.close()
  }
})

test('staff choose row products by keyboard, and reviews at the end of the list close the shop page', async ({ page, baseURL }) => {
  const title = { ar: 'مختارات', en: 'Picks' }
  const products = ['Rose', 'Amber', 'Musk'].map((name, i) => ({ id: i + 1, sku: name, slug: name.toLowerCase(), name_en: name, name_ar: name,
    description_en: '', description_ar: '', price: 10 + i, list_price: i ? 15 : null, images: '[]', volume: '3ml', in_stock: true, has_variants: false }))
  const review = { id: 1, rating: 4, comment: 'رائحة هادئة', at: '2026-12-01T10:00:00Z', name: { ar: null, en: null }, product: products[0] }
  const row = { type: 'product-row', hidden: false, content: { title, source: 'chosen', ids: [1, 98, 99, 2, 3], category: null, count: 4 } } satisfies HomeSection
  const reviews = { type: 'reviews', hidden: false, content: { title: { ar: 'آراء', en: 'Opinions' }, count: 3 } } satisfies HomeSection
  const [hero, faq] = originalSections()
  let saved: HomeSection[] = []
  let reviewed: 'approved' | 'failed' | 'revoked' = 'approved'
  let rowEmpty = false
  let gate = Promise.resolve()
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 7, role: 'staff', permissions: ['manage_pages_and_content'] }))
    localStorage.setItem('token', JSON.stringify('fixture-staff'))
    localStorage.setItem('cookie-consent:v1', 'rejected')
  })
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== baseURL) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    let data: unknown = []
    if (url.pathname === '/api/products/all/choices') data = products
    if (url.pathname === '/api/admin/homepage') data = { revision: 1, draft: null, published: [hero, row, reviews, faq] }
    if (url.pathname === '/api/admin/homepage/items') {
      if (reviewed === 'failed') return route.fulfill({ status: 503, json: { ok: false } })
      const { rows } = route.request().postDataJSON() as { rows: unknown[] }
      await gate
      data = { rows: rows.map(() => ({ products, total: 3 })), reviews: reviewed === 'approved' ? [review] : [], reviewCount: 1 }
    }
    if (url.pathname === '/api/admin/homepage/discard') data = { revision: 3, draft: null, published: [hero, row, reviews, faq] }
    if (url.pathname === '/api/admin/homepage/draft') {
      saved = (route.request().postDataJSON() as { sections: HomeSection[] }).sections
      data = { revision: 2, draft: saved, published: null }
    }
    if (url.pathname === '/api/homepage') data = [hero, ...rowEmpty ? [] : [{ ...row, content: { title, place: 1, products } }],
      { ...reviews, content: { title: reviews.content.title, place: 2, reviews: [review] } }, faq]
    return route.fulfill({ json: { ok: true, data, total: Array.isArray(data) ? data.length : 0 } })
  })
  await page.goto('/admin/homepage?lang=en')
  await page.getByRole('button', { name: 'Picks' }).click()
  await expect(page.getByText('Hidden from shoppers')).toHaveCount(2)
  // Each deleted product needs its own name, or its buttons sound the same.
  await page.getByRole('button', { name: 'Remove from row: Deleted product at position 3', exact: true }).press('Enter')
  await expect(page.getByRole('button', { name: 'Remove from row: Amber' })).toBeFocused()
  await page.getByRole('button', { name: 'Remove from row: Deleted product at position 2', exact: true }).press('Enter')
  await expect(page.getByRole('button', { name: 'Remove from row: Amber' })).toBeFocused()
  const down = page.getByRole('button', { name: 'Move down: Rose' })
  await down.press('Enter')
  await expect(down).toBeFocused()
  await down.press('Enter')
  await expect(page.getByRole('button', { name: 'Move up: Rose' })).toBeFocused()
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByText('Draft saved.')).toBeVisible()
  expect(saved[1]).toEqual({ ...row, content: { ...row.content, ids: [2, 3, 1] } })

  // The editor already holds this review. The preview must not show it once a new request fails or leaves it out.
  reviewed = 'failed'
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Failed to load data')
  await expect(page.locator('iframe')).toHaveCount(0)
  reviewed = 'revoked'
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.frameLocator('iframe').getByRole('heading', { name: 'Picks' })).toBeVisible()
  await expect(page.frameLocator('iframe').getByRole('heading', { name: 'Opinions' })).toHaveCount(0)
  // Changing version and returning to the editor must not reuse that answer either.
  reviewed = 'failed'
  await page.getByRole('button', { name: 'Show published' }).click()
  await expect(page.getByRole('alert')).toContainText('Failed to load data')
  await expect(page.locator('iframe')).toHaveCount(0)
  await page.getByRole('button', { name: 'Back to editor' }).click()
  await page.getByRole('button', { name: 'Opinions' }).click()
  await expect(page.getByRole('alert')).toContainText('Could not load the number of approved written reviews.')
  await expect(page.getByText(/approved reviews? with text/)).toHaveCount(0)

  // While a changed row is loading, the earlier review count is out of date too.
  reviewed = 'approved'
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByText(/1 approved review with text/)).toBeVisible()
  await page.getByRole('button', { name: 'Picks' }).click()
  await page.getByRole('button', { name: 'On Sale' }).click()
  await expect(page.getByText('3 products are on Sale.')).toBeVisible()
  await page.getByRole('button', { name: 'Switch to Arabic' }).click()
  await expect(page.getByText('٣ منتجات')).toBeVisible()
  await page.getByRole('button', { name: 'التبديل إلى الإنجليزية' }).click()
  const limit = (name: string) => page.getByRole('group', { name: 'Show up to' }).getByRole('button', { name })
  reviewed = 'failed'
  await limit('8').click()
  await expect(page.getByRole('alert')).toContainText('Could not load the number of products on Sale.')
  reviewed = 'approved'
  let open!: () => void
  gate = new Promise(resolve => { open = resolve })
  // Going back to the first limit must not bring back its earlier answer, or keep the error of the other one.
  await limit('4').click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.getByRole('button', { name: 'Opinions' }).click()
  await expect(page.getByRole('group', { name: 'Show up to' })).toBeVisible()
  await expect(page.getByText(/approved reviews? with text/)).toHaveCount(0)
  open()
  await expect(page.getByText(/1 approved review with text/)).toBeVisible()
  await page.getByRole('button', { name: 'Discard' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByText('Draft discarded.')).toBeVisible()

  await page.goto('/?lang=en')
  await expect(page.getByRole('region', { name: 'Picks' }).getByRole('article')).toHaveCount(3)
  const opinions = page.getByRole('region', { name: 'Opinions' })
  await expect(opinions.getByText('Customer', { exact: true })).toBeVisible()
  await expect(opinions.getByRole('link', { name: 'Rose' })).toHaveAttribute('href', '/products/rose')
  const headings = await page.getByRole('main').getByRole('heading', { level: 2 }).allTextContents()
  expect(headings[0]).toBe('Picks')
  expect(headings.slice(-2)).toEqual(['Opinions', 'FAQ'])
  await opinions.getByRole('link', { name: 'Rose' }).press('Enter')
  await expect(page).toHaveURL(/products\/rose/)
  await expect(opinions).toHaveCount(0)
  rowEmpty = true
  await page.goBack()
  await expect(opinions.getByRole('link', { name: 'Rose' })).toBeFocused()
  await expect(opinions.getByRole('link', { name: 'Rose' })).toBeInViewport()
  await expect(page.getByRole('region', { name: 'Picks' })).toHaveCount(0)
})

test.describe('homepage editor with a shared draft', () => {
  const title = (en: string, ar: string) => ({ ar, en })
  const row = (name: ReturnType<typeof title>, source: 'chosen' | 'category' | 'sale') =>
    ({ type: 'product-row', hidden: false, content: { title: name, source, ids: source === 'chosen' ? [1] : [], category: source === 'category' ? 1 : null, count: 4 } }) satisfies HomeSection
  const sections = [row(title('Gifts', 'هدايا'), 'category'), row(title('Offers', 'عروض'), 'sale'), row(title('Picks', 'مختارات'), 'chosen'),
    { type: 'banner', hidden: false, content: { title: title('Banner', 'لافتة'), desk: null, mobile: null, cta: title('Shop', 'تسوق'), destination: { type: 'all' } } },
    { type: 'reviews', hidden: false, content: { title: title('Opinions', 'آراء'), count: 3 } }] satisfies HomeSection[]
  let failing: boolean
  let answer: Promise<void> | undefined

  test.beforeEach(async ({ page, baseURL }) => {
    failing = false
    answer = undefined
    await page.addInitScript(() => {
      localStorage.setItem('user', JSON.stringify({ id: 7, role: 'staff', permissions: ['manage_pages_and_content'] }))
      localStorage.setItem('token', JSON.stringify('fixture-staff'))
      localStorage.setItem('cookie-consent:v1', 'rejected')
    })
    await page.route('**/*', async route => {
      const url = new URL(route.request().url())
      if (url.origin !== baseURL) return route.abort()
      if (!url.pathname.startsWith('/api/')) return route.continue()
      const editor = { name_en: 'Laila Al Sabah', name_ar: 'ليلى الصباح', at: '2026-12-20T09:00:00Z', id: 9 }
      let data: unknown = []
      if (url.pathname === '/api/categories') data = [{ id: 1, slug: 'gifts', name_en: 'Gifts', name_ar: 'هدايا' }]
      if (url.pathname === '/api/admin/homepage') data = { revision: 1, draft: sections, published: sections, updated: editor, publishedBy: editor, canRestore: true }
      if (url.pathname === '/api/admin/homepage/items' || url.pathname === '/api/products/all/choices') {
        await answer
        if (failing) return route.fulfill({ status: 400, json: { ok: false } })
        if (url.pathname === '/api/admin/homepage/items') data = { rows: (route.request().postDataJSON() as { rows: unknown[] }).rows.map(() => ({ products: [], total: 3 })), reviews: [], reviewCount: 2 }
      }
      return route.fulfill({ json: { ok: true, data, total: 0 } })
    })
  })

  test('banner buttons only offer products with unambiguous links', async ({ page }) => {
    const products = ['oud', '24', 'featured'].map((slug, id) => ({ id: id + 1, sku: slug === '24' ? 'MUSK-SAFFRON' : slug, slug, name_en: slug }))
    await page.route('**/api/products/all/choices', route => route.fulfill({ json: { ok: true, data: products } }))
    await page.goto('/admin/homepage?lang=en')
    await page.getByRole('button', { name: /4 Banner/ }).click()
    const destination = page.getByRole('combobox', { name: 'Button destination' })
    await expect(destination.getByRole('option', { name: 'oud' })).toHaveCount(1)
    await expect(destination.getByRole('option', { name: /^(24|featured|Saffron Musk)$/ })).toHaveCount(0)
  })

  for (const [name, group] of [['Gifts', 'Products to show'], ['Offers', 'Products to show'], ['Picks', 'Products to show'], ['Banner', 'Button destination'], ['Opinions', 'Show up to']]) {
    test(`Retry keeps the keyboard focus in ${name}`, async ({ page }) => {
      failing = true
      await page.goto('/admin/homepage?lang=en')
      await page.getByRole('button', { name: new RegExp(`^\\d ${name}`) }).click()
      const retry = page.getByRole('button', { name: 'Retry' }), nearby = page.getByRole('group', { name: group, exact: true })
      const field = page.getByLabel('Title · English')
      // Opening a section focuses its title on the next frame.
      await expect(field).toBeFocused()
      await retry.press('Enter')
      await expect(retry).toBeFocused()
      const held = Promise.withResolvers<void>()
      answer = held.promise
      await retry.press('Enter')
      await expect(nearby).toBeFocused()
      // Staff can move on while the request runs. A second failure must not pull them back.
      await field.focus()
      held.resolve()
      await expect(retry).toBeVisible()
      await expect(field).toBeFocused()
      failing = false
      await retry.press('Enter')
      await expect(retry).toHaveCount(0)
      await expect(nearby).toBeFocused()
    })
  }

  for (const path of ['homepage', 'pages/eid']) test(`a preview link pasted into the ${path} editor asks before it discards edits`, async ({ page }) => {
    await page.route('**/api/admin/pages/eid', route => route.fulfill({ json: { ok: true, data: { kind: 'campaign', slug: 'eid', search: { title: title('Eid', 'العيد'), description: title('', '') }, image: null, live: false,
      revision: 1, draft: sections, published: null, updated: null, publishedBy: null, canRestore: false } } }))
    await page.goto('/admin/instagram?lang=en')
    await page.goto(`/admin/${path}`)
    await page.getByRole('button', { name: /^\d Gifts/ }).click()
    const field = page.getByLabel('Title · English'), dialog = page.getByRole('dialog')
    await field.fill('Presents')
    const paste = () => page.evaluate(() => { location.hash = 'preview=private-link' })
    for (const way of [paste, paste, () => page.evaluate(() => history.forward())]) {
      await way()
      await expect(dialog).toContainText('Leave the editor?')
      await dialog.getByRole('button', { name: 'Cancel' }).click()
      await expect(field).toHaveValue('Presents')
      await expect(field).toBeFocused()
      await expect(page).toHaveURL(new RegExp(`/admin/${path}$`))
    }
    await paste()
    await dialog.getByRole('button', { name: 'Leave' }).click()
    await expect(page).toHaveURL(/#preview=private-link$/)
    await expect(field).toHaveCount(0)
    await expect(page.locator('.he-brand')).toHaveText('Draft preview')
    await page.goBack()
    await expect(page).toHaveURL(new RegExp(`/admin/${path}$`))
    await expect(page.getByRole('button', { name: /^\d Gifts/ })).toBeVisible()
  })

  for (const lang of ['en', 'ar']) test(`large text on a phone wraps the editor's buttons only between words in ${lang}`, async ({ page }) => {
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      await page.goto(`/admin/homepage?lang=${lang}`)
      await page.locator('.he-row').first().click()
      await expect(page.locator('.he-warning button')).toBeVisible()
      const result = await page.evaluate(() => {
        // The editor sets its text sizes in pixels, so enlarge every element as a phone's text setting does.
        const all = [...document.querySelectorAll<HTMLElement>('.he-page, .he-page *')]
        const sizes = all.map(element => parseFloat(getComputedStyle(element).fontSize))
        all.forEach((element, i) => element.style.setProperty('font-size', `${sizes[i] * 2}px`, 'important'))
        const broken: string[] = []
        for (const element of document.querySelectorAll('.he-page :is(button, h1, .he-warning)')) {
          const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
          while (text.nextNode()) for (const word of text.currentNode.textContent!.matchAll(/\S+/g)) {
            const range = document.createRange()
            range.setStart(text.currentNode, word.index)
            range.setEnd(text.currentNode, word.index + word[0].length)
            const lines = [...range.getClientRects()].filter(line => line.width > 1).map(line => Math.round(line.top / 6))
            if (new Set(lines).size > 1) broken.push(word[0])
          }
        }
        return { broken, overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth }
      })
      expect(result, `${width}px`).toEqual({ broken: [], overflow: false })
    }
  })

  test('tabbing through fields on a phone keeps each one above the publish bar', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/admin/homepage?lang=en')
    await page.getByRole('button', { name: /^\d Banner/ }).click()
    await expect(page.locator('[name=title-en]')).toBeFocused()
    for (const name of ['title-ar', 'cta-en', 'cta-ar']) {
      await page.keyboard.press('Tab')
      const field = page.locator(`[name=${name}]`)
      await expect(field).toBeFocused()
      await expect.poll(async () => {
        const [box, bar] = await Promise.all([field.boundingBox(), page.locator('.he-publish').boundingBox()])
        return box!.y + box!.height <= bar!.y
      }, name).toBe(true)
    }
  })

  for (const [action, height] of [['typing', 720], ['typing', 744], ['resizing', 744]] as const) test(`${action} with large text keeps the field above the publish bar at ${height} px high`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height })
    await page.goto('/admin/homepage?lang=en')
    await page.getByRole('button', { name: /^\d Banner/ }).click()
    await expect(page.locator('[name=title-en]')).toBeFocused()
    await page.evaluate(() => {
      const all = [...document.querySelectorAll<HTMLElement>('.he-page, .he-page *')]
      const sizes = all.map(element => parseFloat(getComputedStyle(element).fontSize))
      all.forEach((element, i) => element.style.setProperty('font-size', `${sizes[i] * 2}px`, 'important'))
    })
    const bar = page.locator('.he-publish'), field = page.locator('[name=cta-ar]')
    await expect(bar).toHaveCSS('position', 'static')
    for (let i = 0; i < 3; i++) await page.keyboard.press('Tab')
    await expect(field).toBeFocused()
    const above = async () => {
      const [box, top] = await Promise.all([field.boundingBox(), bar.boundingBox()])
      return box!.y >= 0 && box!.y + box!.height <= Math.min(top!.y, page.viewportSize()!.height)
    }
    // The first edit shortens the status, so the bar would fit over the page again.
    if (action === 'typing') {
      await page.keyboard.type('x')
      await expect(bar).toContainText('Unsaved changes')
      await page.evaluate(() => new Promise(done => setTimeout(done, 200)))
      expect(await above()).toBe(true)
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.evaluate(() => new Promise(done => setTimeout(done, 200)))
    expect(await above()).toBe(true)
    // A resize fixes the bar again when it covers no field staff are typing in.
    await field.blur()
    await page.setViewportSize({ width: 390, height: 860 })
    await expect(bar).toHaveCSS('position', 'fixed')
  })

  test('typing in an answer taller than the screen keeps the line in view', async ({ page }) => {
    const faq = { type: 'faq', hidden: false, content: { title: title('FAQ', 'أسئلة'), items: [{ question: title('Q', 'س'), answer: title('A', 'ج') }] } }
    const editor = { name_en: 'Laila Al Sabah', name_ar: 'ليلى الصباح', at: '2026-12-20T09:00:00Z', id: 9 }
    await page.route('**/api/admin/homepage', route => route.fulfill({ json: { ok: true, data: { revision: 1, draft: [faq], published: [faq], updated: editor, publishedBy: editor, canRestore: true } } }))
    await page.setViewportSize({ width: 390, height: 720 })
    await page.goto('/admin/homepage?lang=en')
    await page.locator('.he-row').click()
    await expect(page.locator('[name=title-en]')).toBeFocused()
    await page.evaluate(() => {
      const all = [...document.querySelectorAll<HTMLElement>('.he-page, .he-page *')]
      const sizes = all.map(element => parseFloat(getComputedStyle(element).fontSize))
      all.forEach((element, i) => element.style.setProperty('font-size', `${sizes[i] * 2}px`, 'important'))
    })
    await expect(page.locator('.he-publish')).toHaveCSS('position', 'static')
    const field = page.locator('[name=answer-0-en]')
    await field.evaluate(element => { element.style.height = '680px'; scrollBy({ top: element.getBoundingClientRect().top - 90, behavior: 'instant' }) })
    await field.click({ position: { x: 60, y: 30 } })
    await page.keyboard.type('x')
    await expect(page.locator('.he-publish')).toContainText('Unsaved changes')
    await page.evaluate(() => new Promise(done => setTimeout(done, 200)))
    // The first edit removes "Review draft" above the field, which moves the field up in WebKit.
    const line = (await field.boundingBox())!.y + 30
    expect(line).toBeGreaterThan(0)
    expect(line).toBeLessThan((await page.locator('.he-publish').boundingBox())!.y)
  })

  test('large text on a phone leaves every field above the publish bar', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/admin/homepage?lang=en')
    await page.getByRole('button', { name: /^\d Banner/ }).click()
    await page.evaluate(() => {
      const all = [...document.querySelectorAll<HTMLElement>('.he-page, .he-page *')]
      const sizes = all.map(element => parseFloat(getComputedStyle(element).fontSize))
      all.forEach((element, i) => element.style.setProperty('font-size', `${sizes[i] * 2}px`, 'important'))
    })
    await expect.poll(() => page.evaluate(() => {
      scrollTo(0, document.documentElement.scrollHeight)
      const field = document.querySelector('select[name=destination]')!.getBoundingClientRect()
      return field.bottom <= document.querySelector('.he-publish')!.getBoundingClientRect().top
    })).toBe(true)
  })
})
