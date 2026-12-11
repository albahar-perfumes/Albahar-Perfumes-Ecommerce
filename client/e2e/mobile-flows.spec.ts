import { test, expect, type Page } from '@playwright/test'

// Functional flows on a real mobile profile. Complements the layout sweep:
// here we prove the tap-driven UX actually works (menu, cart, locale, theme).

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.waitForLoadState('networkidle')
})

async function openMobileMenu(page: Page): Promise<void> {
  await page.locator('button[aria-controls="mobile-nav"]').click()
  await expect(page.locator('#mobile-nav a').first()).toBeVisible({ timeout: 5000 })
  // Let the grid-rows transition settle so buttons stop moving.
  await page.waitForTimeout(400)
}

test('menu search finds products', async ({ page }) => {
  await openMobileMenu(page)
  const input = page.locator('#mobile-nav input[type="text"]')
  await input.fill('oud')
  await input.press('Enter')
  await expect(page).toHaveURL(/\/products/, { timeout: 10000 })
  await expect(page.locator('body')).toContainText(/منتج|product/i)
})

test('add to cart from product page and cart shows the item', async ({ page }) => {
  await page.goto('/products')
  await page.waitForLoadState('networkidle')
  await page.locator('a[href^="/products/"]').first().click()
  await expect(page).toHaveURL(/\/products\//)
  await page.waitForLoadState('networkidle')
  // Mobile sticky buy bar is the last "Add to Cart" button on the page.
  const addBtn = page.locator('button').filter({ hasText: /أضف إلى السلة|Add to Cart/ }).last()
  await expect(addBtn).toBeVisible({ timeout: 10000 })
  await addBtn.click()
  await page.waitForTimeout(500)
  await page.goto('/cart')
  await page.waitForLoadState('networkidle')
  // Item rows render the product name as a link plus qty controls.
  await expect(page.locator('main a[href^="/products/"]').first()).toBeVisible()
  expect(await page.locator('button[aria-label*="زيادة"], button[aria-label*="Increase quantity"]').count()).toBeGreaterThan(0)
})

test('locale toggle switches html dir and persists after reload', async ({ page }) => {
  await openMobileMenu(page)
  const toggle = page.locator('#mobile-nav button').filter({ hasText: /AR\s*\||EN\s*\|/ }).first()
  await toggle.click()
  await page.waitForTimeout(600)
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('en')
  expect(await page.evaluate(() => document.documentElement.dir)).toBe('ltr')
  await page.reload()
  await page.waitForLoadState('networkidle')
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('en')
})

test('dark mode toggle adds .dark and persists after reload', async ({ page }) => {
  await openMobileMenu(page)
  const themeBtn = page.locator('#mobile-nav button[aria-label*="الوضع"], #mobile-nav button[aria-label*="mode" i]').first()
  await themeBtn.click()
  await page.waitForTimeout(400)
  expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(true)
  await page.reload()
  await page.waitForLoadState('networkidle')
  expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(true)
})

test('nav links match the live catalogue', async ({ page }) => {
  const navHrefs = await page.evaluate(() =>
    [...document.querySelectorAll('header a[href*="category_slug="]')].map((a) => (a as HTMLAnchorElement).getAttribute('href')),
  )
  // The nav derives category links from the same API the storefront uses.
  const res = await page.evaluate(() => fetch('/api/categories').then((r) => r.json()))
  const expected = (res.data as Array<{ slug: string }>)
    .filter((c) => c.slug !== 'services')
    .map((c) => `/products?category_slug=${c.slug}`)
  expect(new Set(navHrefs)).toEqual(new Set(expected))
})

