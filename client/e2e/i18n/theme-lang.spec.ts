import { test, expect } from '@playwright/test'

test.describe('Internationalization and Theming', () => {
  test('default locale is Arabic with RTL direction', async ({ page }) => {
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    const htmlDir = await page.locator('html').getAttribute('dir')
    expect(htmlDir).toBe('rtl')
  })

  test('language toggle switches locale', async ({ page }) => {
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    const toggle = page.locator('button').filter({ hasText: /AR|EN|English|العربية/ })
    await expect(toggle.first()).toBeVisible()
    const initialDir = await page.locator('html').getAttribute('dir')
    const initialText = await toggle.first().textContent()
    await toggle.first().click()
    await page.waitForTimeout(500)
    const newDir = await page.locator('html').getAttribute('dir')
    expect(newDir).not.toBe(initialDir)
  })

  test('reload preserves locale setting', async ({ page }) => {
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    const toggle = page.locator('button').filter({ hasText: /AR|EN|English|العربية/ })
    await toggle.first().click()
    await page.waitForTimeout(500)
    const dirBefore = await page.locator('html').getAttribute('dir')
    await page.reload()
    await page.waitForLoadState('networkidle')
    const dirAfter = await page.locator('html').getAttribute('dir')
    expect(dirAfter).toBe(dirBefore)
  })

  test('theme toggle switches dark mode on and off', async ({ page }) => {
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    const themeToggle = page.locator('button[aria-label*="ليلي"], button[aria-label*="وضع"], button[aria-label*="Mode"], button[aria-label*="theme"]')
    await expect(themeToggle.first()).toBeVisible()
    await themeToggle.first().click()
    await page.waitForTimeout(500)
    const htmlClasses = await page.locator('html').getAttribute('class')
    const darkEnabled = htmlClasses?.includes('dark') ?? false
    await themeToggle.first().click()
    await page.waitForTimeout(500)
    const htmlClasses2 = await page.locator('html').getAttribute('class')
    const darkDisabled = htmlClasses2?.includes('dark') ?? true
    expect(darkEnabled).not.toBe(darkDisabled)
  })

  test('reload preserves theme setting', async ({ page }) => {
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    const themeToggle = page.locator('button[aria-label*="ليلي"], button[aria-label*="وضع"], button[aria-label*="Mode"], button[aria-label*="theme"]')
    await themeToggle.first().click()
    await page.waitForTimeout(500)
    const classBefore = await page.locator('html').getAttribute('class')
    await page.reload()
    await page.waitForLoadState('networkidle')
    const classAfter = await page.locator('html').getAttribute('class')
    expect(classAfter).toBe(classBefore)
  })
})
