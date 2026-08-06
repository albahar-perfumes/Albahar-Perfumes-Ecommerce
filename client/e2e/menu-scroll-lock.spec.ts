import { test, expect } from '@playwright/test'

test.describe('Mobile menu scroll lock', () => {
  test('body has position fixed when mobile menu is open', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    await page.waitForLoadState('networkidle')

    const menuBtn = page.getByRole('button', { name: /Menu|القائمة/i })
    await menuBtn.click()

    const bodyPos = await page.evaluate(() => document.body.style.position)
    expect(bodyPos).toBe('fixed')
  })

  test('body position restored when mobile menu is closed', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    await page.waitForLoadState('networkidle')

    const menuBtn = page.getByRole('button', { name: /Menu|القائمة/i })
    await menuBtn.click()
    const closeBtn = page.getByRole('button', { name: /Close|إغلاق/i })
    await closeBtn.click()

    const bodyPos = await page.evaluate(() => document.body.style.position)
    expect(bodyPos).not.toBe('fixed')
  })
})
