import { test, expect } from '@playwright/test'

test.describe('Phase 3 — E2E', () => {
  test.describe('Forgot Password page', () => {
    test('page loads with form', async ({ page }) => {
      await page.goto('/forgot-password')
      await page.waitForLoadState('networkidle')

      const emailInput = page.getByPlaceholder(/Email|البريد/)
      const submitBtn = page.getByRole('button', { name: /Send|إرسال/ })

      await expect(emailInput).toBeVisible({ timeout: 5000 })
      await expect(submitBtn).toBeVisible()

      await emailInput.fill('test@test.com')
      await submitBtn.click()
      await page.waitForLoadState('networkidle')

      const checkMsg = page.getByText(/Check Your Email|تحقق من/)
      await expect(checkMsg).toBeVisible({ timeout: 5000 })
    })
  })

  test.describe('Reset Password page', () => {
    test('invalid token shows error', async ({ page }) => {
      await page.goto('/reset-password')
      await page.waitForLoadState('networkidle')

      const invalidMsg = page.getByText(/Invalid Link|غير صالح/).first()
      await expect(invalidMsg).toBeVisible({ timeout: 5000 })
    })

    test('page loads with form when token provided', async ({ page }) => {
      await page.goto('/reset-password?token=test-token')
      await page.waitForLoadState('networkidle')

      const passInput = page.getByPlaceholder(/New Password|كلمة/)
      const submitBtn = page.getByRole('button', { name: /Reset|إعادة/ })

      await expect(passInput).toBeVisible({ timeout: 5000 })
      await expect(submitBtn).toBeVisible()
    })
  })

  test.describe('CI verification', () => {
    test('workflow file exists', async () => {
      const fs = await import('fs')
      const { fileURLToPath } = await import('url')
      const { dirname, resolve } = await import('path')
      const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
      const exists = fs.existsSync(resolve(repoRoot, '.github/workflows/ci.yml'))
      expect(exists).toBe(true)
    })
  })
})
