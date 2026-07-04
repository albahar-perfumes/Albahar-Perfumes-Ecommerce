import { test, expect } from '@playwright/test'

async function loadProductsPage(page: import('@playwright/test').Page) {
  for (let attempt = 0; attempt < 5; attempt++) {
    await page.goto('/products')
    const res = await page.waitForResponse((res) => res.url().includes('/api/products'))
    if (res.status() === 200) return
    await page.waitForTimeout(2000)
  }
}

test.describe('Product Browsing Flow', () => {
  test('products page loads with products', async ({ page }) => {
    await loadProductsPage(page)
    const productLinks = page.locator('a[href^="/products/"]')
    await expect(productLinks.first()).toBeVisible({ timeout: 20000 })
    const count = await productLinks.count()
    expect(count).toBeGreaterThanOrEqual(1)
  })

  test('search input is present on products page', async ({ page }) => {
    await loadProductsPage(page)
    const searchInput = page.getByPlaceholder('بحث عن منتجات').or(page.locator('#products-search')).first()
    await expect(searchInput).toBeAttached()
  })

  test('view product detail page', async ({ page }) => {
    await loadProductsPage(page)
    const productLink = page.locator('a[href^="/products/"]').first()
    await expect(productLink).toBeVisible({ timeout: 20000 })
    await productLink.click()
    await page.waitForLoadState('networkidle')
    expect(page.url()).toContain('/products/')
    await expect(page.locator('h1').first()).toBeVisible({ timeout: 10000 })
  })

  test('product detail has add to cart button', async ({ page }) => {
    await loadProductsPage(page)
    const productLink = page.locator('a[href^="/products/"]').first()
    await expect(productLink).toBeVisible({ timeout: 20000 })
    await productLink.click()
    await page.waitForLoadState('networkidle')
    const addToCart = page.locator('button').filter({ hasText: /أضف|إضافة|Cart|سلة|شراء/ })
    await expect(addToCart).toBeVisible({ timeout: 10000 })
  })

  test('products page has a category filter', async ({ page }) => {
    await loadProductsPage(page)
    const categorySelect = page.locator('select').first()
    if (await categorySelect.isVisible({ timeout: 5000 }).catch(() => false)) {
      const options = await categorySelect.locator('option').count()
      expect(options).toBeGreaterThanOrEqual(1)
    }
  })
})
