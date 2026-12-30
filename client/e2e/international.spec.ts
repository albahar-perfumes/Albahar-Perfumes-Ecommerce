import { expect, test, type Page } from '@playwright/test'
import { answerOrders } from './orders'

const estimate = { en: '3 to 5 working days', ar: '3 إلى 5 أيام عمل' }
const quote = { country: 'SA', blocked: [] as object[], tooHeavy: false, fee: 6, freeOver: null, duties: 'DAP', estimate, currency: 'SAR', exchangeRate: 12.2 }
const riyadh = { id: 8, label: 'Riyadh', country: 'SA', recipient: 'Sara Ali', street: '12 King Fahd Road', city: 'Riyadh', postal_code: '12211' }
const kuwait = { id: 7, label: 'Home', country: 'KW', street: 'Street 1', city: 'Kuwait', area: 'Salmiya', block: '1' }

async function shop(page: Page, answers: Record<string, unknown> = {}, storage: Record<string, unknown> = {}) {
  await page.addInitScript(values => {
    for (const [key, value] of Object.entries(values)) if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(value))
    localStorage.setItem('cookie-consent:v1', 'rejected')
  }, { locale: 'en', cart: [{ product: { id: 1, name_en: 'Musk', name_ar: 'مسك', price: 10, images: '[]' }, quantity: 1 }], ...storage })
  const all: Record<string, unknown> = {
    '/api/products/cart': { lines: [{ price: 10, list_price: null }] },
    '/api/settings': { deliveryFee: 3, cashOrderLimit: 100, deliveryEstimate: { en: 'Within 24 hours', ar: 'خلال ٢٤ ساعة' }, announcement: { enabled: false } },
    '/api/shipping/destinations': [{ country: 'SA', estimate, duties: 'DAP' }, { country: 'QA', estimate, duties: 'DDP' }],
    '/api/shipping/quote': quote,
    '/api/delivery/estimate': { fee: 2, is_fallback: false, kuwait_address: true },
    ...answers,
  }
  await page.context().route(url => url.pathname.startsWith('/api/'), route => {
    const { pathname } = new URL(route.request().url())
    return route.fulfill({ json: { ok: true, data: pathname in all ? all[pathname] : [], total: 0 } })
  })
}

test.beforeEach(async ({ page, baseURL }) => {
  await page.context().route(url => url.protocol.startsWith('http') && url.origin !== baseURL, route => route.abort())
  await page.context().route('**/imgs/**', route => route.fulfill({ status: 204 }))
})

test('the shop shows no country while every country is closed', async ({ page }) => {
  await shop(page, { '/api/shipping/destinations': [] }, { 'ship-to': 'SA' })
  await page.goto('/cart')
  await expect(page.getByRole('link', { name: 'Checkout' })).toBeVisible()
  await expect(page.getByText('Calculated at checkout')).toBeVisible()
  await expect(page.getByLabel('Deliver to')).toHaveCount(0)
})

test('a guest abroad sees the price and duties, then pays by card with the full address', async ({ page }) => {
  await shop(page)
  await page.goto('/cart')
  await page.getByLabel('Deliver to').selectOption('SA')
  await expect(page.getByText('16.000')).toBeVisible()
  await expect(page.getByText(/SAR\s?195\.20/)).toBeVisible()
  await expect(page.getByText(/Import duties and taxes are not included.*Saudi Arabia/)).toBeVisible()
  await page.getByRole('link', { name: 'Checkout' }).click()

  await page.getByRole('textbox', { name: 'Email *' }).fill('sara@example.test')
  await page.locator('#add-address').click()
  await page.getByLabel('Street address').fill('12 King Fahd Road')
  await page.getByLabel('City', { exact: true }).fill('Riyadh')
  await page.getByLabel('Postal code').fill('12211')
  await page.getByRole('button', { name: 'Save Address' }).click()
  await expect(page.getByText('Fill in the required address fields.')).toBeVisible()
  await expect(page.getByLabel('Full name of the recipient')).toBeFocused()
  await page.getByLabel('Full name of the recipient').fill('Sara Ali')
  await page.getByRole('button', { name: 'Save Address' }).click()
  await expect(page.getByRole('radio', { name: /Cash on delivery/ })).toBeDisabled()
  await expect(page.getByText('Cash on delivery is only available in Kuwait.')).toBeVisible()

  let answer: object = { ok: false, error: 'INTERNATIONAL_PHONE' }
  const sent: Record<string, unknown>[] = []
  await page.route('**/api/checkout', route => {
    sent.push(route.request().postDataJSON())
    return route.fulfill({ status: 400, json: answer })
  })
  const phone = page.getByRole('textbox', { name: 'Contact Phone *' }), pay = page.getByRole('button', { name: /^Pay 16\.000/ })
  await phone.fill('501234567')
  await pay.click()
  await expect(page.getByText('Enter a phone number with its country code, such as +966.')).toBeVisible()
  await expect(phone).toBeFocused()
  await phone.fill('+966501234567')
  answer = { ok: false, error: 'EXPORT_BLOCKED' }
  await pay.click()
  await expect(page.getByText('We cannot ship this order to the selected address. Review it and try again.')).toBeVisible()
  expect(sent[1]).toMatchObject({ payment_method: 'online', expected_total: 16, expected_duties: 'DAP', phone: '+966501234567',
    address: { country: 'SA', recipient: 'Sara Ali', street: '12 King Fahd Road', city: 'Riyadh', postal_code: '12211' } })
})

