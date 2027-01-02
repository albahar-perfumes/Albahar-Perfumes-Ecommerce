import { expect, test, type Locator, type Page } from '@playwright/test'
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
    if (url.pathname.endsWith('/shipping')) return route.fulfill({ json: { ok: true, data: null } })
    const data = url.pathname === '/api/admin/products' ? [{ id: 1, sku: 'OUD', name_en: 'Oud', name_ar: 'عود', price: 10, wholesale_price: 8, stock: 7 }] : []
    return route.fulfill({ json: { ok: true, data, total: data.length } })
  })
})

test('catalogue staff land on products and cannot open the staff screen', async ({ page }) => {
  await new StaffSession(page).signIn(['edit_products_and_stock'])
  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: 'Stock', exact: true })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Admin pages' }).getByRole('link')).toHaveText(['Stock', 'Categories'])
  await page.goto('/admin/staff')
  await expect(page.getByRole('alert')).toContainText('Ask the owner')
  await expect(page.getByRole('button', { name: 'Add staff member' })).toHaveCount(0)
})

async function expectAdminMenu(page: Page) {
  const menu = page.getByRole('button', { name: 'Other pages' })
  // Each way here opens the admin in a new document, which is slow to load without a build.
  await expect(menu).toBeVisible({ timeout: 15000 })
  await menu.click()
  await expect(page.getByRole('button', { name: 'Logout' })).toBeVisible()
}

