import { test, expect, type Page } from '@playwright/test'

// Functional flows on a real mobile profile. Complements the layout sweep:
// here we prove the tap-driven UX actually works (menu, cart, locale, theme).

async function openMobileMenu(page: Page) {
  await page.getByRole('banner').getByRole('button', { name: 'القائمة', exact: true }).click()
  const menu = page.getByRole('dialog')
  await expect(menu).toBeVisible()
  return menu
}

test('menu search finds products', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('banner').getByRole('button', { name: 'بحث عن منتجات...' }).click()
  const input = page.getByRole('dialog').getByRole('combobox')
  await input.fill('oud')
  await input.press('Enter')
  await expect(page).toHaveURL(/\/products\?q=oud$/)
  await expect(page.getByRole('main').getByRole('article').first()).toBeVisible()
})

test('add to cart from product page and cart shows the item', async ({ page }) => {
  await page.goto('/products')
  await page.getByRole('main').getByRole('article').first().getByRole('link').first().click()
  await expect(page).toHaveURL(/\/products\//)
  await page.getByRole('button', { name: 'رفض', exact: true }).click()
  const addBtn = page.getByRole('button', { name: /^أضف إلى السلة:/ })
  await expect(addBtn).toBeVisible({ timeout: 10000 })
  await addBtn.click()
  await page.getByRole('banner').getByRole('link', { name: 'سلة التسوق', exact: true }).click()
  const line = page.getByRole('main').getByRole('listitem').first()
  await expect(line.getByRole('link')).toBeVisible()
  await expect(line.getByRole('button', { name: /^زيادة الكمية/ })).toBeVisible()
})

test('locale toggle switches html dir and persists after reload', async ({ page }) => {
  await page.goto('/')
  const menu = await openMobileMenu(page)
  await menu.getByRole('button', { name: 'التبديل إلى الإنجليزية' }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
})

test('dark mode toggle adds .dark and persists after reload', async ({ page }) => {
  await page.goto('/')
  const menu = await openMobileMenu(page)
  await menu.getByRole('button', { name: 'الوضع الليلي' }).click()
  await expect(page.locator('html')).toHaveClass(/\bdark\b/)
  await page.reload()
  await expect(page.locator('html')).toHaveClass(/\bdark\b/)
})

test('nav links match the live catalogue', async ({ page }) => {
  await page.goto('/')
  const menu = await openMobileMenu(page)
  // The nav derives category links from the same API the storefront uses.
  const res = await page.evaluate(() => fetch('/api/categories').then((r) => r.json()))
  const expected = (res.data as Array<{ slug: string }>)
    .filter((c) => c.slug !== 'services')
    .map((c) => `/products?${new URLSearchParams({ category_slug: c.slug })}`)
  const links = menu.locator('a[href*="category_slug="]')
  await expect(links).toHaveCount(expected.length)
  const hrefs = await links.evaluateAll(items => items.map(a => a.getAttribute('href')))
  expect(new Set(hrefs)).toEqual(new Set(expected))
})

