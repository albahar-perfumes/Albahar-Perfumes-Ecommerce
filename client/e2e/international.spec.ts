import { expect, test, type Page, type Route } from '@playwright/test'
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
  await shop(page, { '/api/shipping/destinations': [] })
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
  await expect(page.getByRole('link', { name: 'Musk' })).toHaveAccessibleDescription('We cannot ship this product to Saudi Arabia.')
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

test('the cart keeps a country that cannot be confirmed and stops a restricted order', async ({ page }) => {
  await shop(page, { '/api/shipping/quote': { ...quote, fee: null, blocked: [{ product_id: 1, variant_id: null }] } }, { 'ship-to': 'SA' })
  await page.route('**/api/shipping/destinations', route => route.fulfill({ status: 400, json: { ok: false, error: 'Unavailable' } }))
  await page.goto('/cart')
  await expect(page.getByLabel('Deliver to')).toHaveValue('SA')
  await expect(page.getByText('We cannot ship this product to Saudi Arabia.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Checkout' })).toBeDisabled()
})

const closed = (route: Route) => route.fulfill({ status: 409, json: { ok: false, error: 'DESTINATION_CLOSED' } })
test('the cart asks for another choice when the chosen country closes', async ({ page }) => {
  await shop(page, { '/api/shipping/destinations': [] }, { 'ship-to': 'SA' })
  await page.route('**/api/shipping/quote', closed)
  await page.goto('/cart')
  await expect(page.getByText('We do not deliver to Saudi Arabia at the moment.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Checkout' })).toBeDisabled()
  await page.getByLabel('Deliver to').selectOption('')
  await expect(page.getByRole('link', { name: 'Checkout' })).toBeVisible()
})

const shopper = { user: { id: 1, role: 'customer', phone: '+966501234567' }, token: 'fixture' }

test('profile saves only the changed label and keeps the draft when the address changes again', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 770 })
  const current = { ...riyadh, street: '99 Test Road', recipient: 'Mariam Ali', label: 'Office' }
  const addresses = [riyadh]
  await shop(page, { '/api/addresses': addresses }, shopper)
  await page.route('**/api/addresses/8', route => {
    if (addresses[0] === riyadh) {
      addresses[0] = current
      return route.fulfill({ json: { ok: true, data: current } })
    }
    return route.fulfill({ status: 409, json: { ok: false, error: 'ADDRESS_CHANGED' } })
  })
  await page.goto('/profile')
  const panel = page.getByRole('region', { name: 'Addresses' })
  await panel.getByRole('button', { name: 'Edit' }).click()
  await page.locator('#address-label').fill('Office')
  const request = page.waitForRequest('**/api/addresses/8')
  await panel.getByRole('button', { name: 'Save' }).click()
  expect((await request).postDataJSON()).toEqual({ label: 'Office', expected_address: riyadh })
  await expect(panel.getByText(/99 Test Road/)).toBeVisible()
  await panel.getByRole('button', { name: 'Edit' }).click()
  const street = page.locator('#address-street')
  await street.fill('My draft')
  await page.locator('#address-label').press('Enter')
  await expect(panel.getByRole('alert')).toContainText('This address changed')
  await expect(panel.getByRole('alert')).toBeFocused()
  await expect(panel.getByRole('alert')).toBeInViewport({ ratio: 1 })
  await expect(street).toHaveValue('My draft')
})

