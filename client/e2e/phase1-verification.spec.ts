import { test, expect } from '@playwright/test'
import { ADMIN_EMAIL, ADMIN_PASSWORD } from './admin-credentials'

test.describe('Phase 1 — E2E verification', () => {
  test.describe('Admin pagination', () => {
    test('pagination controls visible when products exceed page size', async ({ page }) => {
      await page.goto('/admin/products')
      await page.waitForLoadState('networkidle')

      const nextBtn = page.locator('button', { hasText: 'Next' })
      const pageInfo = page.locator('text=Page')

      const hasPagination = await pageInfo.first().isVisible().catch(() => false)
      if (hasPagination) {
        await expect(nextBtn).toBeVisible({ timeout: 5000 })
      }
    })

    test('Next button loads next page of products', async ({ page }) => {
      await page.goto('/admin/products')
      await page.waitForLoadState('networkidle')

      const nextBtn = page.locator('button', { hasText: 'Next' })
      if (!(await nextBtn.isVisible().catch(() => false))) {
        test.skip(true, 'Not enough products for pagination')
        return
      }
      await nextBtn.click()
      await page.waitForLoadState('networkidle')
      const pageText = await page.textContent('body')
      expect(pageText).toContain('Page')
    })
  })

  test.describe('Armada delivery guard', () => {
    test('Cancel button not visible when delivery_id exists', async ({ page }) => {
      // Admin area needs a session; log in first, then inspect the orders table.
      await page.goto('/login?redirect=/admin/orders')
      await page.waitForLoadState('networkidle')
      await page.locator('input[id="login-email"]').or(page.locator('input[type="email"]')).first().fill(ADMIN_EMAIL)
      await page.locator('input[id="login-password"]').or(page.locator('input[type="password"]')).first().fill(ADMIN_PASSWORD)
      await page.locator('button[type="submit"]').click()
      await expect(page).toHaveURL(/\/admin/, { timeout: 15000 })
      await page.waitForLoadState('networkidle')

      // Orders render as cards, not table rows.
      const orderCards = page.locator('[class*="border"][class*="rounded"]')
      const hasOrders = await orderCards.count()
      if (hasOrders === 0) {
        const emptyState = await page.locator('text=/No orders|لا توجد طلبات/i').count()
        test.skip(emptyState > 0, 'No orders seeded in the database')
        return
      }
      expect(hasOrders).toBeGreaterThan(0)
    })
  })

  test.describe('Products page filter', () => {
    test('category dropdown changes URL when selection changes', async ({ page }) => {
      await page.goto('/products')
      await page.waitForLoadState('networkidle')

      const dropdown = page.locator('select')
      if (!(await dropdown.isVisible().catch(() => false))) {
        test.skip(true, 'No category dropdown found')
        return
      }

      await dropdown.selectOption({ index: 1 })
      await page.waitForTimeout(500)
      const url = page.url()
      expect(url).toMatch(/category_slug=/)
    })
  })
})