test('the cart names a product that cannot go to the country and lets the shopper choose Kuwait', async ({ page }) => {
  await shop(page, { '/api/shipping/quote': { ...quote, fee: null, blocked: [{ product_id: 1, variant_id: null }] } }, { 'ship-to': 'SA' })
  await page.goto('/cart')
  await expect(page.getByText('We cannot ship this product to Saudi Arabia.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Checkout' })).toBeDisabled()
  await page.getByLabel('Deliver to').selectOption('')
  await expect(page.getByRole('link', { name: 'Checkout' })).toBeVisible()
  await expect(page.getByText('We cannot ship this product to Saudi Arabia.')).toHaveCount(0)
})

test('the cart waits for the price abroad, and Retry recovers it', async ({ page }) => {
  await shop(page, {}, { 'ship-to': 'SA' })
  let down = true
  await page.route('**/api/shipping/quote', route => down ? route.fulfill({ status: 400, json: { ok: false, error: 'Unavailable' } }) : route.fallback())
  await page.goto('/cart')
  await expect(page.getByText('Failed to load data')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Checkout' })).toBeDisabled()
  down = false
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('link', { name: 'Checkout' })).toBeVisible()
  await expect(page.getByText('16.000')).toBeVisible()
})

test('checkout starts with the saved address in the chosen country and prices each address again', async ({ page }) => {
  await shop(page, { '/api/addresses': [kuwait, riyadh] }, { 'ship-to': 'SA', user: { id: 1, role: 'customer', phone: '+966501234567' }, token: 'fixture' })
  await page.goto('/checkout')
  await expect(page.getByRole('button', { name: /^Pay 16\.000/ })).toBeEnabled()
  await page.getByRole('radio', { name: /Home/ }).check()
  await expect(page.getByRole('button', { name: /^Pay 12\.000/ })).toBeEnabled()
  await page.getByRole('radio', { name: /Cash on delivery/ }).check()
  await page.getByRole('radio', { name: /Riyadh/ }).check()
  await expect(page.getByRole('button', { name: /^Pay 16\.000/ })).toBeEnabled()
  await expect(page.getByRole('radio', { name: /Cash on delivery/ })).not.toBeChecked()
})

test('checkout follows a return to Kuwait in the cart', async ({ page }) => {
  await shop(page, { '/api/addresses': [riyadh, kuwait] }, { 'ship-to': 'SA', user: { id: 1, role: 'customer', phone: '+966501234567' }, token: 'fixture' })
  await page.goto('/cart')
  await page.getByLabel('Deliver to').selectOption('')
  await page.getByRole('link', { name: 'Checkout' }).click()
  await expect(page.getByRole('radio', { name: /Home/ })).toBeChecked()
  await expect(page.getByRole('button', { name: /^Pay 12\.000/ })).toBeEnabled()
})

test('checkout keeps the chosen country while the list of countries loads', async ({ page }) => {
  await shop(page, { '/api/addresses': [kuwait, riyadh] }, { 'ship-to': 'SA', user: { id: 1, role: 'customer', phone: '+966501234567' }, token: 'fixture' })
  let answer = () => {}
  const held = new Promise<void>(resolve => { answer = resolve })
  await page.route('**/api/shipping/destinations', async route => { await held; await route.fallback() })
  await page.goto('/checkout')
  await expect(page.getByRole('button', { name: /^Pay 16\.000/ })).toBeEnabled()
  await expect(page.getByRole('radio', { name: /Riyadh/ })).toBeChecked()
  await expect(page.getByText('Within 24 hours')).toHaveCount(0)
  answer()
  await page.locator('#add-address').click()
  await expect(page.getByLabel('Country')).toHaveValue('SA')
  await expect(page.getByRole('radio', { name: /Riyadh/ })).toBeChecked()
})