for (const permissions of [['manage_pages_and_content'], ['manage_pages_and_content', 'manage_staff']] satisfies Permission[][]) {
  test.describe(`staff with ${permissions.join(' and ')}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await new StaffSession(page).signIn(permissions)
    })

    test('land on a page with the admin menu', async ({ page }) => {
      await page.goto('/admin')
      await expectAdminMenu(page)
    })

    // The full-screen editors have no menu, so their way back must not lead to another one.
    for (const path of ['homepage', 'pages', 'menu']) {
      test(`go back from /admin/${path} to a page with the admin menu`, async ({ page }) => {
        const link = { ar: 'الكل', en: 'Shop all', url: '/products' }, group = { ar: 'المتجر', en: 'Collections', items: [link] }
        await page.route('**/api/admin/menu', route => route.fulfill({ json: { ok: true, data: { revision: 1, menu: { header: [group], mega: [group], footer: [group] }, pages: [link] } } }))
        await page.goto(`/admin/${path}`)
        await page.getByRole('link', { name: 'Back to admin' }).click()
        await expectAdminMenu(page)
      })
    }
  })
}

test('catalogue staff cannot see wholesale prices when editing or adding products', async ({ page }) => {
  await new StaffSession(page).signIn(['edit_products_and_stock'])
  await page.goto('/admin/products')
  await page.getByRole('button', { name: /^Oud/ }).click()
  await expect(page.getByLabel('Price', { exact: true })).toHaveValue('10.000')
  await expect(page.getByLabel(/Wholesale/)).toHaveCount(0)
  for (const path of ['1', 'new']) {
    await page.goto(`/admin/products/${path}`)
    await expect(page.getByLabel('Price', { exact: true }).first()).toBeVisible()
    await expect(page.getByLabel(/Wholesale/)).toHaveCount(0)
  }
})

test('a wholesale editor changes only the wholesale price', async ({ page }) => {
  await new StaffSession(page).signIn(['edit_wholesale_prices'])
  await page.goto('/admin/products')
  await page.getByRole('button', { name: /^Oud/ }).click()
  const wholesale = page.getByLabel('Wholesale', { exact: true })
  await expect(wholesale).toHaveValue('8.000')
  await wholesale.clear()
  await expect(wholesale).not.toHaveAttribute('placeholder', /\d/)
  await expect(wholesale).toHaveAccessibleDescription(/current retail price.*sale/)
  await wholesale.fill('5')
  await expect(page.getByRole('spinbutton')).toHaveCount(1)
  await expect(page.getByRole('link', { name: /Add Product|Edit name/ })).toHaveCount(0)
  const saved = page.waitForRequest('**/api/admin/products/1')
  await page.getByRole('button', { name: 'Save change' }).click()
  expect((await saved).postDataJSON()).toEqual({ wholesale_price: 5,
    price_target: { sku: 'OUD', name_en: 'Oud', name_ar: 'عود', volume: null, wholesale_price: 8 } })
  await page.goto('/admin/products/1')
  await expect(page.getByLabel('Wholesale Price')).toBeVisible()
  await expect(page.getByRole('spinbutton')).toHaveCount(1)
  await expect(page.getByRole('button', { name: /Delete|Upload/ })).toHaveCount(0)
  await page.goto('/admin/products/new')
  await expect(page.getByRole('alert')).toContainText('Ask the owner')
})

test('order viewers cannot create orders', async ({ page }) => {
  await new StaffSession(page).signIn(['view_orders'])
  await page.goto('/admin/orders')
  await expect(page.getByText('No orders need work right now.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Manual order' })).toHaveCount(0)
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

test('a manager can assign only their permissions and cannot see customers', async ({ page }) => {
  await new StaffSession(page).signIn(['manage_staff', 'manage_reviews'])
  await page.goto('/admin/staff')
  await expect(page.getByRole('button', { name: 'Add staff member' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Change my password' })).toHaveCount(0)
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
  await expect(page.getByRole('link', { name: 'Customers' })).toHaveCount(0)
  await page.goto('/admin/customers')
  await expect(page.getByRole('alert')).toContainText('Ask the owner')
})

test('an owner can change permissions with an unchanged phone that has fewer than seven digits', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ role: 'owner', id: 2 })))
  const member = { ...oneStaff, phone: '123456', permissions: ['view_orders'] }
  await page.route('**/api/admin/staff', route => route.fulfill({ json: { ok: true, data: [member] } }))
  await page.goto('/admin/staff?lang=en')
  await page.getByRole('button', { name: 'Edit' }).click()
  await expect(page.getByLabel('Phone', { exact: true })).toHaveValue(member.phone)
  await page.getByRole('checkbox', { name: 'Cancel orders' }).check()
  const saved = page.waitForRequest(req => req.method() === 'PATCH' && req.url().endsWith(`/admin/staff/${member.id}`))
  await page.getByRole('button', { name: 'Save' }).click()
  expect((await saved).postDataJSON()).toEqual({ permissions: ['view_orders', 'cancel_orders'] })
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

const passwordMessages = {
  en: ['Password must be at least 8 characters', 'Shorten your password. The limit is 72 English letters or 36 Arabic letters.'],
  ar: ['يجب أن تكون كلمة المرور 8 أحرف على الأقل', 'اختر كلمة مرور أقصر. الحد الأقصى 36 حرفًا عربيًا أو 72 حرفًا إنجليزيًا.'],
}

for (const lang of ['en', 'ar'] as const) test(`signup, reset and staff forms explain a password that is too short or too long in ${lang}`, async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ role: 'owner', id: 2, email: 'owner@example.test' })))
  const sent: string[] = []
  page.on('request', request => { if (request.method() !== 'GET' && /signup|reset-password|staff|password/.test(request.url())) sent.push(request.url()) })
  const submit = page.locator('form:has([autocomplete=new-password]) [type=submit]')
  const [short, long] = passwordMessages[lang]
  const refuses = async (staff = false) => {
    // The browser would count this emoji as two characters.
    for (const [password, message] of [['abcdef😀', short], ['م'.repeat(37), long]]) {
      await submit.waitFor()
      for (const field of await page.locator('[autocomplete=new-password]').all()) await field.fill(password)
      await submit.click()
      await expect(page.getByRole('alert')).toHaveText(message)
      if (staff) await expect(page.locator('[name=password]')).toBeFocused()
      if (staff) await expect(page.locator('[name=password]')).toHaveAccessibleDescription(message)
    }
  }
  await page.goto(`/signup?lang=${lang}`)
  await page.locator('#signup-name_ar').fill('ليلى')
  await page.locator('#signup-name_en').fill('Laila')
  await page.locator('#signup-email').fill('laila@example.test')
  await refuses()
  await page.locator('.shop-language').first().click()
  await expect(page.getByRole('alert')).toHaveText(passwordMessages[lang === 'en' ? 'ar' : 'en'][1])
  await page.locator('.shop-language').first().click()
  await page.goto(`/reset-password?token=abc&lang=${lang}`)
  await refuses()
  await page.goto(`/admin/staff?lang=${lang}`)
  const actions = page.locator('h1 + div').getByRole('button')
  await actions.first().click()
  await page.locator('[name=current]').fill('old-password')
  await refuses(true)
  await page.locator('form [type=button]').click()
  await actions.last().click()
  await page.locator('[name=name]').fill('Laila')
  await page.locator('[name=email]').fill('laila@example.test')
  await page.locator('[name=phone]').fill('55551111')
  await refuses(true)
  expect(sent).toEqual([])
})

test('the owner changes their password and stays logged in, even when another tab is refused first', async ({ page, context, baseURL }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('token')) return
    localStorage.setItem('locale', JSON.stringify('en'))
    localStorage.setItem('user', JSON.stringify({ role: 'owner', id: 2, email: 'owner@example.test' }))
    localStorage.setItem('token', JSON.stringify('old-session'))
  })
  let answer = () => {}
  const refused = new Promise<void>(resolve => { answer = resolve })
  await page.route('**/api/auth/password', async route => {
    if (route.request().postDataJSON().current_password !== 'old-password') return route.fulfill({ status: 400, json: { ok: false, error: 'Current password is wrong' } })
    await refused
    return route.fulfill({ json: { ok: true, data: { token: 'new-session' } } })
  })
  await page.goto('/admin/staff')
  await page.getByRole('button', { name: 'Change my password' }).click()
  const current = page.getByLabel('Current password')
  const repeated = page.getByLabel('Confirm new password')
  await current.fill('a-guess')
  await page.getByLabel('New Password', { exact: true }).fill('replacement-password')
  await repeated.fill('replacement-pasword')
  const submit = page.getByRole('button', { name: 'Change password', exact: true })
  await submit.click()
  await expect(page.getByRole('alert')).toHaveText('Passwords do not match')
  await repeated.fill('replacement-password')
  await submit.click()
  await expect(page.getByRole('alert')).toHaveText('Your current password is incorrect.')
  await expect(current).toBeFocused()
  await expect(current).toHaveAccessibleDescription('Your current password is incorrect.')
  await current.fill('old-password')
  await submit.click()
  const other = await context.newPage()
  await other.route(url => url.pathname.startsWith('/api/') || url.origin !== baseURL, route => route.fulfill({ status: 401, json: { ok: false, error: 'Unauthorized' } }))
  await other.goto('/admin/staff')
  await expect(other.getByRole('alert')).toHaveText('Could not load staff. Refresh the page.')
  answer()
  await expect(page.getByRole('status').filter({ hasText: 'Password changed' })).toBeVisible()
  const list = page.waitForRequest('**/api/admin/staff')
  await page.reload()
  expect((await list).headers().authorization).toBe('Bearer new-session')
})

test('the installed admin leaves the login form when a slow password change succeeds after the old session expired', async ({ page, context, baseURL }) => {
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true })
    // Shorten the wait before a refused request ends the session.
    const timeout = AbortSignal.timeout.bind(AbortSignal)
    AbortSignal.timeout = () => timeout(200)
    if (localStorage.getItem('locale')) return
    localStorage.setItem('locale', JSON.stringify('en'))
    localStorage.setItem('user', JSON.stringify({ role: 'owner', id: 2, email: 'owner@example.test' }))
    localStorage.setItem('token', JSON.stringify('old-session'))
  })
  let answer = () => {}
  const expired = new Promise<void>(resolve => { answer = resolve })
  await page.route('**/api/auth/password', async route => {
    await expired
    return route.fulfill({ json: { ok: true, data: { token: 'new-session' } } })
  })
  await page.goto('/admin/staff')
  await page.getByRole('button', { name: 'Change my password' }).click()
  await page.getByLabel('Current password').fill('old-password')
  await page.getByLabel('New Password', { exact: true }).fill('replacement-password')
  await page.getByLabel('Confirm new password').fill('replacement-password')
  await page.getByRole('button', { name: 'Change password', exact: true }).click()
  const other = await context.newPage()
  await other.route(url => url.pathname.startsWith('/api/') || url.origin !== baseURL, route => route.fulfill({ status: 401, json: { ok: false, error: 'Unauthorized' } }))
  await other.goto('/admin/staff')
  await expect(page.getByLabel('Email')).toBeVisible()
  await other.close()
  answer()
  await expect(page.getByRole('button', { name: 'Add staff member' })).toBeVisible()
})

test('documents staff keep their titles after a rejected file, then upload, publish and delete a document', async ({ page }) => {
  await new StaffSession(page).signIn(['manage_documents_and_library'])
  const guide = { id: 5, public_id: 'abc', title_ar: 'دليل', title_en: 'Care guide', size: 2048, published: false }
  let documents: (typeof guide)[] = []
  await page.route('**/api/admin/documents**', route => {
    const method = route.request().method()
    if (method === 'POST') documents = [guide]
    if (method === 'PATCH') documents = [{ ...guide, ...route.request().postDataJSON() }]
    if (method === 'DELETE') documents = []
    return route.fulfill({ json: { ok: true, data: { documents, products: [], id: guide.id } } })
  })
  await page.goto('/admin/documents')
  await page.getByRole('button', { name: 'Upload a document' }).click()
  await page.getByLabel('Arabic title').fill('دليل')
  await page.getByLabel('English title').fill('Care guide')
  const file = page.getByLabel(/^(Choose a PDF|Change PDF)$/)
  const upload = page.getByRole('button', { name: 'Upload', exact: true })
  await file.setInputFiles({ name: 'guide.pdf', mimeType: 'application/pdf', buffer: Buffer.from('PK renamed') })
  await upload.click()
  await expect(page.getByRole('alert')).toContainText('This file is not a PDF')
  await expect(page.getByLabel('English title')).toHaveValue('Care guide')
  await file.setInputFiles({ name: 'guide.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nstartxref\n9\n%%EOF') })
  await upload.click()
  await expect(page.getByRole('heading', { name: 'Care guide' })).toBeFocused()
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Unpublish' })).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'All documents' }).click()
  const row = page.getByRole('button', { name: /^Care guide/ })
  await expect(row).toBeFocused()
  await row.click()
  await expect(page.getByRole('heading', { name: 'Care guide' })).toBeFocused()
  await page.getByRole('button', { name: 'Delete document' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByRole('heading', { name: 'No documents yet' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Product documents' })).toBeFocused()
})

test('the phone menu lists only the pages staff can open and gives focus back when it closes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await new StaffSession(page).signIn(['view_orders', 'manage_reviews'])
  await page.goto('/admin/orders')
  const open = page.getByRole('button', { name: 'Other pages' }), menu = page.getByRole('dialog', { name: 'Other pages' })
  await expect(page.getByRole('navigation', { name: 'Main pages' }).getByRole('link')).toHaveText(['Today', 'Orders', 'Customers'])
  await open.press('Enter')
  await expect(menu.getByRole('heading', { name: 'Other pages' })).toBeFocused()
  await expect(menu.getByRole('navigation').getByRole('link')).toHaveText(['Reviews', 'Order source report'])
  // The install steps have their own dialog inside the menu.
  await menu.getByRole('button', { name: 'Install app' }).click()
  const steps = page.getByRole('dialog', { name: 'Install the admin app' })
  await steps.getByRole('button', { name: 'Close' }).click()
  await expect(steps).toBeHidden()
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(open).toBeFocused()
  await open.press('Enter')
  await menu.getByRole('button', { name: 'Logout' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(open).toBeFocused()
  await open.press('Enter')
  await menu.getByRole('link', { name: 'Reviews' }).click()
  await expect(page).toHaveURL(/\/admin\/reviews$/)
  await expect(menu).toBeHidden()
})

test('Today adds up the sales and opens the orders whose cash Armada still holds', async ({ page }) => {
  await new StaffSession(page).signIn(['view_orders'])
  await page.route('**/api/admin/stats', route => route.fulfill({ json: { ok: true, data: {
    online: { orders: 2, total: 30.5 }, cash: { orders: 1, total: 12.25 }, international: { orders: 0, total: 0 }, settlements: { orders: 3, total: 41 }, lowSizes: 6 } } }))
  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  await expect(page.getByRole('main')).toContainText('42.750')
  await expect(page.getByText('3 confirmed orders')).toBeVisible()
  // This login cannot open the stock screen, so the count is not a link.
  await expect(page.getByText('Sizes with fewer than 5 bottles left')).toBeVisible()
  await expect(page.getByRole('link', { name: /Sizes with fewer/ })).toHaveCount(0)
  const listed = page.waitForRequest(request => new URL(request.url()).pathname === '/api/admin/orders')
  await page.getByRole('link', { name: /Pending settlements/ }).click()
  expect(new URL((await listed).url()).searchParams.get('view')).toBe('settlement')
  await expect(page.getByRole('link', { name: 'Clear this filter' })).toBeVisible()
})

test('the customer list returns to the same page and starts a new search on page one', async ({ page }) => {
  await new StaffSession(page).signIn(['view_orders'])
  const customer = (id: number) => ({ id, name_en: `Customer ${id}`, email: `c${id}@example.test`, order_count: 0 })
  await page.route('**/api/admin/customers?*', route => {
    const number = Number(new URL(route.request().url()).searchParams.get('page'))
    const id = route.request().headers()['x-customer-search'] === 'example' ? number + 10 : number
    return route.fulfill({ json: { ok: true, data: [customer(id)], total: 3, limit: 1 } })
  })
  await page.route('**/api/admin/customers/*', route => route.fulfill({ json: { ok: true, data: {
    ...customer(Number(route.request().url().split('/').pop())), orders: [],
  } } }))
  await page.goto('/admin/customers')
  const search = page.getByRole('searchbox')
  async function checkReturn(id: number, goBack: () => Promise<unknown>) {
    await page.getByRole('button', { name: 'Next' }).click()
    const row = page.getByRole('link', { name: `Customer ${id}` })
    await row.click()
    await expect(page.getByRole('switch', { name: 'Wholesale customer' })).toBeVisible()
    await goBack()
    await expect(row).toBeVisible()
    await expect(page.getByText('Page 2 of 3')).toBeVisible()
  }
  await checkReturn(2, () => page.goBack())
  await search.fill('example')
  await expect(page.getByRole('link', { name: 'Customer 11' })).toBeVisible()
  await checkReturn(12, () => page.getByLabel('Back', { exact: true }).click())
  await expect(search).toHaveValue('example')
})

test('staff find a customer by phone, open an order and return to the same search', async ({ page }) => {
  await new StaffSession(page).signIn(['view_orders'])
  const customer = { id: 4, email: 'noura@example.test', name_en: 'Noura', name_ar: 'نورة', phone: '+96530000142', is_wholesale: 0, order_count: 1 }
  await page.route('**/api/admin/customers?*', route => {
    const found = route.request().headers()['x-customer-search'] === '0142' ? [customer] : []
    expect(route.request().url()).not.toContain('0142')
    return route.fulfill({ json: { ok: true, data: found, total: found.length } })
  })
  await page.route('**/api/admin/customers/4', route => route.fulfill({ json: { ok: true, data: { ...customer,
    orders: [{ id: 21, created_at: '2026-01-01 22:00:00', status: 'delivered', payment_method: 'cash_on_delivery', payment_status: 'paid', total: 12 }] } } }))
  await page.goto('/admin/customers')
  await page.getByRole('searchbox', { name: 'Name, phone or email' }).fill('0142')
  await expect(page.getByRole('link', { name: /Noura/ })).toBeVisible()
  // The address stays on screen after logout, so it must not hold the search.
  await expect(page).toHaveURL(/\/admin\/customers$/)
  await page.getByRole('link', { name: /Noura/ }).click()
  await expect(page.getByRole('link', { name: 'Call' })).toHaveAttribute('href', 'tel:+96530000142')
  // The browser history keeps the tab title after logout.
  await expect(page).toHaveTitle(/^Customer /)
  await expect(page.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', 'https://wa.me/96530000142')
  await expect(page.getByRole('switch', { name: 'Wholesale customer' })).toBeDisabled()
  // 22:00 UTC is already the next day in Kuwait.
  const order = page.getByRole('link', { name: /21.*2 Jan 2026/ })
  await expect(order).toContainText('Paid in cash')
  const listed = page.waitForRequest(request => new URL(request.url()).pathname === '/api/admin/orders')
  await order.click()
  const request = await listed
  expect(request.headers()['x-order-search']).toBe('21')
  expect(new URL(request.url()).searchParams.has('q')).toBe(false)
  await page.goBack()
  await page.getByLabel('Back', { exact: true }).click()
  await expect(page.getByRole('searchbox')).toHaveValue('0142')
  await expect(page.getByRole('link', { name: /Noura/ })).toBeVisible()
})

test('staff schedule a sale in Kuwait time, see the overlap and pause it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await new StaffSession(page).signIn(['manage_sales_and_discount_codes'])
  const running = { id: 5, name: 'Rose week', type: 'percentage', value: 10, starts_at: '2026-01-01T00:00:00.000Z', ends_at: null, active: 1, status: 'running', overlaps: [] as string[] }
  const writes: unknown[] = []
  await page.route('**/api/admin/sales**', route => {
    const request = route.request()
    if (request.method() !== 'GET') {
      writes.push([request.method(), new URL(request.url()).pathname, request.postDataJSON()])
      return route.fulfill({ json: { ok: true, data: null } })
    }
    return route.fulfill({ json: { ok: true, data: {
      products: [{ product_id: 1, variant_id: 10, category_id: 1, name_en: 'Oud', name_ar: 'عود', size_en: '50 ml', size_ar: '50 مل' },
        { product_id: 1, variant_id: 11, category_id: 1, name_en: 'Oud', name_ar: 'عود', size_en: '100 ml', size_ar: '100 مل' }],
      sales: [running], targets: [{ sale_id: 5, product_id: 1, variant_id: null, migrated_value: null }] } } })
  })
  await page.goto('/admin/sales')
  await expect(page.getByRole('navigation', { name: 'Offers' }).getByRole('link', { name: 'Sales' })).toHaveAttribute('aria-current', 'page')
  await page.getByRole('button', { name: 'Add sale' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Large bottles')
  await page.getByLabel('Type').selectOption('fixed')
  await page.getByLabel('Value').fill('2.5')
  for (const [group, day] of [['Starts in Kuwait', '2026-02-01'], ['Ends in Kuwait', '2026-02-02']]) {
    await page.getByRole('group', { name: group }).getByLabel('Date').fill(day)
    await page.getByRole('group', { name: group }).getByLabel('Time').fill('00:00')
  }
  await page.getByRole('checkbox', { name: 'Oud 100 ml' }).check()
  // Leaving the unsaved sale asks first, whichever way staff leave.
  const more = page.getByRole('button', { name: 'Other pages' }), dialog = page.getByRole('dialog')
  const keep = async (question: string) => {
    await expect(dialog).toContainText(question)
    await dialog.getByRole('button', { name: 'Cancel' }).click()
  }
  await page.getByRole('button', { name: 'Back' }).click()
  await keep('You will lose your unsaved changes')
  await more.click()
  await dialog.getByRole('link', { name: 'Partners' }).click()
  await keep('You will lose your unsaved changes')
  await more.click()
  await dialog.getByRole('button', { name: 'Logout' }).click()
  await keep('Log out? You will lose your unsaved changes.')
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Large bottles')
  await expect(page.getByRole('status').filter({ hasText: 'Rose week' })).toBeVisible()
  await page.getByRole('button', { name: 'Schedule sale' }).click()
  await page.getByRole('button', { name: 'Pause Rose week' }).click()
  await expect.poll(() => writes).toEqual([
    ['POST', '/api/admin/sales', { name: 'Large bottles', type: 'fixed', value: 2.5, starts_at: '2026-01-31T21:00:00.000Z', ends_at: '2026-02-01T21:00:00.000Z', targets: [{ product_id: 1, variant_id: 11 }] }],
    ['PATCH', '/api/admin/sales/5', { active: false }],
  ])
})

const leaveQuestion = { en: 'Leave this page? You will lose your unsaved changes.', ar: 'هل تريد مغادرة الصفحة؟ ستفقد التغييرات غير المحفوظة.' }
const pdf = { name: 'guide.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nstartxref\n9\n%%EOF') }
const oneCategory = [{ id: 1, name_en: 'Oud', name_ar: 'عود', slug: 'oud', parent_id: null }]
const onePost = { id: 1, title_en: 'Oud', title_ar: 'عود', slug: 'oud', excerpt_ar: null, excerpt_en: null, body_en: 'About oud', body_ar: 'عن العود', image_url: null, published: 0, created_at: '2026-01-01T00:00:00Z' }
const onePartner = { id: 1, name: 'Noura', phone: '50001234', notes: '', active: 1 }
const oneStaff = { id: 9, name: 'Dana', email: 'dana@example.test', phone: null, permissions: ['manage_reviews'], disabled: false }
const twoDocuments = { documents: [{ id: 1, public_id: 'a', title_ar: 'دليل', title_en: 'Guide', size: 9, published: false }, { id: 2, public_id: 'b', title_ar: 'شهادة', title_en: 'Certificate', size: 9, published: false }], products: [] }
const twoBooks = { books: ['Oud', 'Musk'].map((title_en, i) => ({ id: i + 1, slug: title_en, title_ar: 'كتاب', title_en, description_ar: 'وصف', description_en: 'About', language: 'en', cover: null, size: 9, published: false })) }
const savedSettings = { deliveryFee: 2, freeDeliveryThreshold: null, cashOrderLimit: 50, returnDays: 14, deliveryEstimate: { ar: 'اليوم', en: 'Today' }, whatsapp: '96550001234', phone: '50001234', email: '',
  announcement: { ar: '', en: '', enabled: false, link: '' }, popularSearches: [{ ar: 'عود', en: 'Oud' }] }

/** `open` shows a form, `field` is what staff type in, and `save` saves it. */
const forms: { name: string; path: string; permission: Permission; data?: unknown; open?: string; also?: (page: Page) => Promise<unknown>; field: (page: Page) => Locator; save?: string }[] = [
  { name: 'a new staff member', path: 'staff', permission: 'manage_staff', open: 'Add staff member', field: page => page.locator('[name=name]') },
  { name: 'an edited staff member', path: 'staff', permission: 'manage_staff', data: [oneStaff], open: 'Edit', field: page => page.locator('[name=name]'), save: 'Save' },
  { name: 'a new post', path: 'blog', permission: 'manage_pages_and_content', open: 'New Post', field: page => page.locator('main textarea').first() },
  { name: 'an edited post', path: 'blog', permission: 'manage_pages_and_content', data: [onePost], open: 'Edit', field: page => page.locator('main textarea').first(), save: 'Update Post' },
  { name: 'a new category', path: 'categories', permission: 'edit_products_and_stock', open: 'Add Category', field: page => page.locator('main input').first() },
  { name: 'an edited category', path: 'categories', permission: 'edit_products_and_stock', data: oneCategory, open: 'Edit', field: page => page.locator('main input').first(), save: 'Save' },
  { name: 'an edited partner', path: 'partners', permission: 'manage_sales_and_discount_codes', data: [onePartner], open: 'Edit', field: page => page.locator('[name=notes]'), save: 'Save partner' },
  { name: 'a store setting', path: 'settings', permission: 'edit_store_settings', data: savedSettings, field: page => page.locator('[name=returnDays]'), save: 'Save section' },
  { name: 'post links', path: 'instagram', permission: 'manage_pages_and_content', field: page => page.locator('main textarea') },
  // Staff look at another item before they leave, so the entries belong to one that is no longer on screen.
  { name: 'an earlier document', path: 'documents', permission: 'manage_documents_and_library', data: twoDocuments, open: 'Guide', field: page => page.locator('main textarea').last(),
    also: page => page.locator('main li button').last().click() },
  { name: 'a new document', path: 'documents', permission: 'manage_documents_and_library', data: twoDocuments, open: 'Upload a document', field: page => page.locator('main textarea').last(),
    also: page => page.locator('main li button').last().click() },
  { name: 'an earlier book', path: 'library', permission: 'manage_documents_and_library', data: twoBooks, open: 'Oud', field: page => page.locator('main textarea').last(),
    also: page => page.locator('main li button').nth(3).click() },
]
for (const { name, path, permission, data = [], open, also, field, save } of forms) test(`leaving ${name} asks first and Cancel keeps the entries`, async ({ page }) => {
  await new StaffSession(page).signIn([permission, 'manage_reviews'])
  const saving = Promise.withResolvers<void>()
  for (const url of [path === 'settings' ? path : '', `admin/${path}`, `admin/${path}/1`, `admin/${path}/9`]) await page.route(`**/api/${url}`, async route => {
    if (route.request().method() !== 'GET') await saving.promise
    await route.fulfill({ json: { ok: true, data } })
  })
  const side = page.locator('.admin-side'), dialog = page.getByRole('dialog'), language = side.locator('.shop-language')
  const reviews = side.locator('a[href="/admin/reviews"]'), entry = field(page), text = path === 'settings' ? '30' : 'https://www.instagram.com/p/typed/'
  const keep = async (question: string) => {
    await expect(dialog).toHaveText(new RegExp(`^${question.replace(/[?.]/g, '\\$&')}`))
    await dialog.getByRole('button').first().click()
    await expect(dialog).toHaveCount(0)
  }
  const start = async () => {
    await side.locator(`a[href="/admin/${path}"]`).click()
    if (open) await page.locator('main').getByRole('button', { name: new RegExp(`^${open}`) }).click()
    await expect(entry).toBeVisible()
  }
  await page.goto('/admin/reviews')
  await start()
  // Entries that staff take back are not a change.
  const saved = await entry.inputValue()
  await entry.fill(text)
  await entry.fill(saved)
  await reviews.click()
  await expect(page).toHaveURL(/reviews$/)

  await start()
  await entry.fill(text)
  await also?.(page)
  await reviews.click()
  await keep(leaveQuestion.en)
  await language.click()
  await page.goBack()
  await keep(leaveQuestion.ar)
  await language.click()
  await page.getByRole('button', { name: 'Logout' }).click()
  await keep('Log out? You will lose your unsaved changes.')
  // Closing the tab and reloading it raise the same browser question.
  const closing = page.waitForEvent('dialog')
  await page.close({ runBeforeUnload: true })
  const browserQuestion = await closing
  expect(browserQuestion.type()).toBe('beforeunload')
  await browserQuestion.dismiss()

  if (also) await page.locator('main').getByRole('button', { name: new RegExp(`^${open}`) }).click()
  await expect(entry).toHaveValue(text)
  if (save) {
    await page.getByRole('button', { name: save, exact: true }).click()
    // Text typed now would be lost when the save finishes.
    await expect(entry).not.toBeEditable()
    saving.resolve()
    await expect(path === 'settings' ? page.getByText('Settings saved') : page.locator('main').getByRole('button', { name: /^Edit/ })).toBeVisible()
  }
  await reviews.click()
  if (!save) await dialog.getByRole('button', { name: 'Confirm' }).click()
  await expect(page).toHaveURL(/reviews$/)
})

test('Back asks after the skip link, and only once while the logout question is open', async ({ page }) => {
  await new StaffSession(page).signIn(['edit_store_settings', 'manage_reviews'])
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: savedSettings } }))
  await page.goto('/admin/reviews')
  await expect(page.getByRole('heading', { name: 'Reviews' })).toBeVisible()
  await page.getByRole('link', { name: 'Skip to content' }).press('Enter')
  await expect(page.locator('#main-content')).toBeFocused()
  await page.getByRole('link', { name: 'Store settings' }).click()
  const days = page.getByLabel('Return window for sealed products (days)'), dialog = page.getByRole('dialog'), cancel = dialog.getByRole('button', { name: 'Cancel' })
  await days.fill('30')
  await page.goBack()
  await expect(dialog).toContainText(leaveQuestion.en)
  await cancel.click()
  await page.getByRole('button', { name: 'Logout' }).click()
  await expect(cancel).toBeFocused()
  await page.goBack()
  await expect(page).toHaveURL(/settings$/)
  await expect(dialog).toHaveCount(1)
  await expect(dialog).toContainText('Log out?')
  await expect(cancel).toBeFocused()
  await cancel.click()
  await page.goBack()
  await expect(dialog).toContainText(leaveQuestion.en)
  await cancel.click()
  await expect(days).toHaveValue('30')
})

test('Back over the phone menu asks one question, and the menu waits behind it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await new StaffSession(page).signIn(['edit_store_settings', 'manage_reviews'])
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: savedSettings } }))
  await page.goto('/admin/reviews')
  const more = page.getByRole('button', { name: 'Other pages' }), menu = page.getByRole('dialog', { name: 'Other pages' })
  const question = page.getByRole('dialog', { name: leaveQuestion.en }), cancel = question.getByRole('button', { name: 'Cancel' })
  await more.click()
  await menu.getByRole('link', { name: 'Store settings' }).click()
  const days = page.getByLabel('Return window for sealed products (days)')
  await days.fill('30')
  await more.click()
  await page.goBack()
  await expect(cancel).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(question).toHaveCount(0)
  await expect(menu).toBeVisible()
  // A link in the menu closes it and asks as well.
  await menu.getByRole('link', { name: 'Reviews' }).click()
  await expect(cancel).toBeFocused()
  await expect(menu).toHaveCount(0)
  await cancel.click()
  await more.click()
  await menu.getByRole('button', { name: 'Logout' }).click()
  await expect(page.getByRole('dialog', { name: 'Log out? You will lose your unsaved changes.' }).getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(days).toHaveValue('30')
})

test('a late answer cannot take the focus from the question about leaving', async ({ page }) => {
  await new StaffSession(page).signIn(['manage_staff', 'manage_reviews'])
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, role: 'owner', name_en: 'Owner' })))
  const member = { id: 9, name: 'Dana', email: 'dana@example.test', phone: null, permissions: ['manage_reviews'], disabled: false }
  await page.route('**/api/admin/staff', route => route.fulfill({ json: { ok: true, data: [member] } }))
  let sent = 0
  let answer = Promise.withResolvers<void>()
  await page.route('**/api/auth/password', async route => {
    sent++
    await answer.promise
    await route.fulfill({ status: 400, json: { ok: false, error: 'Wrong password' } })
  })
  await page.route('**/api/admin/staff/9', async route => {
    await answer.promise
    await route.fulfill({ json: { ok: true, data: member } })
  })
  await page.goto('/admin/reviews')
  await page.getByRole('link', { name: 'Staff', exact: true }).click()
  await page.getByRole('button', { name: 'Change my password' }).click()
  await page.getByLabel('Current password').fill('wrong-password')
  await page.getByLabel('New Password', { exact: true }).fill('new-password-1')
  await page.getByLabel('Confirm new password').fill('new-password-1')
  await page.getByRole('button', { name: 'Change password', exact: true }).click()
  const question = page.getByRole('dialog', { name: leaveQuestion.en }), cancel = question.getByRole('button', { name: 'Cancel' })
  await page.goBack()
  await expect(cancel).toBeFocused()
  answer.resolve()
  await expect(page.getByText('Your current password is incorrect.')).toBeVisible()
  await expect(cancel).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(question).toHaveCount(0)
  expect(sent).toBe(1)
  await page.locator('main').getByRole('button', { name: 'Cancel' }).click()

  // The question closes when a save leaves nothing to lose.
  answer = Promise.withResolvers()
  await page.locator('main').getByRole('button', { name: /^Edit/ }).click()
  await page.getByLabel('Name', { exact: true }).fill('Dana A')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.goBack()
  await expect(cancel).toBeFocused()
  answer.resolve()
  await expect(question).toHaveCount(0)
  await expect(page).toHaveURL(/staff$/)
  await expect(page.getByRole('heading', { name: 'Staff', exact: true })).toBeVisible()
})

for (const path of ['products/new', 'homepage', 'sales']) {
  test(`/admin/${path} revalidates category choices`, async ({ page }) => {
    await new StaffSession(page).signIn(['edit_products_and_stock', 'manage_pages_and_content', 'manage_sales_and_discount_codes'])
    await page.route('**/api/admin/sales', route => route.fulfill({ json: { ok: true, data: { sales: [], products: [], targets: [] } } }))
    // Playwright routing disables the HTTP cache. Only a revalidated read gets the newly added category.
    await page.addInitScript(categories => {
      const send = window.fetch
      window.fetch = (input, init) => String(input).endsWith('/api/categories')
        ? Promise.resolve(Response.json({ ok: true, data: init?.cache === 'no-cache' ? categories : [] }))
        : send(input, init)
    }, oneCategory)
    await page.goto(`/admin/${path}`)
    if (path === 'sales') await page.getByRole('button', { name: 'Add sale' }).click()
    const field = page.getByRole('combobox', { name: path === 'homepage' ? 'Button destination' : 'Category' })
    await expect(field.getByRole('option', { name: 'Oud', exact: true })).toBeAttached()
  })
}

test('a refused new category keeps the focus away from a category that is open for editing', async ({ page }) => {
  await new StaffSession(page).signIn(['edit_products_and_stock'])
  await page.route('**/api/admin/categories', route => route.fulfill({ json: { ok: true, data: oneCategory } }))
  // The answer arrives before the browser next draws the page, while the disabled button still has the focus.
  await page.addInitScript(() => {
    const send = window.fetch
    window.fetch = (input, init) => init?.method === 'POST' && String(input).endsWith('/admin/categories')
      ? Promise.resolve(Response.json({ ok: false, error: 'Slug already exists' }, { status: 400 })) : send(input, init)
  })
  await page.goto('/admin/categories')
  await page.locator('main').getByRole('button', { name: 'Edit' }).click()
  await page.getByRole('button', { name: 'Add Category' }).click()
  const name = page.getByPlaceholder('Name (EN) *')
  await name.fill('Rose')
  await page.getByPlaceholder('Name (AR) *').fill('ورد')
  await page.getByPlaceholder(/^Slug/).fill('oud')
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Slug already exists')
  await expect(name).toBeFocused()
})

test('a stale blog draft stays open until staff confirm reloading the corrected post', async ({ page }) => {
  await new StaffSession(page).signIn(['manage_pages_and_content'])
  let post = { ...onePost, published: 1, updated_at: '2026-01-01 12:00:00' }
  const opened = post.updated_at
  const sent: object[] = []
  await page.route('**/api/admin/blog', route => route.fulfill({ json: { ok: true, data: [post] } }))
  await page.route('**/api/admin/blog/1', route => {
    const data = route.request().postDataJSON()
    sent.push(data)
    if (data.updated_at !== post.updated_at) return route.fulfill({ status: 409, json: { ok: false, error: 'Post changed' } })
    post = { ...post, ...data }
    return route.fulfill({ json: { ok: true, data: post } })
  })
  await page.goto('/admin/blog')
  const edit = page.locator('main').getByRole('button', { name: 'Edit', exact: true })
  await edit.click()
  const corrected = `${opened}.001`
  post = { ...post, published: 0, body_en: 'Corrected', updated_at: corrected }
  const title = page.getByPlaceholder('Title (AR) *'), save = page.getByRole('button', { name: 'Update Post' })
  await title.fill('دليل العود')
  await save.click()
  await expect(page.getByRole('alert')).toContainText('Another editor saved changes')
  const reload = page.getByRole('button', { name: 'Reload' })
  await reload.click()
  await page.keyboard.press('Escape')
  await expect(title).toHaveValue('دليل العود')
  await reload.press('Enter')
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByPlaceholder('Body (EN) *')).toHaveValue('Corrected')
  await expect(page.getByRole('checkbox', { name: 'Published' })).not.toBeChecked()
  await title.fill('دليل العود')
  await save.click()
  await expect(title).toBeHidden()
  await edit.click()
  await expect(title).toHaveValue('دليل العود')
  expect(sent).toEqual([
    expect.objectContaining({ updated_at: opened, title_ar: 'دليل العود', published: 1 }),
    expect.objectContaining({ updated_at: corrected, title_ar: 'دليل العود', body_en: 'Corrected', published: 0 }),
  ])
})

test('a stale delete needs a new confirmation after reloading and keeps the open draft', async ({ page }) => {
  await new StaffSession(page).signIn(['manage_pages_and_content'])
  const opened = '2026-01-01 12:00:00'
  let posts = [{ ...onePost, updated_at: opened }]
  const published = `${opened}.001`
  const sent: string[] = []
  await page.route('**/api/admin/blog', route => route.fulfill({ json: { ok: true, data: posts } }))
  await page.route('**/api/admin/blog/1', route => {
    const version = route.request().postDataJSON()?.updated_at
    sent.push(version)
    if (version !== published) return route.fulfill({ status: 409, json: { ok: false, error: 'Post changed' } })
    posts = []
    return route.fulfill({ json: { ok: true, data: null } })
  })
  await page.goto('/admin/blog')
  await page.getByRole('button', { name: 'New Post' }).click()
  const draft = page.getByPlaceholder('Title (EN) *')
  await draft.fill('My draft')
  const remove = page.getByRole('button', { name: 'Delete', exact: true })
  const confirm = page.getByRole('dialog').getByRole('button', { name: 'Confirm' })
  await remove.click()
  posts = [{ ...onePost, published: 1, updated_at: published }]
  await confirm.press('Enter')
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('Another editor saved changes')
  await alert.getByRole('button', { name: 'Reload' }).click()
  await expect(page.locator('p').getByText('Published', { exact: true })).toBeVisible()
  await expect(draft).toHaveValue('My draft')
  await remove.click()
  await expect(confirm).toBeVisible()
  expect(sent).toEqual([opened])
  await confirm.click()
  await expect(page.getByText('No posts yet')).toBeVisible()
  expect(sent).toEqual([opened, published])
})

test('staff can delete a post again after the server refuses', async ({ page }) => {
  await new StaffSession(page).signIn(['manage_pages_and_content'])
  let sent = 0
  await page.route('**/api/admin/blog', route => route.fulfill({ json: { ok: true, data: [onePost] } }))
  await page.route('**/api/admin/blog/1', route => { sent++; return route.fulfill({ status: 500, json: { ok: false, error: 'Delete refused' } }) })
  await page.goto('/admin/blog')
  const question = page.getByRole('dialog', { name: 'Delete this post?' })
  const remove = async () => {
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await question.getByRole('button', { name: 'Confirm' }).click()
    await expect(page.getByRole('alert')).toContainText('Delete refused')
  }
  await remove()
  // The error replaces the list until staff open and close the form.
  await page.getByRole('button', { name: 'New Post' }).click()
  await page.locator('main').getByRole('button', { name: 'Cancel' }).click()
  await remove()
  expect(sent).toBe(2)
})

test('staff cannot delete another post until the server answers', async ({ page }) => {
  await new StaffSession(page).signIn(['manage_pages_and_content'])
  let posts = [{ ...onePost, id: 1, title_en: 'Amber' }, { ...onePost, id: 2, title_en: 'Cedar' }]
  const sent: string[] = [], answer = Promise.withResolvers<void>()
  await page.route('**/api/admin/blog', route => route.fulfill({ json: { ok: true, data: posts } }))
  await page.route('**/api/admin/blog/*', async route => {
    const id = route.request().url().split('/').pop()!
    sent.push(id)
    if (sent.length === 1) {
      await answer.promise
      return route.fulfill({ status: 500, json: { ok: false, error: 'Delete refused' } })
    }
    posts = posts.filter(post => post.id !== Number(id))
    await route.fulfill({ json: { ok: true, data: null } })
  })
  await page.goto('/admin/blog')
  const question = page.getByRole('dialog', { name: 'Delete this post?' }), confirm = question.getByRole('button', { name: 'Confirm' })
  const buttons = page.getByRole('button', { name: 'Delete', exact: true })
  await buttons.first().press('Enter')
  await confirm.click()
  await expect(buttons.first()).toBeFocused()
  for (const button of await buttons.all()) {
    await button.press('Enter')
    await expect(question).toHaveCount(0)
    await expect(button).toBeFocused()
  }
  answer.resolve()
  await expect(page.getByRole('alert')).toContainText('Delete refused')
  await page.getByRole('button', { name: 'New Post' }).click()
  await page.locator('main').getByRole('button', { name: 'Cancel' }).click()
  // Both posts can be deleted again, first after a refusal and then after a success.
  await buttons.last().click()
  await confirm.click()
  await expect(page.getByRole('heading', { name: 'Cedar' })).toHaveCount(0)
  await buttons.click()
  await confirm.click()
  await expect(page.getByText('No posts yet')).toBeVisible()
  expect(sent).toEqual(['1', '2', '1'])
})

for (const path of ['documents', 'library']) test(`the focus moves to a new item in ${path} after its upload ends behind the question about leaving`, async ({ page }) => {
  await new StaffSession(page).signIn(['manage_documents_and_library', 'manage_reviews'])
  const uploaded = Promise.withResolvers<void>()
  const data = path === 'documents' ? twoDocuments : twoBooks, list = path === 'documents' ? 'documents' : 'books'
  const items = (data as unknown as Record<string, Record<string, unknown>[]>)[list]
  await page.route(`**/api/admin/${path}`, async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { ok: true, data } })
    await uploaded.promise
    await route.fulfill({ json: { ok: true, data: { ...data, [list]: [...items, { ...items[0], id: 9, title_en: 'Rose', title_ar: 'ورد' }], id: 9 } } })
  })
  await page.goto('/admin/reviews')
  await page.locator(`.admin-side a[href="/admin/${path}"]`).click()
  // An edit to another item keeps the question open after the upload.
  await page.locator('main textarea').last().fill('Edited')
  await page.getByRole('button', { name: path === 'documents' ? 'Upload a document' : 'Add a book' }).click()
  for (const field of await page.locator('main').getByRole('textbox').all()) await field.fill('Rose')
  if (path === 'library') await page.getByRole('radio', { name: 'English' }).check()
  await page.getByLabel('Choose a PDF').setInputFiles({ name: 'rose.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nstartxref\n9\n%%EOF') })
  await page.locator('main form button[type=submit]').click()
  await expect(page.getByRole('progressbar')).toBeVisible()
  await page.goBack()
  const cancel = page.getByRole('dialog', { name: leaveQuestion.en }).getByRole('button', { name: 'Cancel' })
  await expect(cancel).toBeFocused()
  uploaded.resolve()
  await expect(page.getByRole('progressbar')).toHaveCount(0)
  await expect(cancel).toBeFocused()
  await cancel.click()
  await expect(page.getByRole('heading', { name: 'Rose', exact: true })).toBeFocused()
})

test('a thumbnail address stays in its field after a failed save', async ({ page }) => {
  await new StaffSession(page).signIn(['manage_pages_and_content'])
  await page.route('**/api/admin/instagram/posts', route => route.fulfill({ json: { ok: true, data: [{ id: 1, url: 'https://www.instagram.com/p/a/', thumbnail_url: null, caption: null }] } }))
  const saving = Promise.withResolvers<void>()
  await page.route('**/api/admin/instagram/posts/1', async route => {
    await saving.promise
    await route.fulfill({ status: 500, json: { ok: false, error: 'Not saved' } })
  })
  await page.goto('/admin/instagram')
  const address = page.getByPlaceholder('Image URL')
  await address.fill('https://example.test/oud.jpg')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(address).not.toBeEditable()
  saving.resolve()
  await expect(page.getByRole('alert')).toContainText('Not saved')
  await expect(address).toHaveValue('https://example.test/oud.jpg')
  await expect(address).toBeEditable()
})

test('changing the section of the store settings asks before it clears entries', async ({ page }) => {
  await new StaffSession(page).signIn(['edit_store_settings'])
  await page.route('**/api/settings', route => route.fulfill({ json: { ok: true, data: savedSettings } }))
  await page.goto('/admin/settings')
  const dialog = page.getByRole('dialog'), contact = page.getByRole('button', { name: 'Contact details' }), searches = page.getByRole('button', { name: 'Popular searches' })
  const days = page.getByLabel('Return window for sealed products (days)'), term = page.getByLabel('English 1')
  await days.fill('30')
  await contact.click()
  await expect(dialog).toContainText(leaveQuestion.en)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(days).toHaveValue('30')
  await searches.click()
  await dialog.getByRole('button', { name: 'Confirm' }).click()
  await term.fill('Rose')
  await contact.click()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(term).toHaveValue('Rose')
  await term.fill('Oud')
  await contact.click()
  await expect(page.getByLabel('WhatsApp with country code')).toBeVisible()
})

test('a failed replacement stays with its document when staff switch documents during upload', async ({ page }) => {
  await new StaffSession(page).signIn(['manage_documents_and_library'])
  const fail = Promise.withResolvers<void>()
  await page.route('**/api/admin/documents', route => route.fulfill({ json: { ok: true, data: twoDocuments } }))
  await page.route('**/api/admin/documents/1/file', async route => {
    await fail.promise
    await route.fulfill({ status: 500, json: { ok: false, error: 'Failed' } })
  })
  await page.goto('/admin/documents')
  const replace = page.getByLabel('Replace file')
  const alert = page.getByRole('alert')
  await replace.setInputFiles(pdf)
  await expect(page.getByRole('progressbar')).toBeVisible()
  await page.getByRole('button', { name: /^Certificate/ }).click()
  const refreshed = page.waitForResponse('**/api/admin/documents')
  fail.resolve()
  await refreshed
  const add = page.getByRole('button', { name: 'Upload a document' })
  await expect(add).toBeEnabled()
  await expect(alert).toHaveCount(0)
  const guide = page.getByRole('button', { name: /^Guide/ })
  await guide.click()
  await expect(alert).toContainText('Could not confirm the upload')
  await expect(alert).toContainText(pdf.name)

  await add.click()
  await expect(alert).toHaveCount(0)
  await page.getByLabel('Arabic title').fill('ورد')
  await page.getByLabel('English title').fill('Rose')
  await page.getByLabel('Choose a PDF').setInputFiles({ ...pdf, name: 'other.pdf', buffer: Buffer.from('invalid') })
  await page.getByRole('button', { name: 'Upload', exact: true }).click()
  await expect(alert).toContainText('other.pdf')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await add.click()
  await expect(alert).toHaveCount(0)
  await guide.click()
  await expect(alert).toContainText(pdf.name)

  await page.route('**/api/admin/documents/1/file', route => route.fulfill({ json: { ok: true, data: { ...twoDocuments, id: 1 } } }))
  await replace.setInputFiles(pdf)
  await expect(page.getByText('File replaced. The link has not changed.')).toBeVisible()
  await expect(alert).toHaveCount(0)
})

for (const [kind, path] of [['document', 'documents'], ['book cover', 'library']]) test(`leaving asks while a ${kind} uploads`, async ({ page }) => {
  await new StaffSession(page).signIn(['manage_documents_and_library', 'manage_reviews'])
  // The upload never ends.
  await page.route(`**/api/admin/${path}**`, route => route.request().method() === 'GET' ? route.fulfill({ json: { ok: true, data: { ...twoDocuments, ...twoBooks } } }) : undefined)
  await page.route('**/api/admin/library/cover', () => {})
  await page.goto(`/admin/${path}`)
  if (path === 'documents') await page.getByLabel('Replace file').setInputFiles(pdf)
  else {
    await page.getByRole('button', { name: 'Add a book' }).click()
    await page.getByLabel('Choose a cover').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: Buffer.from('cover') })
  }
  await expect(page.locator('main').getByText(/^\d+%$/)).toBeVisible()
  await page.getByRole('link', { name: 'Reviews' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('main').getByText(/^\d+%$/)).toBeVisible()
})

test('a failed wholesale change shows the saved setting and can be retried', async ({ page }) => {
  await new StaffSession(page).signIn(['view_orders', 'edit_wholesale_prices'])
  await page.route('**/api/admin/customers/4', route => route.fulfill({ json: { ok: true, data: {
    id: 4, email: 'noura@example.test', name_en: 'Noura', name_ar: 'نورة', phone: null, is_wholesale: 0, order_count: 0, orders: [] } } }))
  const writes: unknown[] = []
  await page.route('**/api/admin/users/4/wholesale', route => {
    writes.push(route.request().postDataJSON())
    return writes.length === 1 ? route.fulfill({ status: 500, json: { ok: false, error: 'Failed' } }) : route.fulfill({ json: { ok: true, data: null } })
  })
  await page.goto('/admin/customers/4')
  const wholesale = page.getByRole('switch', { name: 'Wholesale customer' })
  await wholesale.click()
  await expect(page.getByRole('alert')).toHaveText('Could not save. Check your connection and try again.')
  await expect(wholesale).not.toBeChecked()
  await wholesale.click()
  await expect(wholesale).toBeChecked()
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(writes).toEqual([{ is_wholesale: true }, { is_wholesale: true }])
})

test('staff save only changed partner fields and keep their draft when another editor changes the notes', async ({ page }) => {
  await new StaffSession(page).signIn(['manage_sales_and_discount_codes'])
  const updated = { ...onePartner, phone: '+96550000002', active: 0, notes: 'Summer' }
  const writes: unknown[] = []
  await page.route('**/api/admin/partners', route => route.fulfill({ json: { ok: true, data: [writes.length ? updated : onePartner] } }))
  await page.route('**/api/admin/partners/1', route => {
    writes.push(route.request().postDataJSON())
    return writes.length === 1 ? route.fulfill({ status: 409, json: { ok: false, error: 'PARTNER_CHANGED' } })
      : route.fulfill({ json: { ok: true, data: null } })
  })
  await page.goto('/admin/partners')
  const edit = page.getByRole('button', { name: 'Edit' }), notes = page.locator('[name=notes]')
  const save = page.getByRole('button', { name: 'Save partner' })
  await edit.click()
  await notes.fill('Spring')
  await save.click()
  await expect(page.getByRole('alert')).toContainText('Another editor saved changes.')
  await expect(notes).toHaveValue('Spring')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await edit.click()
  await expect(notes).toHaveValue('Summer')
  await notes.fill('')
  await save.click()
  await expect(edit).toBeEnabled()
  expect(writes).toEqual([{ notes: 'Spring', expected: onePartner }, { notes: '', expected: updated }])
})

test('staff add a discount code after a duplicate, edit it and deactivate it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await new StaffSession(page).signIn(['manage_sales_and_discount_codes'])
  const coupon = { id: 8, code: 'OUD5', type: 'fixed', value: 5, min_order: 0, usage_limit: null, used_count: 0, active: 1,
    starts_at: null, expires_at: '2090-01-01T00:00:43.000Z', per_customer_limit: null, partner_id: null, applies_to_sale_items: 0 }
  const listed: unknown[] = [], writes: unknown[] = []
  await page.route('**/api/admin/partners', route => route.fulfill({ json: { ok: true, data: [] } }))
  await page.route(/\/api\/admin\/coupons/, async route => {
    const request = route.request()
    if (request.method() === 'GET') return route.fulfill({ json: { ok: true, data: listed, total: listed.length } })
    const body = request.postDataJSON()
    writes.push([request.method(), new URL(request.url()).pathname, request.method() === 'POST' ? { code: body.code, value: body.value } : body])
    if (writes.length === 1) {
      // WebKit takes focus from a disabled button a moment later. A faster answer leaves it on Save, where staff keep their place.
      await page.waitForFunction(() => !document.activeElement?.matches('button'))
      return route.fulfill({ status: 409, json: { ok: false, error: 'DUPLICATE_CODE' } })
    }
    if (writes.length === 3) {
      listed.splice(0, 1, { ...coupon, value: 7 })
      return route.fulfill({ status: 409, json: { ok: false, error: 'COUPON_CHANGED' } })
    }
    listed.splice(0, 1, { ...coupon, ...writes.length > 3 && { value: 6 } })
    return route.fulfill({ json: { ok: true, data: null } })
  })
  await page.goto('/admin/coupons')
  await page.getByRole('button', { name: 'Add discount code' }).click()
  const code = page.getByLabel('Discount code', { exact: true }), save = page.getByRole('button', { name: 'Save discount code' })
  await code.fill('OUD')
  await page.getByLabel('Type').selectOption('fixed')
  await page.getByLabel('Value').fill('5')
  await save.click()
  await expect(page.getByRole('alert')).toHaveText('This discount code already exists.')
  await expect(code).toBeFocused()
  await code.fill('OUD5')
  await save.click()
  await page.getByRole('button', { name: /^Edit/ }).click()
  await expect(code).toHaveValue('OUD5')
  await page.getByLabel('Value').fill('6')
  await save.click()
  await expect(page.getByRole('alert')).toContainText('Another editor saved changes.')
  await expect(page.getByLabel('Value')).toHaveValue('6')
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
  await page.getByRole('button', { name: /^Edit/ }).click()
  await expect(page.getByLabel('Value')).toHaveValue('7')
  await page.getByLabel('Value').fill('6')
  await save.click()
  await expect(page.getByText('6.000 KWD off')).toBeVisible()
  await page.getByRole('button', { name: 'Deactivate OUD5' }).click()
  await expect.poll(() => writes).toEqual([
    ['POST', '/api/admin/coupons', { code: 'OUD', value: 5 }],
    ['POST', '/api/admin/coupons', { code: 'OUD5', value: 5 }],
    ['PATCH', '/api/admin/coupons/8', { value: 6, expected: coupon }],
    ['PATCH', '/api/admin/coupons/8', { value: 6, expected: { ...coupon, value: 7 } }],
    ['PATCH', '/api/admin/coupons/8', { active: 0, expected: { ...coupon, value: 6 } }],
  ])
})

test('the customer search keeps every letter typed while earlier searches load, and the tab clears it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await new StaffSession(page).signIn(['view_orders'])
  let searched: string | undefined
  await page.route('**/api/admin/customers?*', route => {
    searched = route.request().headers()['x-customer-search']
    return route.fulfill({ json: { ok: true, data: [], total: 0 } })
  })
  await page.goto('/admin/customers')
  const search = page.getByRole('searchbox')
  // A pause just longer than the search delay sends a search between letters.
  await search.pressSequentially('noura', { delay: 315 })
  await expect.poll(() => searched).toBe('noura')
  await expect(search).toHaveValue('noura')
  await page.getByRole('navigation', { name: 'Main pages' }).getByRole('link', { name: 'Customers' }).click()
  await expect(search).toHaveValue('')
  await expect.poll(() => searched).toBeUndefined()
})