for (const locale of ['en', 'ar']) test(`profile asks for a new delete confirmation after an address changes in ${locale}`, async ({ page }) => {
  const ar = locale === 'ar'
  const current = { ...riyadh, recipient: 'Mariam Ali' }
  const addresses = [riyadh]
  const requests: unknown[] = []
  await shop(page, { '/api/addresses': addresses }, { ...shopper, locale })
  await page.route('**/api/addresses/8', route => {
    requests.push(route.request().postDataJSON())
    if (requests.length === 1) {
      addresses[0] = current
      return route.fulfill({ status: 409, json: { ok: false, error: 'ADDRESS_CHANGED' } })
    }
    return route.fulfill({ status: 409, json: { ok: false, error: 'Cannot delete address linked to existing orders' } })
  })
  await page.goto('/profile')
  const row = page.locator('.shop-addresses li')
  const remove = row.getByRole('button', { name: ar ? 'حذف' : 'Delete' })
  const dialog = page.getByRole('dialog')
  const confirm = dialog.getByRole('button', { name: ar ? 'تأكيد' : 'Confirm' })
  await remove.click()
  await confirm.press('Enter')
  await expect(row).toContainText(current.recipient)
  await expect(row.getByRole('alert')).toHaveText(ar ? 'تغيّر هذا العنوان. راجعه قبل حذفه.' : 'This address changed. Review it before deleting it.')
  await remove.click()
  await dialog.getByRole('button', { name: ar ? 'إلغاء' : 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  expect(requests).toEqual([{ expected_address: riyadh }])
  await remove.click()
  await confirm.click()
  await expect(row.getByRole('alert')).toHaveText(ar ? 'لا يمكنك حذف عنوان مرتبط بطلب.' : "You can't delete an address linked to an order.")
  expect(requests).toEqual([{ expected_address: riyadh }, { expected_address: current }])
})

for (const locale of ['en', 'ar']) test(`a changed default address needs a new choice in ${locale}`, async ({ page }) => {
  const ar = locale === 'ar'
  const shown = { ...riyadh, is_default: 0 }
  const current = { ...shown, recipient: 'Mariam Ali' }
  const addresses = [shown]
  const sent: object[] = []
  await shop(page, { '/api/addresses': addresses }, { ...shopper, locale })
  let failRefresh = ar
  await page.route('**/api/addresses', route => sent.length && failRefresh
    ? route.fulfill({ status: 400, json: { ok: false, error: 'Unavailable' } })
    : route.fallback())
  await page.route('**/api/addresses/8', route => {
    sent.push(route.request().postDataJSON())
    addresses[0] = { ...current, is_default: Number(sent.length > 1) }
    return sent.length === 1 ? route.fulfill({ status: 409, json: { ok: false, error: 'ADDRESS_CHANGED' } })
      : route.fulfill({ json: { ok: true, data: addresses[0] } })
  })
  await page.goto('/profile')
  const panel = page.getByRole('region', { name: ar ? 'العناوين' : 'Addresses' })
  const choose = panel.getByRole('button', { name: ar ? 'تعيين كافتراضي' : 'Set as default' })
  await expect(panel).toContainText('Sara Ali')
  await choose.press('Enter')
  if (ar) {
    const retry = panel.getByRole('button', { name: 'إعادة المحاولة' })
    await expect(retry).toBeVisible()
    await expect(choose).toHaveCount(0)
    failRefresh = false
    await retry.press('Enter')
  }
  await expect(panel).toContainText('Mariam Ali')
  await expect(panel.getByRole('alert')).toContainText(ar ? 'تغيّر هذا العنوان' : 'This address changed')
  if (!ar) await expect(panel.getByRole('alert')).toBeFocused()
  expect(sent).toEqual([{ is_default: true, expected_address: shown }])
  await choose.press('Space')
  await expect(panel.getByText(ar ? 'افتراضي' : 'Default', { exact: true })).toBeVisible()
  expect(sent[1]).toEqual({ is_default: true, expected_address: current })
})

test('checkout never replaces a closed country with another address', async ({ page }) => {
  await shop(page, { '/api/shipping/destinations': [], '/api/addresses': [kuwait, riyadh] }, { 'ship-to': 'SA', ...shopper })
  await page.route('**/api/shipping/quote', closed)
  await page.goto('/checkout')
  await expect(page.getByRole('radio', { name: /Riyadh/ })).toBeChecked()
  await expect(page.getByText('We do not deliver to Saudi Arabia at the moment.')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Pay/ })).toBeDisabled()
  await page.getByRole('radio', { name: /Home/ }).check()
  await expect(page.getByRole('button', { name: /^Pay 12\.000/ })).toBeEnabled()
})

test('checkout asks for another country when the chosen one closes and has no saved address', async ({ page }) => {
  await shop(page, { '/api/shipping/destinations': [], '/api/addresses': [kuwait] }, { 'ship-to': 'SA', ...shopper })
  await page.goto('/checkout')
  const note = page.getByText('We do not deliver to Saudi Arabia at the moment.')
  await expect(note).toBeVisible()
  await expect(page.getByRole('radio', { name: /Home/ })).not.toBeChecked()
  await expect(page.getByRole('button', { name: /^Pay/ })).toBeDisabled()
  await page.locator('#add-address').click()
  await expect(page.getByLabel('Country')).toHaveValue('SA')
  await page.getByLabel('Country').selectOption('')
  await expect(note).toHaveCount(0)
  await page.locator('#add-address').click()
  await expect(note).toBeVisible()
  await page.getByRole('radio', { name: /Home/ }).check()
  await expect(note).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Pay 12\.000/ })).toBeEnabled()
})

