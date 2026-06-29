import { test, expect } from '@playwright/test'

test.describe('Error and Edge Cases', () => {
  test('navigate to nonexistent route shows 404', async ({ page }) => {
    await page.goto('/nonexistent-route')
    await page.waitForLoadState('networkidle')
    await expect(page.locator('body')).toContainText(/404/, { timeout: 10000 })
  })

  test('navigate to /checkout while logged out shows checkout page', async ({ page }) => {
    await page.goto('/checkout')
    await page.waitForLoadState('networkidle')
    await expect(page).toHaveURL(/\/checkout/, { timeout: 10000 })
  })

  test('navigate to /admin while logged out redirects to /login', async ({ page }) => {
    await page.goto('/admin')
    await page.waitForLoadState('networkidle')
    await expect(page).toHaveURL(/\/login/, { timeout: 10000 })
  })

  test('navigate to /profile while logged out redirects to /login', async ({ page }) => {
    await page.goto('/profile')
    await page.waitForLoadState('networkidle')
    await expect(page).toHaveURL(/\/login/, { timeout: 10000 })
  })

  test('invalid product slug shows error state', async ({ page }) => {
    await page.goto('/products/this-product-definitely-does-not-exist')
    await page.waitForLoadState('networkidle')
    await expect(page.locator('body')).toContainText(/فشل|تحميل|تعذر|Failed|404/iu)
  })

  test('homepage loads without errors', async ({ page }) => {
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    await expect(page.getByRole('banner')).toBeVisible()
    await expect(page.getByRole('contentinfo')).toBeVisible()
  })
})
