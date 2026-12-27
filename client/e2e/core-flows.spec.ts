import { test, expect, type Page } from '@playwright/test'
import { ADMIN_EMAIL, ADMIN_PASSWORD } from './admin-credentials'

// End-to-end flows a broken deploy would hit first. Each test asserts an
// outcome, not that a page merely rendered.

async function login(page: Page, email: string, password: string, redirect = '/admin') {
  await page.goto(`/login?redirect=${redirect}`)
  await page.locator('input[type="email"]').fill(email)
  await page.locator('input[type="password"]').fill(password)
  await page.locator('button[type="submit"]').click()
}

test('public pages respond without server errors', async ({ page }) => {
  for (const path of ['/', '/products', '/services', '/contact', '/terms', '/blog', '/cart', '/checkout', '/login']) {
    const res = await page.goto(path)
    expect(res?.status(), path).toBe(200)
  }
})

test('unknown routes show the 404 page', async ({ page }) => {
  await page.goto('/nonexistent-route')
  await expect(page.getByRole('heading', { name: /Page Not Found|الصفحة غير موجودة/ })).toBeVisible()
})

test('admin and profile pages redirect anonymous visitors to login', async ({ page }) => {
  for (const path of ['/admin', '/profile']) {
    await page.goto(path)
    await expect(page, path).toHaveURL(/\/login/)
  }
})

test('login rejects bad credentials and accepts the admin', async ({ page }) => {
  await login(page, 'wrong@example.com', 'wrongpassword')
  await expect(page.getByRole('alert')).toBeVisible()

  await login(page, ADMIN_EMAIL, ADMIN_PASSWORD)
  await expect(page).toHaveURL(/\/admin/)
})

test('reset password without a token explains the link is invalid', async ({ page }) => {
  await page.goto('/reset-password')
  await expect(page.getByText(/Invalid Link|غير صالح/).first()).toBeVisible()
})

test('default locale is Arabic, right to left', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
})

test('category filter narrows the product list', async ({ page }) => {
  await page.goto('/products')
  await expect(page.locator('a[href^="/products/"]').first()).toBeVisible()
  await page.locator('select').first().selectOption({ index: 1 })
  await expect(page).toHaveURL(/category_slug=/)
})

test('an empty cart says so', async ({ page }) => {
  await page.addInitScript(() => { localStorage.removeItem('cart') })
  await page.goto('/cart')
  await expect(page.locator('body')).toContainText(/فارغة/)
})