test('a country that closes during payment leaves no old estimate or error', async ({ page }) => {
  await shop(page, { '/api/addresses': [kuwait, riyadh] }, { 'ship-to': 'SA', ...shopper })
  await page.route('**/api/checkout', async route => {
    await page.route('**/api/shipping/quote', closed)
    return closed(route)
  })
  await page.goto('/checkout')
  await page.getByRole('button', { name: /^Pay 16\.000/ }).click()
  await expect(page.getByText('We do not deliver to Saudi Arabia at the moment.')).toBeVisible()
  await expect(page.getByText(estimate.en)).toHaveCount(0)
  const refused = page.getByText('We cannot ship this order to the selected address. Review it and try again.')
  await expect(refused).toBeVisible()
  await page.getByRole('radio', { name: /Home/ }).check()
  await expect(refused).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Pay 12\.000/ })).toBeEnabled()
})

test('checkout asks the shopper to review a new delivery estimate before retrying', async ({ page }) => {
  await shop(page, { '/api/addresses': [riyadh] }, { 'ship-to': 'SA', ...shopper })
  const updated = { ...estimate, en: '15 to 20 working days' }
  const sent: string[] = []
  await page.route('**/api/checkout', async route => {
    sent.push(route.request().postDataJSON().expected_estimate)
    if (sent.length === 2) return route.fulfill({ json: { ok: true, data: { order_id: 32, url: '/pay' } } })
    await page.route('**/api/shipping/quote', r => r.fulfill({ json: { ok: true, data: { ...quote, estimate: updated } } }))
    await page.route('**/api/shipping/quote', r => r.fulfill({ status: 503, json: { ok: false, error: 'Unavailable' } }), { times: 1 })
    return route.fulfill({ status: 400, json: { ok: false, error: 'CHECKOUT_ESTIMATE_CHANGED' } })
  })
  await page.goto('/checkout')
  const pay = page.getByRole('button', { name: /^Pay 16\.000/ })
  await expect(page.getByText(estimate.en)).toBeVisible()
  await pay.click()
  await expect(page.getByText('The delivery estimate changed. Review it before paying.')).toBeVisible()
  const retry = page.getByRole('button', { name: 'Retry' })
  await expect(retry).toBeVisible()
  await expect(page.getByText(estimate.en)).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Pay / })).toBeDisabled()
  await retry.click()
  await expect(page.getByText(updated.en)).toBeVisible()
  await pay.click()
  await page.waitForURL('**/pay')
  expect(sent).toEqual([estimate.en, updated.en])
})

test('checkout starts in Kuwait, like the cart, until the shopper chooses a country', async ({ page }) => {
  await shop(page, { '/api/addresses': [riyadh, kuwait] }, shopper)
  let sent: unknown
  await page.route('**/api/checkout', route => {
    sent = route.request().postDataJSON()
    return route.fulfill({ status: 400, json: { ok: false, error: 'GATEWAY' } })
  })
  await page.goto('/checkout')
  await expect(page.getByRole('radio', { name: /Home/ })).toBeChecked()
  await page.getByRole('button', { name: /^Pay 12\.000/ }).click()
  await expect(page.getByText('Payment gateway unreachable')).toBeVisible()
  expect(sent).toMatchObject({ address_id: 7, expected_total: 12 })
})

const jeddah = { ...riyadh, id: 9, label: 'Office', recipient: 'Another Person', city: 'Jeddah' }

test('checkout keeps the chosen address after a cancelled payment', async ({ page, baseURL }) => {
  test.slow() // Firefox takes over 20 seconds for these page loads.
  const addresses = [kuwait, { ...kuwait, id: 10 }, { ...kuwait, id: 11 }, { ...kuwait, id: 12 }, riyadh, jeddah]
  await shop(page, { '/api/addresses': addresses, '/api/payment/status': { status: 'cancelled', address_id: 9 },
    '/api/checkout': { url: `${baseURL}/payment/return?status=cancelled&order_id=32&sig=test`, order_id: 32 } }, shopper)
  await page.goto('/checkout')
  const office = page.getByRole('radio', { name: /Office/ }), pay = page.getByRole('button', { name: /^Pay 16\.000/ })
  await office.check()
  await pay.click()
  const back = page.getByRole('link', { name: 'Back to Checkout' })
  // The page loads twice, because it removes the signature from its address first.
  await expect(back).toHaveAttribute('href', '/checkout?address=9', { timeout: 15000 }) // Also opens in a new tab.
  await page.goBack()
  await expect(office).toBeChecked()
  await page.goForward()
  // The cart in another tab can change the country meanwhile.
  await page.evaluate(() => localStorage.setItem('ship-to', '"KW"'))
  await back.click()
  await expect(office).toBeChecked()
  await expect(pay).toBeEnabled()
  // The list is longer than its box, so the page scrolls it to the address.
  await expect.poll(() => office.evaluate(radio => {
    const row = radio.closest('label')!.getBoundingClientRect(), list = radio.closest('.order-addresses')!.getBoundingClientRect()
    return row.top >= list.top - 1 && row.bottom <= list.bottom + 1
  })).toBe(true)
})

