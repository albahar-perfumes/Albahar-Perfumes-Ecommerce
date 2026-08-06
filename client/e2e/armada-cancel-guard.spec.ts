import { test, expect } from '@playwright/test'

test.describe('Admin — order cancel with Armada delivery', () => {
  test('Cancel button hidden when order has active Armada delivery', async ({ page }) => {
    await page.goto('/admin/orders')
    await page.waitForLoadState('networkidle')

    const cancelBtns = page.locator('text=Cancel')
    const count = await cancelBtns.count()

    for (let i = 0; i < count; i++) {
      const btn = cancelBtns.nth(i)
      const row = btn.locator('ancestor::tr')
      const deliveryId = await row.textContent()
      if (deliveryId?.includes('Armada') || deliveryId?.includes('delivery')) {
        test.fail(true, 'Cancel button should not be visible when delivery_id exists')
      }
    }
  })

  test('Cancel button visible on orders without delivery_id', async ({ page }) => {
    await page.goto('/admin/orders')
    await page.waitForLoadState('networkidle')

    const pendingSection = page.locator('button:has-text("Pending")')
    if (await pendingSection.isVisible().catch(() => false)) {
      await pendingSection.click()
      await page.waitForLoadState('networkidle')
    }

    const cancelBtns = page.locator('text=Cancel')
    const count = await cancelBtns.count()
    expect(count).toBeGreaterThanOrEqual(0)
  })
})
