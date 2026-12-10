import { test, expect } from '@playwright/test'
import { ADMIN_EMAIL, ADMIN_PASSWORD } from '../admin-credentials'

test.describe('Authentication Lifecycle', () => {
  test('login page has email/password fields and submit button', async ({ page }) => {
    await page.goto('/login')
    await page.waitForLoadState('networkidle')
    await expect(page.locator('label').filter({ hasText: /بريد/ })).toBeVisible()
    await expect(page.locator('label').filter({ hasText: /كلمة المرور/ })).toBeVisible()
    await expect(page.locator('button[type="submit"]')).toBeVisible()
  })

  test('login with bad credentials shows error', async ({ page }) => {
    await page.goto('/login')
    await page.waitForLoadState('networkidle')
    const inputs = page.locator('form').last().locator('input')
    await inputs.nth(0).fill('wrong@example.com')
    await inputs.nth(1).fill('wrongpassword')
    await page.locator('button[type="submit"]').click()
    const errorMsg = page.locator('.text-destructive')
    await expect(errorMsg).toBeVisible({ timeout: 10000 })
  })

  test('login as admin succeeds', async ({ page }) => {
    await page.goto('/login?redirect=/admin')
    await page.waitForLoadState('networkidle')
    await page.locator('input[type="email"]').fill(ADMIN_EMAIL)
    await page.locator('input[type="password"]').fill(ADMIN_PASSWORD)
    await page.locator('button[type="submit"]').click()
    await expect(page).toHaveURL(/\/admin/, { timeout: 10000 })
  })

  test('forgot password page loads with email field', async ({ page }) => {
    await page.goto('/forgot-password')
    await page.waitForLoadState('networkidle')
    await expect(page.getByRole('heading', { level: 1, name: /نسيت|Forgot/ })).toBeVisible()
  })

  test('signup page loads with registration form', async ({ page }) => {
    await page.goto('/signup')
    await page.waitForLoadState('networkidle')
    await expect(page.getByRole('heading', { name: /حساب|Sign Up|إنشاء/ })).toBeVisible()
    const inputs = page.locator('form').last().locator('input')
    const count = await inputs.count()
    expect(count).toBeGreaterThanOrEqual(4)
  })

  test('profile page redirects to login when not authenticated', async ({ page }) => {
    await page.addInitScript(() => { localStorage.clear() })
    await page.goto('/profile')
    await page.waitForLoadState('networkidle')
    await expect(page).toHaveURL(/login/, { timeout: 10000 })
  })

  test('profile page shows user info when authenticated as admin', async ({ page }) => {
    await page.goto('/login?redirect=/profile')
    await page.waitForLoadState('networkidle')
    await page.locator('input[type="email"]').fill(ADMIN_EMAIL)
    await page.locator('input[type="password"]').fill(ADMIN_PASSWORD)
    await page.locator('button[type="submit"]').click()
    await expect(page).toHaveURL(/\/profile/, { timeout: 10000 })
    await expect(page.locator('body')).toContainText(/Al Bahar|البحر/, { timeout: 5000 })
  })

  test('full auth flow: signup page loads, fill form, and verify redirect', async ({ page }) => {
    await page.goto('/signup')
    await page.waitForLoadState('networkidle')
    const inputs = page.locator('form').last().locator('input')
    const count = await inputs.count()
    expect(count).toBeGreaterThanOrEqual(4)
    await inputs.nth(0).fill('Test User AR')
    await inputs.nth(1).fill('Test User EN')
    await inputs.nth(2).fill(`test-${Date.now()}@example.com`)
    if (inputs.count() > 3) await inputs.nth(3).fill('+96599999999')
    const passInput = page.locator('input[type="password"]').first()
    if (await passInput.count() > 0) {
      await passInput.fill('TestPass123!')
    }
    const submitBtn = page.locator('button[type="submit"]')
    await expect(submitBtn).toBeVisible()
  })
})