test('checkout replaces neither the default address nor a deleted address of a cancelled payment', async ({ page }) => {
  test.slow() // Firefox takes over 20 seconds for these page loads.
  const addresses = [kuwait, riyadh, jeddah]
  await shop(page, { '/api/addresses': addresses, '/api/payment/status': { status: 'cancelled', address_id: null } }, shopper)
  await page.goto('/checkout?address=9')
  await expect(page.getByRole('radio', { name: /Office/ })).toBeChecked()
  // A later order starts from the default address again.
  await page.goto('/cart')
  await page.getByRole('link', { name: 'Checkout' }).click()
  await expect(page.locator('input[name=address]').first()).toBeChecked()
  addresses.pop()
  // The order loses its address when the shopper deletes it.
  await page.goto('/payment/return?status=cancelled&order_id=32&sig=test')
  await page.getByRole('link', { name: 'Back to Checkout' }).click({ timeout: 15000 })
  await expect(page.getByRole('radio', { name: /Riyadh/ })).toBeVisible()
  await expect(page.locator('input[name=address]:checked')).toHaveCount(0)
})

test('checkout asks for an address again when the submitted one is gone', async ({ page }) => {
  const addresses = [riyadh, jeddah]
  await shop(page, { '/api/addresses': addresses }, { 'ship-to': 'SA', ...shopper })
  await page.route('**/api/checkout', route => {
    addresses.shift()
    return route.fulfill({ status: 400, json: { ok: false, error: 'ADDRESS_CHANGED' } })
  })
  await page.goto('/checkout')
  await expect(page.getByRole('radio', { name: /Riyadh/ })).toBeChecked()
  let answer = () => {}
  await page.route('**/api/addresses', async route => {
    await new Promise<void>(resolve => { answer = resolve })
    return route.fallback()
  })
  const pay = page.getByRole('button', { name: /^Pay 16\.000/ })
  await pay.click()
  await expect(page.getByText('This address has changed. Check it before you pay.')).toBeVisible()
  // An address saved now would be missing from the list that is on its way.
  await expect(page.locator('#add-address')).toBeDisabled()
  await expect(page.getByRole('button', { name: /^Pay/ })).toBeDisabled()
  answer()
  await expect(page.getByRole('radio', { name: /Office/ })).toBeVisible()
  await expect(page.locator('input[name=address]:checked')).toHaveCount(0)
})

test('checkout shows a saved address again when it changed in another tab', async ({ page }) => {
  const addresses = [riyadh]
  await shop(page, { '/api/addresses': addresses }, { 'ship-to': 'SA', ...shopper })
  let sent: { expected_address?: object } = {}
  await page.route('**/api/checkout', route => {
    sent = route.request().postDataJSON()
    addresses[0] = { ...riyadh, street: '99 Olaya Street' }
    return route.fulfill({ status: 400, json: { ok: false, error: 'ADDRESS_CHANGED' } })
  })
  await page.goto('/checkout')
  await page.getByRole('button', { name: /^Pay 16\.000/ }).click()
  await expect(page.getByText('This address has changed. Check it before you pay.')).toBeVisible()
  await expect(page.getByText(/99 Olaya Street/)).toBeVisible()
  expect(sent.expected_address).toMatchObject({ street: riyadh.street, recipient: riyadh.recipient })
})

test('a long address shows its start and its radio button in the list', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 660 })
  await shop(page, { '/api/addresses': [kuwait, { ...riyadh, street: 'A long street name '.repeat(13) }] }, { 'ship-to': 'SA', ...shopper })
  await page.goto('/checkout')
  await page.addStyleTag({ content: 'html { font-size: 200% }' })
  await page.getByRole('radio', { name: /Home/ }).check()
  await page.getByRole('radio', { name: /Riyadh/ }).evaluate((radio: HTMLInputElement) => radio.click())
  await expect.poll(() => page.getByRole('radio', { name: /Riyadh/ }).evaluate(radio => {
    const box = radio.closest('.order-addresses')!.getBoundingClientRect(), { top, bottom } = radio.getBoundingClientRect()
    return top >= box.top && bottom <= box.bottom
  })).toBe(true)
})

test('the cart asks for a new price when the shopper returns to a country', async ({ page }) => {
  await shop(page)
  await page.goto('/cart')
  const to = page.getByLabel('Deliver to')
  await to.selectOption('SA')
  await expect(page.getByText('16.000')).toBeVisible()
  await to.selectOption('')
  let answer = () => {}
  const held = new Promise<void>(resolve => { answer = resolve })
  await page.route('**/api/shipping/quote', async route => { await held; await closed(route) })
  await to.selectOption('SA')
  await expect(page.getByRole('button', { name: 'Checkout' })).toBeDisabled()
  await expect(page.getByText('16.000')).toHaveCount(0)
  answer()
  await expect(page.getByText('We do not deliver to Saudi Arabia at the moment.')).toBeVisible()
})

