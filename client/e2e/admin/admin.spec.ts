import { test, expect } from '@playwright/test'
import { ADMIN_EMAIL, ADMIN_PASSWORD } from '../admin-credentials'

async function loginAsAdmin(page: import('@playwright/test').Page) {
  await page.goto('/login?redirect=/admin')
  await page.waitForLoadState('networkidle')
  await page.locator('input[id="login-email"]').or(page.locator('input[type="email"]')).first().fill(ADMIN_EMAIL)
  await page.locator('input[id="login-password"]').or(page.locator('input[type="password"]')).first().fill(ADMIN_PASSWORD)
  await page.locator('button[type="submit"]').click()
  await expect(page).toHaveURL(/\/admin/, { timeout: 15000 })
  await page.waitForTimeout(300)
}

test.describe('Admin Section', () => {

  test('/admin redirects to /login when not authenticated', async ({ page }) => {
    await page.goto('/admin')
    await page.waitForLoadState('networkidle')
    await expect(page).toHaveURL(/\/login/, { timeout: 15000 })
  })

  test('admin dashboard loads with navigation', async ({ page }) => {
    await loginAsAdmin(page)
    await expect(page.locator('aside')).toBeVisible({ timeout: 10000 })
    const links = await page.locator('aside a, nav a').count()
    expect(links).toBeGreaterThanOrEqual(4)
  })

  test('admin products page loads', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto('/admin/products')
    await page.waitForLoadState('networkidle', { timeout: 15000 })
    await expect(page).toHaveURL(/\/admin\/products/, { timeout: 10000 })
  })

  test('admin orders page loads', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto('/admin/orders')
    await page.waitForLoadState('networkidle', { timeout: 15000 })
    await expect(page).toHaveURL(/\/admin\/orders/, { timeout: 10000 })
  })

  test('admin categories page loads', async ({ page }) => {
    await loginAsAdmin(page)
    await page.goto('/admin/categories')
    await page.waitForLoadState('networkidle', { timeout: 15000 })
    await expect(page).toHaveURL(/\/admin\/categories/, { timeout: 10000 })
  })
})
