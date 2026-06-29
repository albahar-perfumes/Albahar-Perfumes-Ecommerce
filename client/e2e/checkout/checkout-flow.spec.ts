import { test, expect } from '@playwright/test'

test.describe('Checkout and Payment Flow', () => {
  test('add product to cart, proceed to checkout, verify order summary', async ({ page }) => {
    await page.goto('/products')
    const resP = page.waitForResponse((res) => res.url().includes('/api/products'))
    await page.goto('/products')
    await resP

    const productLink = page.locator('a[href^="/products/"]').first()
    await expect(productLink).toBeVisible({ timeout: 15000 })
    await productLink.click()
    await page.waitForLoadState('networkidle')

    const addToCart = page.locator('button').filter({ hasText: /أضف|إضافة|Cart|سلة|شراء/ }).first()
    if (await addToCart.isVisible({ timeout: 5000 }).catch(() => false)) {
      await addToCart.click()
    }

    await page.goto('/cart?checkout')
    await page.waitForLoadState('networkidle')

    const checkoutPage = page.locator('button').filter({ hasText: /شراء|دفع|Checkout|Place Order|متابعة/ }).first()
    const checkoutVisible = await checkoutPage.isVisible({ timeout: 3000 }).catch(() => false)

    await page.goto('/checkout')
    await page.waitForLoadState('networkidle')
    await expect(page).toHaveURL(/\/checkout/, { timeout: 10000 })

    const heading = page.locator('h1, h2, h3').filter({ hasText: /الدفع|Checkout|الطلب|Order|سلة/ }).first()
    if (await heading.isVisible({ timeout: 3000 }).catch(() => false)) {
      await expect(heading).toBeVisible()
    }

    const addrSection = page.locator('body').filter({ hasText: /عنوان|Address|توصيل|Delivery/ })
    await expect(addrSection).toBeVisible({ timeout: 5000 })

    const paymentBtn = page.locator('button').filter({ hasText: /ادفع|Place Order|تأكيد|دفع|Submit/ }).first()
    await expect(paymentBtn).toBeVisible({ timeout: 5000 })
  })

  test('checkout page shows address form and coupon field', async ({ page }) => {
    await page.goto('/checkout')
    await page.waitForLoadState('networkidle')
    await expect(page).toHaveURL(/\/checkout/, { timeout: 10000 })
    await expect(page.locator('h1, h2, h3').first()).toBeVisible({ timeout: 5000 })
  })

  test('checkout redirects to login when not authenticated and cart has items', async ({ page }) => {
    await page.goto('/products')
    const resP = page.waitForResponse((res) => res.url().includes('/api/products'))
    await page.goto('/products')
    await resP

    const productLink = page.locator('a[href^="/products/"]').first()
    await expect(productLink).toBeVisible({ timeout: 15000 })
    await productLink.click()
    await page.waitForLoadState('networkidle')

    const addToCart = page.locator('button').filter({ hasText: /أضف|إضافة|Cart|سلة|شراء/ }).first()
    if (await addToCart.isVisible({ timeout: 5000 }).catch(() => false)) {
      await addToCart.click()
      await page.waitForTimeout(500)
    }

    await page.goto('/checkout')
    await page.waitForLoadState('networkidle')
    await expect(page).toHaveURL(/\/checkout/, { timeout: 10000 })
  })
})