test('an order abroad can be paid while the Kuwait settings are unavailable', async ({ page }) => {
  await shop(page, { '/api/addresses': [riyadh] }, { 'ship-to': 'SA', ...shopper })
  await page.route('**/api/settings', route => route.fulfill({ status: 400, json: { ok: false, error: 'Unavailable' } }))
  await page.goto('/checkout')
  await expect(page.getByText(estimate.en)).toBeVisible()
  await expect(page.getByRole('button', { name: /^Pay 16\.000/ })).toBeEnabled()
})

test('an address cannot change while it is being saved', async ({ page }) => {
  await shop(page, { '/api/addresses': [kuwait] }, shopper)
  let answer = () => {}
  const held = new Promise<void>(resolve => { answer = resolve })
  await page.route('**/api/addresses', async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    await held
    return route.fulfill({ json: { ok: true, data: { ...riyadh, id: 99 } } })
  })
  const fill = async () => {
    await page.getByLabel('Country').selectOption('SA')
    for (const [name, value] of [['Full name of the recipient', 'Sara Ali'], ['Street address', '12 King Fahd Road'], ['Postal code', '12211']]) await page.getByLabel(name).fill(value)
    await page.getByLabel('City', { exact: true }).fill('Riyadh')
  }
  await page.goto('/checkout')
  await page.locator('#add-address').click()
  await fill()
  await page.getByRole('button', { name: 'Save Address' }).click()
  await expect(page.getByLabel('Country')).toBeDisabled()
  await expect(page.getByLabel('Street address')).toBeDisabled()
  await expect(page.getByRole('radio', { name: /Home/ })).toBeDisabled()
  answer()
  await expect(page.getByRole('radio', { name: /Riyadh/ })).toBeChecked()
  await expect(page.getByRole('button', { name: /^Pay 16\.000/ })).toBeEnabled()

  let finish = () => {}
  const again = new Promise<void>(resolve => { finish = resolve })
  await page.route('**/api/addresses', async route => {
    if (route.request().method() === 'POST') await again
    return route.fallback()
  })
  await page.goto('/profile')
  await page.getByRole('button', { name: 'Add Address' }).click()
  await fill()
  const save = page.getByRole('button', { name: 'Save', exact: true })
  await save.click()
  await expect(page.getByLabel('Country')).toBeDisabled()
  await expect(page.getByLabel('Street address')).not.toBeEditable()
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  finish()
  await expect(page.getByLabel('Street address')).toHaveCount(0)
})

test('a failed address save is explained in Arabic and returns to the button', async ({ page }) => {
  await shop(page, {}, { 'ship-to': 'SA', locale: 'ar', ...shopper })
  await page.route('**/api/addresses', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 500, json: { ok: false, error: 'Internal server error' } }) : route.fallback())
  await page.goto('/checkout')
  await page.locator('#add-address').click()
  for (const [id, value] of [['recipient', 'Sara Ali'], ['street', '12 King Fahd Road'], ['city', 'Riyadh'], ['postal_code', '12211']]) await page.locator(`#checkout-${id}`).fill(value)
  const save = page.getByRole('button', { name: 'حفظ العنوان' })
  await save.press('Enter') // Safari does not focus a button on a click.
  await expect(page.locator('#address-error')).toHaveText('فشل الحفظ')
  await expect(save).toBeFocused()
  await expect(page.locator('#checkout-recipient')).toHaveValue('Sara Ali')
})

test('checkout starts with the saved address in the chosen country and prices each address again', async ({ page }) => {
  await shop(page, { '/api/addresses': [kuwait, riyadh] }, { 'ship-to': 'SA', ...shopper })
  await page.goto('/checkout')
  await expect(page.getByRole('button', { name: /^Pay 16\.000/ })).toBeEnabled()
  await page.getByRole('radio', { name: /Home/ }).check()
  await expect(page.getByRole('button', { name: /^Pay 12\.000/ })).toBeEnabled()
  await page.getByRole('radio', { name: /Cash on delivery/ }).check()
  await page.getByRole('radio', { name: /Riyadh/ }).check()
  await expect(page.getByRole('button', { name: /^Pay 16\.000/ })).toBeEnabled()
  await expect(page.getByRole('radio', { name: /Cash on delivery/ })).not.toBeChecked()
})

