import { test, expect } from '@playwright/test'

test.describe('Cart and Checkout Flow', () => {
  test('cart page loads', async ({ page }) => {
    await page.goto('/cart')
    await page.waitForLoadState('networkidle')
    await expect(page.locator('body')).toBeVisible()
  })

  test('empty cart shows empty state', async ({ page }) => {
    await page.addInitScript(() => { localStorage.removeItem('cart') })
    await page.goto('/cart')
    await page.waitForLoadState('networkidle')
    const body = page.locator('body')
    await expect(body).toContainText(/فارغة/i)
  })

  test('checkout page loads when logged out', async ({ page }) => {
    await page.goto('/checkout')
    await page.waitForLoadState('networkidle')
    await expect(page).toHaveURL(/\/checkout/, { timeout: 10000 })
  })

  test('add product to cart and verify', async ({ page }) => {
    // Go to products page and wait for API
    const prodRes = page.waitForResponse((res) => res.url().includes('/api/products') && res.status() === 200)
    await page.goto('/products')
    await prodRes
    await page.waitForLoadState('networkidle')

    // Click first product
    const productLink = page.locator('a[href^="/products/"]').first()
    await expect(productLink).toBeVisible({ timeout: 10000 })
    await productLink.click()

    // Wait for product detail API
    await page.waitForResponse((res) => /\/api\/products\/[^/]+$/.test(res.url()) && res.status() === 200)
    await page.waitForLoadState('networkidle')

    // Click add to cart
    const addToCart = page.locator('button:visible').filter({ hasText: /أضف|إضافة|Add to Cart|سلة|شراء/ }).first()
    await expect(addToCart).toBeVisible({ timeout: 10000 })
    await addToCart.click()
    await page.waitForTimeout(1000)

    // Navigate to cart and verify product was added
    await page.goto('/cart')
    await page.waitForLoadState('networkidle')
    const body = page.locator('body')
    await expect(body).toContainText(/KWD|د\.ك/)
  })
})
