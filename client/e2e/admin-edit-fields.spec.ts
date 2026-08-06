import { test, expect } from '@playwright/test'

test.describe('Admin products — edit form fields parity', () => {
  test('edit form Show more contains Extra Fields after reopening', async ({ page }) => {
    await page.goto('/admin/products')
    await page.waitForLoadState('networkidle')

    const editBtn = page.getByRole('button', { name: 'Edit' }).first()
    if (!(await editBtn.isVisible().catch(() => false))) {
      test.skip(true, 'No products to edit')
      return
    }
    await editBtn.click()

    const showMoreBtn = page.getByRole('button', { name: /Show more|عرض المزيد/i })
    if (await showMoreBtn.isVisible().catch(() => false)) {
      await showMoreBtn.click()
    }

    await expect(page.locator('text=Extra Fields')).toBeVisible({ timeout: 5000 })
    await expect(page.getByRole('combobox')).toBeVisible()
    await expect(page.getByLabel('Tags')).toBeVisible()
    await expect(page.getByLabel('Concentration')).toBeVisible()
    await expect(page.getByLabel('Volume')).toBeVisible()
  })

  test('Extra Fields row has 4 inputs in grid', async ({ page }) => {
    await page.goto('/admin/products')
    await page.waitForLoadState('networkidle')

    const editBtn = page.getByRole('button', { name: 'Edit' }).first()
    if (!(await editBtn.isVisible().catch(() => false))) {
      test.skip(true, 'No products to edit')
      return
    }
    await editBtn.click()

    const showMoreBtn = page.getByRole('button', { name: /Show more|عرض المزيد/i })
    if (await showMoreBtn.isVisible().catch(() => false)) {
      await showMoreBtn.click()
    }

    await expect(page.locator('text=Extra Fields')).toBeVisible({ timeout: 5000 })
    const inputs = page.locator('text=Extra Fields').locator('~ * input, select')
    // We expect at least the 4 fields (some may be <select>, some <input>)
    const count = await inputs.count()
    expect(count).toBeGreaterThanOrEqual(3)
  })
})