test('an open checkout keeps its recipient when another tab changes the cart country', async ({ page, context }) => {
  const doha = { ...riyadh, id: 10, label: 'Doha', country: 'QA', recipient: 'Ahmed Ali', street: '8 Test Road', city: 'Doha' }
  await shop(page, { '/api/addresses': [riyadh, doha] }, { 'ship-to': 'SA', ...shopper })
  await page.route('**/api/checkout', route => route.fulfill({ status: 400, json: { ok: false, error: 'GATEWAY' } }))
  await page.goto('/checkout')
  const pay = page.getByRole('button', { name: /^Pay 16\.000/ })
  await expect(pay).toBeEnabled()
  await expect(page.getByRole('radio', { name: /Riyadh/ })).toBeChecked()

  const cart = await context.newPage()
  await cart.goto('/cart')
  await cart.getByLabel('Deliver to').selectOption('QA')
  await cart.getByRole('link', { name: 'Checkout' }).click()
  await expect(cart.getByRole('radio', { name: /Doha/ })).toBeChecked()

  const request = page.waitForRequest('**/api/checkout')
  await pay.click()
  expect((await request).postDataJSON()).toMatchObject({
    address_id: riyadh.id, expected_address: { recipient: riyadh.recipient, country: 'SA' }, expected_total: 16,
  })
})

test('checkout follows a return to Kuwait in the cart', async ({ page }) => {
  await shop(page, { '/api/addresses': [riyadh, kuwait] }, { 'ship-to': 'SA', ...shopper })
  await page.goto('/cart')
  await page.getByLabel('Deliver to').selectOption('')
  await page.getByRole('link', { name: 'Checkout' }).click()
  await expect(page.getByRole('radio', { name: /Home/ })).toBeChecked()
  await expect(page.getByRole('button', { name: /^Pay 12\.000/ })).toBeEnabled()
})

test('checkout keeps the chosen country while the list of countries loads', async ({ page }) => {
  await shop(page, { '/api/addresses': [kuwait, riyadh] }, { 'ship-to': 'SA', ...shopper })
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
  await shop(page, { '/api/addresses': [riyadh], '/api/shipping/quote': { ...quote, fee: null, blocked: [{ product_id: 1, variant_id: null }] } }, { 'ship-to': 'SA', ...shopper })
  await page.goto('/checkout')
  await expect(page.getByText(/We cannot ship these products to Saudi Arabia: Musk/)).toBeVisible()
  await expect(page.getByRole('list', { name: 'Checkout progress' }).locator('[aria-current=step]')).toHaveText('Delivery')
})

