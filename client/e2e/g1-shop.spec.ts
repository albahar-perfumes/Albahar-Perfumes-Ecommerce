import { expect, test } from '@playwright/test'

const rosewood = { id: 1, sku: 'WOOD', slug: 'rosewood', name_en: 'Rosewood', name_ar: 'خشب الورد', price: 5.5, has_variants: true, in_stock: true, category_id: 1, images: '[]' }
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
    } else if (path === '/api/products/rosewood') data = rosewood
    else if (path === '/api/products/rosewood/variants') data = sizes
    else if (path === '/api/categories') data = [{ id: 1, slug: 'oils', name_en: 'Oils', name_ar: 'أدهان' }]
    else if (path === '/api/products/cart') {
      const { items } = route.request().postDataJSON() as { items: { variant_id?: number }[] }
      data = { lines: items.map(i => sizes.find(s => s.id === i.variant_id) ?? musk) }
    } else if (path.startsWith('/api/')) data = []
    else return route.continue()
    return route.fulfill({ json: { ok: true, data, total: Array.isArray(data) ? data.length : 0 } })
  })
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
  await login.getByRole('button', { name: 'Login', exact: true }).press('Enter')
  await expect(login.getByRole('heading', { name: 'Rosewood' })).toBeVisible()
  await page.bringToFront()
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Shopper' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Save Rosewood', exact: true })).toHaveAttribute('aria-disabled', 'false')
  expect(await page.evaluate(() => localStorage.getItem('wishlist'))).toBe('[]')
  expect(merges).toEqual([{ product_ids: [1] }])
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
  await expect(page.getByText('27.500 KWD', { exact: true })).toBeVisible()
  await button(/Remove.*Rosewood.*15 ml/).press('Enter')
  await expect(button(/Remove.*Rosewood.*15 ml/)).toHaveCount(0)
  await expect(page.getByText('22.000 KWD', { exact: true }).first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.getByRole('link', { name: /Rosewood.*30 ml/ }).click()
  await expect(page).toHaveURL(/rosewood\?variant=12$/)
  await expect(button(/Increase quantity.*Rosewood.*30 ml/)).toBeDisabled()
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

test('an unavailable size remains unavailable through a direct link and changing the photo keeps focus', async ({ page }) => {
  await page.route('**/api/products/rosewood', route => route.fulfill({ json: { ok: true, data: { ...rosewood, images: '["front.webp","back.webp"]' } } }))
  await page.route('**/imgs/**', route => route.fulfill({ status: 204 }))
  await page.route('**/api/products/rosewood/variants', route => route.fulfill({ json: { ok: true, data: [sizes[0], { ...sizes[1], stock: 0 }] } }))
  await page.goto('/products/rosewood?variant=12')
  const second = page.getByRole('button', { name: 'Product photo 2' })
  await second.press('Enter')
  await expect(second).toBeFocused()
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('img', { name: 'Rosewood' })).toHaveAttribute('src', '/imgs/back.webp')
  await expect(page.getByRole('button', { name: /Out of Stock.*30 ml/ })).toBeDisabled()
  await page.getByRole('button', { name: /15 ml.*5\.500/ }).click()
  await expect(page.getByRole('button', { name: /Add to Cart.*15 ml/ })).toBeEnabled()
})
