import { expect, test, type Page } from '@playwright/test'
import type { Permission } from '../src/lib/types'

class StaffSession {
  constructor(readonly page: Page) {}

  async signIn(permissions: Permission[]) {
    await this.page.addInitScript(grants => {
      localStorage.setItem('locale', JSON.stringify('en'))
      localStorage.setItem('user', JSON.stringify({ id: 1, role: 'staff', name_en: 'Sam', permissions: grants }))
    }, permissions)
  }
}

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== baseURL) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const data = url.pathname === '/api/admin/products' ? [{ id: 1, name_en: 'Oud', price: 10, wholesale_price: 8 }] : []
    return route.fulfill({ json: { ok: true, data, total: data.length } })
  })
})

test('catalogue staff land on products and cannot open the staff screen', async ({ page }) => {
  await new StaffSession(page).signIn(['edit_products_and_stock'])
  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: 'Products' })).toBeVisible()
  await expect(page.getByRole('complementary').getByRole('link')).toHaveText(['Products', 'Categories'])
  await page.goto('/admin/staff')
  await expect(page.getByRole('alert')).toContainText('Ask the owner')
  await expect(page.getByRole('button', { name: 'Add staff member' })).toHaveCount(0)
})

test('catalogue staff cannot see wholesale prices when editing or adding products', async ({ page }) => {
  await new StaffSession(page).signIn(['edit_products_and_stock'])
  await page.goto('/admin/products')
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.getByLabel('Price', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Wholesale Price')).toHaveCount(0)
  await page.getByRole('button', { name: 'Add Product' }).click()
  await expect(page.getByPlaceholder('Wholesale Price')).toHaveCount(0)
})

test('a wholesale editor changes only the wholesale price', async ({ page }) => {
  await new StaffSession(page).signIn(['edit_wholesale_prices'])
  await page.goto('/admin/products')
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Wholesale Price').fill('5')
  await expect(page.getByRole('spinbutton')).toHaveCount(1)
  await expect(page.getByRole('button', { name: /Add Product|Delete|Show more/ })).toHaveCount(0)
  const saved = page.waitForRequest('**/api/admin/products/1')
  await page.getByRole('button', { name: 'Save' }).click()
  expect((await saved).postDataJSON()).toEqual({ wholesale_price: 5 })
})

test('order viewers cannot create orders', async ({ page }) => {
  await new StaffSession(page).signIn(['view_orders'])
  await page.goto('/admin/orders')
  await expect(page.getByText('No orders found')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Wholesale Order' })).toHaveCount(0)
})

test('a revoked session leaves the admin on its next request', async ({ page }) => {
  await new StaffSession(page).signIn(['manage_staff'])
  await page.addInitScript(() => localStorage.setItem('token', JSON.stringify('test-session')))
  await page.route('**/api/admin/staff', route => route.fulfill({ status: 401, json: { ok: false, error: 'Unauthorized' } }))
  await page.goto('/admin/staff')
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('button', { name: 'Add staff member' })).toHaveCount(0)
})

test('a migrated admin opens the screens in the current session', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ role: 'admin', id: 2 })))
  await page.route('**/api/auth/me', route => route.fulfill({ json: { ok: true, data: { id: 2, role: 'owner' } } }))
  await page.goto('/admin/staff?lang=en')
  await expect(page.getByRole('button', { name: 'Add staff member' })).toBeVisible()
})

test('a manager can assign only their permissions and cannot change wholesale status', async ({ page }) => {
  await new StaffSession(page).signIn(['manage_staff', 'manage_reviews'])
  await page.route('**/api/admin/users?*', route => route.fulfill({ json: { ok: true, data: [{ id: 3, email: 'buyer@example.test', role: 'customer' }], total: 1 } }))
  await page.goto('/admin/staff')
  await page.getByRole('button', { name: 'Add staff member' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Laila')
  await page.getByLabel('Email', { exact: true }).fill('laila@example.test')
  await page.getByLabel('Phone', { exact: true }).fill('55551111')
  await page.getByLabel('Password', { exact: true }).fill('test-password')
  await expect(page.getByRole('checkbox')).toHaveCount(2)
  await page.getByRole('checkbox', { name: 'Manage reviews' }).check()
  const sent = page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith('/admin/staff'))
  await page.getByRole('button', { name: 'Save' }).click()
  expect((await sent).postDataJSON().permissions).toEqual(['manage_reviews'])
  await page.getByRole('link', { name: 'Users', exact: true }).click()
  await expect(page.getByText('buyer@example.test')).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Wholesale' })).toHaveCount(0)
})

test('an owner edits access in Arabic and confirms disabling a staff login', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ role: 'owner', id: 2 })))
  let member = { id: 3, email: 'laila@example.test', name: 'ليلى', phone: '55551111', permissions: ['view_orders'], disabled: false }
  await page.route('**/api/admin/staff', route => route.fulfill({ json: { ok: true, data: [member] } }))
  await page.route('**/api/admin/staff/3', route => {
    member = { ...member, ...route.request().postDataJSON() }
    return route.fulfill({ json: { ok: true, data: null } })
  })
  await page.goto('/admin/staff?lang=ar')
  await page.getByRole('button', { name: 'تعديل' }).click()
  await expect(page.getByRole('checkbox', { name: 'عرض الطلبات' })).toBeChecked()
  await page.getByRole('checkbox', { name: 'إلغاء الطلبات' }).check()
  await page.getByRole('button', { name: 'حفظ' }).click()
  await expect(page.getByText(/عرض الطلبات، إلغاء الطلبات/)).toBeVisible()
  await page.getByRole('button', { name: 'تعطيل' }).click()
  await page.getByRole('dialog').getByRole('button').last().click()
  await expect(page.getByRole('button', { name: 'تفعيل' })).toBeVisible()
  expect(member.disabled).toBe(true)
})