test('another country clears the old postal code and shows its own estimate', async ({ page }) => {
  await shop(page)
  await page.goto('/checkout')
  await expect(page.getByText('Within 24 hours')).toBeVisible()
  await page.locator('#add-address').click()
  await page.getByLabel('Country').selectOption('SA')
  await expect(page.getByText(estimate.en)).toBeVisible()
  await expect(page.getByText('Within 24 hours')).toHaveCount(0)
  await page.getByLabel('Postal code').fill('12211')
  await page.getByLabel('Country').selectOption('QA')
  await expect(page.getByLabel(/^Postal code/)).toHaveValue('')
})

test('delivery is not complete while the order cannot go to the address', async ({ page }) => {
  await shop(page, { '/api/addresses': [riyadh], '/api/shipping/quote': { ...quote, fee: null, blocked: [{ product_id: 1, variant_id: null }] } }, { user: { id: 1, role: 'customer', phone: '+966501234567' }, token: 'fixture' })
  await page.goto('/checkout')
  await expect(page.getByText(/We cannot ship these products to Saudi Arabia: Musk/)).toBeVisible()
  await expect(page.getByRole('list', { name: 'Checkout progress' }).locator('[aria-current=step]')).toHaveText('Delivery')
})

test('a failed price keeps payment closed until Retry succeeds', async ({ page }) => {
  await shop(page, { '/api/addresses': [riyadh] }, { user: { id: 1, role: 'customer', phone: '+966501234567' }, token: 'fixture' })
  let down = true
  await page.route('**/api/shipping/quote', route => down ? route.fulfill({ status: 400, json: { ok: false, error: 'Unavailable' } }) : route.fallback())
  await page.goto('/checkout')
  const retry = page.getByRole('button', { name: 'Retry' })
  await expect(retry).toBeVisible()
  await expect(page.getByRole('button', { name: /^Pay/ })).toBeDisabled()
  down = false
  await retry.click()
  await expect(page.getByRole('button', { name: /^Pay 16\.000/ })).toBeEnabled()
})