test('a failed price keeps payment closed until Retry succeeds', async ({ page }) => {
  await shop(page, { '/api/addresses': [riyadh] }, { 'ship-to': 'SA', ...shopper })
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
  async function open(page: Page, value: ReturnType<typeof order> & Record<string, unknown>, locale = 'en') {
    await shop(page, {}, { user: { id: 1, role: 'owner' }, locale })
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
    const tags: (string | undefined)[] = []
    page.on('request', request => { if (request.url().endsWith('/shipment')) tags.push(request.headers()['if-match']) })
    await page.route('**/api/admin/orders/21/shipment', route => route.fulfill({ status: 502, json: { ok: false, error: 'SHIPMENT_NOT_CONFIGURED' } }), { times: 1 })
    await sheet.getByRole('button', { name: /book courier/i }).click()
    await expect(sheet.getByText('Pack N Move is not set up on the server.')).toBeVisible()
    await sheet.getByRole('button', { name: /book courier/i }).click()
    await expect(sheet.getByRole('link', { name: 'Shipping label' })).toHaveAttribute('href', 'https://pnm.example.test/label')
    await expect(sheet.getByRole('button', { name: 'Commercial invoice' })).toBeVisible()
    expect(tags).toEqual(['"0-0-0"', '"0-0-0"'])
  })

  test('staff see why a parcel has no label and where to print it', async ({ page }) => {
    await open(page, { ...order(), status: 'packed', delivery_id: '99514490680', delivery_status: 'waiting_validation', delivery_label_url: null, delivery_error: 'Invalid receiver address' })
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByText('Invalid receiver address')).toBeVisible()
    await expect(sheet.getByText('Pack N Move sent no label. Open shipment 99514490680 in its portal and print the label there.')).toBeVisible()
  })

  test('a cancellation without an answer keeps the parcel in the store until staff record the decision', async ({ page }) => {
    const value = { ...order(), status: 'packed', delivery_id: '99514490680', delivery_status: 'waiting_pickup', cancel_request: 0 }
    await open(page, value, 'ar')
    await page.route('**/api/admin/orders/21/status', route => {
      Object.assign(value, { delivery_status: 'cancel_unknown', cancel_request: 1 })
      return route.fulfill({ status: 502, json: { ok: false, error: 'SHIPMENT_CANCEL_UNKNOWN' } })
    })
    const sheet = page.getByRole('dialog'), cancel = sheet.getByRole('button', { name: 'إلغاء الطلب' })
    await cancel.click()
    await cancel.click()
    await expect(sheet.getByText('لم ترد Pack N Move على طلب الإلغاء. يبقى الطلب معلّقًا.')).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'خرج للتوصيل' })).toHaveCount(0)
    await expect(cancel).toBeVisible()
    const decided = page.waitForRequest('**/api/admin/orders/21/shipment/cancellation')
    await sheet.getByLabel('أين اطّلعت على القرار؟').fill('البوابة')
    await sheet.getByRole('button', { name: 'رُفض الإلغاء وتستمر الشحنة' }).click()
    expect((await decided).postDataJSON()).toEqual({ number: '99514490680', request: 1, approved: false, note: 'البوابة' })
  })

  test('the cancel form does not return after staff record the decision', async ({ page }) => {
    const value = { ...order(), status: 'packed', delivery_id: '99514490680', delivery_status: 'waiting_pickup', cancel_request: 0 }
    await open(page, value)
    await page.route('**/api/admin/orders/21/status', route => {
      Object.assign(value, { delivery_status: 'cancel_requested', cancel_request: 1 })
      return route.fulfill({ status: 409, json: { ok: false, error: 'SHIPMENT_CANCEL_PENDING' } })
    })
    await page.route('**/api/admin/orders/21/shipment/cancellation', route => {
      value.delivery_status = 'waiting_pickup'
      return route.fulfill({ json: { ok: true, data: null } })
    })
    const sheet = page.getByRole('dialog'), cancel = sheet.getByRole('button', { name: 'Cancel order' })
    await cancel.click()
    await expect(sheet.getByText('Cancel order 21?')).toBeVisible()
    await cancel.click()
    await sheet.getByLabel('Where did you see the decision?').fill('Portal')
    await sheet.getByRole('button', { name: 'Rejected, shipment continues' }).click()
    // The sheet has read the order again, so cancelling is possible again.
    await expect(sheet.getByLabel('Where did you see the decision?')).toHaveCount(0)
    await expect(sheet.getByText('Cancel order 21?')).toHaveCount(0)
    await expect(sheet.getByText('The shipment for order 21 continues.')).toBeVisible()
    await expect(cancel).toBeVisible()
  })

  test('staff check the portal before a parcel that tracking shows as cancelled can be booked again', async ({ page }) => {
    await open(page, { ...order(), status: 'packed', delivery_id: '99514490680', delivery_status: 'cancel_reported', cancel_request: 1 }, 'ar')
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByText('يظهر في التتبع أن هذه الشحنة ملغاة. تحقق منها في بوابة Pack N Move وسجّل ما تراه قبل الحجز مرة أخرى.')).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'خرج للتوصيل' })).toHaveCount(0)
    const decided = page.waitForRequest('**/api/admin/orders/21/shipment/cancellation')
    await sheet.getByLabel('أين اطّلعت على القرار؟').fill('البوابة')
    await sheet.getByRole('button', { name: 'رُفض الإلغاء وتستمر الشحنة' }).click()
    expect((await decided).postDataJSON()).toMatchObject({ request: 1, approved: false })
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
    const toggle = page.getByRole('switch', { name: 'Ship orders to Saudi Arabia' })
    await toggle.check()
    expect(await toggle.evaluate(node => node.clientWidth)).toBeGreaterThan(40) // Its thumb moves 20 pixels.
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

  test('reloading a shipping conflict keeps the parcel a colleague added for a new size', async ({ page }) => {
    const small = { id: 7, name_en: '15 ml', name_ar: '١٥ مل', stock: 2, price: 10 }
    const large = { ...small, id: 8, name_en: '30 ml', name_ar: '٣٠ مل' }
    const product = { id: 1, name_en: 'Musk', name_ar: 'مسك', sku: 'MUSK', stock: 0, price: 10, images: null, details: {}, details_version: 1, sizes: [small] }
    const parcel = { weightG: 300, lengthCm: 10, widthCm: 10, heightCm: 5 }
    const shipping = { hsCode: '33030010', origin: 'IN', contents: 'oil', agarwood: false, countries: ['SA'], parcels: { 7: parcel } }
    const latest = { ...shipping, parcels: { 7: parcel, 8: { ...parcel, weightG: 430 } } }
    await shop(page, { '/api/admin/products': [product], '/api/admin/documents': { documents: [], products: [] },
      '/api/admin/products/1/shipping': { revision: 1, shipping } }, { user: { id: 1, role: 'owner' } })
    await page.goto('/admin/products/1')
    const code = page.getByLabel('Customs (HS) code'), save = page.getByRole('button', { name: 'Save shipping details' })
    await code.fill('33030011')
    await page.getByLabel('Name (EN)').first().fill('Unsaved name')
    product.sizes.push(large)
    const path = '**/api/admin/products/1/shipping'
    await page.route(path, route => route.request().method() === 'GET'
      ? route.fulfill({ json: { ok: true, data: { revision: 2, shipping: latest } } })
      : route.request().postDataJSON().revision === 1
        ? route.fulfill({ status: 409, json: { ok: false, error: 'SHIPPING_CHANGED' } })
        : route.fulfill({ json: { ok: true, data: { revision: 3, shipping: route.request().postDataJSON().shipping } } }))
    await save.click()
    await page.getByRole('button', { name: 'Reload', exact: true }).click()
    await expect(page.getByRole('group', { name: 'One packed unit of 30 ml' }).getByLabel('Weight (g)')).toHaveValue('430')
    await expect(page.getByLabel('Name (EN)').first()).toHaveValue('Unsaved name')
    await code.fill('33030011')
    const retry = page.waitForRequest(path)
    await save.click()
    expect((await retry).postDataJSON()).toEqual({ revision: 2, shipping: { ...latest, hsCode: '33030011' } })
    await expect(page.getByText('Saved.', { exact: true })).toBeVisible()
  })

  test('saving a volume correction lets staff enter the new parcel on the same page', async ({ page }) => {
    const product = { id: 1, name_en: 'Musk', name_ar: 'مسك', sku: 'MUSK', volume: '30 g', stock: 3, price: 10, sizes: [] }
    const parcel = { weightG: 120, lengthCm: 10, widthCm: 10, heightCm: 5 }
    const shipping = { hsCode: '33030010', origin: 'IN', contents: 'solid', agarwood: false, countries: ['SA'], parcels: { 0: parcel } }
    await shop(page, { '/api/admin/products': [product], '/api/admin/documents': { documents: [], products: [] },
      '/api/admin/products/1/shipping': { revision: 1, shipping } }, { user: { id: 1, role: 'owner' } })
    await page.goto('/admin/products/1')
    await expect(page.getByLabel('Weight (g)')).toHaveValue('120')
    await page.getByText('Tags and search engine text').click()
    await page.getByLabel('Volume', { exact: true }).fill('1000 g')
    await page.route('**/api/admin/products/1', route => {
      product.volume = route.request().postDataJSON().volume
      return route.fulfill({ json: { ok: true, data: product } })
    })
    const path = '**/api/admin/products/1/shipping'
    await page.route(path, route => route.request().method() === 'GET'
      ? route.fulfill({ json: { ok: true, data: { revision: 2, shipping: { ...shipping, parcels: {} } } } })
      : route.fulfill({ json: { ok: true, data: { revision: 3, shipping: route.request().postDataJSON().shipping } } }))
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('group', { name: 'One packed unit of 1000 g' }).getByLabel('Weight (g)')).toHaveValue('')
    for (const [name, value] of [['Weight (g)', '1100'], ['Length (cm)', '10'], ['Width (cm)', '10'], ['Height (cm)', '5']]) await page.getByLabel(name).fill(value)
    const saved = page.waitForRequest(path)
    await page.getByRole('button', { name: 'Save shipping details' }).click()
    expect((await saved).postDataJSON()).toEqual({ revision: 2, shipping: { ...shipping, parcels: { 0: { ...parcel, weightG: 1100 } } } })
  })

  test('staff save the customs details and parcel of a product', async ({ page }) => {
    await shop(page, { '/api/admin/products/1/shipping': null, '/api/admin/documents': { documents: [], products: [] },
      '/api/admin/products': [{ id: 1, name_en: 'Musk', name_ar: 'مسك', sku: 'MUSK', stock: 3, price: 10, images: null, details: {}, details_version: 1, sizes: [] }] },
      { user: { id: 1, role: 'owner' } })
    await page.goto('/admin/products/1')
    await page.getByLabel('Customs (HS) code').fill('33030010')
    await page.getByRole('combobox', { name: /^Country of origin/ }).selectOption('India')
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
    await page.getByRole('button', { name: 'العربية' }).first().click()
    await expect(page.getByRole('combobox', { name: /^بلد المنشأ/ }).locator('option:checked')).toHaveText('الهند')
    await page.getByRole('button', { name: 'حفظ بيانات الشحن' }).click()
    await expect.poll(() => sent).toEqual({ revision: 0, shipping })
  })
})
