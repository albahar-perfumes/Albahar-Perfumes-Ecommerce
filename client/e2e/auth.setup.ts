import { test as setup, expect } from '@playwright/test'
import { ADMIN_EMAIL, ADMIN_PASSWORD } from './admin-credentials'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const authFile = resolve(__dirname, '../playwright/.auth/admin.json')

setup('authenticate as admin', async ({ page }) => {
  await page.goto('/login?redirect=/admin')
  await page.waitForLoadState('networkidle')
  await page.locator('input[id="login-email"]').or(page.locator('input[type="email"]')).first().fill(ADMIN_EMAIL)
  await page.locator('input[id="login-password"]').or(page.locator('input[type="password"]')).first().fill(ADMIN_PASSWORD)
  await page.locator('button[type="submit"]').click()
  await expect(page).toHaveURL(/\/admin/, { timeout: 15000 })
  await page.context().storageState({ path: authFile })
})
