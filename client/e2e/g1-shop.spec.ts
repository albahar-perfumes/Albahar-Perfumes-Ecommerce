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
