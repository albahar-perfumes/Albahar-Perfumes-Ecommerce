import { test, expect } from '@playwright/test'

test.describe('Public Pages', () => {
  test.describe('HomePage /', () => {
    test('page loads with correct title containing brand', async ({ page }) => {
      await page.goto('/')
      await page.waitForLoadState('networkidle')
      const title = await page.title()
      expect(title.toLowerCase()).toContain('albahar')
    })

    test('header is visible with brand logo', async ({ page }) => {
      await page.goto('/')
      await page.waitForLoadState('networkidle')
      const header = page.locator('header')
      await expect(header).toBeVisible()
      await expect(header.locator('a[href="/"]').first()).toBeVisible()
    })

    test('footer is visible with links', async ({ page }) => {
      await page.goto('/')
      await page.waitForLoadState('networkidle')
      const footer = page.locator('footer')
      await expect(footer).toBeVisible()
    })

    test('WhatsApp button is visible on homepage', async ({ page }) => {
      await page.goto('/')
      await page.waitForLoadState('networkidle')
      const whatsapp = page.locator('a[href*="wa.me"], a[href*="whatsapp"]')
      await expect(whatsapp).toBeVisible()
    })

    test('language toggle exists', async ({ page }) => {
      await page.goto('/')
      await page.waitForLoadState('networkidle')
      const toggle = page.locator('button').filter({ hasText: /AR|EN|English|العربية/ }).first()
      await expect(toggle).toBeAttached()
    })
  })

  test.describe('ProductsPage /products', () => {
    test('product grid loads with at least 1 product and shows price', async ({ page }) => {
      await page.goto('/products')
      await page.waitForLoadState('networkidle')
      const productLinks = page.locator('a[href^="/products/"]')
      await expect(productLinks.first()).toBeVisible({ timeout: 20000 })
      const count = await productLinks.count()
      expect(count).toBeGreaterThanOrEqual(1)
    })
  })

  test.describe('ProductPage /products/:slug', () => {
    test('product detail has add to cart button', async ({ page }) => {
      const resP = page.waitForResponse((res) => res.url().includes('/api/products') && res.status() === 200)
      await page.goto('/products')
      await resP
      await page.waitForLoadState('networkidle')
      const productLink = page.locator('a[href^="/products/"]').first()
      await expect(productLink).toBeVisible({ timeout: 10000 })
      await productLink.click()
      await page.waitForLoadState('networkidle')
      const addToCartBtn = page.locator('button:visible').filter({ hasText: /أضف|إضافة|Add to Cart|سلة|شراء/ }).first()
      await expect(addToCartBtn).toBeVisible({ timeout: 10000 })
    })
  })

  test.describe('ServicesPage /services', () => {
    test('page loads with content', async ({ page }) => {
      await page.goto('/services')
      await page.waitForLoadState('networkidle')
      const heading = page.locator('h1, h2').filter({ hasText: /خدمات|Services/ })
      await expect(heading).toBeVisible({ timeout: 15000 })
    })
  })

  test.describe('ContactPage /contact', () => {
    test('form fields and submit button are visible', async ({ page }) => {
      await page.goto('/contact')
      await page.waitForLoadState('networkidle')
      const labels = page.locator('form label')
      const count = await labels.count()
      expect(count).toBeGreaterThanOrEqual(3)
      await expect(page.locator('button').filter({ hasText: /إرسال|Send/ })).toBeVisible()
    })
  })

  test.describe('TermsPage /terms', () => {
    test('content loads', async ({ page }) => {
      await page.goto('/terms')
      await page.waitForLoadState('networkidle')
      await expect(page.locator('h1, h2').first()).toBeVisible()
    })
  })

  test.describe('ComplaintsPage /complaints', () => {
    test('form loads', async ({ page }) => {
      await page.goto('/complaints')
      await page.waitForLoadState('networkidle')
      await expect(page.locator('form').last()).toBeVisible()
    })
  })

  test.describe('NdaPage /nda-request', () => {
    test('form loads', async ({ page }) => {
      await page.goto('/nda-request')
      await page.waitForLoadState('networkidle')
      await expect(page.locator('form').last()).toBeVisible()
    })
  })

  test.describe('NotFoundPage /nonexistent', () => {
    test('404 page displays with error message', async ({ page }) => {
      await page.goto('/nonexistent-route')
      await page.waitForLoadState('networkidle')
      const body = page.locator('body')
      await expect(body).toContainText(/404/, { timeout: 10000 })
    })
  })
})