test.describe('staff', () => {
  const order = () => ({ id: 21, status: 'confirmed', country: 'SA', duties: 'DAP', payment_method: 'online', payment_status: 'paid', total: 16, shipping_fee: 6,
    items: [{ id: 1, product_name_en: 'Musk', product_name_ar: 'مسك', quantity: 1, unit_price: 10 }], history: [] as object[], created_at: '2026-01-01 10:00:00',
    user_name_en: 'Sara', user_name_ar: 'سارة', user_email: 'sara@example.test', shipping_address: JSON.stringify({ ...riyadh, phone: '+966501234567' }) })
  async function open(page: Page, value: ReturnType<typeof order> & Record<string, unknown>) {
    await shop(page, {}, { user: { id: 1, role: 'owner' } })
    await page.route('**/api/admin/orders?*', route => answerOrders(route, [value]))
    await page.route(/\/api\/admin\/orders\/\d+$/, route => answerOrders(route, [value]))
    await page.goto('/admin/orders')
    await page.getByRole('button', { name: /^#21/ }).click()
  }

  test('staff book Pack N Move and then find the label and customs invoice', async ({ page }) => {
    const value: ReturnType<typeof order> & Record<string, unknown> = order()
    await open(page, value)
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByText('DAP, the customer pays')).toBeVisible()
    await page.route('**/api/admin/orders/21/shipment', route => {
      Object.assign(value, { status: 'packed', delivery_id: '99514490680', delivery_status: 'waiting_pickup', delivery_label_url: 'https://pnm.example.test/label' })
      return route.fulfill({ json: { ok: true, data: { number: '99514490680' } } })
    })
    await sheet.getByRole('button', { name: /book courier/i }).click()
    await expect(sheet.getByRole('radio')).toHaveCount(0) // Armada's branches do not apply.
    await sheet.getByRole('button', { name: /book courier/i }).click()
    await expect(sheet.getByRole('link', { name: 'Shipping label' })).toHaveAttribute('href', 'https://pnm.example.test/label')
    await expect(sheet.getByRole('button', { name: 'Commercial invoice' })).toBeVisible()
  })

  test('staff attach the shipment from the portal when the booking answer was lost', async ({ page }) => {
    const value = Object.assign(order(), { delivery_id: 'reserving', delivery_status: 'booking_unknown', booking_reference: 'ALB-21-1' })
    await open(page, value)
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByText(/Find the reference ALB-21-1/)).toBeVisible()
    const linked = page.waitForRequest('**/api/admin/orders/21/shipment/link')
    await sheet.getByLabel('Shipment number from the portal').fill('12345678')
    await sheet.getByRole('button', { name: 'Use this shipment' }).click()
    expect((await linked).postDataJSON()).toEqual({ number: '12345678', reference: 'ALB-21-1' })
  })

  test('a country cannot open before the policy is published, and the draft stays', async ({ page }) => {
    const closed = { country: 'SA', revision: 0, enabled: false, estimate: { ar: '', en: '' }, duties: 'DAP', freeOver: null, rates: [], allowAlcohol: false, allowAgarwood: false, exchangeRate: null }
    await shop(page, { '/api/admin/destinations': { ready: true, destinations: [closed] } }, { user: { id: 1, role: 'owner' } })
    let refused = true
    await page.route('**/api/admin/destinations/SA', route => refused ? route.fulfill({ status: 422, json: { ok: false, error: 'POLICY_REQUIRED' } })
      : route.fulfill({ json: { ok: true, data: { ...route.request().postDataJSON().destination, country: 'SA', revision: 1 } } }))
    await page.goto('/admin/destinations')
    await page.getByRole('switch', { name: 'Ship orders to Saudi Arabia' }).check()
    await page.getByRole('button', { name: 'Add rate' }).click()
    await page.getByLabel('Up to (kg)').fill('0.5')
    await page.getByLabel('Fee (KD)').fill('6')
    await page.getByLabel('Delivery estimate (EN)').fill(estimate.en)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('link', { name: 'Open the policy' })).toHaveAttribute('href', '/admin/policies/international')
    await expect(page.getByLabel('Up to (kg)')).toHaveValue('0.5')
    refused = false
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Saved.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Saudi Arabia · Open for orders' })).toBeVisible()
  })

  test('staff cannot start on another country until the save finishes', async ({ page }) => {
    const closed = (country: string) => ({ country, revision: 0, enabled: false, estimate: { ar: '', en: '' }, duties: 'DAP', freeOver: null, rates: [], allowAlcohol: false, allowAgarwood: false, exchangeRate: null })
    await shop(page, { '/api/admin/destinations': { ready: true, destinations: [closed('SA'), closed('QA')] } }, { user: { id: 1, role: 'owner' } })
    let answer = () => {}
    const held = new Promise<void>(resolve => { answer = resolve })
    await page.route('**/api/admin/destinations/SA', async route => {
      await held
      await route.fulfill({ json: { ok: true, data: { ...closed('SA'), revision: 1 } } })
    })
    await page.goto('/admin/destinations')
    const qatar = page.getByRole('button', { name: 'Qatar · Closed' })
    await page.getByLabel('Delivery estimate (EN)').fill(estimate.en)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(qatar).toHaveAttribute('aria-disabled', 'true')
    await qatar.click({ force: true })
    await expect(page.getByRole('switch', { name: 'Ship orders to Saudi Arabia' })).toBeVisible()
    answer()
    await expect(page.getByText('Saved.')).toBeVisible()
    await qatar.click()
    await expect(page.getByRole('switch', { name: 'Ship orders to Qatar' })).toBeVisible()
  })

  test('staff save the customs details and parcel of a product', async ({ page }) => {
    await shop(page, { '/api/admin/products/1/shipping': null, '/api/admin/documents': { documents: [], products: [] },
      '/api/admin/products': [{ id: 1, name_en: 'Musk', name_ar: 'مسك', sku: 'MUSK', stock: 3, price: 10, images: null, details: {}, details_version: 1, sizes: [] }] },
      { user: { id: 1, role: 'owner' } })
    await page.goto('/admin/products/1')
    await page.getByLabel('Customs (HS) code').fill('33030010')
    await page.getByLabel(/^Country of origin/).fill('in')
    await page.getByRole('combobox', { name: /^Contents/ }).selectOption('oil')
    await page.getByRole('combobox', { name: /^Agarwood/ }).selectOption('no')
    await page.getByRole('checkbox', { name: 'Saudi Arabia' }).check()
    for (const [name, value] of [['Weight (g)', '300'], ['Length (cm)', '10'], ['Width (cm)', '10'], ['Height (cm)', '5']]) await page.getByLabel(name).fill(value)
    const shipping = { hsCode: '33030010', origin: 'IN', contents: 'oil', agarwood: false, countries: ['SA'], parcels: { 0: { weightG: 300, lengthCm: 10, widthCm: 10, heightCm: 5 } } }
    let sent: unknown
    await page.route('**/api/admin/products/1/shipping', route => {
      sent = route.request().postDataJSON()
      return route.fulfill({ json: { ok: true, data: { shipping, revision: 1 } } })
    })
    await page.getByRole('button', { name: 'Save shipping details' }).click()
    await expect(page.getByText('Saved.')).toBeVisible()
    expect(sent).toEqual({ revision: 0, shipping })
  })
})
